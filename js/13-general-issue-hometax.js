/* js/13-general-issue-hometax.js — 현금영수증 일괄발급 · 홈택스 결과 가져오기
   구 index.html 인라인 스크립트 L3763~L4328 (실행 순서 유지용 파일) */
// v4.73: 홈택스 발급파일과 화면 발급목록의 동일한 정렬 기준
// 판매일(오래된 순) → 장끼 No.(작은 순) → 생성시점 → 고유 ID
// 같은 장끼의 정렬키를 재사용해 엑셀 출력/화면 렌더링 대량 정렬 속도를 유지한다.
const generalIssueOrderCache=new WeakMap();
function generalIssueSortKey(a){
  if(generalIssueOrderCache.has(a))return generalIssueOrderCache.get(a);
  const entry=generalActionEntries(a)[0]||{};
  const key={date:String(entry.date||a.saleDate||'99999999'),no:Number(entry.no??a.saleNo??0)};
  generalIssueOrderCache.set(a,key);return key;
}
function compareGeneralIssueAction(a,b){
  const ak=generalIssueSortKey(a),bk=generalIssueSortKey(b);
  return ak.date.localeCompare(bk.date)||ak.no-bk.no||Number(a.createdAtMs||0)-Number(b.createdAtMs||0)||String(a.id||'').localeCompare(String(b.id||''));
}
// v4.75: 화면과 홈택스 발급 엑셀은 최근 판매일 순으로 통일한다.
// 같은 판매일 안에서는 장끼 No. 오름차순을 유지한다.
function compareGeneralIssueActionNewest(a,b){
  const ak=generalIssueSortKey(a),bk=generalIssueSortKey(b);
  return bk.date.localeCompare(ak.date)||ak.no-bk.no||Number(a.createdAtMs||0)-Number(b.createdAtMs||0)||String(a.id||'').localeCompare(String(b.id||''));
}
function pendingGeneralIssues(){return (generalActions||[]).filter(a=>a.type==='issue'&&a.status==='pending'&&(a.entryIds||[]).length===1).sort(compareGeneralIssueActionNewest)}
function hasGroupedPendingGeneralActions(){return (generalActions||[]).some(a=>(a.type==='issue'||a.type==='cancel')&&a.status==='pending'&&(a.entryIds||[]).length!==1)}
async function downloadGeneralReceiptBatch(){try{if(hasGroupedPendingGeneralActions())throw new Error('구버전의 거래처별 합산 대기건이 남아 있습니다. 먼저 ‘판매건별 발급대상 생성’을 눌러 장끼 1건씩 다시 만들어 주세요.');const acts=pendingGeneralIssues();if(!acts.length)throw new Error('발급 대기 건이 없습니다.');const rows=acts.map(a=>{const tax=calcReceiptTax(Number(a.amount||0)),info=issueInfoForAction(a);return {id:a.id,total:a.amount,supply:tax.supply,tax:tax.tax,issueNumber:info.issueNumber,purpose:'0'}});XLSX.writeFile(receiptRowsToWorkbook(rows,r=>`AUTO:${r.id}`),'일반거래처_현금영수증_발급_자동완성.xlsx',{bookType:'xlsx'});}catch(e){showError(e)}}
async function markOpeningProcessedForAction(a){
  if(!a?.opening||!a.openingId)return;
  const o=(generalOpenings||[]).find(x=>x.id===a.openingId);if(!o)return;
  // 양수 이월잔액이 기간 내 반품과 먼저 상계된 뒤 잔액만 발급된 경우,
  // 상계분까지 포함한 현재잔액이 정확히 0이 되도록 processedAmount를 계산한다.
  const delta=(generalActions||[]).filter(x=>x.openingCarryId===o.id).reduce((sum,x)=>sum+Number(x.openingDeltaApplied||0),0);
  const processed=Number(o.amount||0)+delta;
  await userCol('generalOpeningBalances').doc(a.openingId).set({processedAmount:processed,processedAtMs:Date.now(),updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
}
function generalTodayYmd(){
  try{return dateInputToYmd(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()));}
  catch(_){return dateInputToYmd(new Date().toISOString().slice(0,10));}
}
window.requestGeneralIssue=async function(id){
  try{
    const a=generalActions.find(x=>x.id===id);if(!a)throw new Error('발급대상을 찾지 못했습니다.');
    const requestDate=generalTodayYmd(),info=issueInfoForAction(a);
    await userCol('generalReceiptActions').doc(id).set({status:'issue_requested',requestDate,requestedAtMs:Date.now(),issueMethod:info.issueMethod,issueNumber:info.issueNumber,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
    await loadGeneralLedgerData();
    await safeLogActivity('현금영수증','발급요청 완료',`${a.cust||''} · ${Number(a.amount||0).toLocaleString()}원`,`요청일 ${ymdToInput(requestDate)} · 익일 홈택스 결과 확인 대기`);
  }catch(e){alert(e.message||e)}
}
window.requestGeneralCancel=async function(id){
  try{
    const a=generalActions.find(x=>x.id===id);if(!a)throw new Error('취소대상을 찾지 못했습니다.');
    const requestDate=generalTodayYmd();
    await userCol('generalReceiptActions').doc(id).set({status:'cancel_requested',requestDate,requestedAtMs:Date.now(),updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
    await loadGeneralLedgerData();
    await safeLogActivity('현금영수증','취소요청 완료',`${a.cust||''} · ${Number(a.amount||0).toLocaleString()}원`,`요청일 ${ymdToInput(requestDate)} · 익일 홈택스 결과 확인 대기`);
  }catch(e){alert(e.message||e)}
}
function generalReturnCarryRebase(existing,carryAmount,basisDate){
  const carry=Math.abs(Number(carryAmount||0));
  const current=existing?openingCurrentBalance(existing):0;
  const applied=existing?openingAppliedActions(existing).reduce((sum,a)=>sum+Number(a.openingDeltaApplied||0),0):0;
  const target=current-carry;
  const amount=target-applied;
  const oldBasis=String(existing?.basisDate||'');
  const nextBasis=oldBasis&&basisDate?(oldBasis<=basisDate?oldBasis:basisDate):(oldBasis||basisDate||generalStartDate);
  return {carry,current,target,applied,amount,basisDate:nextBasis};
}
window.carryGeneralReturn=async function(id){
  try{
    const a=(generalActions||[]).find(x=>x.id===id);
    if(!a||a.type!=='cancel'||a.status!=='pending')throw new Error('반품잔액으로 전환할 취소대상을 찾지 못했습니다.');
    const amount=Math.abs(Number(a.amount||0));if(!(amount>0))throw new Error('반품금액을 확인해 주세요.');
    const entry=generalActionEntries(a)[0]||{},basisDate=String(entry.date||a.saleDate||a.cutoffDate||generalStartDate),cust=a.cust||entry.cust||'',custCode=a.custCode||entry.custCode||'';
    const oldTargets=(a.targets||[]).map(t=>({...t}));
    const targetTotal=oldTargets.reduce((sum,t)=>sum+Math.abs(Number(t.amount||0)),0);
    const targetLines=oldTargets.length?oldTargets.map(t=>`${t.issueDate?formatDisplayDate(t.issueDate):'-'} 발행 · 승인 ${t.approvalNo||'-'} · ${Math.abs(Number(t.amount||0)).toLocaleString('ko-KR')}원`).join('\n'):'';
    const confirmText=oldTargets.length
      ?`${cust} 반품 ${amount.toLocaleString('ko-KR')}원 전액을 다음 판매에서 상계하도록 이월할까요?\n\n[취소하지 않을 기존 승인건]\n${targetLines}\n\n기존 승인건 ${targetTotal.toLocaleString('ko-KR')}원은 홈택스에서 취소하지 않습니다.\n반품 ${amount.toLocaleString('ko-KR')}원 전체가 이월잔액이 되고, 다음 판매가 생기면 자동으로 먼저 상계됩니다.`
      :`${cust} 반품 ${amount.toLocaleString('ko-KR')}원을 반품잔액으로 이월할까요?\n\n이 반품은 취소대상에서 빠지고, 다음 판매가 생기면 자동으로 먼저 상계됩니다.`;
    if(!confirm(confirmText))return;
    const key=generalCustomerKey(cust,custCode),existing=(generalOpenings||[]).find(x=>generalCustomerKey(x)===key),rebased=generalReturnCarryRebase(existing,amount,basisDate),now=Date.now();
    const openingId=existing?.id||safeId(custCode?`CODE_${custCode}`:cust),history=[...(existing?.history||[]),{basisDate:rebased.basisDate,amount:rebased.amount,changedAtMs:now,reason:oldTargets.length?'return-carry-skip-cancel':'return-carry',returnDate:basisDate,returnAmount:-amount,skippedCancelAmount:targetTotal}].slice(-30);
    const batch=db.batch();
    batch.set(userCol('generalOpeningBalances').doc(openingId),{
      cust,custCode,custCodeSource:a.custCodeSource||entry.custCodeSource||existing?.custCodeSource||'resolved',amount:rebased.amount,basisDate:rebased.basisDate,history,version:now,processedAmount:0,processedAtMs:0,returnCarryUpdatedAtMs:now,updatedAtMs:now,updatedAt:firebase.firestore.FieldValue.serverTimestamp()
    },{merge:true});
    batch.set(userCol('generalReceiptActions').doc(id),{
      type:'returnCarry',status:'carried',targets:[],shortfall:0,
      carrySkippedCancelTargets:oldTargets,carrySkippedCancelAmount:targetTotal,carryMode:oldTargets.length?'full-return-carry-no-cancel':'return-carry-no-prior-issue',
      carryOpeningId:openingId,carryDate:basisDate,carryAmount:amount,carryBalanceBefore:rebased.current,carryBalanceAfter:rebased.target,carriedAtMs:now,updatedAt:firebase.firestore.FieldValue.serverTimestamp()
    },{merge:true});
    await batch.commit();
    await loadGeneralLedgerData();
    await createGeneralSettlements({silent:true,reason:'return-carry'});
    const reason=oldTargets.length?`과거 승인 ${targetTotal.toLocaleString('ko-KR')}원 취소 안 함 · 반품 전액 다음판매 상계`:'과거 발행건 없음';
    await safeLogActivity('현금영수증','반품잔액 이월',`${cust} · -${amount.toLocaleString('ko-KR')}원`,`반품일 ${ymdToInput(basisDate)} · ${reason} · 이월잔액 ${rebased.current.toLocaleString('ko-KR')}원 → ${rebased.target.toLocaleString('ko-KR')}원`);
    alert(`${cust} 반품 ${amount.toLocaleString('ko-KR')}원을 전액 이월했습니다.\n${oldTargets.length?`기존 승인건 ${targetTotal.toLocaleString('ko-KR')}원은 취소하지 않습니다.\n`:''}현재 이월잔액: ${rebased.target.toLocaleString('ko-KR')}원\n다음 판매와 자동으로 상계됩니다.`);
  }catch(e){alert(e.message||e)}
}
window.revertGeneralRequest=async function(id){
  try{
    const a=generalActions.find(x=>x.id===id);if(!a)return;
    const next=a.type==='issue'?'pending':'pending';
    await userCol('generalReceiptActions').doc(id).set({status:next,requestDate:firebase.firestore.FieldValue.delete(),requestedAtMs:firebase.firestore.FieldValue.delete(),updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
    await loadGeneralLedgerData();
    await safeLogActivity('현금영수증','요청표시 취소',`${a.cust||''} · ${Number(a.amount||0).toLocaleString()}원`,'발급/취소 요청완료 표시를 대기 상태로 되돌림');
  }catch(e){alert(e.message||e)}
}
// 취소완료(수기취소완료·홈택스 자동대조) 기록을 프로그램 안에서만 ‘취소 확인’(pending)으로 되돌린다.
// 홈택스/국세청의 실제 취소 내역은 건드리지 않으며, 이월잔액(opening) 문서도 수정하지 않는다.
window.revertCompletedGeneralCancel=async function(id){
  try{
    const a=(generalActions||[]).find(x=>x.id===id&&x.type==='cancel'&&x.status==='cancelled');
    if(!a)return;
    const cust=a.cust||'',amount=Math.abs(Number(a.amount||0)),restoredShortfall=Math.max(0,Number(a.manualResolvedShortfall??a.shortfall??0)||0),targetCount=(a.targets||[]).length;
    const doneLabel=[String(a.cancelDate||''),a.manualCancel?'수기취소완료':'홈택스 자동대조',a.cancelApprovalNo?`취소승인 ${a.cancelApprovalNo}`:''].filter(Boolean).join(' / ');
    const memo=a.cancelDate?`${a.cancelDate}/자진발급취소`:'-';
    const confirmText=`${cust} · ${amount.toLocaleString('ko-KR')}원 취소완료 기록을 되돌릴까요?\n\n[되돌릴 기록] ${doneLabel||'-'}\n· 이 프로그램 안의 기록만 ‘취소 확인’ 상태로 되돌립니다. 적요(${memo})와 취소일·취소승인번호·수기취소완료 표시를 지웁니다.\n· 홈택스는 아무것도 바꾸지 않습니다. 홈택스에서 취소한 내역은 그대로 남습니다.\n· 취소할 과거 발행건 ${targetCount}건은 그대로 두고${restoredShortfall>0?`, 부족 금액 ${restoredShortfall.toLocaleString('ko-KR')}원을 다시 복원합니다.`:' 부족 금액은 없습니다.'}`;
    if(!confirm(confirmText))return;
    await userCol('generalReceiptActions').doc(id).set({status:'pending',shortfall:restoredShortfall,cancelDate:firebase.firestore.FieldValue.delete(),cancelApprovalNo:firebase.firestore.FieldValue.delete(),manualCancel:firebase.firestore.FieldValue.delete(),manualResolvedShortfall:firebase.firestore.FieldValue.delete(),autoCancelledFromHometax:firebase.firestore.FieldValue.delete(),cancelImportMatches:firebase.firestore.FieldValue.delete(),requestDate:firebase.firestore.FieldValue.delete(),requestedAtMs:firebase.firestore.FieldValue.delete(),updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
    await loadGeneralLedgerData();applyAllSalesMemos();finishRender();
    await safeLogActivity('현금영수증','취소완료 되돌리기',`${cust} · ${amount.toLocaleString('ko-KR')}원`,`${doneLabel||'-'} 기록을 취소 확인(대기)으로 되돌림 · 프로그램 기록만 변경(홈택스 변경 없음)${restoredShortfall>0?` · 부족금액 ${restoredShortfall.toLocaleString('ko-KR')}원 복원`:''}`);
  }catch(e){alert(e.message||e)}
}
window.completeGeneralIssue=async function(id){try{const a=generalActions.find(x=>x.id===id),date=dateInputToYmd($('gIssueDate_'+safeDomId(id))?.value),approvalNo=norm($('gApproval_'+safeDomId(id))?.value);if(!a||!date||!approvalNo)throw new Error('실제 발급일과 승인번호를 입력해 주세요.');const info=issueInfoForAction(a);await userCol('generalReceiptActions').doc(id).set({status:'issued',issueDate:date,approvalNo,issueMethod:info.issueMethod,issueNumber:info.issueNumber,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});await markOpeningProcessedForAction(a);await loadGeneralLedgerData();applyAllSalesMemos();finishRender();await safeLogActivity('현금영수증','발급완료',`${a.cust||''} · ${Number(a.amount||0).toLocaleString()}원`,`발급일 ${ymdToInput(date)} · 승인 ${approvalNo}`)}catch(e){alert(e.message||e)}}
window.completeGeneralCancel=async function(id){
  try{
    const a=generalActions.find(x=>x.id===id),date=dateInputToYmd($('gCancelDate_'+safeDomId(id))?.value),cancelApprovalNo=norm($('gCancelApproval_'+safeDomId(id))?.value);
    if(!a||!date)throw new Error('실제 취소일을 입력해 주세요.');
    const unresolved=Number(a.shortfall||0);
    await userCol('generalReceiptActions').doc(id).set({status:'cancelled',cancelDate:date,cancelApprovalNo,targets:a.targets||[],manualCancel:true,manualResolvedShortfall:unresolved,shortfall:0,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
    await markOpeningProcessedForAction(a);await loadGeneralLedgerData();applyAllSalesMemos();finishRender();
    await safeLogActivity('현금영수증','수기 취소완료',`${a.cust||''} · ${Number(a.amount||0).toLocaleString()}원`,`취소일 ${ymdToInput(date)}${cancelApprovalNo?` · 취소승인 ${cancelApprovalNo}`:''}`);
  }catch(e){alert(e.message||e)}
}
window.completeManualGeneralCancel=window.completeGeneralCancel;
function generalActionEntries(a){
  const ids=new Set(a?.entryIds||[]);
  return collectGeneralRows().filter(r=>ids.has(r.id)).sort((x,y)=>String(x.date||'').localeCompare(String(y.date||''))||Number(x.no||0)-Number(y.no||0));
}
function generalSaleOffsetStats(a,actions=generalActions){
  const es=generalActionEntries(a);
  const pos=es.find(r=>Number(r.amount||0)>0)||null;
  const neg=es.find(r=>Number(r.amount||0)<0)||null;
  const thisOffset=Math.abs(Number(a?.amount||0));
  const posOriginal=Math.abs(Number(pos?.amount||0));
  const negOriginal=Math.abs(Number(neg?.amount||0));
  const posId=a?.positiveEntryId||pos?.id||'';
  const totalSaleOffset=(actions||[]).filter(x=>{
    if(x?.type!=='saleOffset'||!posId)return false;
    if(x.positiveEntryId)return x.positiveEntryId===posId;
    return (x.entryIds||[]).includes(posId);
  }).reduce((sum,x)=>sum+Math.abs(Number(x.amount||0)),0);
  const saleRemain=Math.max(0,posOriginal-totalSaleOffset);
  return {pos,neg,thisOffset,posOriginal,negOriginal,totalSaleOffset,saleRemain};
}
function generalActionDateText(a){
  const rows=generalActionEntries(a).filter(r=>!r.opening),dates=[...new Set(rows.map(r=>String(r.date||'')).filter(Boolean))].sort();
  if(!dates.length)return (a?.cutoffDate?formatDisplayDate(a.cutoffDate):'-');
  if(dates.length===1)return formatDisplayDate(dates[0]);
  return `${formatDisplayDate(dates[0])} ~ ${formatDisplayDate(dates[dates.length-1])}`;
}
function generalActionDetailHtml(a){
  const rows=generalActionEntries(a);
  if(!rows.length)return '<span class="small">거래상세 없음</span>';
  if(rows.length===1){const r=rows[0];return `<span class="small">No.${Number(r.no||0)} · ${r.loc==='store'?'매장':r.loc==='warehouse'?'창고':''}</span>`;}
  const body=rows.map(r=>`<div class="small" style="white-space:nowrap">${formatDisplayDate(r.date)} · No.${Number(r.no||0)} · ${Number(r.amount||0).toLocaleString('ko-KR')}원</div>`).join('');
  return `<details><summary>${rows.length}건 보기</summary><div style="padding:6px 0">${body}</div></details>`;
}
function generalActionMemoText(a){
  if(a?.type==='issue'&&a.status==='issued'&&a.issueDate)return issueMemoForAction(a);
  if(a?.type==='cancel'&&a.status==='cancelled'&&a.cancelDate)return `${a.cancelDate}/자진발급취소`;
  return '-';
}
// v4.64: 과거 승인건이 연결된 반품도 사용자가 전체 금액을 취소 없이 이월해 다음 판매와 상계할 수 있다.
// v4.63: 발급완료 건은 홈택스 결과의 실제 승인금액을 최우선으로 사용한다.
// 예: 판매 50,000 - 반품상계 20,000 = 실제 발급 30,000 이면 30,000원으로 표시/다운로드.
function generalIssuedAmount(a){
  const actual=Number(a?.hometaxIssuedAmount);
  if(a?.type==='issue'&&a?.status==='issued'&&Number.isFinite(actual)&&actual>0)return Math.abs(actual);
  return Math.abs(Number(a?.amount||0));
}
// 적요 반영목록(v4.63에서 도입): 발급완료·취소완료되어 적요가 생긴 거래를 처리일(발급일/취소일)별로 묶는다.
// 화면 날짜 드롭다운의 건수와 엑셀 행이 같은 이 함수 하나를 쓰므로 둘이 어긋나지 않는다.
function generalMemoRowsByDate(){
  const allRows=collectGeneralRows(),rowById=new Map(allRows.map(r=>[r.id,r])),byDate=new Map();
  // generalActionEntries(a)와 같은 순서(판매일 → 장끼 No.)로 해당 장끼 행만 꺼낸다. 전체 행은 한 번만 모은다.
  const entriesFor=a=>(a?.entryIds||[]).map(id=>rowById.get(id)).filter(Boolean).sort((x,y)=>String(x.date||'').localeCompare(String(y.date||''))||Number(x.no||0)-Number(y.no||0));
  for(const a of (generalActions||[])){
    const memo=generalActionMemoText(a);
    if(memo==='-')continue;
    const processDate=ymd(a.type==='issue'?a.issueDate:a.cancelDate);
    if(!processDate)continue;
    if(!byDate.has(processDate))byDate.set(processDate,[]);
    const bucket=byDate.get(processDate);
    for(const r of entriesFor(a)){
      if(r.opening)continue;
      const actualProcessAmount=a.type==='issue'?generalIssuedAmount(a):Math.abs(Number(a.amount||0));
      bucket.push([r.date||'',Number(r.no||0),a.cust||'',actualProcessAmount,a.type==='issue'?(issueInfoForAction(a).issueMethod==='mobile'?'휴대폰발급':'자진발급'):'자진발급취소',processDate,memo,r.sourceJobId||'']);
    }
  }
  return byDate;
}
function generalMemoRowsForDates(dates){
  const byDate=generalMemoRowsByDate(),dateSet=new Set((dates||[]).map(ymd).filter(Boolean)),rows=[];
  for(const d of [...dateSet].sort())rows.push(...(byDate.get(d)||[]));
  rows.sort((x,y)=>String(x[5]||'').localeCompare(String(y[5]||''))||String(x[0]||'').localeCompare(String(y[0]||''))||Number(x[1]||0)-Number(y[1]||0));
  return rows;
}
function generalMemoDateLabel(d){return ymdToInput(ymd(d))||String(d||'')}
// 날짜 드롭다운: 완료된 적요 건이 있는 처리일을 최신순으로 보여주고, 홈택스 파일을 방금 불러왔으면 ‘이번 불러오기’를 맨 위에 둔다.
// 새로고침이나 판매건별 발급대상 생성 뒤에도 화면의 generalActions에서 다시 계산하므로 날짜가 사라지지 않는다.
function renderGeneralMemoDateSelect(preferred){
  const sel=$('generalMemoDateSelect');if(!sel)return;
  const prev=preferred===undefined?String(sel.value||''):String(preferred||'');
  const byDate=generalMemoRowsByDate();
  const dates=[...byDate.keys()].filter(d=>(byDate.get(d)||[]).length).sort((a,b)=>b.localeCompare(a));
  const importDates=[...new Set((hometaxLastImportStats?.dates||[]).map(ymd).filter(Boolean))].sort();
  const importCount=importDates.reduce((sum,d)=>sum+((byDate.get(d)||[]).length),0);
  const opts=[];
  if(importCount>0){
    const summaryDates=importDates.filter(d=>(byDate.get(d)||[]).length);
    // 날짜가 4개를 넘으면 드롭다운이 너무 길어지지 않게 처음~마지막으로 줄여 쓴다.
    const summary=summaryDates.length<=4?summaryDates.map(generalMemoDateLabel).join(', '):`${generalMemoDateLabel(summaryDates[0])} ~ ${generalMemoDateLabel(summaryDates[summaryDates.length-1])}`;
    opts.push(`<option value="__last_import__">이번 불러오기 (${summary}, ${importCount.toLocaleString('ko-KR')}건)</option>`);
  }
  for(const d of dates)opts.push(`<option value="${d}">${generalMemoDateLabel(d)} (${byDate.get(d).length.toLocaleString('ko-KR')}건)</option>`);
  if(!opts.length)opts.push('<option value="">적요 반영 가능한 날짜 없음</option>');
  sel.innerHTML=opts.join('');
  const values=[...sel.options].map(o=>o.value).filter(Boolean);
  sel.disabled=!values.length;
  if(prev&&values.includes(prev))sel.value=prev;
  else if(values.includes('__last_import__'))sel.value='__last_import__';
  else sel.value=values[0]||'';
}
function downloadGeneralMemoChecklist(){
  try{
    // 드롭다운에서 고른 날짜(또는 ‘이번 불러오기’=방금 불러온 홈택스 파일의 처리일)의 적요 반영목록을 내려받는다.
    const sel=$('generalMemoDateSelect')?.value||'';
    const importDates=[...new Set((hometaxLastImportStats?.dates||[]).map(ymd).filter(Boolean))].sort();
    let targetDates=[];
    if(sel==='__last_import__')targetDates=importDates;
    else if(/^\d{8}$/.test(sel))targetDates=[sel];
    else targetDates=importDates; // 드롭다운이 없거나 비어 있으면 예전처럼 이번 불러오기 날짜로 시도한다.
    if(!targetDates.length)throw new Error('다운로드할 적요 반영 날짜가 없습니다. 홈택스 발급결과 엑셀을 불러와 발급완료·취소완료된 건이 생기면, 드롭다운에서 날짜를 골라 적요 반영목록을 내려받을 수 있습니다.');
    const rows=generalMemoRowsForDates(targetDates);
    if(!rows.length)throw new Error(`${targetDates.map(generalMemoDateLabel).join(', ')} 날짜에 발급/취소 완료되어 적요를 반영할 거래가 없습니다.${sel==='__last_import__'?' 드롭다운에서 다른 날짜를 골라 보세요.':''}`);
    const wb=XLSX.utils.book_new();
    const ws=XLSX.utils.aoa_to_sheet([['판매일','No.','거래처','실제 처리금액','처리구분','처리일','반영할 적요','원본작업ID'],...rows]);
    ws['!cols']=[{wch:12},{wch:10},{wch:24},{wch:14},{wch:16},{wch:12},{wch:28},{wch:22}];
    if(rows.length)ws['!autofilter']={ref:`A1:H${rows.length+1}`};
    XLSX.utils.book_append_sheet(wb,ws,'적요반영목록');
    const dateLabel=targetDates.length<=4?targetDates.join('_'):`${targetDates[0]}-${targetDates[targetDates.length-1]}`;
    XLSX.writeFile(wb,`일반거래처_자진발급_적요반영목록_${dateLabel}.xlsx`,{bookType:'xlsx'});
  }catch(e){if(typeof showError==='function')showError(e);alert(e.message||e)}
}

function downloadGeneralIssueListExcel(){
  try{
    const acts=[...(generalActions||[])].sort((a,b)=>{
      const ar=generalActionEntries(a)[0]||{},br=generalActionEntries(b)[0]||{};
      return String(ar.date||a.saleDate||'').localeCompare(String(br.date||b.saleDate||''))||Number(ar.no||a.saleNo||0)-Number(br.no||b.saleNo||0)||Number(a.createdAtMs||0)-Number(b.createdAtMs||0);
    });
    const issueActs=acts.filter(a=>a.type==='issue').sort(compareGeneralIssueActionNewest);
    const offsetActs=acts.filter(a=>a.type==='offset'||a.type==='saleOffset'||a.type==='returnCarry');
    const cancelActs=acts.filter(a=>a.type==='cancel');
    if(!issueActs.length&&!offsetActs.length&&!cancelActs.length)throw new Error('현재 다운로드할 현금영수증 정산 목록이 없습니다.');

    const headers=['구분','상태','거래일','거래처','거래처코드','장끼 No.','원거래금액','처리금액','발급/처리방식','발급수단번호','상계·취소 상세','적요','실제 처리일','승인번호'];
    const issueRows=issueActs.map(a=>{
      const entry=generalActionEntries(a)[0]||{};
      const saleDate=entry.date||a.saleDate||'';
      const saleNo=entry.no!==undefined?entry.no:(a.saleNo||0);
      const info=issueInfoForAction(a);
      return [
        '현금영수증 발급',
        a.status==='issued'?'발급완료':a.status==='issue_requested'?'결과확인대기':'발급대기',
        saleDate?formatDisplayDate(saleDate):'',
        a.cust||entry.cust||'',
        a.custCode||entry.custCode||'',
        saleNo?Number(saleNo):'',
        Number(a.grossAmount??a.amount??0),
        generalIssuedAmount(a),
        info.issueMethod==='mobile'?'휴대폰번호':'자진발급',
        info.issueNumber||'',
        Number(a.openingDeltaApplied||0)!==0?`이월잔액 ${Number(a.openingBalanceBefore||0).toLocaleString('ko-KR')}원 → ${Number(a.openingBalanceAfter||0).toLocaleString('ko-KR')}원 · ${Math.abs(Number(a.openingDeltaApplied||0)).toLocaleString('ko-KR')}원 상계`:'',
        generalActionMemoText(a)||'',
        a.issueDate?formatDisplayDate(a.issueDate):'',
        a.approvalNo||''
      ];
    });

    const offsetRows=offsetActs.map(a=>{
      const es=generalActionEntries(a),date=(es[0]?.date||a.saleDate||''),cust=a.cust||es[0]?.cust||'',code=a.custCode||es[0]?.custCode||'';
      if(a.type==='saleOffset'){
        const st=generalSaleOffsetStats(a,offsetActs),pos=st.pos,neg=st.neg,amt=st.thisOffset;
        const nos=[pos?.no?`판매 No.${Number(pos.no)}`:'',neg?.no?`반품 No.${Number(neg.no)}`:''].filter(Boolean).join(' / ');
        const detail=`${pos?.date?formatDisplayDate(pos.date)+' ':''}판매 원금액 +${st.posOriginal.toLocaleString('ko-KR')}원 중 이번 ${amt.toLocaleString('ko-KR')}원 상계 / ${neg?.date?formatDisplayDate(neg.date)+' ':''}반품 원금액 -${st.negOriginal.toLocaleString('ko-KR')}원 중 ${amt.toLocaleString('ko-KR')}원 상계 → 판매 총상계 ${st.totalSaleOffset.toLocaleString('ko-KR')}원 · 판매 잔여 ${st.saleRemain.toLocaleString('ko-KR')}원`;
        return ['상계처리','상계완료',date?formatDisplayDate(date):'',cust,code,nos,st.posOriginal,amt,'판매·반품 상계','',detail,'','',''];
      }
      if(a.type==='returnCarry'){
        const e=es[0]||{},amt=Math.abs(Number(a.carryAmount||a.amount||0)),before=Number(a.carryBalanceBefore||0),after=Number(a.carryBalanceAfter??(before-amt)),skipped=Math.abs(Number(a.carrySkippedCancelAmount||0));
        const detail=skipped>0?`기존 승인건 ${skipped.toLocaleString('ko-KR')}원 취소 안 함 → 반품 ${amt.toLocaleString('ko-KR')}원 전액 이월 · ${before.toLocaleString('ko-KR')}원 → ${after.toLocaleString('ko-KR')}원 · 다음 판매와 자동 상계`:`과거 발행건 없음 → 반품잔액으로 이월 · ${before.toLocaleString('ko-KR')}원 → ${after.toLocaleString('ko-KR')}원 · 다음 판매와 자동 상계`;
        return ['반품잔액 이월','이월완료',(e.date||a.saleDate)?formatDisplayDate(e.date||a.saleDate):'',a.cust||e.cust||'',a.custCode||e.custCode||'',e.no?Number(e.no):'',-amt,-amt,'반품잔액 이월','',detail,'','',''];
      }
      const e=es[0]||{},delta=Number(a.openingDeltaApplied||0),before=Number(a.openingBalanceBefore||0),after=Number(a.openingBalanceAfter||0),signed=Number(a.originalAmount??a.netAmount??a.openingDeltaApplied??0);
      const detail=`${delta>=0?'판매를 이월잔액에 상계':'반품을 이월잔액에 반영'} · ${before.toLocaleString('ko-KR')}원 → ${after.toLocaleString('ko-KR')}원`;
      return ['상계처리','상계완료',(e.date||a.saleDate)?formatDisplayDate(e.date||a.saleDate):'',a.cust||e.cust||'',a.custCode||e.custCode||'',e.no?Number(e.no):'',signed,0,'이월잔액 상계','',detail,'','',''];
    });

    const cancelRows=cancelActs.map(a=>{
      const entry=generalActionEntries(a)[0]||{},saleDate=entry.date||a.saleDate||'',saleNo=entry.no!==undefined?entry.no:(a.saleNo||0),targets=a.targets||[],shortfall=Number(a.shortfall||0);
      let detail='';
      if(targets.length){
        detail=targets.map(t=>`${t.issueDate?formatDisplayDate(t.issueDate):'-'} 발행 / 승인 ${t.approvalNo||'-'} / ${Number(t.amount||0).toLocaleString('ko-KR')}원 취소`).join(' | ');
        if(shortfall>0)detail+=` | 추가 과거 발행건 ${shortfall.toLocaleString('ko-KR')}원 부족`;
      }else detail='과거 발행건 없음';
      return [
        '반품 현금영수증 취소',
        a.status==='cancelled'?'취소완료':a.status==='cancel_requested'?'취소결과대기':'취소확인',
        saleDate?formatDisplayDate(saleDate):'',
        a.cust||entry.cust||'',
        a.custCode||entry.custCode||'',
        saleNo?Number(saleNo):'',
        -Math.abs(Number(a.amount||0)),
        Math.abs(Number(a.amount||0)),
        a.manualCancel?'수기취소':'홈택스 취소',
        '',
        detail,
        generalActionMemoText(a)||'',
        a.cancelDate?formatDisplayDate(a.cancelDate):'',
        a.cancelApprovalNo||''
      ];
    });

    const wb=XLSX.utils.book_new();
    const cols=[{wch:22},{wch:12},{wch:12},{wch:24},{wch:14},{wch:24},{wch:14},{wch:14},{wch:18},{wch:18},{wch:58},{wch:28},{wch:12},{wch:22}];
    const addSheet=(name,rows)=>{
      const ws=XLSX.utils.aoa_to_sheet([headers,...rows]);
      ws['!cols']=cols;
      if(rows.length)ws['!autofilter']={ref:`A1:N${rows.length+1}`};
      XLSX.utils.book_append_sheet(wb,ws,name);
    };
    addSheet('전체 정산목록',[...issueRows,...offsetRows,...cancelRows]);
    addSheet('현금영수증 발급',issueRows);
    addSheet('상계처리 목록',offsetRows);
    addSheet('반품 취소 확인',cancelRows);
    const today=new Date(),pad=n=>String(n).padStart(2,'0');
    const ymdName=`${today.getFullYear()}${pad(today.getMonth()+1)}${pad(today.getDate())}`;
    XLSX.writeFile(wb,`일반거래처_현금영수증_전체정산목록_${ymdName}.xlsx`,{bookType:'xlsx'});
  }catch(e){showError(e)}
}
window.downloadGeneralIssueListExcel=downloadGeneralIssueListExcel;

function toggleGeneralUnprocessedDetails(){
  const el=$('generalUnprocessedDetails');
  if(!el)return;
  el.hidden=!el.hidden;
}
function renderGeneralLedger(){
  const box=$('generalLedgerTable'),sum=$('generalLedgerSummary'),opening=$('openingList'),profiles=$('receiptProfileList');if(!box||!sum)return;
  renderGeneralMemoDateSelect();
  // 발급요청 완료 등으로 원장이 다시 그려져도 사용자가 열어 둔 날짜 그룹을 그대로 유지한다.
  const _existingIssueDays=[...box.querySelectorAll('details.generalIssueDay[data-issue-day]')];
  if(_existingIssueDays.length){
    generalIssueOpenDaysState=new Set(_existingIssueDays.filter(el=>el.open).map(el=>String(el.dataset.issueDay||'')));
  }
  const _existingIssueMonths=[...box.querySelectorAll('details.generalIssueMonth[data-issue-month]')];
  if(_existingIssueMonths.length){
    generalIssueOpenMonthsState=new Set(_existingIssueMonths.filter(el=>el.open).map(el=>String(el.dataset.issueMonth||'')));
  }
  const consumed=consumedGeneralIds(),rows=collectGeneralRows();
  const un=rows.filter(r=>!r.opening&&!consumed.has(r.id)&&Number(r.amount||0)!==0)
    .sort((a,b)=>String(a.date||'').localeCompare(String(b.date||''))||String(a.cust||'').localeCompare(String(b.cust||''))||Number(a.no||0)-Number(b.no||0));
  const by=new Set(un.map(r=>generalCustomerKey(r)));
  const codeDiagMap=new Map();for(const r of generalTransactions||[]){const n=generalPairCust(r.cust||'');if(!n)continue;if(!codeDiagMap.has(n))codeDiagMap.set(n,new Set());if(r.custCode)codeDiagMap.get(n).add(norm(r.custCode));}
  const codeConflicts=[...codeDiagMap.entries()].filter(([,codes])=>codes.size>1);
  const pendingIssue=(generalActions||[]).filter(a=>a.type==='issue'&&a.status==='pending').length,requestedIssue=(generalActions||[]).filter(a=>a.type==='issue'&&a.status==='issue_requested').length,pendingCancel=(generalActions||[]).filter(a=>a.type==='cancel'&&a.status==='pending').length,requestedCancel=(generalActions||[]).filter(a=>a.type==='cancel'&&a.status==='cancel_requested').length,groupedPending=(generalActions||[]).filter(a=>(a.type==='issue'||a.type==='cancel')&&a.status==='pending'&&(a.entryIds||[]).length!==1).length;
  const unDetail=un.length?`<div id="generalUnprocessedDetails" class="unprocessedDetailBox" hidden><div class="detailHead"><b>미처리 판매·반품 상세</b><span class="small">0원 거래 제외 · ${un.length.toLocaleString()}건 / ${by.size.toLocaleString()}곳</span></div><table><thead><tr><th>날짜</th><th>거래처</th><th>No.</th><th style="text-align:right">금액</th></tr></thead><tbody>${un.map(r=>`<tr><td>${esc(r.date?formatDisplayDate(r.date):'-')}</td><td>${esc(r.cust||'')}${r.custCode?`<br><span class="small">코드 ${esc(r.custCode)}</span>`:''}</td><td>${r.opening?'이월':(r.no?`No.${Number(r.no)}`:'-')}</td><td class="amount">${Number(r.amount||0).toLocaleString('ko-KR')}원</td></tr>`).join('')}</tbody></table></div>`:`<div id="generalUnprocessedDetails" class="unprocessedDetailBox" hidden><span class="small">현재 미처리 판매·반품이 없습니다. (0원 거래는 미처리 건수에서 제외)</span></div>`;
  sum.innerHTML=`<div class="ledgerSummary"><div class="clickableSummary" role="button" tabindex="0" title="미처리 상세 보기" onclick="toggleGeneralUnprocessedDetails()" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();toggleGeneralUnprocessedDetails()}"><small>미처리 판매·반품</small><b>${un.length.toLocaleString()}건</b></div><div class="clickableSummary" role="button" tabindex="0" title="미처리 상세 보기" onclick="toggleGeneralUnprocessedDetails()" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();toggleGeneralUnprocessedDetails()}"><small>미처리 거래처</small><b>${by.size.toLocaleString()}곳</b></div><div><small>발급 대기</small><b>${pendingIssue}건</b></div><div><small>결과 확인 대기</small><b>${(requestedIssue+requestedCancel).toLocaleString()}건</b></div><div><small>취소 대기</small><b>${pendingCancel}건</b></div></div>${unDetail}${groupedPending?`<div class="warnBox" style="margin-top:8px">기존 거래처별 합산 대기 ${groupedPending}건이 남아 있습니다. <b>판매건별 발급대상 생성</b>을 누르면 완료되지 않은 합산 대기를 지우고 장끼 1건씩 다시 만듭니다.</div>`:''}${codeConflicts.length?`<div class="warnBox" style="margin-top:8px"><b>거래처코드 충돌 ${codeConflicts.length}곳</b> · 같은 표시명의 거래에 서로 다른 코드가 남아 있습니다. 최신 거래처 기준정보로 자동보정 후 다시 계산됩니다.<br><span class="small">${codeConflicts.slice(0,5).map(([n,c])=>`${esc(n)}: ${[...c].map(esc).join(', ')}`).join('<br>')}</span></div>`:''}`;
  if(opening){
    opening.innerHTML=(generalOpenings||[]).length?`<table><thead><tr><th>거래처</th><th>기준일</th><th>등록잔액</th><th>현재잔액</th><th>상계내역</th><th>변경이력</th><th></th></tr></thead><tbody>${[...(generalOpenings||[])].sort((a,b)=>String(a.cust||'').localeCompare(String(b.cust||''))).map(o=>{const hist=(o.history||[]).slice().sort((a,b)=>Number(b.changedAtMs||0)-Number(a.changedAtMs||0)),detail=hist.length?`<details><summary>${hist.length}건</summary>${hist.map(x=>`<div class="small">${esc(ymdToInput(x.basisDate||''))} 기준 · ${Number(x.amount||0).toLocaleString()}원</div>`).join('')}</details>`:'-',current=openingCurrentBalance(o);return `<tr><td>${esc(o.cust||'')}${o.custCode?`<br><span class="small">코드 ${esc(o.custCode)}</span>`:''}</td><td>${esc(ymdToInput(o.basisDate||generalStartDate))}</td><td><b>${Number(o.amount||0).toLocaleString()}원</b>${Number(o.processedAmount||0)!==0?`<br><span class="small">완료처리 ${Number(o.processedAmount||0).toLocaleString()}원</span>`:''}</td><td><b>${Number(current).toLocaleString()}원</b>${current<0?'<br><span class="small">다음 판매와 자동 상계</span>':current===0?'<br><span class="small">상계 완료</span>':''}</td><td>${openingCarryDetailHtml(o)}</td><td>${detail}</td><td><button class="btn light" onclick="editGeneralOpening('${o.id}')">수정</button> <button class="btn light" onclick="deleteGeneralOpening('${o.id}')">삭제</button></td></tr>`}).join('')}</tbody></table>`:'<span class="small">등록된 이월잔액 없음</span>';
  }
  if(profiles){
    profiles.innerHTML=(generalCustomerSettings||[]).length?`<table><thead><tr><th>거래처</th><th>발급방식</th><th>발급수단번호</th><th></th></tr></thead><tbody>${[...(generalCustomerSettings||[])].sort((a,b)=>String(a.cust||'').localeCompare(String(b.cust||''))).map(x=>`<tr><td>${esc(x.cust||'')}${x.custCode?`<br><span class="small">코드 ${esc(x.custCode)}</span>`:''}</td><td>${x.issueMethod==='mobile'?'휴대폰번호':'자진발급'}</td><td>${x.issueMethod==='mobile'?esc(x.phone||''):'010-000-1234'}</td><td><button class="btn light" onclick="editGeneralReceiptProfile('${x.id}')">수정</button> <button class="btn light" onclick="deleteGeneralReceiptProfile('${x.id}')">삭제</button></td></tr>`).join('')}</tbody></table>`:'<span class="small">별도 저장된 거래처 없음 · 기본은 자진발급(010-000-1234)</span>';
  }
  const acts=[...(generalActions||[])].sort(compareGeneralIssueAction);
  const issueActs=acts.filter(a=>a.type==='issue');
  const offsetActs=acts.filter(a=>a.type==='offset'||a.type==='saleOffset'||a.type==='returnCarry');
  const cancelActs=acts.filter(a=>a.type==='cancel');
  const legacyActs=acts.filter(a=>a.type==='legacyIssue');

  function generalIssueRowHtml(a){
    const entry=generalActionEntries(a)[0]||{},saleDate=entry.date||a.saleDate||'',saleNo=entry.no!==undefined?entry.no:(a.saleNo||0),grouped=(a.entryIds||[]).length!==1,info=issueInfoForAction(a),methodText=info.issueMethod==='mobile'?`휴대폰 ${esc(info.issueNumber)}`:'자진발급',memo=generalActionMemoText(a);
    const carryNote=Number(a.openingDeltaApplied||0)!==0?`<div class="small" style="margin-top:4px">이월잔액 ${Number(a.openingBalanceBefore||0).toLocaleString()}원 → ${Number(a.openingBalanceAfter||0).toLocaleString()}원 · ${Math.abs(Number(a.openingDeltaApplied||0)).toLocaleString()}원 상계${Number(a.grossAmount||0)>Number(a.amount||0)?` · 판매 ${Number(a.grossAmount||0).toLocaleString()}원 중 ${Number(a.amount||0).toLocaleString()}원만 발급`:''}</div>`:'';
    const st=a.status==='issued'?'<span class="statusPill ok">발급완료</span>':a.status==='issue_requested'?'<span class="statusPill warn">결과 확인 대기</span>':grouped?'<span class="statusPill bad">재생성필요</span>':'<span class="statusPill warn">발급 대기</span>';
    const action=a.status==='issued'
      ?(a.manual?`<span class="generalIssueNote">수기등록</span><div class="ledgerAction"><button class="btn light" title="수기등록 기록 삭제" onclick="deleteManualGeneralIssue('${a.id}')">등록삭제</button></div>`:'')
      :a.status==='issue_requested'
        ?`<span class="generalIssueNote" title="${esc(a.requestDate?formatDisplayDate(a.requestDate):'-')} 발급요청 완료 · 익일 결과 확인 대기">${esc(a.requestDate?formatDisplayDate(a.requestDate):'-')} 요청</span><div class="ledgerAction"><button class="btn light" title="발급요청 완료 표시 취소" onclick="revertGeneralRequest('${a.id}')">요청취소</button></div>`
        :grouped
          ?'<span class="generalIssueNote" title="판매건별 발급대상 생성을 다시 눌러주세요.">발급대상 재생성 필요</span>'
          :`<div class="ledgerAction"><button class="btn light" title="오늘 발급요청 완료" onclick="requestGeneralIssue('${a.id}')">발급요청 완료</button><button class="btn light" onclick="undoGeneralAction('${a.id}')">대상취소</button></div>`;
    return `<tr><td><div class="generalIssueStatusLine">${st}${action}</div></td><td>${esc(saleDate?formatDisplayDate(saleDate):'-')}</td><td>${esc(a.cust||'')}${a.custCode?`<br><span class="small">코드 ${esc(a.custCode)}</span>`:''}</td><td>${saleNo?`No.${Number(saleNo)}`:'-'}</td><td class="amount"><b>${generalIssuedAmount(a).toLocaleString()}원</b>${carryNote}</td><td>${methodText}</td><td><b>${esc(memo)}</b></td></tr>`;
  }
  function generalIssueSaleDate(a){const entry=generalActionEntries(a)[0]||{};return String(entry.date||a.saleDate||'날짜미확인')}
  window.setAllGeneralIssueDays=function(open){
    const root=document.getElementById('generalLedgerTable');if(!root)return;
    const months=[...root.querySelectorAll('details.generalIssueMonth[data-issue-month]')];
    const days=[...root.querySelectorAll('details.generalIssueDay[data-issue-day]')];
    generalIssueOpenMonthsState=new Set();
    generalIssueOpenDaysState=new Set();
    months.forEach(el=>{el.open=!!open;if(open)generalIssueOpenMonthsState.add(String(el.dataset.issueMonth||''))});
    days.forEach(el=>{el.open=!!open;if(open)generalIssueOpenDaysState.add(String(el.dataset.issueDay||''))});
  };
  // 대기/결과확인 대기는 오래된 건도 빠짐없이 보이게 하고, 완료건은 최근 500건만 표시한다.
  const issueLimited=issueActs.filter(a=>a.status==='pending'||a.status==='issue_requested');
  const seenIssueIds=new Set(issueLimited.map(a=>a.id));
  for(const a of issueActs.slice(-500)){if(!seenIssueIds.has(a.id)){issueLimited.push(a);seenIssueIds.add(a.id)}}
  issueLimited.sort(compareGeneralIssueActionNewest);
  const issueGroups=new Map();
  for(const a of issueLimited){const d=generalIssueSaleDate(a);if(!issueGroups.has(d))issueGroups.set(d,[]);issueGroups.get(d).push(a)}
  // 날짜미확인 건은 마지막에 배치한다.
  const issueDays=[...issueGroups.keys()].sort((a,b)=>{
    if(a==='날짜미확인')return 1;if(b==='날짜미확인')return -1;
    return String(b).localeCompare(String(a));
  });
  const issueMonths=new Map();
  for(const d of issueDays){
    const month=/^\d{8}$/.test(d)?d.slice(0,6):'날짜미확인';
    if(!issueMonths.has(month))issueMonths.set(month,{days:[],total:0,pending:0});
    const m=issueMonths.get(month),xs=issueGroups.get(d)||[];
    m.days.push(d);m.total+=xs.length;m.pending+=xs.filter(x=>x.status==='pending').length;
  }
  const issueMonthKeys=[...issueMonths.keys()]; // issueDays가 최신순이므로 월도 최신순
  // 기본 접힘: 처음 열 때는 모든 월·날짜가 접혀 있고, 펼침 상태는 같은 화면 안에서만 기억한다.
  const renderIssueDay=d=>{
    const xs=issueGroups.get(d)||[];
    xs.sort((a,b)=>{const ae=generalActionEntries(a)[0]||{},be=generalActionEntries(b)[0]||{};return Number(ae.no??a.saleNo??0)-Number(be.no??b.saleNo??0)||Number(a.createdAtMs||0)-Number(b.createdAtMs||0)});
    const label=/^\d{8}$/.test(d)?activityDateLabel(d):d;
    const keepOpen=generalIssueOpenDaysState instanceof Set?generalIssueOpenDaysState.has(d):false;
    return `<details class="generalIssueDay" data-issue-day="${esc(d)}" ${keepOpen?'open':''}><summary><span>${esc(label)}</span><span class="generalIssueDayCount">${xs.length.toLocaleString()}건</span></summary><table><thead><tr><th>상태</th><th>판매일</th><th>거래처</th><th>장끼 No.</th><th>발급금액</th><th>발급방식</th><th>적요</th></tr></thead><tbody>${xs.map(generalIssueRowHtml).join('')}</tbody></table></details>`;
  };
  const issueGroupsHtml=issueMonthKeys.length?issueMonthKeys.map(month=>{
    const info=issueMonths.get(month);
    const label=/^\d{6}$/.test(month)?`${month.slice(0,4)}년 ${Number(month.slice(4,6))}월`:month;
    const keepOpen=generalIssueOpenMonthsState instanceof Set?generalIssueOpenMonthsState.has(month):false;
    return `<details class="generalIssueMonth" data-issue-month="${esc(month)}" ${keepOpen?'open':''}><summary><span>${esc(label)}</span><span class="generalIssueMonthCount">${info.total.toLocaleString()}건${info.pending?` · 발급 대기 ${info.pending.toLocaleString()}건`:''}</span></summary><div class="generalIssueMonthDays">${info.days.map(renderIssueDay).join('')}</div></details>`;
  }).join(''):'<div class="generalIssueEmpty">현재 발급대상 없음</div>';

  const offsetRows=offsetActs.length?offsetActs.slice(0,500).map(a=>{
    const es=generalActionEntries(a),date=(es[0]?.date||a.saleDate||''),cust=a.cust||es[0]?.cust||'';
    if(a.type==='saleOffset'){
      const st=generalSaleOffsetStats(a,offsetActs),pos=st.pos,neg=st.neg,amt=st.thisOffset;
      const pair=`<div class="offsetPair">${pos?.date?formatDisplayDate(pos.date)+' · ':''}판매 ${pos?.no?`No.${Number(pos.no)}`:'-'} · 원금액 <b>+${st.posOriginal.toLocaleString()}원</b> · 이번 상계 ${amt.toLocaleString()}원<br>${neg?.date?formatDisplayDate(neg.date)+' · ':''}반품 ${neg?.no?`No.${Number(neg.no)}`:'-'} · 원금액 <b>-${st.negOriginal.toLocaleString()}원</b> · 이번 상계 ${amt.toLocaleString()}원</div>`;
      const result=st.posOriginal?`원판매 ${st.posOriginal.toLocaleString()}원 중 총 ${st.totalSaleOffset.toLocaleString()}원 상계 · 잔여 ${st.saleRemain.toLocaleString()}원`: `이번 ${amt.toLocaleString()}원 상계`;
      return `<tr><td><span class="statusPill ok">판매·반품 상계</span></td><td>${esc(date?formatDisplayDate(date):'-')}</td><td>${esc(cust)}${a.custCode?`<br><span class="small">코드 ${esc(a.custCode)}</span>`:''}</td><td>${pair}</td><td class="amount">0원</td><td><b>${result}</b><br><span class="small">현금영수증 발급·취소 없음${st.saleRemain>0?' · 잔여 판매금액은 발급대상 계산에 반영':''}</span></td></tr>`;
    }
    if(a.type==='returnCarry'){
      const e=es[0]||{},amt=Math.abs(Number(a.carryAmount||a.amount||0)),before=Number(a.carryBalanceBefore||0),after=Number(a.carryBalanceAfter??(before-amt)),skipped=Math.abs(Number(a.carrySkippedCancelAmount||0));
      const carryText=skipped>0?`기존 승인건 ${skipped.toLocaleString()}원 취소 안 함 → 반품 전액 다음 판매와 자동 상계`:'과거 발행건 없음 → 다음 판매와 자동 상계';
      return `<tr><td><span class="statusPill ok">반품잔액 이월</span></td><td>${esc((e.date||a.saleDate)?formatDisplayDate(e.date||a.saleDate):'-')}</td><td>${esc(a.cust||e.cust||'')}${a.custCode?`<br><span class="small">코드 ${esc(a.custCode)}</span>`:''}</td><td>${e.no?`No.${Number(e.no)}`:'-'}</td><td class="amount">-${amt.toLocaleString()}원</td><td><b>${carryText}</b><br><span class="small">이월잔액 ${before.toLocaleString()} → ${after.toLocaleString()}원</span></td></tr>`;
    }
    const e=es[0]||{},delta=Number(a.openingDeltaApplied||0),before=Number(a.openingBalanceBefore||0),after=Number(a.openingBalanceAfter||0),signed=Number(a.originalAmount??a.netAmount??a.openingDeltaApplied??0);
    return `<tr><td><span class="statusPill ok">이월상계</span></td><td>${esc((e.date||a.saleDate)?formatDisplayDate(e.date||a.saleDate):'-')}</td><td>${esc(a.cust||'')}${a.custCode?`<br><span class="small">코드 ${esc(a.custCode)}</span>`:''}</td><td>${e.no?`No.${Number(e.no)}`:'-'}</td><td class="amount">${signed.toLocaleString()}원</td><td>${delta>=0?'판매를 이월잔액에 상계':'반품을 이월잔액에 반영'} · <b>${before.toLocaleString()} → ${after.toLocaleString()}원</b></td></tr>`;
  }).join(''):'<tr><td colspan="6" class="small">현재 상계처리 내역 없음</td></tr>';

  const cancelRows=cancelActs.length?cancelActs.slice(0,500).map(a=>{
    const entry=generalActionEntries(a)[0]||{},saleDate=entry.date||a.saleDate||'',saleNo=entry.no!==undefined?entry.no:(a.saleNo||0),targets=a.targets||[],shortfall=Number(a.shortfall||0),memo=generalActionMemoText(a);
    const targetHtml=targets.length?targets.map(t=>`<div>${esc(t.issueDate?formatDisplayDate(t.issueDate):'-')} 발행 · 승인 ${esc(t.approvalNo||'-')} · <b>${Number(t.amount||0).toLocaleString()}원 취소</b></div>`).join(''):'';
    const missing=!targets.length?`<span class="cancelMissing">과거 발행건 없음</span><div class="small cancelHint">실제로 과거 발행이 있었으면 홈택스에서 찾아 취소하고, 첫 거래가 반품이면 ‘반품잔액 이월’로 다음 판매와 상계하세요.</div>`:shortfall>0?`${targetHtml}<div class="cancelMissing" style="margin-top:4px">추가 과거 발행건 ${shortfall.toLocaleString()}원 부족</div>`:targetHtml;
    const st=a.status==='cancelled'?'<span class="statusPill ok">취소완료</span>':a.status==='cancel_requested'?'<span class="statusPill warn">취소결과 대기</span>':'<span class="statusPill bad">취소 확인</span>';
    const carryLabel=targets.length?'전체 반품잔액 이월':'반품잔액 이월';
    const carryBtn=a.status==='pending'?`<button class="btn light" onclick="carryGeneralReturn('${a.id}')">${carryLabel}</button>`:'';
    // 처리 칸에는 ‘취소할 과거 발행건’ 안내를 다시 넣지 않는다(6번째 칸에 이미 표시). 버튼과 짧은 안내만 둔다.
    const action=a.status==='cancelled'?`${esc(a.cancelDate||'')} ${a.manualCancel?'/ 수기취소완료':'/ 홈택스 자동대조'}${a.cancelApprovalNo?' / 취소승인 '+esc(a.cancelApprovalNo):''}<br><b>${esc(memo)}</b><div class="ledgerAction"><button class="btn light" title="프로그램 안의 기록만 취소 확인 상태로 되돌리기 (홈택스는 바뀌지 않음)" onclick="revertCompletedGeneralCancel('${a.id}')">취소완료 되돌리기</button></div>`
      :a.status==='cancel_requested'?`<div class="small cancelHint"><b>${esc(a.requestDate?formatDisplayDate(a.requestDate):'-')} 홈택스 취소요청 완료</b><br>익일 결과 엑셀 자동대조 대기</div><div class="ledgerAction"><input id="gCancelDate_${safeDomId(a.id)}" type="date" title="실제 취소일"><input id="gCancelApproval_${safeDomId(a.id)}" placeholder="취소 승인번호(선택)"><button class="btn light" onclick="completeManualGeneralCancel('${a.id}')">수기 결과확정</button><button class="btn light" onclick="revertGeneralRequest('${a.id}')">요청표시 취소</button></div>`
      :`<div class="ledgerAction">${carryBtn}<button class="btn light" onclick="requestGeneralCancel('${a.id}')">오늘 취소요청 완료</button><button class="btn light" onclick="undoGeneralAction('${a.id}')">대상취소</button></div><div class="small cancelHint">홈택스 취소는 ‘오늘 취소요청 완료’, 반품금액 전액 상계는 ‘${carryLabel}’.</div>`;
    return `<tr><td>${st}</td><td>${esc(saleDate?formatDisplayDate(saleDate):'-')}</td><td>${esc(a.cust||'')}${a.custCode?`<br><span class="small">코드 ${esc(a.custCode)}</span>`:''}</td><td>${saleNo?`No.${Number(saleNo)}`:'-'}</td><td class="amount"><b>-${Number(a.amount||0).toLocaleString()}원</b></td><td>${a.status==='cancelled'?(targets.length?targetHtml:'수기 확인 완료'):missing}</td><td>${action}</td></tr>`;
  }).join(''):'<tr><td colspan="7" class="small">현재 취소 확인이 필요한 반품 없음</td></tr>';

  const legacyRows=legacyActs.length?`<details style="margin-top:8px"><summary class="small">등록된 과거 승인건 ${legacyActs.length}건 보기</summary><div style="padding-top:6px">${legacyActs.map(a=>`<div class="small">${esc(a.cust||'')} · ${esc(a.issueDate?formatDisplayDate(a.issueDate):'-')} · 승인 ${esc(a.approvalNo||'')} · 남은 취소가능 ${remainingForApproval(a).toLocaleString()}원</div>`).join('')}</div></details>`:'';

  box.innerHTML=`<div class="generalActionPanels">
    <div class="generalActionPanel"><div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap"><h4 style="margin:0">현금영수증 발급 목록</h4><div class="generalIssueGroupActions"><button type="button" class="btn light" onclick="setAllGeneralIssueDays(true)">전체 펼치기</button><button type="button" class="btn light" onclick="setAllGeneralIssueDays(false)">전체 접기</button><button type="button" class="btn light" onclick="downloadGeneralIssueListExcel()">전체 정산목록 엑셀</button></div></div><div class="panelHint">발급 목록을 월별·판매일별로 접고 펼칠 수 있습니다. 최근 월과 최근 판매일이 위에 오며, 같은 날짜는 장끼 No. 작은 순서입니다. 발급 엑셀도 같은 순서로 저장됩니다. 처음에는 모두 접혀 있고, 월·날짜 제목을 누르면 펼쳐집니다. 홈택스 발급 후에는 ‘오늘 발급요청 완료’를 눌러 결과확인 대기로 바꾸고, 익일 발급결과 엑셀로 최종 발급완료·적요를 확정합니다. <b>‘매출 추가입력 · 발급완료 등록’으로 직접 넣은 수기등록 건은 발급완료 행의 ‘수기등록 삭제’로 프로그램 기록만 삭제할 수 있습니다.</b> 판매·반품 상계건과 취소건은 여기 섞이지 않습니다.</div>${issueGroupsHtml}</div>
    <div class="generalActionPanel offsetPanel moduleBox" data-inner-box-id="generalLedger:generalOffsetPanel"><h4>상계처리 목록</h4><div class="panelHint">이번 발행대상 기간 안에서 날짜가 달라도 같은 거래처의 판매·반품을 서로 상계한 내역과 이월잔액 상계를 보여줍니다. 이 목록은 현금영수증 발급·취소 대상이 아닙니다.</div><table><thead><tr><th>구분</th><th>날짜</th><th>거래처</th><th>연결 장끼</th><th>순금액</th><th>상계결과</th></tr></thead><tbody>${offsetRows}</tbody></table></div>
    <div class="generalActionPanel cancelPanel moduleBox" data-inner-box-id="generalLedger:generalCancelPanel"><h4>반품 현금영수증 취소 확인</h4><div class="panelHint">이월잔액으로 상계되지 않은 마이너스 판매만 표시합니다. 프로그램이 기억한 과거 발행건이 있으면 취소할 발행일·승인번호·금액을 안내합니다. <b>과거 발행건이 없어도, 과거 발행건이 일부/전부 연결되어 있어도 ‘전체 반품잔액 이월’을 선택하면 기존 승인건은 취소하지 않고 반품금액 전액을 다음 판매와 자동 상계할 수 있습니다.</b> 홈택스에서 실제 취소할 경우에는 기존처럼 ‘오늘 취소요청 완료’를 사용하세요.</div><table><thead><tr><th>상태</th><th>반품일</th><th>거래처</th><th>장끼 No.</th><th>반품금액</th><th>취소할 과거 발행건</th><th>처리</th></tr></thead><tbody>${cancelRows}</tbody></table>${legacyRows}</div>
  </div>`;
  if(typeof setupInnerBoxCollapse==='function')setupInnerBoxCollapse();
  // 월/날짜 각각의 펼침 상태를 유지한다. Firebase 발급작업 저장 로직과 무관하다.
  box.querySelectorAll('details.generalIssueMonth[data-issue-month]').forEach(el=>{
    el.addEventListener('toggle',()=>{
      if(!(generalIssueOpenMonthsState instanceof Set))generalIssueOpenMonthsState=new Set();
      const m=String(el.dataset.issueMonth||'');
      if(el.open)generalIssueOpenMonthsState.add(m);else generalIssueOpenMonthsState.delete(m);
    });
  });
  box.querySelectorAll('details.generalIssueDay[data-issue-day]').forEach(el=>{
    el.addEventListener('toggle',()=>{
      if(!(generalIssueOpenDaysState instanceof Set))generalIssueOpenDaysState=new Set();
      const d=String(el.dataset.issueDay||'');
      if(el.open)generalIssueOpenDaysState.add(d);else generalIssueOpenDaysState.delete(d);
    });
  });
}
window.editGeneralOpening=function(id){const o=(generalOpenings||[]).find(x=>x.id===id);if(!o)return;$('openingCustomer').value=o.cust||'';$('openingBasisDate').value=ymdToInput(o.basisDate||generalStartDate);$('openingAmount').value=Number(o.amount||0);$('openingCustomer').focus()}

function cancelImportedAmount(a){return (a?.cancelImportMatches||[]).reduce((sum,x)=>sum+Math.abs(Number(x.amount||0)),0)}
function findPendingCancelForHometax(orig,amount,memoActionId){
  if(memoActionId){const a=(generalActions||[]).find(x=>x.id===memoActionId&&x.type==='cancel'&&['pending','cancel_requested'].includes(x.status));if(a)return a;}
  if(!orig)return null;
  const candidates=(generalActions||[]).filter(a=>a.type==='cancel'&&['pending','cancel_requested'].includes(a.status)&&(a.targets||[]).some(t=>norm(t.approvalNo)===orig));
  for(const a of candidates){
    const targetTotal=(a.targets||[]).filter(t=>norm(t.approvalNo)===orig).reduce((s,t)=>s+Number(t.amount||0),0);
    const already=(a.cancelImportMatches||[]).filter(x=>norm(x.originalApprovalNo)===orig).reduce((s,x)=>s+Math.abs(Number(x.amount||0)),0);
    if(targetTotal-already>=amount)return a;
  }
  return candidates[0]||null;
}
function requestedIssueCandidatesForHometax(amount,date){
  const all=(generalActions||[]).filter(a=>a.type==='issue'&&a.status==='issue_requested'&&Math.abs(Number(a.amount||0)-Number(amount||0))<0.5);
  const d=String(date||'');
  if(!d)return all;
  const exact=all.filter(a=>String(a.requestDate||'')===d);
  if(exact.length)return exact;
  const compatible=all.filter(a=>!a.requestDate||String(a.requestDate)===d);
  return compatible.length?compatible:all;
}
function findRequestedIssueForHometax(amount,date,memoActionId){
  if(memoActionId){const a=(generalActions||[]).find(x=>x.id===memoActionId&&x.type==='issue'&&['pending','issue_requested'].includes(x.status));if(a)return a;}
  const candidates=requestedIssueCandidatesForHometax(amount,date);
  return candidates.length===1?candidates[0]:null;
}
function hometaxCandidateLabel(a){
  const saleDate=a?.saleDate?formatDisplayDate(a.saleDate):'-',no=Number(a?.saleNo||0),cust=a?.cust||'-';
  return `${cust} · 판매 ${saleDate}${no?` · No.${no}`:''} · ${Number(a?.amount||0).toLocaleString('ko-KR')}원`;
}
function renderHometaxManualMatchPanel(){
  const host=$('hometaxManualMatchPanel');if(!host)return;
  const rows=hometaxPendingIssueMatches||[];
  if(!rows.length){host.innerHTML='';return;}
  const dup=rows.filter(x=>x.kind==='duplicate'),outside=rows.filter(x=>x.kind==='unmatched');
  const dupHtml=dup.map(x=>{
    const live=(x.candidateIds||[]).map(id=>(generalActions||[]).find(a=>a.id===id)).filter(a=>a&&a.status==='issue_requested');
    const opts=live.map(a=>`<option value="${esc(a.id)}">${esc(hometaxCandidateLabel(a))}</option>`).join('');
    return `<tr><td>${esc(x.date?formatDisplayDate(x.date):'-')}</td><td><b>${Number(x.amount||0).toLocaleString('ko-KR')}원</b></td><td>${esc(x.approvalNo||'-')}</td><td><select id="hmMatch_${safeDomId(x.id)}" style="min-width:360px"><option value="">거래처 선택</option>${opts}</select></td><td><button class="btn light" type="button" onclick="confirmHometaxIssueMatch('${esc(x.id)}')" ${live.length?'':'disabled'}>매칭확정</button></td></tr>`;
  }).join('');
  const outsideHtml=outside.map(x=>`<tr><td>${esc(x.date?formatDisplayDate(x.date):'-')}</td><td><b>${Number(x.amount||0).toLocaleString('ko-KR')}원</b></td><td>${esc(x.approvalNo||'-')}</td><td colspan="2"><span class="small">현재 결과확인 대기 목록에서 같은 금액의 후보를 찾지 못했습니다. 이번 정산목록 외 결과일 수 있습니다.</span></td></tr>`).join('');
  host.innerHTML=`<div class="moduleBox" style="margin-top:10px;border-color:#f3c766;background:#fffdf5"><div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap"><h4 style="margin:0">홈택스 결과 수동매칭 ${dup.length?`· 중복금액 ${dup.length}건`:''}${outside.length?` · 후보없음 ${outside.length}건`:''}</h4><span class="small">같은 날 같은 금액이 여러 거래처에 있으면 승인번호만으로 거래처를 알 수 없어 임의 매칭하지 않습니다.</span></div>${dup.length?`<div class="small" style="margin:7px 0">홈택스 승인번호별로 실제 거래처를 선택한 뒤 <b>매칭확정</b>을 눌러주세요. 이미 확정한 거래처는 다른 행의 후보에서 자동으로 빠집니다.</div><div class="tableWrap"><table><thead><tr><th>발급일</th><th>금액</th><th>홈택스 승인번호</th><th>정산목록 후보</th><th>처리</th></tr></thead><tbody>${dupHtml}</tbody></table></div>`:''}${outside.length?`<details style="margin-top:8px"><summary style="cursor:pointer;font-weight:700">정산목록 후보가 없는 결과 ${outside.length}건</summary><div class="tableWrap" style="margin-top:6px"><table><thead><tr><th>발급일</th><th>금액</th><th>홈택스 승인번호</th><th colspan="2">상태</th></tr></thead><tbody>${outsideHtml}</tbody></table></div></details>`:''}</div>`;
}
function updateHometaxImportStatus(){
  if(!hometaxLastImportStats)return;
  const pending=(hometaxPendingIssueMatches||[]).filter(x=>x.kind==='duplicate').length,outside=(hometaxPendingIssueMatches||[]).filter(x=>x.kind==='unmatched').length;
  const ds=(hometaxLastImportStats.dates||[]).map(formatDisplayDate).join(', ');
  $('hometaxImportStatus').textContent=`자동대조 ${hometaxLastImportStats.matched}건${hometaxLastImportStats.alreadyProcessed?` · 기존확정 ${hometaxLastImportStats.alreadyProcessed}건`:''} · 취소완료 ${hometaxLastImportStats.autoCancelled}건${pending?` · 중복확인 ${pending}건`:''}${outside?` · 후보없음 ${outside}건`:''}${ds?` · 이번 날짜 ${ds}`:''}`;
}
window.confirmHometaxIssueMatch=async function(pendingId){
  try{
    const row=(hometaxPendingIssueMatches||[]).find(x=>x.id===pendingId);if(!row)throw new Error('매칭할 홈택스 결과를 찾지 못했습니다.');
    const sel=$('hmMatch_'+safeDomId(pendingId)),actionId=sel?.value||'';if(!actionId)throw new Error('거래처 후보를 선택해 주세요.');
    const action=(generalActions||[]).find(a=>a.id===actionId&&a.type==='issue'&&a.status==='issue_requested');if(!action)throw new Error('선택한 발급대기 건이 이미 처리되었거나 더 이상 존재하지 않습니다.');
    if(Math.abs(Number(action.amount||0)-Number(row.amount||0))>=0.5)throw new Error('선택한 거래처와 홈택스 결과의 금액이 일치하지 않습니다.');
    const info=issueInfoForAction(action),issueDate=row.date||dateInputToYmd(new Date().toISOString().slice(0,10));
    await userCol('generalReceiptActions').doc(action.id).set({status:'issued',issueDate,approvalNo:row.approvalNo,issueMethod:info.issueMethod,issueNumber:info.issueNumber,hometaxIssuedAmount:Math.abs(Number(row.amount||0)),hometaxManualMatched:true,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
    await markOpeningProcessedForAction(action);action.status='issued';action.issueDate=issueDate;action.approvalNo=row.approvalNo;action.hometaxIssuedAmount=Math.abs(Number(row.amount||0));
    hometaxPendingIssueMatches=(hometaxPendingIssueMatches||[]).filter(x=>x.id!==pendingId);
    if(hometaxLastImportStats)hometaxLastImportStats.matched=Number(hometaxLastImportStats.matched||0)+1;
    await loadGeneralLedgerData();applyAllSalesMemos();finishRender();renderHometaxManualMatchPanel();updateHometaxImportStatus();
    await safeLogActivity('현금영수증','홈택스 중복금액 수동매칭',`${action.cust||''} · ${Number(row.amount||0).toLocaleString('ko-KR')}원`,`승인 ${row.approvalNo||''} · 발급일 ${issueDate?ymdToInput(issueDate):''}`);
  }catch(e){alert(e.message||e)}
};
async function importHometaxResult(file){
  try{
    const parsed=await genericExcelObjects(file),headers=parsed.headers,rows=parsed.rows,
      approvalKey=findHeaderAlias(headers,['승인번호','승인 번호','승인No','승인 No','승인NO','승인 NO','승인번호(승인)','승인번호(취소)']),
      dateKey=findHeaderAlias(headers,['매출일시','거래일시','승인일시','발행일시','발급일시','매출일자','거래일자','발급일자','발행일자','매출일','거래일','발급일','발행일']),
      amountKey=findHeaderAlias(headers,['총금액','총 금액','총거래금액','총 거래금액','결제금액','승인금액','합계금액','거래금액','금액']),
      memoKey=findHeaderAlias(headers,['비고','메모','적요','비고사항']),
      typeKey=findHeaderAlias(headers,['거래구분','발행구분','승인구분','처리구분','구분']),
      origKey=findHeaderAlias(headers,['당초승인번호','원승인번호','원 승인번호','원거래승인번호','원 거래 승인번호','당초 승인번호']);
    if(!approvalKey||!amountKey){
      const missing=[!approvalKey?'승인번호':'',!amountKey?'거래금액':''].filter(Boolean).join('/');
      throw new Error(`발급결과 파일에서 ${missing} 열을 찾지 못했습니다. 인식한 열: ${headers.join(', ')}`);
    }
    let matched=0,unmatched=0,autoCancelled=0,alreadyProcessed=0;hometaxPendingIssueMatches=[];const importDates=new Set();
    for(let ri=0;ri<rows.length;ri++){
      const r=rows[ri],approvalNo=norm(r[approvalKey]),date=excelValueToYmd(r[dateKey])||dateFromFilename(file.name),amount=Math.abs(num(r[amountKey])),memo=norm(r[memoKey]),type=norm(r[typeKey]),orig=norm(r[origKey]);if(date)importDates.add(ymd(date));if(!amount){continue;}
      const existingIssuedAction=approvalNo?(generalActions||[]).find(a=>a.type==='issue'&&a.status==='issued'&&norm(a.approvalNo)===approvalNo):null;
      const existingCancelledAction=approvalNo?(generalActions||[]).find(a=>a.type==='cancel'&&a.status==='cancelled'&&String(a.cancelApprovalNo||'').split(',').map(norm).includes(approvalNo)):null;
      const approvalAlreadyUsed=!!(existingIssuedAction||existingCancelledAction);
      if(approvalAlreadyUsed){
        // v4.63: 과거에 이미 확정된 승인번호라도 같은 홈택스 결과를 다시 불러오면
        // 실제 승인금액을 보강한다. 기존 50,000원 판매가 반품상계 후 30,000원 발급된 경우도 여기서 교정된다.
        if(existingIssuedAction&&amount>0){
          const backfill={hometaxIssuedAmount:amount,updatedAt:firebase.firestore.FieldValue.serverTimestamp()};
          if(date&&!existingIssuedAction.issueDate)backfill.issueDate=date;
          await userCol('generalReceiptActions').doc(existingIssuedAction.id).set(backfill,{merge:true});
          existingIssuedAction.hometaxIssuedAmount=amount;if(date&&!existingIssuedAction.issueDate)existingIssuedAction.issueDate=date;
        }
        alreadyProcessed++;continue;
      }
      const mm=memo.match(/AUTO:([^\s]+)/),memoId=mm?mm[1]:'';
      let action=memoId?generalActions.find(a=>a.id===memoId):null;
      if(/취소/.test(type))action=findPendingCancelForHometax(orig,amount,memoId)||action;
      else if(!action){
        const candidates=requestedIssueCandidatesForHometax(amount,date);
        if(candidates.length===1)action=candidates[0];
        else if(candidates.length>1){
          hometaxPendingIssueMatches.push({id:`HM_${simpleHash([file.name,ri,approvalNo,date,amount].join('|'))}`,kind:'duplicate',approvalNo,date,amount,candidateIds:candidates.map(a=>a.id)});unmatched++;continue;
        }else{
          hometaxPendingIssueMatches.push({id:`HM_${simpleHash([file.name,ri,approvalNo,date,amount].join('|'))}`,kind:'unmatched',approvalNo,date,amount,candidateIds:[]});unmatched++;continue;
        }
      }
      if(!action){unmatched++;continue;}
      if(action.type==='issue'){
        const info=issueInfoForAction(action);await userCol('generalReceiptActions').doc(action.id).set({status:'issued',issueDate:date||dateInputToYmd(new Date().toISOString().slice(0,10)),approvalNo,issueMethod:info.issueMethod,issueNumber:info.issueNumber,hometaxIssuedAmount:amount,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});await markOpeningProcessedForAction(action);action.status='issued';action.issueDate=date;action.approvalNo=approvalNo;action.hometaxIssuedAmount=amount;matched++;continue;
      }
      if(action.type==='cancel'){
        const matches=[...(action.cancelImportMatches||[]),{originalApprovalNo:orig||'',cancelApprovalNo:approvalNo||'',amount,date:date||dateInputToYmd(new Date().toISOString().slice(0,10))}];
        const matchedTotal=matches.reduce((sum,x)=>sum+Math.abs(Number(x.amount||0)),0),canAutoComplete=matchedTotal>=Number(action.amount||0)&&Number(action.shortfall||0)<=0;
        const patch={cancelImportMatches:matches,updatedAt:firebase.firestore.FieldValue.serverTimestamp()};
        if(canAutoComplete){patch.status='cancelled';patch.cancelDate=date||matches[matches.length-1]?.date||'';patch.cancelApprovalNo=matches.map(x=>x.cancelApprovalNo).filter(Boolean).join(', ');patch.shortfall=0;patch.autoCancelledFromHometax=true;autoCancelled++;}
        await userCol('generalReceiptActions').doc(action.id).set(patch,{merge:true});
        action.cancelImportMatches=matches;if(canAutoComplete){action.status='cancelled';action.cancelDate=patch.cancelDate;action.cancelApprovalNo=patch.cancelApprovalNo;await markOpeningProcessedForAction(action);}matched++;continue;
      }
      unmatched++;
    }
    hometaxLastImportStats={matched,autoCancelled,alreadyProcessed,sourceFile:file.name||'',dates:[...importDates].filter(Boolean).sort()};
    await loadGeneralLedgerData();applyAllSalesMemos();finishRender();renderHometaxManualMatchPanel();updateHometaxImportStatus();
    // 새로 불러온 홈택스 파일의 처리일이 생기면 드롭다운을 ‘이번 불러오기’로 바로 맞춰 준다.
    renderGeneralMemoDateSelect('__last_import__');
    const dupCount=hometaxPendingIssueMatches.filter(x=>x.kind==='duplicate').length,outsideCount=hometaxPendingIssueMatches.filter(x=>x.kind==='unmatched').length;
    await safeLogActivity('현금영수증','홈택스 발급결과 불러오기',`자동대조 ${matched}건${alreadyProcessed?` · 기존확정 ${alreadyProcessed}건`:''} · 취소완료 ${autoCancelled}건${dupCount?` · 중복확인 ${dupCount}건`:''}${outsideCount?` · 후보없음 ${outsideCount}건`:''}`,file.name||'');
  }catch(e){$('hometaxImportStatus').textContent='오류: '+(e.message||e);hometaxPendingIssueMatches=[];renderHometaxManualMatchPanel();}
}


