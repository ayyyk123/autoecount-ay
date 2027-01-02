/* js/12-general-ledger.js — 일반- 거래처 현금영수증 원장(정산 엔진)
   구 index.html 인라인 스크립트 L3149~L3762 (실행 순서 유지용 파일) */
// ===== 일반- 거래처 현금영수증 원장 =====
// v3.63: 거래의 업무상 id(ticketKey)는 상계/적요 연결용으로 유지하고, Firestore 문서 id는 _docId로 별도 보관한다.
// 거래처명에 / 가 포함되어도 업무상 id를 Firestore .doc() 경로로 직접 사용하지 않는다.
async function loadGeneralLedgerData(){
  if(!user)return;
  try{
    const [as,os,ts,cs,ss]=await Promise.all([userCol('generalReceiptActions').get(),userCol('generalOpeningBalances').get(),userCol('generalReceiptTransactions').get(),userCol('generalReceiptCustomerSettings').get(),userCol('settings').doc('generalReceipt').get()]);
    generalActions=as.docs.map(d=>({id:d.id,...d.data(),_docId:d.id}));generalOpenings=os.docs.map(d=>({id:d.id,...d.data(),_docId:d.id}));generalTransactions=ts.docs.map(d=>{const x=d.data();return {...x,id:x.id||d.id,_docId:d.id}});generalCustomerSettings=cs.docs.map(d=>({id:d.id,...d.data(),_docId:d.id}));
    const codeBackfilled=await backfillGeneralCustomerCodes();
    if(codeBackfilled)console.info('일반- 기존데이터 거래처코드 재검증/자동보정',codeBackfilled);
    const autoOffsetMigrated=await migratePendingSameDaySaleReturnOffsets();
    if(autoOffsetMigrated)console.info('기간 동일금액 판매·반품 상계 자동보정',autoOffsetMigrated);
    if(ss.exists&&ss.data().startDate)generalStartDate=String(ss.data().startDate);
    if($('generalStartDate'))$('generalStartDate').value=ymdToInput(generalStartDate);
    renderGeneralLedger();
  }catch(e){console.warn('일반- 원장 불러오기 실패',e)}
}
async function recoverGeneralRowsFromStoredJob(job){
  const refs=(job?.fileRefs||[]).filter(r=>r&&r.kind==='jangki');
  if(!refs.length)return null;
  const settlements=[];
  for(const ref of refs){
    try{
      const file=await downloadJobFile(job.id,ref);
      const wb=await readWb(file);
      const c=classifyFile(file,wb);
      if(c.kind==='settlement')settlements.push(c);
    }catch(e){console.warn('과거 작업 원본 재구성 파일 실패',job.id,ref?.name,e)}
  }
  if(!settlements.length)return null;
  const rec=analyzeSettlements(settlements,[]);
  const rows=rec.generalRows||[];
  // 다음부터는 원본을 다시 읽지 않아도 되도록 작업 요약에 보강 저장
  try{await cloudJobDoc(job.id).set({generalCustomerRows:rows,updatedAtMs:Date.now(),updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true})}catch(e){console.warn('복원 요약 저장 실패',e)}
  return rows;
}
async function rebuildGeneralTransactionsFromJobHistory(showMessage=false){
  if(!user)throw new Error('로그인 후 이용해 주세요.');
  const jobs=await getAllCloudJobs();
  let jobCount=0,rowCount=0,recoveredJobs=0;
  const unresolved=[];
  for(const job of jobs){
    let rows=Array.isArray(job.generalCustomerRows)?job.generalCustomerRows:null;
    if(!rows){
      rows=await recoverGeneralRowsFromStoredJob(job);
      if(rows)recoveredJobs++;
    }
    if(!rows){unresolved.push(job.name||job.id);continue;}
    await syncGeneralTransactionsForJob(job.id,rows);
    const kept=rows.filter(r=>String(r.date||'')>=generalStartDate);
    if(kept.length){jobCount++;rowCount+=kept.length;}
  }
  await loadGeneralLedgerData();
  if(showMessage){
    let msg=`작업목록에서 일반- 원장을 다시 불러왔습니다.\n${jobCount}개 작업 · ${rowCount}건 반영`;
    if(recoveredJobs)msg+=`\n저장 원본으로 재구성한 과거 작업: ${recoveredJobs}개`;
    if(unresolved.length)msg+=`\n확인필요: ${unresolved.length}개 작업 (${unresolved.slice(0,5).join(', ')}${unresolved.length>5?' 외 '+(unresolved.length-5)+'개':''})\n※ 이 작업들은 일반- 거래요약을 찾지 못했습니다.`;
    alert(msg);
  }
  return {jobCount,rowCount,recoveredJobs,unresolved};
}
async function saveGeneralStartDate(){
  const v=dateInputToYmd($('generalStartDate').value);
  if(!v)throw new Error('시작일을 선택해 주세요.');
  generalStartDate=v;
  await userCol('settings').doc('generalReceipt').set({startDate:v,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
  await rebuildGeneralTransactionsFromJobHistory(false);
  const rows=collectGeneralRows();
  await safeLogActivity('현금영수증','관리 시작일 저장',ymdToInput(v),`일반- 판매자료 ${rows.filter(r=>!r.opening).length}건 다시 불러오기`);
  alert(`관리 시작일을 ${ymdToInput(v)}로 저장했고, 기존 매출변환 작업목록에서 일반- 판매자료 ${rows.filter(r=>!r.opening).length}건을 다시 불러왔습니다.`);
}
function trustedGeneralCodeSource(src){return ['source','sales-ticket','import-code','manual-code','direct-code','settlement-resolved'].includes(norm(src))}
function generalCustomerIdentity(value,explicitCode='',codeSource=''){
  const raw=norm(value),givenCode=norm(explicitCode),src=norm(codeSource);
  let code='',matchedBy='nameFallback',resolved=null;
  // 실제 원천에서 확인된 거래처코드는 무조건 1순위다.
  if(givenCode&&trustedGeneralCodeSource(src)){
    code=givenCode;matchedBy='sourceCode';
  }else{
    // 입력값 자체가 거래처코드인 경우도 코드로 확정한다.
    if(raw){
      const direct=(customerEffectiveIndex().byCode.get(raw)||[])[0];
      if(direct){code=norm(direct.code);matchedBy='directCode'}
    }
    // 과거 버전에서 이름으로 추정해 저장한 custCode는 그대로 신뢰하지 않고
    // 최신 거래처 기준정보/수동매칭으로 다시 검증한다.
    if(!code&&raw&&cloud.customerMaps){
      resolved=resolveCustomer(cloud.customerMaps,raw);
      if(resolved?.ok){code=norm(resolved.value);matchedBy='resolvedCode'}
    }
    // 이름으로 재확정할 수 없는 과거 데이터만 기존 코드를 최후 보조값으로 사용한다.
    if(!code&&givenCode){code=givenCode;matchedBy='legacyStoredCode'}
  }
  const master=code?(customerEffectiveIndex().byCode.get(code)||[])[0]:null;
  const cust=norm(master?.name||raw);
  const outSource=matchedBy==='sourceCode'?src:matchedBy==='directCode'?'direct-code':matchedBy==='resolvedCode'?'resolved':givenCode?'legacy-stored':'';
  return {code,cust,matchedBy,codeSource:outSource};
}
function generalCustomerKey(value,explicitCode='',codeSource=''){
  const obj=(value&&typeof value==='object')?value:null;
  const cust=obj?norm(obj.cust||obj.customerName||''):norm(value);
  const code=obj?norm(obj.custCode||obj.customerCode||explicitCode):norm(explicitCode);
  const src=obj?norm(obj.custCodeSource||obj.customerCodeSource||codeSource):norm(codeSource);
  const ident=generalCustomerIdentity(cust,code,src);
  return ident.code?`C:${ident.code}`:`N:${generalPairCust(ident.cust||cust)}`;
}
function resolveCustomerNameInput(v){return generalCustomerIdentity(v).cust||norm(v)}
function generalCustomerSetting(cust,custCode=''){
  const key=generalCustomerKey(cust,custCode);
  return (generalCustomerSettings||[]).find(x=>generalCustomerKey(x)===key)||null;
}
async function backfillGeneralCustomerCodes(){
  if(!user||!cloud.runtimeCustomers?.length)return 0;
  const groups=[
    ['generalReceiptTransactions',generalTransactions],
    ['generalOpeningBalances',generalOpenings],
    ['generalReceiptActions',generalActions],
    ['generalReceiptCustomerSettings',generalCustomerSettings]
  ];
  let changed=0;
  for(const [colName,rows] of groups){
    const patches=[];
    for(const row of rows||[]){
      const ident=generalCustomerIdentity(row.cust||'',row.custCode||'',row.custCodeSource||'');
      if(!ident.code)continue;
      const nextSource=ident.codeSource||row.custCodeSource||'resolved';
      if(norm(row.custCode)===ident.code&&norm(row.custCodeSource)===nextSource)continue;
      row.custCode=ident.code;row.custCodeSource=nextSource;
      patches.push({id:row.id,docId:row._docId||row.id,code:ident.code,source:nextSource});
    }
    for(let i=0;i<patches.length;i+=350){
      const b=db.batch();
      for(const x of patches.slice(i,i+350))b.set(userCol(colName).doc(x.docId||x.id),{custCode:x.code,custCodeSource:x.source,customerCodeBackfilledAtMs:Date.now(),updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
      await b.commit();
    }
    changed+=patches.length;
  }
  return changed;
}
function phoneDigits(v){return String(v||'').replace(/\D/g,'')}
function formatMobilePhone(v){const d=phoneDigits(v);if(d.length===11)return `${d.slice(0,3)}-${d.slice(3,7)}-${d.slice(7)}`;if(d.length===10)return `${d.slice(0,3)}-${d.slice(3,6)}-${d.slice(6)}`;return norm(v)}
function validateMobilePhone(v){const d=phoneDigits(v);return /^01\d{8,9}$/.test(d)}
function issueInfoForCustomer(cust,methodOverride='',phoneOverride='',custCode=''){
  const setting=generalCustomerSetting(cust,custCode),method=methodOverride&&methodOverride!=='default'?methodOverride:(setting?.issueMethod||'self');
  if(method==='mobile'){
    const raw=phoneOverride||setting?.phone||'',formatted=formatMobilePhone(raw);
    if(!validateMobilePhone(formatted))throw new Error(`${cust}의 휴대폰 발급번호를 먼저 저장해 주세요.`);
    return {issueMethod:'mobile',issueNumber:formatted};
  }
  return {issueMethod:'self',issueNumber:'010-000-1234'};
}
function issueInfoForAction(a){
  if(a?.status!=='issued')return issueInfoForCustomer(a?.cust||'','','',a?.custCode||''); // 대기건은 최신 거래처 설정을 반영
  if(a?.issueMethod==='mobile'&&validateMobilePhone(a.issueNumber||''))return {issueMethod:'mobile',issueNumber:formatMobilePhone(a.issueNumber)};
  if(a?.issueMethod==='self')return {issueMethod:'self',issueNumber:'010-000-1234'};
  return {issueMethod:'self',issueNumber:'010-000-1234'}; // v3.51 이전 완료건은 모두 자진발급
}
function issueMemoForAction(a){
  if(!a?.issueDate)return '-';
  const info=issueInfoForAction(a),approval=norm(a?.approvalNo||'');
  const base=info.issueMethod==='mobile'?`${a.issueDate}/${phoneDigits(info.issueNumber)}`:`${a.issueDate}/자진발급`;
  return approval?`${base}/승인번호 ${approval}`:base;
}
async function saveReceiptProfile(){
  const ident=generalCustomerIdentity($('receiptProfileCustomer').value),cust=ident.cust,custCode=ident.code,method=$('receiptProfileMethod').value,phone=formatMobilePhone($('receiptProfilePhone').value);
  if(!cust||!cust.startsWith('일반-'))throw new Error('일반- 거래처를 입력해 주세요.');
  if(method==='mobile'&&!validateMobilePhone(phone))throw new Error('휴대폰번호를 정확히 입력해 주세요.');
  const data={cust,custCode,issueMethod:method,phone:method==='mobile'?phone:'',updatedAtMs:Date.now(),updatedAt:firebase.firestore.FieldValue.serverTimestamp()};
  const existing=(generalCustomerSettings||[]).find(x=>generalCustomerKey(x)===generalCustomerKey(cust,custCode));
  await userCol('generalReceiptCustomerSettings').doc(existing?.id||safeId(custCode?`CODE_${custCode}`:cust)).set(data,{merge:true});
  $('receiptProfileCustomer').value='';$('receiptProfilePhone').value='';$('receiptProfileMethod').value='self';$('receiptProfilePhone').disabled=true;
  await loadGeneralLedgerData();
  await safeLogActivity('현금영수증','거래처 발급정보 저장',cust,method==='mobile'?`휴대폰 ${phone}`:'자진발급 010-000-1234',`receipt-profile:${safeId(cust)}:${data.updatedAtMs}`);
}
window.editGeneralReceiptProfile=function(id){const x=(generalCustomerSettings||[]).find(r=>r.id===id);if(!x)return;$('receiptProfileCustomer').value=x.cust||'';$('receiptProfileMethod').value=x.issueMethod||'self';$('receiptProfilePhone').value=x.phone||'';$('receiptProfilePhone').disabled=$('receiptProfileMethod').value!=='mobile';$('receiptProfileCustomer').focus()}
window.deleteGeneralReceiptProfile=async function(id){if(!confirm('이 거래처의 현금영수증 발급정보를 삭제할까요? 삭제 후에는 자진발급이 기본값입니다.'))return;const old=(generalCustomerSettings||[]).find(x=>x.id===id);await userCol('generalReceiptCustomerSettings').doc(id).delete();await loadGeneralLedgerData();await safeLogActivity('현금영수증','거래처 발급정보 삭제',old?.cust||id,'삭제 후 자진발급 기본값 적용')}
function hasRebuildableGeneralDrafts(){return (generalActions||[]).some(a=>((a.type==='issue'||a.type==='cancel')&&a.status==='pending')||a.type==='offset'||a.type==='saleOffset')}
async function refreshGeneralSettlementsAfterOpeningChange(shouldRebuild){
  await loadGeneralLedgerData();
  if(shouldRebuild)await createGeneralSettlements({silent:true,reason:'opening-change'});
}
async function importOpeningBalances(file){
  const shouldRebuild=hasRebuildableGeneralDrafts();
  const p=await genericExcelObjects(file),h=p.headers,nameKey=findHeaderAlias(h,['거래처명','거래처','판매처','상호']),codeKey=findHeaderAlias(h,['거래처코드','코드']),amountKey=findHeaderAlias(h,['이월잔액','잔액','미처리잔액','금액']),dateKey=findHeaderAlias(h,['기준일','기준날짜','잔액기준일']);
  if((!nameKey&&!codeKey)||!amountKey)throw new Error('이월잔액 파일에서 거래처/잔액 열을 찾지 못했습니다.');
  const batch=db.batch();let n=0;const now=Date.now(),defaultBasis=dateInputToYmd($('openingBasisDate')?.value)||generalStartDate;
  for(const o of p.rows){
    const rawCode=codeKey?norm(o[codeKey]):'',rawName=nameKey?norm(o[nameKey]):'',ident=generalCustomerIdentity(rawName||rawCode,rawCode,rawCode?'import-code':''),cust=ident.cust,custCode=ident.code,amount=num(o[amountKey]),basisDate=(dateKey?excelValueToYmd(o[dateKey]):'')||defaultBasis;
    if(!cust.startsWith('일반-')||!Number.isFinite(amount)||!basisDate)continue;
    const identityKey=generalCustomerKey(cust,custCode),existing=(generalOpenings||[]).find(x=>generalCustomerKey(x)===identityKey),history=[...(existing?.history||[]),{basisDate,amount,changedAtMs:now}].slice(-30),docId=existing?.id||safeId(custCode?`CODE_${custCode}`:cust);
    batch.set(userCol('generalOpeningBalances').doc(docId),{cust,custCode,custCodeSource:rawCode?'import-code':(ident.codeSource||'resolved'),amount,basisDate,history,version:now,...(amount<=0?{processedAmount:0,processedAtMs:0}:{}),updatedAtMs:now,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});n++;
  }
  if(!n)throw new Error('등록할 일반- 이월잔액을 찾지 못했습니다.');
  await batch.commit();
  await refreshGeneralSettlementsAfterOpeningChange(shouldRebuild);
  await safeLogActivity('이월잔액','엑셀 일괄등록',`${n}건 등록`,`${shouldRebuild?'기존 발급/취소 대기 자동 재계산':''}`);
  alert(`이월잔액 ${n}건을 등록했습니다.${shouldRebuild?'\n기존 발급/취소 대기 목록도 새 이월잔액 기준으로 자동 재계산했습니다.':''}`)
}
async function saveGeneralOpening(){
  const shouldRebuild=hasRebuildableGeneralDrafts();
  const openingRaw=norm($('openingCustomer').value),openingDirect=(cloud.runtimeCustomers||[]).find(x=>norm(x.code)===openingRaw),ident=generalCustomerIdentity(openingRaw,openingDirect?openingRaw:'',openingDirect?'manual-code':''),cust=ident.cust,custCode=ident.code,amount=num($('openingAmount').value),basisDate=dateInputToYmd($('openingBasisDate').value);
  if(!cust||!cust.startsWith('일반-'))throw new Error('일반- 거래처를 입력해 주세요.');if(!basisDate)throw new Error('이월잔액 기준일을 선택해 주세요.');if(!Number.isFinite(amount))throw new Error('이월잔액을 입력해 주세요.');
  const identityKey=generalCustomerKey(cust,custCode),existing=(generalOpenings||[]).find(x=>generalCustomerKey(x)===identityKey),ref=userCol('generalOpeningBalances').doc(existing?.id||safeId(custCode?`CODE_${custCode}`:cust)),snap=await ref.get(),old=snap.exists?snap.data():{},now=Date.now(),history=[...(old.history||[]),{basisDate,amount,changedAtMs:now}].slice(-30);
  await ref.set({cust,custCode,custCodeSource:ident.codeSource||(openingDirect?'manual-code':'resolved'),amount,basisDate,history,version:now,...(amount<=0?{processedAmount:0,processedAtMs:0}:{}),updatedAtMs:now,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
  $('openingCustomer').value='';$('openingAmount').value='';
  await refreshGeneralSettlementsAfterOpeningChange(shouldRebuild);
  await safeLogActivity('이월잔액','이월잔액 저장',`${cust} · ${Number(amount).toLocaleString()}원`,`기준일 ${ymdToInput(basisDate)}${shouldRebuild?' · 발급/취소 대기 자동 재계산':''}`,`opening:${safeId(cust)}:${now}`)
}
async function deleteGeneralOpening(id){
  const old=(generalOpenings||[]).find(x=>x.id===id),carryActs=(generalActions||[]).filter(a=>a.type==='returnCarry'&&a.carryOpeningId===id);
  const msg=carryActs.length
    ?`이 이월잔액에는 과거 발행건이 없어 반품잔액으로 전환한 ${carryActs.length}건이 연결되어 있습니다.\n삭제하면 해당 반품은 다시 ‘반품 현금영수증 취소 확인’ 대상으로 돌아갑니다.\n그래도 삭제할까요?`
    :'이월잔액을 삭제할까요? 변경이력도 함께 삭제됩니다.';
  if(!confirm(msg))return;
  const shouldRebuild=hasRebuildableGeneralDrafts()||carryActs.length>0;
  const batch=db.batch();
  batch.delete(userCol('generalOpeningBalances').doc(id));
  carryActs.forEach(a=>batch.delete(userCol('generalReceiptActions').doc(a.id)));
  await batch.commit();
  await loadGeneralLedgerData();
  if(shouldRebuild)await createGeneralSettlements({silent:true,reason:'opening-delete'});
  await safeLogActivity('이월잔액','이월잔액 삭제',old?.cust||id,old?`${Number(old.amount||0).toLocaleString()}원 · 기준일 ${ymdToInput(old.basisDate||'')}${carryActs.length?` · 반품잔액 전환 ${carryActs.length}건 원복`:''}`:'')
}
window.deleteGeneralOpening=deleteGeneralOpening;
async function saveManualGeneralSale(){
  const saleDate=dateInputToYmd($('manualGeneralSaleDate').value),ident=generalCustomerIdentity($('manualGeneralCustomer').value),cust=ident.cust,custCode=ident.code,amount=num($('manualGeneralAmount').value),noRaw=norm($('manualGeneralNo').value),saleNo=noRaw?Number(noRaw):0,issueDate=dateInputToYmd($('manualGeneralIssueDate').value),approvalNo=norm($('manualGeneralApprovalNo').value),methodSel=$('manualGeneralIssueMethod').value,phone=$('manualGeneralIssuePhone').value;
  if(!saleDate)throw new Error('판매일을 입력해 주세요.');if(!cust||!cust.startsWith('일반-'))throw new Error('일반- 거래처를 입력해 주세요.');if(!(amount>0))throw new Error('추가매출 금액은 0원보다 크게 입력해 주세요.');if(!issueDate||!approvalNo)throw new Error('실제 발급일과 승인번호를 입력해 주세요.');
  const info=issueInfoForCustomer(cust,methodSel,phone,custCode),now=Date.now(),txId='GT_MANUAL_'+simpleHash(`${cust}|${saleDate}|${amount}|${saleNo}|${approvalNo}|${now}`),actionId='GA_TX_'+simpleHash(txId);
  const batch=db.batch();
  batch.set(userCol('generalReceiptTransactions').doc(txId),{id:txId,cust,custCode,date:saleDate,no:saleNo,amount,manual:true,source:'manual',sourceJobId:'',createdAtMs:now,updatedAt:firebase.firestore.FieldValue.serverTimestamp()});
  batch.set(userCol('generalReceiptActions').doc(actionId),{type:'issue',status:'issued',cust,custCode,amount,netAmount:amount,entryIds:[txId],saleDate,saleNo,manual:true,issueDate,approvalNo,issueMethod:info.issueMethod,issueNumber:info.issueNumber,createdAtMs:now,updatedAt:firebase.firestore.FieldValue.serverTimestamp()});
  if(info.issueMethod==='mobile'){const setting=(generalCustomerSettings||[]).find(x=>generalCustomerKey(x)===generalCustomerKey(cust,custCode));batch.set(userCol('generalReceiptCustomerSettings').doc(setting?.id||safeId(custCode?`CODE_${custCode}`:cust)),{cust,custCode,issueMethod:'mobile',phone:info.issueNumber,updatedAtMs:now,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});}
  await batch.commit();
  ['manualGeneralCustomer','manualGeneralAmount','manualGeneralNo','manualGeneralApprovalNo','manualGeneralIssuePhone'].forEach(id=>{if($(id))$(id).value=''});$('manualGeneralIssueMethod').value='default';
  await loadGeneralLedgerData();applyAllSalesMemos();finishRender();
  await safeLogActivity('현금영수증','추가매출·발급완료',`${cust} · ${Number(amount).toLocaleString()}원`,`판매일 ${ymdToInput(saleDate)} · 발급일 ${ymdToInput(issueDate)} · 승인 ${approvalNo}`,`manual-issue:${actionId}:${now}`);
  alert(`${ymdToInput(saleDate)} ${cust} ${Number(amount).toLocaleString()}원 추가매출과 현금영수증 발급완료 기록을 저장했습니다.`)
}
window.deleteManualGeneralIssue=async function(id){
  try{
    if(!user)throw new Error('로그인이 필요합니다.');
    const a=(generalActions||[]).find(x=>x.id===id);
    if(!a||a.type!=='issue'||a.status!=='issued'||!a.manual)throw new Error('삭제할 수 있는 수기 발급완료 기록을 찾지 못했습니다.');

    const linkedCancels=(generalActions||[]).filter(x=>x.type==='cancel'&&(x.targets||[]).some(t=>String(t.actionId||'')===String(id)));
    if(linkedCancels.length)throw new Error(`이 수기 발급건을 취소대상으로 연결한 반품/취소 기록이 ${linkedCancels.length}건 있어 바로 삭제할 수 없습니다. 연결된 취소 기록을 먼저 정리해 주세요.`);

    const txIds=[...new Set((a.entryIds||[]).map(String).filter(Boolean))];
    if(!txIds.length)throw new Error('연결된 수기 매출 기록을 찾지 못했습니다.');
    if(txIds.some(txId=>!/^GT_MANUAL_/.test(txId)))throw new Error('일반 매출과 연결된 기록이 포함되어 있어 안전을 위해 삭제를 중단했습니다.');

    if(!confirm(`${a.cust||''} ${Number(a.amount||0).toLocaleString('ko-KR')}원 수기등록을 삭제할까요?\n\n프로그램에 저장한 '추가매출 + 발급완료' 기록만 삭제됩니다.\n홈택스에서 실제 발급된 현금영수증은 취소되지 않습니다.`))return;

    const batch=db.batch();
    batch.delete(userCol('generalReceiptActions').doc(id));
    for(const txId of txIds)batch.delete(userCol('generalReceiptTransactions').doc(txId));
    await batch.commit();

    await loadGeneralLedgerData();
    applyAllSalesMemos();
    finishRender();
    await safeLogActivity('현금영수증','수기등록 삭제',`${a.cust||''} · ${Number(a.amount||0).toLocaleString('ko-KR')}원`,`판매일 ${a.saleDate?ymdToInput(a.saleDate):'-'} · 발급일 ${a.issueDate?ymdToInput(a.issueDate):'-'} · 승인 ${a.approvalNo||'-'} · 프로그램 기록만 삭제`,`manual-issue-delete:${id}:${Date.now()}`);
    alert('수기로 등록한 추가매출과 발급완료 기록을 삭제했습니다.\n홈택스 실제 발급건은 변경되지 않았습니다.');
  }catch(e){alert(e.message||e)}
};
window.undoGeneralAction=async function(id){const a=generalActions.find(x=>x.id===id);if(!a)return;if(a.status==='issued'||a.status==='cancelled'||a.type==='legacyIssue'){alert('완료된 발급/취소 기록은 원장에서 임의 삭제할 수 없습니다.');return}if(!confirm('이 정산을 취소하고 연결 거래를 다시 미정산 상태로 돌릴까요?'))return;await userCol('generalReceiptActions').doc(id).delete();await loadGeneralLedgerData();await safeLogActivity('현금영수증','대상 취소',`${a.cust||''} · ${Number(a.amount||0).toLocaleString()}원`,`${a.type==='issue'?'발급대상':a.type==='cancel'?'취소확인':'상계'}를 미정산 상태로 되돌림`)};
async function saveLegacyApproval(){const ident=generalCustomerIdentity($('legacyApprovalCustomer').value),cust=ident.cust,custCode=ident.code,issueDate=dateInputToYmd($('legacyApprovalDate').value),approvalNo=norm($('legacyApprovalNo').value),amount=Math.abs(num($('legacyApprovalAmount').value));if(!cust.startsWith('일반-')||!issueDate||!approvalNo||amount<=0)throw new Error('거래처·발급일·승인번호·취소가능금액을 모두 입력해 주세요.');const id='LEGACY_'+simpleHash((custCode||cust)+'|'+approvalNo+'|'+issueDate),now=Date.now();await userCol('generalReceiptActions').doc(id).set({type:'legacyIssue',cust,custCode,amount,status:'issued',issueDate,approvalNo,entryIds:[],createdAtMs:now,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});$('legacyApprovalCustomer').value='';$('legacyApprovalDate').value='';$('legacyApprovalNo').value='';$('legacyApprovalAmount').value='';await loadGeneralLedgerData();await safeLogActivity('현금영수증','과거 승인건 등록',`${cust} · ${Number(amount).toLocaleString()}원`,`발급일 ${ymdToInput(issueDate)} · 승인 ${approvalNo}`,`legacy:${id}:${now}`)}
function collectGeneralRows(){const map=new Map();for(const r of generalTransactions||[]){if(String(r.date||'')<generalStartDate)continue;const id=r.id||r.ticketKey;if(!id)continue;if(!map.has(id))map.set(id,{...r,id});}for(const o of generalOpenings||[]){const basis=o.basisDate||generalStartDate,delta=Number(o.amount||0)-Number(o.processedAmount||0);if(String(basis)<generalStartDate||delta===0)continue;const id='OPEN|'+o.id+'|'+String(o.version||o.updatedAtMs||basis);map.set(id,{id,cust:o.cust,custCode:o.custCode||'',amount:delta,date:basis,loc:'opening',no:0,opening:true,openingId:o.id,openingCurrentAmount:Number(o.amount||0)});}return [...map.values()]}
function openingResidualBase(o){
  const amount=Number(o?.amount||0);
  // 음수 이월잔액은 '미리 받은/반품으로 남은 금액' 자체가 현재 상계 출발점이다.
  // 구버전의 processedAmount 값이 남아 있어도 음수잔액을 왜곡하지 않도록 무시한다.
  if(amount<0)return amount;
  return amount-Number(o?.processedAmount||0);
}
function openingAppliedActions(o){return (generalActions||[]).filter(a=>a.openingCarryId===o?.id&&Number.isFinite(Number(a.openingDeltaApplied))&&Number(a.openingDeltaApplied)!==0)}
function openingCurrentBalance(o){return openingResidualBase(o)+openingAppliedActions(o).reduce((sum,a)=>sum+Number(a.openingDeltaApplied||0),0)}
function openingCarryDetailHtml(o){
  const acts=openingAppliedActions(o).slice().sort((a,b)=>String(a.saleDate||'').localeCompare(String(b.saleDate||''))||Number(a.saleNo||0)-Number(b.saleNo||0)||Number(a.createdAtMs||0)-Number(b.createdAtMs||0));
  if(!acts.length)return '<span class="small">상계내역 없음</span>';
  return `<details><summary>${acts.length}건</summary>${acts.map(a=>{const delta=Number(a.openingDeltaApplied||0),before=Number(a.openingBalanceBefore||0),after=Number(a.openingBalanceAfter||0),kind=delta>=0?'판매 상계':'반품 반영';return `<div class="small" style="white-space:nowrap">${esc(a.saleDate?formatDisplayDate(a.saleDate):'-')} · ${a.saleNo?`No.${Number(a.saleNo)}`:'-'} · ${kind} ${Math.abs(delta).toLocaleString()}원 · ${before.toLocaleString()} → ${after.toLocaleString()}원</div>`}).join('')}</details>`;
}
function consumedGeneralIds(){const s=new Set();for(const a of generalActions||[])for(const id of a.entryIds||[])s.add(id);return s}
function cancellationUsedForIssue(issueId){let n=0;for(const a of generalActions||[]){if(a.type==='cancel'&&a.status==='cancelled')for(const t of a.targets||[])if(t.actionId===issueId)n+=Number(t.amount||0);}return n}
function remainingForApproval(a){return Math.max(0,generalIssuedAmount(a)-cancellationUsedForIssue(a.id))}
function recommendCancelTargets(cust,amount,custCode=''){let left=amount,targets=[],key=generalCustomerKey(cust,custCode);const issues=(generalActions||[]).filter(a=>generalCustomerKey(a)===key&&(a.type==='issue'||a.type==='legacyIssue')&&a.status==='issued'&&a.approvalNo).sort((a,b)=>String(b.issueDate||'').localeCompare(String(a.issueDate||''))||Number(b.createdAtMs||0)-Number(a.createdAtMs||0));for(const a of issues){const rem=remainingForApproval(a);if(rem<=0)continue;const take=Math.min(rem,left);targets.push({actionId:a.id,approvalNo:a.approvalNo,issueDate:a.issueDate,amount:take});left-=take;if(left<=0)break;}return {targets,shortfall:left}}
function recommendCancelTargetsReserved(cust,amount,reserved,custCode=''){
  let left=amount,targets=[],key=generalCustomerKey(cust,custCode);
  const issues=(generalActions||[]).filter(a=>generalCustomerKey(a)===key&&(a.type==='issue'||a.type==='legacyIssue')&&a.status==='issued'&&a.approvalNo).sort((a,b)=>String(b.issueDate||'').localeCompare(String(a.issueDate||''))||Number(b.createdAtMs||0)-Number(a.createdAtMs||0));
  for(const a of issues){
    const rem=Math.max(0,remainingForApproval(a)-Number(reserved.get(a.id)||0));if(rem<=0)continue;
    const take=Math.min(rem,left);targets.push({actionId:a.id,approvalNo:a.approvalNo,issueDate:a.issueDate,amount:take});reserved.set(a.id,Number(reserved.get(a.id)||0)+take);left-=take;if(left<=0)break;
  }
  return {targets,shortfall:left};
}
function generalPairDate(v){const d=String(v||'').replace(/\D/g,'');return d.length>=8?d.slice(0,8):String(v||'')}
function generalPairWon(v){const n=Number(v||0);return Number.isFinite(n)?Math.round(Math.abs(n)):0}
function generalPairCust(v){
  return String(v??'').normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF]/g,'')
    .replace(/[‐‑‒–—−]/g,'-')
    .replace(/\s+/g,'')
    .trim();
}
function generalSettlementRowCmp(a,b){
  return String(a?.date||'').localeCompare(String(b?.date||''))||Number(a?.no||0)-Number(b?.no||0)||String(a?.id||'').localeCompare(String(b?.id||''));
}
function generalSettlementComponent(row){
  const signed=Number(row?.amount||0);
  return {row,original:Math.abs(signed),remain:Math.abs(signed),openingApplied:0,periodApplied:0};
}
function planGeneralCustomerPeriod(rows,openingState=null,issuedReceipts=null,cancelReservations=null){
  const sorted=(rows||[]).slice().sort(generalSettlementRowCmp);
  const positives=sorted.filter(r=>Number(r.amount||0)>0).map(generalSettlementComponent);
  const negatives=sorted.filter(r=>Number(r.amount||0)<0).map(generalSettlementComponent);
  const openingOffsets=[],saleOffsets=[];
  const opening=openingState?.opening||null;
  const openingStart=Number(openingState?.balance||0);
  const startedNegative=!!opening&&openingStart<0;
  let openingBalance=openingStart;

  // 1) 이월잔액과 이번 발행기간 거래를 가장 먼저 상계한다.
  // 음수 이월잔액은 판매(+), 양수 이월잔액은 반품(-)과 상계한다.
  if(opening&&openingBalance<0){
    for(const p of positives){
      if(p.remain<=0||openingBalance>=0)continue;
      const take=Math.min(p.remain,-openingBalance),before=openingBalance,after=before+take;
      p.remain-=take;p.openingApplied+=take;openingBalance=after;
      openingOffsets.push({kind:'openingOffset',row:p.row,opening,amount:take,openingDeltaApplied:take,openingBalanceBefore:before,openingBalanceAfter:after});
    }
  }else if(opening&&openingBalance>0){
    for(const n of negatives){
      if(n.remain<=0||openingBalance<=0)continue;
      const take=Math.min(n.remain,openingBalance),before=openingBalance,after=before-take;
      n.remain-=take;n.openingApplied+=take;openingBalance=after;
      openingOffsets.push({kind:'openingOffset',row:n.row,opening,amount:take,openingDeltaApplied:-take,openingBalanceBefore:before,openingBalanceAfter:after});
    }
  }

  const posAvail=()=>positives.filter(x=>x.remain>0);
  const negAvail=()=>negatives.filter(x=>x.remain>0);
  const receiptAvail=x=>Math.max(0,Number(x?.remaining||0)-Number((cancelReservations&&cancelReservations.get(x?.actionId))||0));

  // 1-2) 반품 금액과 정확히 같은 금액의 발행완료 현금영수증이 있으면, 새 판매와 상계하기 전에
  //      그 발행건을 먼저 취소한다. (예: 12/16 +68,000 발행 → 12/17 -68,000 반품은 68,000 발행건 취소)
  //      발행완료 건은 이미 정산에서 빠져 있어 기간 상계로는 짝이 맞지 않기 때문이다.
  const exactIssuedCancels=[];
  if(Array.isArray(issuedReceipts)&&issuedReceipts.length){
    for(const n of negAvail()){
      if(n.remain<=0)continue;
      const hit=issuedReceipts.find(x=>{const avail=receiptAvail(x);return avail>0&&Math.abs(avail-n.remain)<0.0001;});
      if(!hit)continue;
      const take=n.remain;
      n.remain=0;
      if(cancelReservations)cancelReservations.set(hit.actionId,Number(cancelReservations.get(hit.actionId)||0)+take);
      exactIssuedCancels.push({kind:'cancel',row:n.row,amount:take,grossAmount:n.original,openingApplied:n.openingApplied,periodApplied:n.periodApplied,exactIssuedTargets:[{actionId:hit.actionId,approvalNo:hit.approvalNo,issueDate:hit.issueDate,amount:take}]});
    }
  }

  // 2) 기간 안에서는 날짜와 무관하게 같은 금액 판매/반품을 먼저 정확히 짝지어 상계한다.
  // 코코리치 예: 9/3 +11,500 / 9/7 -11,500 => 상계.
  for(const n of negAvail()){
    if(n.remain<=0)continue;
    const p=positives.find(x=>x.remain>0&&Math.abs(x.remain-n.remain)<0.0001);
    if(!p)continue;
    const take=n.remain;
    p.remain=0;n.remain=0;p.periodApplied+=take;n.periodApplied+=take;
    saleOffsets.push({kind:'saleOffset',positive:p.row,negative:n.row,amount:take,periodMode:'exact'});
  }

  // 3) 동일금액이 아니어도 같은 발행기간의 + / - 금액은 가능한 만큼 추가 상계한다.
  let pi=0,ni=0,segment=0;
  const ps=positives,ns=negatives;
  while(true){
    while(pi<ps.length&&ps[pi].remain<=0)pi++;
    while(ni<ns.length&&ns[ni].remain<=0)ni++;
    if(pi>=ps.length||ni>=ns.length)break;
    const p=ps[pi],n=ns[ni],take=Math.min(p.remain,n.remain);
    if(take<=0)break;
    p.remain-=take;n.remain-=take;p.periodApplied+=take;n.periodApplied+=take;
    saleOffsets.push({kind:'saleOffset',positive:p.row,negative:n.row,amount:take,periodMode:'partial',segment:segment++});
  }

  // 4) 음수 이월잔액으로 시작한 거래처는 기간 합산 후에도 마이너스가 남으면
  // 새 취소건으로 보내지 않고 같은 이월잔액에 계속 누적한다.
  if(opening&&startedNegative){
    for(const n of negatives){
      if(n.remain<=0)continue;
      const take=n.remain,before=openingBalance,after=before-take;
      n.remain=0;n.openingApplied+=take;openingBalance=after;
      openingOffsets.push({kind:'openingOffset',row:n.row,opening,amount:take,openingDeltaApplied:-take,openingBalanceBefore:before,openingBalanceAfter:after});
    }
  }

  const issues=positives.filter(x=>x.remain>0).map(x=>({kind:'issue',row:x.row,amount:x.remain,grossAmount:x.original,openingApplied:x.openingApplied,periodApplied:x.periodApplied}));
  const cancels=negatives.filter(x=>x.remain>0).map(x=>({kind:'cancel',row:x.row,amount:x.remain,grossAmount:x.original,openingApplied:x.openingApplied,periodApplied:x.periodApplied}));
  const openingIssue=(opening&&openingBalance>0)?{kind:'openingIssue',opening,amount:openingBalance}:null;
  return {openingOffsets,saleOffsets,issues,cancels,exactIssuedCancels,openingIssue,openingBalance,openingStart,startedNegative};
}
function settlementGroupKey(a){return `${generalCustomerKey(a)}|${String(a?.cutoffDate||'')}`}

// 완료·요청·이월로 확정된 정산은 다시 계산할 때도 절대 건드리지 않는다.
const GENERAL_LOCKED_ACTION_STATUSES=['issued','cancelled','issue_requested','cancel_requested','carried'];
function generalActionIsLocked(a){return GENERAL_LOCKED_ACTION_STATUSES.includes(String(a?.status||''))||a?.type==='legacyIssue'||a?.type==='returnCarry'}
// 다시 계산할 미완료 초안: 아직 끝나지 않은 발급·취소 대기와 상계(offset·saleOffset).
// 같은 거래행(entryIds)으로 이어진 초안 묶음(예: 부분상계 + 남은 금액 대기발급/취소)은 한 덩어리로 본다.
// 그 덩어리에 완료된 발급/취소의 금액에 이미 반영된 행이 하나라도 있으면(pinned) 덩어리 전체를 그대로 둔다.
function generalRebuildDraftActions(actions){
  const list=actions||[],lockedEntryIds=new Set();
  for(const a of list)if(generalActionIsLocked(a))for(const id of a.entryIds||[])lockedEntryIds.add(id);
  const candidates=list.filter(a=>{
    if(generalActionIsLocked(a))return false;
    const type=String(a?.type||''),status=String(a?.status||'');
    if(type==='issue'||type==='cancel')return status==='pending';
    if(type==='offset'||type==='saleOffset')return status==='offset';
    return false;
  });
  const byEntry=new Map();
  candidates.forEach((a,i)=>{for(const id of a.entryIds||[]){if(!byEntry.has(id))byEntry.set(id,[]);byEntry.get(id).push(i);}});
  const pinned=new Set(),stack=[];
  candidates.forEach((a,i)=>{if((a.entryIds||[]).some(id=>lockedEntryIds.has(id))){pinned.add(i);stack.push(i);}});
  while(stack.length){
    const i=stack.pop();
    for(const id of candidates[i].entryIds||[])for(const j of byEntry.get(id)||[])if(!pinned.has(j)){pinned.add(j);stack.push(j);}
  }
  return candidates.filter((a,i)=>!pinned.has(i));
}
function dropRebuildableGeneralDrafts(){
  // 미완료 초안을 메모리에서 먼저 떼어낸다. Firestore 삭제는 새 계산 결과를 모두 저장한 뒤에 한다.
  const removable=generalRebuildDraftActions(generalActions);
  if(!removable.length)return [];
  const removedIds=new Set(removable.map(a=>a.id));
  generalActions=(generalActions||[]).filter(a=>!removedIds.has(a.id));
  return removable;
}
async function deleteGeneralActionDocs(actions,keepIds){
  const targets=(actions||[]).filter(a=>a?.id&&!(keepIds&&keepIds.has(a.id)));
  for(let i=0;i<targets.length;i+=350){
    const b=db.batch();
    targets.slice(i,i+350).forEach(a=>b.delete(userCol('generalReceiptActions').doc(a.id)));
    await b.commit();
  }
  return targets.length;
}

// v3.63: 정산 직전 거래처코드를 원본 거래처명→기준정보/수동규칙으로 다시 확정한다.
// 과거 버전에서 잘못 붙은 sales-ticket 코드가 남아 있어도 동일 원본명이 유일하게
// 하나의 거래처코드로 해석되면 그 코드로 통일한 뒤 '코드 우선'으로 상계한다.
function settlementCanonicalIdentity(row){
  const raw=norm(row?.sourceCustomerName||row?.cust||'');
  const storedCode=norm(row?.custCode||'');
  const storedSource=norm(row?.custCodeSource||'');
  let resolved=null;
  if(raw&&cloud.customerMaps){
    const rr=resolveCustomer(cloud.customerMaps,raw);
    if(rr?.ok&&norm(rr.value))resolved=norm(rr.value);
  }
  const code=resolved||storedCode;
  const master=code?(cloud.runtimeCustomers||[]).find(x=>norm(x.code)===code):null;
  return {
    code,
    cust:norm(master?.name||row?.cust||raw),
    codeSource:resolved?'settlement-resolved':storedSource,
    raw
  };
}
async function canonicalizeGeneralTransactionsForSettlement(){
  let changed=0;const patches=[];
  for(const r of generalTransactions||[]){
    const ident=settlementCanonicalIdentity(r);
    if(!ident.code)continue;
    const nextCust=ident.cust||r.cust||'';
    const nextSource=ident.codeSource||r.custCodeSource||'';
    if(norm(r.custCode)===ident.code&&norm(r.cust)===norm(nextCust)&&norm(r.custCodeSource)===norm(nextSource))continue;
    r.custCode=ident.code;r.cust=nextCust;r.custCodeSource=nextSource;
    patches.push({id:r.id,docId:r._docId||r.id,custCode:ident.code,cust:nextCust,custCodeSource:nextSource});
  }
  for(let i=0;i<patches.length;i+=300){
    const b=db.batch();
    for(const p of patches.slice(i,i+300))b.set(userCol('generalReceiptTransactions').doc(p.docId||p.id),{cust:p.cust,custCode:p.custCode,custCodeSource:p.custCodeSource,settlementCanonicalizedAtMs:Date.now(),updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
    await b.commit();
  }
  changed=patches.length;
  return changed;
}
function generalSettlementConflictRows(rows){
  const byName=new Map();
  for(const r of rows||[]){
    const raw=generalPairCust(r.sourceCustomerName||r.cust||'');if(!raw)continue;
    if(!byName.has(raw))byName.set(raw,new Set());
    const code=norm(r.custCode||'');if(code)byName.get(raw).add(code);
  }
  return [...byName.entries()].filter(([,codes])=>codes.size>1).map(([name,codes])=>({name,codes:[...codes]}));
}

function generalSettlementEngineSelfTest(){
  const rows=[
    {id:'t1',cust:'일반-코코리치',custCode:'C-KOKO',custCodeSource:'sales-ticket',date:'20260903',no:1,amount:23000},
    {id:'t2',cust:'일반-코코리치',custCode:'C-KOKO',custCodeSource:'sales-ticket',date:'20260903',no:2,amount:11500},
    {id:'t3',cust:'일반-코코리치',custCode:'C-KOKO',custCodeSource:'sales-ticket',date:'20260907',no:3,amount:-11500},
    {id:'t4',cust:'일반-코코리치',custCode:'C-KOKO',custCodeSource:'sales-ticket',date:'20260907',no:4,amount:46000}
  ];
  const p=planGeneralCustomerPeriod(rows,null);
  if(p.saleOffsets.length!==1||p.cancels.length!==0||p.issues.length!==2)throw new Error('발행기간 판매·반품 상계 자체검사 실패');
  const issueAmounts=p.issues.map(x=>Math.round(x.amount)).sort((a,b)=>a-b);
  if(issueAmounts.join(',')!=='23000,46000'||Math.round(p.saleOffsets[0].amount)!==11500)throw new Error('코코리치 기간상계 자체검사 실패');

  const o={id:'O1',cust:'일반-테스트',custCode:'C1',basisDate:'20260901'};
  let q=planGeneralCustomerPeriod([{id:'s1',cust:'일반-테스트',custCode:'C1',date:'20260903',no:1,amount:30000}],{opening:o,balance:-70000});
  if(q.issues.length!==0||q.cancels.length!==0||Math.round(q.openingBalance)!==-40000)throw new Error('음수 이월잔액 -70,000 + 판매 30,000 자체검사 실패');
  q=planGeneralCustomerPeriod([{id:'s2',cust:'일반-테스트',custCode:'C1',date:'20260903',no:1,amount:100000}],{opening:o,balance:-70000});
  if(q.issues.length!==1||Math.round(q.issues[0].amount)!==30000||Math.round(q.openingBalance)!==0)throw new Error('음수 이월잔액 -70,000 + 판매 100,000 자체검사 실패');
  q=planGeneralCustomerPeriod([
    {id:'s3',cust:'일반-테스트',custCode:'C1',date:'20260903',no:1,amount:50000},
    {id:'s4',cust:'일반-테스트',custCode:'C1',date:'20260907',no:2,amount:-20000}
  ],null);
  if(q.issues.length!==1||Math.round(q.issues[0].amount)!==30000||q.cancels.length!==0)throw new Error('기간 부분상계 자체검사 실패');
  const rb=generalReturnCarryRebase(null,21500,'20260914');
  if(Math.round(rb.amount)!==-21500||Math.round(rb.target)!==-21500||rb.basisDate!=='20260914')throw new Error('첫 반품 이월 자체검사 실패');
  return true;
}
function assertGeneralSettlementEngine(){
  try{return generalSettlementEngineSelfTest()}catch(e){console.error(e);throw new Error('현금영수증 정산 로직 자체검사에 실패했습니다. 작업을 중단하고 파일을 확인해 주세요. ('+(e.message||e)+')')}
}
async function migratePendingSameDaySaleReturnOffsets(){
  if(!user)return 0;
  // 구버전 대기목록에 남은 "같은 거래처 + 같은 금액" 판매/반품은 날짜가 달라도 상계한다.
  const pending=(generalActions||[]).filter(a=>(a.type==='issue'||a.type==='cancel')&&a.status==='pending'&&(a.entryIds||[]).length===1&&!a.opening);
  const groups=new Map();
  for(const a of pending){
    const won=generalPairWon(a.amount),custKey=generalCustomerKey(a);if(!won||!custKey)continue;
    const key=[custKey,won].join('|');if(!groups.has(key))groups.set(key,{issue:[],cancel:[]});groups.get(key)[a.type].push(a);
  }
  const pairs=[];
  for(const g of groups.values()){
    g.issue.sort((a,b)=>String(a.saleDate||'').localeCompare(String(b.saleDate||''))||Number(a.saleNo||0)-Number(b.saleNo||0)||String(a.id).localeCompare(String(b.id)));
    g.cancel.sort((a,b)=>String(a.saleDate||'').localeCompare(String(b.saleDate||''))||Number(a.saleNo||0)-Number(b.saleNo||0)||String(a.id).localeCompare(String(b.id)));
    const n=Math.min(g.issue.length,g.cancel.length);for(let i=0;i<n;i++)pairs.push([g.issue[i],g.cancel[i]]);
  }
  if(!pairs.length)return 0;
  const removed=new Set(),added=[];
  for(let i=0;i<pairs.length;i+=250){
    const b=db.batch();
    for(const [iss,can] of pairs.slice(i,i+250)){
      const posId=(iss.entryIds||[])[0],negId=(can.entryIds||[])[0],amount=generalPairWon(iss.amount),id='GA_NET_'+simpleHash(String(posId)+'|'+String(negId)+'|'+amount),createdAtMs=Math.min(Number(iss.createdAtMs||Date.now()),Number(can.createdAtMs||Date.now()));
      const data={id,type:'saleOffset',status:'offset',cust:iss.cust||can.cust,custCode:iss.custCode||can.custCode||'',custCodeSource:iss.custCodeSource||can.custCodeSource||'',entryIds:[posId,negId],amount,netAmount:0,createdAtMs,cutoffDate:iss.cutoffDate||can.cutoffDate||'',saleDate:iss.saleDate||can.saleDate||'',saleNo:Number(iss.saleNo||0),positiveEntryId:posId,negativeEntryId:negId,positiveNo:Number(iss.saleNo||0),negativeNo:Number(can.saleNo||0),positiveDate:iss.saleDate||'',negativeDate:can.saleDate||'',sourceJobId:iss.sourceJobId||can.sourceJobId||'',migratedFromPending:true,periodMode:'exact'};
      b.delete(userCol('generalReceiptActions').doc(iss.id));b.delete(userCol('generalReceiptActions').doc(can.id));b.set(userCol('generalReceiptActions').doc(id),{...data,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});removed.add(iss.id);removed.add(can.id);added.push(data);
    }
    await b.commit();
  }
  generalActions=(generalActions||[]).filter(a=>!removed.has(a.id)).concat(added);
  await safeLogActivity('현금영수증','상계 자동보정',`기존 발급/취소 대기 ${pairs.length}쌍을 기간상계로 이동`,`같은 거래처·동일금액은 날짜가 달라도 발행대상 기간 안에서 상계`);
  return pairs.length;
}
async function createGeneralSettlements(opts={}){
  assertGeneralSettlementEngine();
  const silent=!!opts.silent;
  const cutoff=dateInputToYmd($('generalCutoffDate').value)||dateInputToYmd(new Date().toISOString().slice(0,10));
  const canonicalized=await canonicalizeGeneralTransactionsForSettlement();
  const previousActions=(generalActions||[]).slice();
  let settled=false; // 저장까지 끝났으면 오류가 나도 메모리를 되돌리지 않는다
  try{
    // 완료/요청/이월된 정산은 그대로 두고, 아직 끝나지 않은 초안(대기 발급·취소 + 상계)만
    // 지금 내역 기준으로 다시 계산한다. 완료된 건이 한 묶음에 있어도 그 묶음의 초안까지 다시 계산한다.
    // (예전에는 완료된 건이 있는 묶음의 초안을 잠가 두어서, 다시 만들 때마다 옛 대기 취소가 남은 채
    //  새 대기 취소가 뒤에 덧붙었다.)
    const staleDrafts=dropRebuildableGeneralDrafts();
    const staleDraftIds=new Set(staleDrafts.map(a=>a.id));
    const replaced=staleDrafts.length;
    const consumed=consumedGeneralIds();
    const allRows=collectGeneralRows();
    const saleRows=allRows
      .filter(r=>!r.opening&&!consumed.has(r.id)&&String(r.date||'')<=cutoff&&Number(r.amount||0)!==0)
      .sort(generalSettlementRowCmp);
    const codeConflicts=generalSettlementConflictRows(saleRows);
    if(codeConflicts.length){
      const sample=codeConflicts.slice(0,5).map(x=>`${x.name}: ${x.codes.join(', ')}`).join('\n');
      throw new Error(`같은 원본 거래처명에 서로 다른 거래처코드가 남아 있어 정산을 중단했습니다.\n${sample}\n규칙관리에서 해당 거래처를 하나의 코드로 확정한 뒤 다시 실행해 주세요.`);
    }

    // 거래처별로 "이월잔액 + 이번 발행대상 기간 전체 판매·반품"을 한 번에 계산한다.
    const rowsByCust=new Map();
    for(const r of saleRows){const k=generalCustomerKey(r);if(!rowsByCust.has(k))rowsByCust.set(k,[]);rowsByCust.get(k).push(r)}
    const openingsByCust=new Map();
    for(const o of generalOpenings||[]){
      const basis=o.basisDate||generalStartDate;if(String(basis)>cutoff)continue;
      let balance=openingResidualBase(o);
      for(const a of (generalActions||[]))if(a.openingCarryId===o.id)balance+=Number(a.openingDeltaApplied||0);
      if(balance!==0)openingsByCust.set(generalCustomerKey(o),{opening:o,balance});
    }
    // 반품과 정확히 같은 금액의 발행완료 현금영수증은 기간 상계보다 먼저 그 발행건을 취소 대상으로 잡는다.
    // 추천 순서는 기존과 같이 발행일 최신 → 생성시점 최신(같은 금액이 여러 건이면 최신 발행건부터).
    const issuedByKey=new Map();
    for(const a of generalActions||[]){
      if(!((a.type==='issue'||a.type==='legacyIssue')&&a.status==='issued'&&a.approvalNo))continue;
      const remaining=remainingForApproval(a);if(remaining<=0)continue;
      const k=generalCustomerKey(a);if(!issuedByKey.has(k))issuedByKey.set(k,[]);
      issuedByKey.get(k).push({actionId:a.id,approvalNo:a.approvalNo,issueDate:a.issueDate||'',createdAtMs:Number(a.createdAtMs||0),remaining});
    }
    for(const list of issuedByKey.values())list.sort((a,b)=>String(b.issueDate||'').localeCompare(String(a.issueDate||''))||b.createdAtMs-a.createdAtMs);
    const cancelReservations=new Map();
    const keys=new Set([...rowsByCust.keys(),...openingsByCust.keys()]);
    const actionRows=[];
    for(const key of keys){
      const rows=(rowsByCust.get(key)||[]).slice().sort(generalSettlementRowCmp);
      const openingState=openingsByCust.get(key)||null;
      const issued=issuedByKey.get(key)||null;
      if(openingState){
        const basis=String(openingState.opening?.basisDate||generalStartDate);
        const before=rows.filter(r=>String(r.date||'')<basis);
        const after=rows.filter(r=>String(r.date||'')>=basis);
        if(before.length){const p=planGeneralCustomerPeriod(before,null,issued,cancelReservations);actionRows.push(...p.exactIssuedCancels,...p.openingOffsets,...p.saleOffsets,...p.issues,...p.cancels);}
        const p=planGeneralCustomerPeriod(after,openingState,issued,cancelReservations);actionRows.push(...p.exactIssuedCancels,...p.openingOffsets,...p.saleOffsets,...p.issues,...p.cancels);
        if(p.openingIssue){
          const pseudo=allRows.find(r=>r.opening&&r.openingId===openingState.opening.id)||{id:'OPEN|'+openingState.opening.id+'|'+String(openingState.opening.version||openingState.opening.updatedAtMs||basis),cust:openingState.opening.cust,custCode:openingState.opening.custCode||'',date:basis,no:0,opening:true,openingId:openingState.opening.id,openingCurrentAmount:Number(openingState.opening.amount||0)};
          actionRows.push({...p.openingIssue,row:{...pseudo,amount:p.openingIssue.amount}});
        }
      }else{
        const p=planGeneralCustomerPeriod(rows,null,issued,cancelReservations);actionRows.push(...p.exactIssuedCancels,...p.saleOffsets,...p.issues,...p.cancels);
      }
    }

    if(!actionRows.length){
      // 다시 계산해도 만들 게 없으면 옛 초안만 정리한다(완료된 건은 그대로).
      await deleteGeneralActionDocs(staleDrafts);
      await loadGeneralLedgerData();
      settled=true;
      if(silent)return {created:0,replaced,issue:0,cancel:0,offset:0,saleOffset:0};
      throw new Error('발급대상으로 만들 미처리 거래가 없습니다. 이월잔액과 이번 발행대상 기간 판매·반품을 합산한 결과 추가 처리할 금액이 없습니다.');
    }

    let created=0,issueCount=0,cancelCount=0,offsetCount=0,saleOffsetCount=0;
    const createdIds=new Set();
    // 새 계산 결과를 먼저 저장하고, 다시 만들어지지 않은 옛 초안 문서는 그 뒤에 지운다.
    // (저장이 중간에 실패해도 옛 대기 문서가 먼저 사라지지 않게)
    const putAction=(batch,id,data)=>{
      const ref=userCol('generalReceiptActions').doc(id),payload={...data,updatedAt:firebase.firestore.FieldValue.serverTimestamp()};
      // 예전 대기 문서를 같은 자리에서 다시 계산한 경우, merge로 덮으면 지난 부분매칭(cancelImportMatches) 같은
      // 옛 흔적이 남으므로 새 문서로 통째로 덮어쓴다.
      if(staleDraftIds.has(id))batch.set(ref,payload);else batch.set(ref,payload,{merge:true});
      createdIds.add(id);
    };
    for(let i=0;i<actionRows.length;i+=300){
      const b=db.batch();
      for(const item of actionRows.slice(i,i+300)){
        if(item.kind==='saleOffset'){
          const pos=item.positive,neg=item.negative,amount=Math.abs(Number(item.amount||0));
          const id='GA_NET_'+simpleHash(String(pos.id)+'|'+String(neg.id)+'|'+String(amount)+'|'+String(item.segment||0)+'|'+String(cutoff));
          const data={type:'saleOffset',status:'offset',cust:pos.cust,custCode:pos.custCode||neg.custCode||'',custCodeSource:pos.custCodeSource||neg.custCodeSource||'',entryIds:[pos.id,neg.id],amount,netAmount:0,createdAtMs:Date.now(),cutoffDate:cutoff,saleDate:pos.date||neg.date||'',saleNo:Number(pos.no||0),positiveEntryId:pos.id,negativeEntryId:neg.id,positiveNo:Number(pos.no||0),negativeNo:Number(neg.no||0),positiveDate:pos.date||'',negativeDate:neg.date||'',sourceJobId:pos.sourceJobId||neg.sourceJobId||'',periodMode:item.periodMode||'partial'};
          putAction(b,id,data);
          created++;saleOffsetCount++;continue;
        }
        if(item.kind==='openingOffset'){
          const r=item.row,delta=Number(item.openingDeltaApplied||0),before=Number(item.openingBalanceBefore||0),after=Number(item.openingBalanceAfter||0),amount=Math.abs(Number(item.amount||0));
          const id='GA_OPEN_'+simpleHash(String(item.opening?.id||'')+'|'+String(r.id)+'|'+String(amount)+'|'+String(delta)+'|'+String(cutoff));
          const data={type:'offset',status:'offset',cust:r.cust,custCode:r.custCode||item.opening?.custCode||'',custCodeSource:r.custCodeSource||item.opening?.custCodeSource||'',entryIds:[r.id],amount,netAmount:Number(r.amount||0),originalAmount:Number(r.amount||0),createdAtMs:Date.now(),cutoffDate:cutoff,saleDate:r.date||'',saleNo:Number(r.no||0),sourceJobId:r.sourceJobId||'',openingCarryId:item.opening?.id||'',openingDeltaApplied:delta,openingBalanceBefore:before,openingBalanceAfter:after};
          putAction(b,id,data);
          created++;offsetCount++;continue;
        }
        if(item.kind==='openingIssue'){
          const r=item.row,amount=Math.abs(Number(item.amount||0)),info=issueInfoForCustomer(r.cust,'','',r.custCode||'');
          const id='GA_OPENISSUE_'+simpleHash(String(r.openingId||r.id)+'|'+String(cutoff)+'|'+String(amount));
          const data={type:'issue',status:'pending',cust:r.cust,custCode:r.custCode||'',custCodeSource:r.custCodeSource||'',entryIds:[r.id],amount,netAmount:amount,createdAtMs:Date.now(),cutoffDate:cutoff,saleDate:r.date||'',saleNo:0,sourceJobId:'',opening:true,openingId:r.openingId||'',openingCurrentAmount:Number(r.openingCurrentAmount||amount),issueMethod:info.issueMethod,issueNumber:info.issueNumber};
          putAction(b,id,data);created++;issueCount++;continue;
        }
        const r=item.row,amount=Math.abs(Number(item.amount||0)),gross=Math.abs(Number(item.grossAmount||r.amount||0));
        const id='GA_TX_'+simpleHash(String(r.id));
        if(item.kind==='issue'){
          const info=issueInfoForCustomer(r.cust,'','',r.custCode||'');
          const data={type:'issue',status:'pending',cust:r.cust,custCode:r.custCode||'',custCodeSource:r.custCodeSource||'',entryIds:[r.id],amount,netAmount:amount,grossAmount:gross,periodOffsetApplied:Number(item.periodApplied||0),openingOffsetApplied:Number(item.openingApplied||0),createdAtMs:Date.now(),cutoffDate:cutoff,saleDate:r.date||'',saleNo:Number(r.no||0),sourceJobId:r.sourceJobId||'',issueMethod:info.issueMethod,issueNumber:info.issueNumber};
          putAction(b,id,data);created++;issueCount++;continue;
        }
        if(item.kind==='cancel'){
          const rec=item.exactIssuedTargets?{targets:item.exactIssuedTargets,shortfall:0}:recommendCancelTargetsReserved(r.cust,amount,cancelReservations,r.custCode||'');
          const data={type:'cancel',status:'pending',cust:r.cust,custCode:r.custCode||'',custCodeSource:r.custCodeSource||'',entryIds:[r.id],amount,netAmount:-amount,grossAmount:gross,periodOffsetApplied:Number(item.periodApplied||0),openingOffsetApplied:Number(item.openingApplied||0),createdAtMs:Date.now(),cutoffDate:cutoff,saleDate:r.date||'',saleNo:Number(r.no||0),sourceJobId:r.sourceJobId||'',targets:rec.targets,shortfall:rec.shortfall,originalShortfall:rec.shortfall};
          putAction(b,id,data);created++;cancelCount++;continue;
        }
      }
      await b.commit();
    }
    await deleteGeneralActionDocs(staleDrafts,createdIds);
    settled=true;
    await loadGeneralLedgerData();
    if(!silent){
      const logParts=[];if(issueCount)logParts.push(`발급 ${issueCount}건`);if(cancelCount)logParts.push(`취소확인 ${cancelCount}건`);if(offsetCount)logParts.push(`이월상계 ${offsetCount}건`);if(saleOffsetCount)logParts.push(`기간상계 ${saleOffsetCount}건`);
      await safeLogActivity('현금영수증','발급대상 기간합산 계산',logParts.join(' · ')||'처리대상 없음',`정산 기준일 ${ymdToInput(cutoff)} · 이월잔액+미처리 판매·반품 합산${canonicalized?` · 거래처코드 ${canonicalized}건 재확정`:''}${replaced?` · 기존 미완료/상계 ${replaced}건 재계산`:''}`);
      const parts=[];if(issueCount)parts.push(`발급 ${issueCount}건`);if(cancelCount)parts.push(`취소 ${cancelCount}건`);if(offsetCount)parts.push(`이월상계 ${offsetCount}건`);if(saleOffsetCount)parts.push(`기간상계 ${saleOffsetCount}건`);
      alert(`${created}건을 다시 계산했습니다. (${parts.join(' · ')||'처리대상 없음'})\n같은 거래처는 날짜가 달라도 이번 발행대상 기간 전체와 이월잔액을 합산해 계산했습니다.${canonicalized?`\n거래처코드 ${canonicalized}건을 최신 기준으로 다시 확정했습니다.`:''}${replaced?`\n기존 미완료/상계 ${replaced}건은 현재 기준으로 다시 계산했습니다.`:''}`);
    }
    return {created,replaced,canonicalized,issue:issueCount,cancel:cancelCount,offset:offsetCount,saleOffset:saleOffsetCount};
  }catch(e){
    // 저장 전에 멈췄으면 화면 메모리만 원래 상태로 되돌린다.
    if(!settled)generalActions=previousActions;
    throw e;
  }
}
