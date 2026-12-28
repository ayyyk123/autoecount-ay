/* js/07-cloud-master-data.js — Firebase 기준정보 로드·업로드(거래처/품목)
   구 index.html 인라인 스크립트 L1699~L1935 (실행 순서 유지용 파일) */
async function loadCustomerMasterFromFirebase(){
  const metaSnap=await userCol('settings').doc('customerMaster').get();
  if(!metaSnap.exists)return {meta:null,entries:[]};
  const meta=metaSnap.data()||{};
  const version=String(meta.version||'');
  if(!version)return {meta,entries:[]};
  const snap=await userCol('customerMasterChunks').where('version','==',version).get();
  const docs=snap.docs.map(d=>({id:d.id,...d.data()}))
    .filter(d=>String(d.version||'')===version)
    .sort((a,b)=>Number(a.index||0)-Number(b.index||0));
  const entries=[];
  for(const d of docs){if(Array.isArray(d.rows))entries.push(...d.rows)}
  return {meta,entries};
}

async function saveCustomerMasterToFirebase(entries,fileName){
  const version=String(Date.now()),chunks=[],CHUNK=220;
  for(let i=0;i<entries.length;i+=CHUNK)chunks.push({index:i/CHUNK,rows:entries.slice(i,i+CHUNK)});

  for(let p=0;p<chunks.length;p+=350){
    const batch=db.batch();
    for(const ch of chunks.slice(p,p+350)){
      const id=`${version}_${String(ch.index).padStart(4,'0')}`;
      batch.set(userCol('customerMasterChunks').doc(id),{version,index:ch.index,rows:ch.rows});
    }
    await batch.commit();
  }

  const meta={version,fileName:fileName||'',count:entries.length,updatedAtMs:Date.now(),updatedAt:firebase.firestore.FieldValue.serverTimestamp()};
  await userCol('settings').doc('customerMaster').set(meta,{merge:true});
  cloud.customerMasterMeta={...meta,updatedAt:null};

  try{
    const old=await userCol('customerMasterChunks').get();
    const remove=old.docs.filter(d=>String((d.data()||{}).version||'')!==version);
    for(let p=0;p<remove.length;p+=350){
      const batch=db.batch();
      for(const d of remove.slice(p,p+350))batch.delete(d.ref);
      await batch.commit();
    }
  }catch(e){console.warn('이전 거래처 기준정보 청크 정리 실패',e)}
}

function rebuildCustomerMapsFromEntries(entries){
  const jangki=new Map(),ecount=new Map(),usable=[];
  for(const c of entries||[]){
    if(c.use && norm(c.use)!=='YES')continue;
    usable.push(c);
    if(c.jangkiName)mapAdd(jangki,c.jangkiName,c.code);
    mapAdd(ecount,c.name,c.code);
  }
  cloud.runtimeCustomers=usable;
  cloud.customerMaps={jangki,ecount};
  renderCustomerChoices();
  return {jangki,ecount};
}

/* v4.93: 거래처리스트 변경내용은 규칙관리 검토함에 보관한다. 승인 전 운영 규칙 변경 금지. */
function customerReviewKey(row){return norm(row?.jangkiName)||norm(row?.name)}
function customerPendingCount(){return cloud.customerPending?.diffs?.length||0}
/* v4.96: 검토를 마친 장끼명은 업로드 파일의 해당 항목이 바뀌지 않는 한 다시 경고하지 않는다.
   완료 사실은 검토 대기 목록과 별도로 Firebase에 저장한다. */
function customerReviewInputSnapshot(key,entries){
  key=norm(key);
  const serialize=c=>[norm(c.code),norm(c.name),norm(c.jangkiName),norm(c.applied),norm(c.group),norm(c.use),norm(c.status)].join('\u001e');
  let matches=(entries||[]).filter(c=>customerReviewKey(c)===key);
  if(!matches.length){
    const alias=cloud.customerAliases?.get(key);
    matches=customerEffectiveCandidates(key,alias,entries||[]).rows;
  }
  return JSON.stringify(matches.map(serialize).sort());
}
function isCustomerReviewCompleted(d,entries){
  const done=cloud.customerReviewResolutions?.get(norm(d.key));
  return !!(done&&done.snapshot===customerReviewInputSnapshot(d.key,entries)&&['apply','keep'].includes(done.decision));
}
function pendingCustomerReviewDiffs(entries,reviewKeys=null){
  const permitted=Array.isArray(reviewKeys)?new Set(reviewKeys.map(norm)):null;
  return customerMasterRuleDiffs(entries).filter(d=>(!permitted||permitted.has(d.key))&&!isCustomerReviewCompleted(d,entries));
}
async function saveCustomerReviewResolutions(p,decisions){
  // Firestore 문서 ID는 장끼명 단위. '같은 새 자료'만 확정 상태를 유지한다.
  const rows=[...decisions].filter(([key,decision])=>['apply','keep'].includes(decision)).map(([key,decision])=>({
    key:norm(key),decision,snapshot:customerReviewInputSnapshot(key,p.entries),sourceFile:p.meta.fileName||'',
    reviewedAt:firebase.firestore.FieldValue.serverTimestamp()
  }));
  for(let i=0;i<rows.length;i+=300){
    const batch=db.batch();
    for(const row of rows.slice(i,i+300))batch.set(userCol('customerMasterReviewed').doc(safeId(row.key)),row,{merge:false});
    await batch.commit();
    if(!cloud.customerReviewResolutions)cloud.customerReviewResolutions=new Map();
    for(const row of rows.slice(i,i+300))cloud.customerReviewResolutions.set(row.key,{...row,reviewedAt:null});
  }
}

function customerPendingCounts(){
  const pending=cloud.customerPending;
  const counts={total:0,waiting:0,apply:0,keep:0};
  if(!pending)return counts;
  for(const d of pending.diffs||[]){
    counts.total++;
    const choice=pending.decisions?.get(d.key);
    if(choice==='apply')counts.apply++;
    else if(choice==='keep')counts.keep++;
    else counts.waiting++;
  }
  return counts;
}
async function loadCustomerPendingReview(){
  // 모든 기기에서 같은 검토완료 기록을 사용한다. 대기함이 없어도 먼저 불러온다.
  const [resolved,ms]=await Promise.all([
    userCol('customerMasterReviewed').get(),
    userCol('settings').doc('customerMasterPending').get()
  ]);
  cloud.customerReviewResolutions=new Map(resolved.docs.map(d=>d.data()).filter(d=>norm(d.key)).map(d=>[norm(d.key),d]));
  if(!ms.exists||!ms.data()?.version){cloud.customerPending=null;return}
  const meta=ms.data(),version=String(meta.version||'');
  const [chunks,ds]=await Promise.all([
    userCol('customerMasterPendingChunks').where('version','==',version).get(),
    userCol('customerMasterReviewDecisions').where('version','==',version).get()
  ]);
  const entries=[];
  for(const d of chunks.docs.map(d=>d.data()).filter(d=>String(d.version||'')===version).sort((a,b)=>a.index-b.index)){
    if(Array.isArray(d.rows))entries.push(...d.rows);
  }
  if(entries.length!==Number(meta.count||0)){
    throw new Error('거래처 검토 대기 파일이 일부 누락되었습니다. 기존 규칙은 유지하고 파일을 다시 업로드해 주세요.');
  }
  const decisions=new Map(ds.docs.map(d=>d.data()).filter(d=>String(d.version||'')===version).map(d=>[norm(d.key),d.decision]));
  // v4.95 이전 검토함 복구: 완료 버튼을 눌렀으나 승인 기록이 지워진 항목은
  // 활성 기준정보가 실제로 새 파일과 같고, 검토 시작 후 저장된 경우에만 완료로 복구한다.
  if(!Array.isArray(meta.reviewKeys) && Number(cloud.customerMasterMeta?.updatedAtMs||0)>Number(meta.createdAtMs||0) &&
     String(meta.sourceVersion||'')===String(cloud.customerMasterMeta?.version||'')){
    const recovered=customerMasterRuleDiffs(entries).filter(d=>!decisions.has(d.key)&&
      customerReviewInputSnapshot(d.key,cloud.customers)===customerReviewInputSnapshot(d.key,entries));
    if(recovered.length){
      await saveCustomerReviewResolutions({meta,entries},new Map(recovered.map(d=>[d.key,'apply'])));
    }
    meta.reviewKeys=pendingCustomerReviewDiffs(entries).map(d=>d.key);
    await userCol('settings').doc('customerMasterPending').set({reviewKeys:meta.reviewKeys},{merge:true});
  }
  cloud.customerPending={meta,entries,decisions,diffs:pendingCustomerReviewDiffs(entries,meta.reviewKeys)};
  // 이전 버전에서 완료한 항목만 남은 검토함은 화면에서 자동으로 닫는다.
  if(!cloud.customerPending.diffs.length)await clearCustomerMasterReview();
}
async function stageCustomerMasterReview(entries,fileName){
  const version=String(Date.now()),chunkSize=200;
  for(let i=0;i<entries.length;i+=chunkSize*300){
    const batch=db.batch();
    for(let j=i;j<Math.min(entries.length,i+chunkSize*300);j+=chunkSize){
      batch.set(userCol('customerMasterPendingChunks').doc(`${version}_${String(j/chunkSize).padStart(5,'0')}`),{
        version,index:j/chunkSize,rows:entries.slice(j,j+chunkSize)
      });
    }
    await batch.commit();
  }
  const diffs=pendingCustomerReviewDiffs(entries);
  const meta={version,fileName,count:entries.length,sourceVersion:String(cloud.customerMasterMeta?.version||''),createdAtMs:Date.now(),reviewKeys:diffs.map(d=>d.key)};
  await userCol('settings').doc('customerMasterPending').set(meta,{merge:false});
  cloud.customerPending={meta,entries,decisions:new Map(),diffs};
  // 실패하더라도 활성 버전은 최신 메타에 남아 있다. 과거 청크만 정리.
  try{
    const old=await userCol('customerMasterPendingChunks').get();
    const drop=old.docs.filter(d=>String(d.data()?.version||'')!==version);
    for(let i=0;i<drop.length;i+=350){const batch=db.batch();for(const d of drop.slice(i,i+350))batch.delete(d.ref);await batch.commit()}
  }catch(e){console.warn('이전 거래처 검토 청크 정리 실패',e)}
}
async function clearCustomerMasterReview(){
  // 메타를 먼저 없애면 다른 PC는 예전 검토 파일을 보지 않는다.
  const version=String(cloud.customerPending?.meta?.version||'');
  await userCol('settings').doc('customerMasterPending').delete();
  cloud.customerPending=null;
  renderPendingCustomerMasterReview();
  if(!version)return;
  try{
    for(const name of ['customerMasterPendingChunks','customerMasterReviewDecisions']){
      const snapshot=await userCol(name).get();
      const drop=snapshot.docs.filter(d=>String(d.data()?.version||'')===version);
      for(let i=0;i<drop.length;i+=350){const batch=db.batch();for(const d of drop.slice(i,i+350))batch.delete(d.ref);await batch.commit()}
    }
  }catch(e){console.warn('사용이 끝난 거래처 검토 데이터 청소 실패(운영 규칙에는 영향 없음)',e)}
}
function openCustomerPendingReview(){
  applyWorkTab('rules',true);
  const box=$('rulesCustomerUpdateReviewBox');
  if(box){box.open=true;box.scrollIntoView?.({behavior:'smooth',block:'start'})}
  renderPendingCustomerMasterReview();
}

async function loadCloudData(){
  cloud.ready=false;
  updateAuthUI();
  setFirebaseSyncStatus('Firebase 데이터 불러오는 중…','loading');
  $('statusBox').innerHTML='<p>Firebase 기준정보를 불러오는 중입니다...</p>';
  const [is,as,cas,vs,cm,cad]=await Promise.all([
    userCol('items').get(),
    userCol('itemAliases').get(),
    userCol('customerAliases').get(),
    userCol('vatRules').get(),
    loadCustomerMasterFromFirebase(),
    userCol('customerAuditDecisions').get().catch(e=>{console.warn('유사명 확정 기록 조회 실패',e);return {docs:[]}})
  ]);
  cloud.customers=cm.entries||[];
  cloud.customerMasterMeta=cm.meta||null;
  cloud.items=is.docs.map(d=>d.data());
  cloud.aliases=new Map(as.docs.map(d=>[norm(d.data().alias),d.data()]));
  renderItemRuleManager();
  cloud.customerAliases=new Map(cas.docs.map(d=>[norm(d.data().alias),d.data()]));
  cloud.customerAuditDecisions=new Map(cad.docs.map(d=>[d.id,d.data()]));
  cloud.vatRules=new Map(vs.docs.map(d=>[norm(d.data().customer),d.data().mode]));
  rebuildCloudMaps();
  try{await loadCustomerPendingReview()}catch(e){console.error("거래처 변경 검토 대기자료 불러오기 실패",e);cloud.customerPending=null;showCustomerNotice("거래처 검토자료 불러오기 실패",[e.message||String(e)])}
  // v5.0 (B): 그룹명 없는 규칙도 더 이상 서버에서 지우지 않는다(보존).
  try{await pruneUngroupedCustomerAliases()}catch(e){console.error('거래처규칙 확인 실패',e);showCustomerNotice('거래처규칙 확인', ['저장된 거래처규칙을 확인하지 못했습니다. 규칙은 삭제되지 않았습니다.'])}
  renderRulesDashboard();
  updateMasterStats();
  updateAuthUI();
  await loadRemoteMenuPrefs();
  await migrateLocalJobsToFirebase();
  await refreshJobCache();
  await loadGeneralLedgerData();
  await loadActivityLogs();
  await loadTaxPurchaseMasters();
  await loadArData();
  await loadCashCloseHistory();
  await loadMonthlySalesCompareHistory();
  await loadShinsangDepositAliases();
  await loadShinsangCompareHistory();
  await loadShinsangCompareWork($('shinsangCompareMonth')?.value||'',{quiet:true});
  await seedConditionalBizRegExclusionsV307();
  await loadBizRegDynamicExclusions();
  await migrateLegacyTaxNotesV326();
  await seed2026TaxHistory();
  const _taxMigrated=await migrateCurrentSeptemberTaxWorkToAugustV305();
  const _taxMonth=$('taxCheckMonth')?.value;
  if(_taxMonth)await loadTaxMonth(_taxMonth);
  if(_taxMigrated&&$('taxScanStatus'))$('taxScanStatus').textContent='기존 2026년 9월 월초작업을 8월 자료로 이동했습니다.';
  cloud.ready=true;
  updateAuthUI();
  $('statusBox').innerHTML=`<p class="ok">✓ Firebase 기준정보 동기화 완료: 거래처 ${cloud.customers.length.toLocaleString()}개 · 품목 ${cloud.items.length.toLocaleString()}개 · 수동매칭 ${cloud.aliases.size.toLocaleString()}개</p>`;
  const now=new Date();
  setFirebaseSyncStatus(`✓ Firebase 데이터 불러오기 완료 ${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}:${String(now.getSeconds()).padStart(2,'0')}`,'ok');
  await loadLatestDataSaveStatus();
}
function rebuildCloudMaps(){
  const itemMap=new Map(),itemByCode=new Map(),itemNameToCodes=new Map();
  for(const i of cloud.items){
    mapAdd(itemMap,i.name,i.code);
    itemByCode.set(norm(i.code),i);
    mapAdd(itemNameToCodes,i.name,i.code);
  }
  cloud.itemMap=itemMap;
  cloud.itemByCode=itemByCode;
  cloud.itemNameToCodes=itemNameToCodes;
  rebuildCustomerMapsFromEntries(cloud.customers||[]);
  renderItemChoices();
}
function renderItemChoices(){const dl=$('itemChoices'); if(!dl)return; dl.innerHTML=cloud.items.slice(0,10000).map(i=>`<option value="${escAttr(i.code)}">${esc(i.name||'')}</option>`).join('')}
function renderCustomerChoices(){
  const dl=$('customerChoices'); if(!dl)return;
  dl.innerHTML=(cloud.runtimeCustomers||[]).slice(0,15000).map(c=>`<option value="${escAttr(c.code)}">${esc(c.name)}${c.jangkiName?' · 장끼:'+esc(c.jangkiName):''}</option>`).join('');
}

function formatMasterUpdateTime(ms){
  const d=new Date(Number(ms||0));
  if(!Number(ms)||Number.isNaN(d.getTime()))return '';
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
}
function updateMasterStats(){
  if($('customerStat')){
    if(cloud.customers.length){
      const meta=cloud.customerMasterMeta||{};
      $('customerStat').textContent=`저장 ${cloud.customers.length.toLocaleString()}개${meta.fileName?' · '+meta.fileName:''}${meta.updatedAtMs?' · '+formatMasterUpdateTime(meta.updatedAtMs):''}`;
    }else{
      $('customerStat').textContent=selectedFiles.customer.length
        ? `선택됨: ${selectedFiles.customer[0].name} · 거래처 업데이트를 눌러 저장하세요.`
        : '저장된 거래처 기준정보 없음';
    }
  }
  $('itemStat').textContent=`저장 ${cloud.items.length.toLocaleString()}개 · 수동매칭 ${cloud.aliases.size.toLocaleString()}개`;
}

function parseCustomerEntries(wb){
  let rows=null;
  for(const sh of wb.SheetNames){
    const a=aoaFromSheet(wb,sh),hi=findHeader(a,['거래처코드','거래처명']);
    if(hi>=0){rows={a,hi};break}
  }
  if(!rows)throw new Error('거래처리스트에서 거래처코드/거래처명 헤더를 찾지 못했습니다.');
  const h=rows.a[rows.hi].map(norm);
  const pick=(names)=>{for(const n of names){const i=h.indexOf(n);if(i>=0)return i}return -1};
  const codeI=pick(['거래처코드']),
        nameI=pick(['거래처명']),
        jangkiI=pick(['장끼거래처명']),
        useI=pick(['사용구분']),
        appliedI=pick(['적용일','적용 일','적용기간','적용 기간']),
        groupI=pick(['거래처계층그룹명','거래처계층그룹','계층그룹','계층그룹명','거래처그룹']),
        statusI=pick(['휴폐업상태','휴/폐업상태','휴업/폐업','휴/폐업','휴폐업','휴/폐업구분','사업자상태','사업자상태명','상태']),
        branchI=pick(['지점','매장/창고','구분']),
        nampyeonghwaI=pick(['남평화','남평화여부','남평화 여부','남평화구분','남평화 구분']),
        bizNoI=pick(['사업자등록번호','사업자번호']),
        memoI=pick(['적요','비고','메모','확인메모']),
        changedNameI=pick(['변경후 거래처명','변경 후 거래처명']);
  const out=[];
  for(const r of rows.a.slice(rows.hi+1)){
    const code=norm(r[codeI]),name=norm(r[nameI]);
    if(!code||!name)continue;
    const changedName=changedNameI>=0?norm(r[changedNameI]):'',
          jangkiName=jangkiI>=0?norm(r[jangkiI]):'',
          memo=memoI>=0?norm(r[memoI]):'';
    let status=statusI>=0?norm(r[statusI]):'';
    const statusText=[name,changedName,jangkiName,memo,status].filter(Boolean).join(' ');
    if(/폐업/.test(statusText))status=status||'폐업';
    else if(/휴업/.test(statusText))status=status||'휴업';
    out.push({
      code,name,jangkiName,
      applied:appliedI>=0?norm(r[appliedI]):'',
      use:useI>=0?norm(r[useI]):'',
      group:groupI>=0?norm(r[groupI]):'',
      status,
      branch:branchI>=0?norm(r[branchI]):'',
      nampyeonghwa:nampyeonghwaI>=0?norm(r[nampyeonghwaI]):'',
      bizNo:bizNoI>=0?norm(r[bizNoI]):'',
      memo
    });
  }
  return out;
}

/* v4.91: 거래처리스트를 서버에 저장하기 전에 현재 규칙과 새 파일을 비교하고
   사용자가 확인한 경우에만 변경을 적용한다. 원본 매출자료 및 확정 판정은 건드리지 않는다. */
let customerImportActive=false;
let customerUpdatePreviewOpen=false;
/* v5.01: 매출변환에서 '앞으로 이 거래처로 매칭'으로 코드를 직접 입력해 저장한 규칙
   (당시 거래처리스트에 없어 allowMissingCode로 저장됨)이 다음 거래처리스트 업데이트 때
   새 리스트에 같은 코드로 나타나면, 이미 코드를 맞춰 둔 거래처이므로 검토 없이 통과시킨다.
   - 저장 규칙이 사용자가 직접 지정한 규칙(explicitUserMatch)이고 수동 코드가 있을 것
   - 이전 거래처리스트에는 이 이름의 거래처가 없었을 것(신규 등장)
   - 새 거래처리스트에서 이 이름에 연결되는 거래처코드가 저장된 코드 하나뿐일 것
   코드가 다르거나 같은 이름에 다른 코드가 함께 생기면 false → 기존처럼 검토 목록에 남는다. */
function customerManualMatchAlreadyInList(stored,before,after){
  if(!stored||stored.disabled||stored.explicitUserMatch!==true)return false;
  if((before?.list||[]).length)return false;
  const code=norm(stored.manualCode);
  if(!code)return false;
  const codes=[...new Set((after?.list||[]).map(r=>norm(r.code)).filter(Boolean))];
  return codes.length===1&&codes[0]===code;
}
function customerMasterRuleDiffs(nextEntries){
  const oldRows=(cloud.runtimeCustomers||[]).filter(c=>!c.use||norm(c.use)==='YES');
  const newRows=(nextEntries||[]).filter(c=>!c.use||norm(c.use)==='YES');
  // 규칙관리에서 확인하는 이름(장끼명 우선)과 기존에 저장된 수동규칙만 비교한다.
  const keys=new Set();
  for(const c of [...oldRows,...newRows])if(norm(c.group)){
    const key=norm(c.jangkiName)||norm(c.name);if(key)keys.add(key);
  }
  for(const key of cloud.customerAliases?.keys?.()||[])keys.add(norm(key));
  const normalized=(key,rows)=>{
    const saved=cloud.customerAliases?.get(key);
    const matched=customerEffectiveCandidates(key,saved,rows).rows;
    // 후보가 코드만으로 검색되더라도 거래처계층그룹 정보는 표시해야 한다.
    const list=matched.map(c=>({code:norm(c.code),name:norm(c.name),jangki:norm(c.jangkiName),applied:norm(c.applied),group:norm(c.group),use:norm(c.use),status:norm(c.status)}))
      .sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b),'ko'));
    const pick=customerChooseByAppliedDate(matched,customerAsOf());
    return {list,pick};
  };
  const diffs=[];
  for(const key of keys){
    const before=normalized(key,oldRows),after=normalized(key,newRows);
    // 변경 이력·그룹 정보뿐 아니라 실제 저장된 사용자 연결과 새 목록도 비교한다.
    const stored=cloud.customerAliases?.get(key);
    const storedCode=norm(stored?.manualCode),storedRows=after.list.filter(r=>r.code===storedCode);
    const storedReasons=[];
    if(stored&&!stored.disabled&&!stored.allowMissingCode&&storedCode){
      if(!storedRows.length)storedReasons.push('저장 규칙의 거래처코드 불일치');
      else{
        if(norm(stored.targetName)&&!storedRows.some(r=>r.name===norm(stored.targetName)))storedReasons.push('저장 규칙의 거래처명 불일치');
        if(norm(stored.targetJangkiName)&&!storedRows.some(r=>r.jangki===norm(stored.targetJangkiName)))storedReasons.push('저장 규칙의 장끼명 불일치');
      }
    }
    // v5.01: '앞으로 이 거래처로 매칭'으로 저장해 둔 수동 코드가 새 거래처리스트에
    // 그대로 같은 코드로 들어오면 '새 규칙' 검토로 다시 묻지 않고 자동 통과시킨다.
    if(customerManualMatchAlreadyInList(stored,before,after))continue;
    if(JSON.stringify(before.list)===JSON.stringify(after.list)&&!storedReasons.length)continue;
    if(!before.list.length&&!after.list.length&&!storedReasons.length)continue;
    const category=!before.list.length?'새 규칙':!after.list.length?'목록에서 제외':'정보 변경';
    const oldCodes=[...new Set(before.list.map(v=>v.code))].join(' / '),newCodes=[...new Set(after.list.map(v=>v.code))].join(' / ');
    const reasons=[...storedReasons];
    if(oldCodes!==newCodes)reasons.push('거래처코드');
    for(const [field,label] of [['name','거래처명'],['jangki','이카운트 장끼명'],['applied','적용일'],['group','계층그룹명'],['use','사용구분'],['status','휴폐업상태']]){
      const oldVals=[...new Set(before.list.map(v=>v[field]))].sort().join(' / '),newVals=[...new Set(after.list.map(v=>v[field]))].sort().join(' / ');
      if(oldVals!==newVals)reasons.push(label);
    }
    if(!reasons.length)reasons.push('이력/연결 구성');
    const format=items=>items.length?items.map(v=>`${v.code||'-'} · ${v.name||'-'}${v.applied?' · 적용일 '+v.applied:''}${v.group?' · '+v.group:' · 그룹 없음'}${v.jangki?' · 장끼 '+v.jangki:''}`).join('\n'):'등록 없음';
    const storedText=storedReasons.length?`저장 규칙: ${storedCode} · ${norm(stored.targetName)||'-'} · 장끼 ${norm(stored.targetJangkiName)||'-'}\n`:'';
    diffs.push({key,category,reasons:reasons.join(' · '),oldText:storedText+format(before.list),newText:format(after.list)});
  }
  const order={'정보 변경':0,'목록에서 제외':1,'새 규칙':2};
  return diffs.sort((a,b)=>(order[a.category]||0)-(order[b.category]||0)||a.key.localeCompare(b.key,'ko'));
}
/* v4.94: 규칙관리 거래처 변경검토를 한 건 또는 체크박스 다중선택으로 처리한다.
   체크는 현재 화면(최대 250건)만 선택하며, 검토 결과 저장과 운영 반영은 분리한다. */
let customerReviewSaving=false;
const customerReviewSelectedKeys=new Set();
let customerReviewSelectionVersion='';
function resetCustomerMasterReviewSelection(){customerReviewSelectedKeys.clear()}
function syncCustomerMasterReviewSelectionVersion(p){
  const version=String(p?.meta?.version||'');
  if(customerReviewSelectionVersion!==version){customerReviewSelectionVersion=version;resetCustomerMasterReviewSelection()}
  const valid=new Set((p?.diffs||[]).map(d=>d.key));
  for(const key of customerReviewSelectedKeys)if(!valid.has(key))customerReviewSelectedKeys.delete(key);
}
function updateCustomerMasterReviewBulkControls(visible,stale){
  const selected=customerReviewSelectedKeys.size;
  const count=$('rulesCustomerReviewSelectedCount');
  if(count)count.textContent=`선택 ${selected.toLocaleString()}건`;
  for(const id of ['rulesCustomerReviewBulkApply','rulesCustomerReviewBulkKeep','rulesCustomerReviewBulkClear']){
    const b=$(id);if(b)b.disabled=customerReviewSaving||stale||!selected;
  }
  const select=$('rulesCustomerReviewSelectVisible');if(select)select.disabled=customerReviewSaving||stale||!visible.length;
  const clear=$('rulesCustomerReviewClearSelection');if(clear)clear.disabled=customerReviewSaving||!selected;
  const check=$('rulesCustomerReviewSelectAllVisible');
  if(check){
    const num=visible.filter(d=>customerReviewSelectedKeys.has(d.key)).length;
    check.checked=!!visible.length&&num===visible.length;
    check.indeterminate=num>0&&num<visible.length;
    check.disabled=customerReviewSaving||stale||!visible.length;
  }
}
function toggleCustomerMasterReviewSelectionByIndex(index,checked){
  if(customerReviewSaving)return;
  const row=window._customerMasterReviewVisibleRows?.[Number(index)];
  if(!row)return;
  if(checked)customerReviewSelectedKeys.add(row.key);
  else customerReviewSelectedKeys.delete(row.key);
  updateCustomerMasterReviewBulkControls(window._customerMasterReviewVisibleRows||[],
    cloud.customerPending?.meta?.sourceVersion!==String(cloud.customerMasterMeta?.version||''));
}
function toggleCustomerMasterReviewVisibleAll(checked){
  if(customerReviewSaving)return;
  const rows=window._customerMasterReviewVisibleRows||[];
  for(const row of rows){if(checked)customerReviewSelectedKeys.add(row.key);else customerReviewSelectedKeys.delete(row.key)}
  renderPendingCustomerMasterReview();
}
function selectCustomerMasterReviewVisible(){toggleCustomerMasterReviewVisibleAll(true)}
function renderPendingCustomerMasterReview(){
  const box=$('rulesCustomerUpdateReviewBox'),list=$('rulesCustomerUpdateReviewList'),sum=$('rulesCustomerUpdateReviewSummary');
  if(!box||!list||!sum)return;
  const p=cloud.customerPending,count=customerPendingCounts();
  syncCustomerMasterReviewSelectionVersion(p);
  box.hidden=!p;
  const badge=$('rulesCustomerReviewTabCount');
  if(badge)badge.textContent=p?`검토 ${count.waiting.toLocaleString()}건`:'';
  if(!p){list.innerHTML='';sum.textContent='';window._customerMasterReviewVisibleRows=[];updateCustomerMasterReviewBulkControls([],false);return}
  const stale=p.meta.sourceVersion!==String(cloud.customerMasterMeta?.version||'');
  sum.textContent=`${p.meta.fileName||'새 거래처리스트'} · 전체 ${count.total}건 · 미검토 ${count.waiting}건 · 새 정보 적용 선택 ${count.apply}건 · 기존 정보 유지 ${count.keep}건${stale?' · ⚠ 기준정보가 다른 기기에서 변경됨':''}`;
  const f=$('rulesCustomerUpdateReviewFilter')?.value||'waiting',q=norm($('rulesCustomerUpdateReviewSearch')?.value).toLowerCase();
  let rows=(p.diffs||[]).map(d=>({...d,choice:p.decisions?.get(d.key)||''}));
  if(f!=='all')rows=rows.filter(d=>f==='waiting'?!d.choice:d.choice===f);
  if(q)rows=rows.filter(d=>[d.key,d.category,d.reasons,d.oldText,d.newText].some(v=>String(v||'').toLowerCase().includes(q)));
  const visible=rows.slice(0,250);
  window._customerMasterReviewVisibleRows=visible;
  list.innerHTML=visible.length?`<table class="customerUpdateReviewTable"><thead><tr><th class="ruleAuditCheck"><input type="checkbox" id="rulesCustomerReviewSelectAllVisible" aria-label="현재 표시된 변경 거래처 전체선택" onchange="toggleCustomerMasterReviewVisibleAll(this.checked)"></th><th>장끼거래처명 / 변경항목</th><th>기존 저장 정보</th><th>업로드한 새 정보</th><th>검토 결과</th></tr></thead><tbody>${visible.map((d,i)=>`<tr><td class="ruleAuditCheck"><input type="checkbox" aria-label="${escAttr(d.key)} 선택" ${customerReviewSelectedKeys.has(d.key)?'checked':''} ${customerReviewSaving||stale?'disabled':''} onchange="toggleCustomerMasterReviewSelectionByIndex(${i},this.checked)"></td><td><b>${esc(d.key)}</b><small>${esc(d.category)} · ${esc(d.reasons)}</small></td><td>${esc(d.oldText)}</td><td>${esc(d.newText)}</td><td><div class="ruleAuditActions">${d.choice?`<span class="ruleReviewDecision">${d.choice==='apply'?'새 정보 적용 선택':'기존 정보 유지 선택'}</span><button class="btn light" type="button" onclick="decideCustomerMasterReviewByIndex(${i},'clear')" ${customerReviewSaving||stale?'disabled':''}>선택 취소</button>`:`<button class="btn" type="button" onclick="decideCustomerMasterReviewByIndex(${i},'apply')" ${customerReviewSaving||stale?'disabled':''}>새 정보 적용</button><button class="btn light" type="button" onclick="decideCustomerMasterReviewByIndex(${i},'keep')" ${customerReviewSaving||stale?'disabled':''}>기존 정보 유지</button>`}</div></td></tr>`).join('')}</tbody></table>`:'<div class="jobEmpty">이 조건의 검토 항목이 없습니다.</div>';
  if(rows.length>250)list.innerHTML+=`<p class="rulesHint">전체 ${rows.length}건 중 250건만 표시합니다. 전체선택은 <b>현재 표시된 250건</b>에만 적용돼요. 나머지는 검색하거나 필터를 바꿔서 선택할 수 있어요.</p>`;
  updateCustomerMasterReviewBulkControls(visible,stale);
  const apply=$('rulesCustomerUpdateReviewCommit');if(apply){
    apply.disabled=customerReviewSaving||(count.apply+count.keep)===0||stale;
    apply.textContent=count.apply?`새 정보 ${count.apply}건 반영 · 기존 유지 ${count.keep}건 검토 완료`:`기존 정보 유지 ${count.keep}건 검토 완료`;
  }
  const discard=$('rulesCustomerUpdateReviewDiscard');if(discard)discard.disabled=customerReviewSaving;
  const note=$('rulesCustomerUpdateReviewMessage');
  if(note)note.textContent=stale?'기준정보가 다른 PC에서 갱신됐어. 최신 자료를 불러오거나 거래처리스트를 다시 업로드한 뒤 검토해 줘.':count.apply?'위에서 여러 건을 한 번에 지정할 수 있어. 새 정보 적용을 선택해도 운영 거래처리스트는 변경되지 않아. 아래 최종 반영 버튼을 눌러야 적용돼.':'체크박스로 여러 건 선택해 일괄 지정할 수 있어. 기존 정보 유지만 선택했어도 아래 검토 완료 버튼을 눌러 확정할 수 있어.';
}
async function bulkDecideCustomerMasterReview(decision){
  const p=cloud.customerPending;
  if(!p||customerReviewSaving||!['apply','keep','clear'].includes(decision))return;
  if(p.meta.sourceVersion!==String(cloud.customerMasterMeta?.version||'')){
    alert('거래처 기준정보가 변경됐어. 먼저 최신 거래처리스트를 확인해 줘.');return;
  }
  const valid=new Set(p.diffs.map(d=>d.key));
  const keys=[...customerReviewSelectedKeys].filter(k=>valid.has(k));
  if(!keys.length)return;
  const name=decision==='apply'?'새 정보 적용으로 지정':decision==='keep'?'기존 정보 유지로 지정':'검토 선택 취소';
  if(keys.length>=20&&!confirm(`체크한 ${keys.length}건을 모두 '${name}'할까요?\n실제 거래처 기준정보는 '최종 반영' 버튼 전까지 변경되지 않습니다.`))return;
  customerReviewSaving=true;renderPendingCustomerMasterReview();
  try{
    const remotePending=await userCol('settings').doc('customerMasterPending').get();
    if(String(remotePending.data()?.version||'')!==String(p.meta.version))throw new Error('검토 중인 거래처리스트가 다른 기기에서 변경됐어. 다시 불러와 줘.');
    const remoteMaster=await userCol('settings').doc('customerMaster').get();
    if(String(remoteMaster.data()?.version||'')!==String(p.meta.sourceVersion))throw new Error('거래처 기준정보가 다른 기기에서 바뀌었어. 새 목록을 확인해 줘.');
    for(let i=0;i<keys.length;i+=300){
      const chunk=keys.slice(i,i+300),batch=db.batch();
      for(const key of chunk){
        const ref=userCol('customerMasterReviewDecisions').doc(safeId(key));
        if(decision==='clear')batch.delete(ref);
        else batch.set(ref,{key,version:p.meta.version,decision,updatedAt:firebase.firestore.FieldValue.serverTimestamp()});
      }
      await batch.commit();
      for(const key of chunk){if(decision==='clear')p.decisions.delete(key);else p.decisions.set(key,decision)}
    }
    resetCustomerMasterReviewSelection();
    const message=$('rulesCustomerUpdateReviewMessage');
    if(message)message.textContent=`✓ ${keys.length}건을 '${name}'했어. 실제 운영 기준정보는 아직 바뀌지 않았어.`;
    $('statusBox').innerHTML=`<p class="ok">✓ 거래처 변경 검토 ${keys.length}건을 '${name}'했어. 실제 기준정보 적용은 최종 반영 버튼에서 진행해.</p>`;
  }catch(e){
    try{await loadCustomerPendingReview()}catch(loadErr){console.warn('일괄 검토 이후 서버 상태 재조회 실패',loadErr)}
    showError(e);
  }finally{customerReviewSaving=false;renderPendingCustomerMasterReview()}
}
function decideCustomerMasterReviewByIndex(index,decision){
  const row=window._customerMasterReviewVisibleRows?.[Number(index)];
  if(row)return decideCustomerMasterReview(row.key,decision);
}
async function decideCustomerMasterReview(key,decision){
  const p=cloud.customerPending,keyNorm=norm(key);
  if(!p||customerReviewSaving||!p.diffs.some(x=>x.key===keyNorm))return;
  if(!['apply','keep','clear'].includes(decision))return;
  customerReviewSaving=true;renderPendingCustomerMasterReview();
  try{
    const ref=userCol('customerMasterReviewDecisions').doc(safeId(keyNorm));
    if(decision==='clear'){
      await ref.delete();p.decisions.delete(keyNorm);
    }else{
      await ref.set({key:keyNorm,version:p.meta.version,decision,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:false});
      p.decisions.set(keyNorm,decision);
    }
    customerReviewSelectedKeys.delete(keyNorm);
  }catch(e){showError(e)}finally{customerReviewSaving=false;renderPendingCustomerMasterReview()}
}
function buildReviewedCustomerMaster(oldEntries,newEntries,diffs,decisions){
  const allChanged=new Set(diffs.map(d=>norm(d.key)));
  const approved=new Set(diffs.filter(d=>decisions.get(d.key)==='apply').map(d=>norm(d.key)));
  // 직접 장끼명 기준으로 승인한 행만 교체한다. 검토 중이거나 '기존 유지' 행은 구 데이터를 유지한다.
  const retained=(oldEntries||[]).filter(c=>allChanged.has(customerReviewKey(c))&&!approved.has(customerReviewKey(c)));
  const additions=(newEntries||[]).filter(c=>!allChanged.has(customerReviewKey(c))||approved.has(customerReviewKey(c)));
  return [...retained,...additions];
}
async function applyReviewedCustomerMaster(){
  if(customerReviewSaving||customerImportActive)return;
  const p=cloud.customerPending,count=customerPendingCounts();
  if(!p||!(count.apply+count.keep))return;
  if(p.meta.sourceVersion!==String(cloud.customerMasterMeta?.version||'')){
    alert('기존 거래처리스트가 바뀌었어. 최신 목록을 불러온 다음 다시 검토해 줘.');return;
  }
  if(!confirm(`새 정보 적용 ${count.apply}건 · 기존 정보 유지 ${count.keep}건을 검토 완료할까요?\n미검토 항목은 그대로 남기고, 완료 항목은 같은 정보라면 다시 나타나지 않습니다.`))return;
  customerReviewSaving=true;customerImportActive=true;renderPendingCustomerMasterReview();
  try{
    const remotePending=await userCol('settings').doc('customerMasterPending').get();
    if(String(remotePending.data()?.version||'')!==String(p.meta.version))throw new Error('다른 기기에서 검토 목록이 변경됐어. 다시 로그인해서 최신 검토 목록을 불러와 줘.');
    const remote=await userCol('settings').doc('customerMaster').get();
    if(String(remote.data()?.version||'')!==p.meta.sourceVersion)throw new Error('다른 기기에서 거래처 기준정보를 업데이트했어. 새 파일과 기존 규칙을 다시 비교해 줘.');
    const finalized=new Map(p.diffs.filter(d=>['apply','keep'].includes(p.decisions.get(d.key))).map(d=>[d.key,p.decisions.get(d.key)]));
    const approved=new Set([...finalized].filter(([,decision])=>decision==='apply').map(([key])=>key));
    if(approved.size){
      const merged=buildReviewedCustomerMaster(cloud.customers,p.entries,p.diffs,p.decisions);
      await commitCustomerMasterEntries(merged,p.meta.fileName,approved);
    }
    // 반영 이후에 완료기록을 영구 저장한다. 저장 실패 시 성공이라고 표시하지 않는다.
    await saveCustomerReviewResolutions(p,finalized);
    // 현재 검토목록에서 '완료'한 키는 제거한다. 재로그인 때도 reviewKeys로 재등장 방지.
    p.diffs=p.diffs.filter(d=>!finalized.has(d.key));
    p.meta.sourceVersion=String(cloud.customerMasterMeta?.version||'');
    p.meta.reviewKeys=p.diffs.map(d=>d.key);
    await userCol('settings').doc('customerMasterPending').set({sourceVersion:p.meta.sourceVersion,reviewKeys:p.meta.reviewKeys},{merge:true});
    for(const key of finalized.keys())p.decisions.delete(key);
    try{
      const keys=[...finalized.keys()];
      for(let i=0;i<keys.length;i+=350){const batch=db.batch();for(const key of keys.slice(i,i+350))batch.delete(userCol('customerMasterReviewDecisions').doc(safeId(key)));await batch.commit()}
    }catch(e){console.warn('완료된 거래처 검토 선택 정리 실패',e)}
    if(!p.diffs.length){await clearCustomerMasterReview()}else renderPendingCustomerMasterReview();
    $('statusBox').innerHTML=`<p class="ok">✓ 새 정보 ${approved.size}건 반영 · 기존 유지 ${finalized.size-approved.size}건 검토 완료. 같은 정보는 다시 검토대상에 나타나지 않아.</p>`;
  }catch(e){showError(e)}finally{customerReviewSaving=false;customerImportActive=false;renderPendingCustomerMasterReview()}
}
async function discardCustomerMasterReview(){
  if(customerReviewSaving||!cloud.customerPending)return;
  if(!confirm('검토 중인 거래처 변경 목록을 삭제할까요?\n현재 운영 거래처리스트와 기존 규칙은 변경되지 않습니다.'))return;
  customerReviewSaving=true;
  try{await clearCustomerMasterReview();$('statusBox').innerHTML='<p>검토 대기 목록을 폐기했어. 기존 거래처와 규칙은 그대로야.</p>'}
  catch(e){showError(e)}finally{customerReviewSaving=false;renderPendingCustomerMasterReview()}
}
function setupCustomerMasterReview(){
  $('rulesCustomerUpdateReviewSearch')?.addEventListener('input',()=>{resetCustomerMasterReviewSelection();renderPendingCustomerMasterReview()});
  $('rulesCustomerUpdateReviewFilter')?.addEventListener('change',()=>{resetCustomerMasterReviewSelection();renderPendingCustomerMasterReview()});
  $('rulesCustomerReviewSelectVisible')?.addEventListener('click',selectCustomerMasterReviewVisible);
  $('rulesCustomerReviewClearSelection')?.addEventListener('click',()=>{resetCustomerMasterReviewSelection();renderPendingCustomerMasterReview()});
  $('rulesCustomerReviewBulkApply')?.addEventListener('click',()=>bulkDecideCustomerMasterReview('apply'));
  $('rulesCustomerReviewBulkKeep')?.addEventListener('click',()=>bulkDecideCustomerMasterReview('keep'));
  $('rulesCustomerReviewBulkClear')?.addEventListener('click',()=>bulkDecideCustomerMasterReview('clear'));
  $('rulesCustomerUpdateReviewCommit')?.addEventListener('click',applyReviewedCustomerMaster);
  $('rulesCustomerUpdateReviewDiscard')?.addEventListener('click',discardCustomerMasterReview);
}

async function importCustomers(){
  if(customerImportActive)return;
  customerImportActive=true;
  try{
    if(!selectedFiles.customer.length)throw new Error('최신 전체 거래처리스트 파일을 선택해 주세요.');
    if(!user)throw new Error('로그인이 필요합니다.');
    const file=selectedFiles.customer[selectedFiles.customer.length-1];
    $('statusBox').innerHTML='<p>거래처리스트 변경사항 비교 중...</p>';
    const entries=parseCustomerEntries(await readWb(file));
    if(!entries.length)throw new Error('거래처리스트에서 거래처를 찾지 못했습니다.');
    const rawDiffs=customerMasterRuleDiffs(entries);
    const diffs=pendingCustomerReviewDiffs(entries);
    if(diffs.length){
      const existing=cloud.customerPending;
      if(existing){
        if(existing.meta.fileName===file.name&&JSON.stringify(existing.entries)===JSON.stringify(entries)){
          $('statusBox').innerHTML='<p>✓ 이전에 저장한 거래처 변경 검토 목록을 열었어. 선택한 결과는 유지돼.</p>';
          openCustomerPendingReview();return;
        }
        if(!confirm(`검토 중인 거래처리스트(${existing.meta.fileName})가 있어. 새 파일로 교체하면 이전 검토 선택이 초기화돼. 교체할까?`)){
          $('statusBox').innerHTML='<p>기존 검토 목록과 저장한 규칙을 유지했어.</p>';return;
        }
      }
      await stageCustomerMasterReview(entries,file.name);
      $('statusBox').innerHTML=`<p class="ok">✓ ${diffs.length}건의 변경사항을 <b>규칙관리 → 거래처리스트 변경 검토</b>에 저장했어. 아직 기존 규칙은 바뀌지 않았어.</p>`;
      openCustomerPendingReview();return;
    }
    if(cloud.customerPending){
      if(!confirm('기존에 저장한 검토 목록이 있어. 이번 파일에는 새 변경사항이 없어. 기존 검토 목록을 유지한 채 거래처리스트를 업데이트할까?'))return;
    }
    // 이전에 '기존 정보 유지'로 확정한 항목은 같은 파일을 다시 올려도 덮어쓰지 않는다.
    const resolvedKeeps=new Map(rawDiffs.filter(d=>isCustomerReviewCompleted(d,entries)&&cloud.customerReviewResolutions?.get(d.key)?.decision==='keep').map(d=>[d.key,'keep']));
    const merged=resolvedKeeps.size?buildReviewedCustomerMaster(cloud.customers,entries,rawDiffs,resolvedKeeps):entries;
    await commitCustomerMasterEntries(merged,file.name,resolvedKeeps.size?new Set():null);
  }catch(e){showError(e)}finally{customerImportActive=false}
}
async function commitCustomerMasterEntries(entries,fileName,allowedAliases=null){
  // 원본 및 사용자규칙 수정은 명시적 승인 이후에만 실행한다.
    // 저장 전 기존 규칙의 현재 코드와 적용일을 기록한다.
    const before=new Map();
    const oldNames=new Set([...(cloud.customerMaps?.jangki?.keys?.()||[]),...(cloud.customerAliases?.keys?.()||[])]);
    for(const c of cloud.runtimeCustomers||[])if(!norm(c.jangkiName)&&norm(c.name))oldNames.add(norm(c.name));
    for(const key of oldNames){
      const alias=cloud.customerAliases?.get(key);
      if(alias?.disabled)continue;
      before.set(key,{result:resolveCustomerAtDate(cloud.customerMaps,key),alias});
    }
    await saveCustomerMasterToFirebase(entries,fileName);
    cloud.customers=entries;
    rebuildCustomerMapsFromEntries(entries);
    // v5.0 (B): 예전에는 여기서 그룹명 없는 규칙을 서버에서 지웠다. 지금은 보존한다.
    const changed=[],warnings=[],salesWarnings=[],updates=[];
    for(const [key,old] of before){
      if(allowedAliases&&!allowedAliases.has(key))continue;
      if(!customerGroupMatches(key))continue; // 삭제한 무그룹 규칙을 다시 생성하지 않는다.
      const current=resolveCustomerAtDate(cloud.customerMaps,key);
      if(!current.ok){
        const oldCode=norm(old.result?.ok?old.result.value:old.alias?.manualCode);
        const futureRows=customerEffectiveCandidates(key,old.alias).rows;
        const futureStarts=[...new Set(futureRows.map(c=>customerAppliedPeriod(c.applied).start).filter(x=>x&&x>customerAsOf()))].sort();
        const start=futureStarts[0]||'';
        const future=start?customerChooseByAppliedDate(futureRows,start):null;
        if(current.type==='missing'&&oldCode&&future?.ok&&norm(future.value)!==oldCode){
          const previous=old.result?.customer,through=customerDayBefore(start),history=[...(old.alias?.history||[])];
          if(!history.some(h=>norm(h.code)===oldCode&&h.through===through))history.push({code:oldCode,name:old.alias?.targetName||previous?.name||'',jangkiName:old.alias?.targetJangkiName||previous?.jangkiName||'',through,source:'previousRule'});
          const data={...(old.alias||{}),alias:key,manualCode:future.value,targetName:future.customer?.name||'',targetJangkiName:future.customer?.jangkiName||'',history,disabled:false,source:old.alias?.source||'masterHistoryAuto',updatedAt:firebase.firestore.FieldValue.serverTimestamp()};
          // 거래처리스트가 자동으로 바꾼 코드에는 수기 저장일을 남기지 않는다(적용일·history 판정 유지).
          delete data.manualCodeFrom;
          updates.push(data);
          changed.push(`${key}: ${oldCode} → ${future.value} (${start}부터 적용 예정)`);
          continue;
        }
        // 완전히 사라진 오래된 기본 거래처 수천 건은 알림을 폭증시키지 않는다.
        if(old.alias)warnings.push(`${key}: ${current.type==='ambiguous'?'적용일 중복 또는 다중 코드':'새 거래처리스트에서 매칭 확인 필요'}${current.values?.length?' ('+current.values.join(', ')+')':''}`);
        continue;
      }
      if(current.history)continue; // 아직 새 코드 적용 전: 저장된 미래코드를 과거 이력코드로 덮어쓰지 않음
      const oldCode=norm(old.result?.ok?old.result.value:old.alias?.manualCode),newCode=norm(current.value);
      const target=current.customer||customerByLatestCode(newCode);
      if(oldCode!==newCode)changed.push(`${key}: ${oldCode||'(기존 없음)'} → ${newCode} (${target?.name||''})`);
      if(old.alias&&(oldCode!==newCode||norm(old.alias.manualCode)!==newCode||norm(old.alias.targetName)!==norm(target?.name)||norm(old.alias.targetJangkiName)!==norm(target?.jangkiName)) || !old.alias&&oldCode&&oldCode!==newCode){
        const history=[...(old.alias?.history||[])];
        const start=current.period?.start||'';
        if(oldCode&&oldCode!==newCode&&start){
          const through=customerDayBefore(start),previous=old.result?.customer;
          // 수기규칙이 없던 기본 연결도 이전 코드를 이력에 남겨 과거 매출에 적용한다.
          if(!history.some(h=>norm(h.code)===oldCode&&h.through===through))history.push({code:oldCode,name:old.alias?.targetName||previous?.name||'',jangkiName:old.alias?.targetJangkiName||previous?.jangkiName||'',through,source:'previousRule'});
        }else if(oldCode&&oldCode!==newCode&&!start){
          warnings.push(`${key}: ${oldCode} → ${newCode} (새 코드의 정확한 적용일이 없어 과거 코드의 사용기간을 확정할 수 없음)`);
        }
        // 적용일 불명이면 구코드의 유효기간을 만들어낼 수 없다. 기본 연결은 새 목록을 사용한다.
        if(old.alias||history.length){
          const data={...(old.alias||{}),alias:key,manualCode:newCode,targetName:target?.name||old.alias?.targetName||'',targetJangkiName:target?.jangkiName||'',history,disabled:false,source:old.alias?.source||'masterHistoryAuto',updatedAt:firebase.firestore.FieldValue.serverTimestamp()};
          // 거래처리스트가 자동으로 바꾼 코드에는 수기 저장일을 남기지 않는다(적용일·history 판정 유지).
          delete data.manualCodeFrom;
          updates.push(data);
        }
      }
      if(current.warning)warnings.push(`${key}: ${current.warning} (거래처리스트 장끼명: ${current.customer?.jangkiName||'-'})`);
    }
    // 규칙 저장값 자체도 최신 코드로 갱신한다. 이전 규칙은 필요하면 history에 기록.
    for(let i=0;i<updates.length;i+=300){
      const batch=db.batch();for(const data of updates.slice(i,i+300))batch.set(userCol('customerAliases').doc(safeId(data.alias)),data,{merge:false});
      await batch.commit();
      for(const data of updates.slice(i,i+300))cloud.customerAliases.set(data.alias,{...data,updatedAt:null});
    }
    if(selectedFiles.jangki?.length){
      try{
        const books=await Promise.all(selectedFiles.jangki.map(readWb));
        const seen=new Set();
        for(let i=0;i<books.length;i++){
          const wb=books[i],file=selectedFiles.jangki[i];
          for(const sheet of wb.SheetNames){
            const a=aoaFromSheet(wb,sheet),hi1=findHeader(a,['받는곳']),hi2=hi1<0?findHeader(a,['판매처']):-1,hi=hi1>=0?hi1:hi2;
            if(hi<0)continue;
            const h=a[hi].map(norm),nameCol=h.indexOf(hi1>=0?'받는곳':'판매처'),dateCol=h.indexOf('일자');
            const fnDate=dateFromFilename(file.name);
            for(const row of a.slice(hi+1)){
              const key=norm(row[nameCol]);if(!key)continue;
              recentSalesJangkiNames.add(key);
              const d=dateCol>=0?ymd(row[dateCol])||fnDate:fnDate;
              const k=key+'|'+d;if(seen.has(k))continue;seen.add(k);
              const rr=resolveCustomer(cloud.customerMaps,key,d);
              if(rr.type==='jangkiMismatch'||rr.warning)salesWarnings.push(`${key} (${d||'날짜 미지정'}): 판매입력 장끼명과 이카운트 장끼명 불일치 · ${rr.customer?.jangkiName||''} / 코드 ${rr.ok?rr.value:(rr.values||[]).join(', ')}`);
            }
          }
        }
      }catch(e){console.warn('장끼-거래처리스트 이름 검사 실패',e);salesWarnings.push('선택한 판매장끼 파일의 이름 대조에 실패했습니다. 매출변환 검수에서 다시 확인해 주세요.')}
    }
    renderCustomerRulesAfterSave();
    updateMasterStats();
    $('statusBox').innerHTML=`<p class="ok">✓ 거래처 기준정보 ${entries.length.toLocaleString()}개를 <b>${esc(fileName)}</b> 기준으로 업데이트했습니다. · 저장된 거래처규칙은 자동으로 삭제하지 않음(그룹명 없는 규칙 ${ungroupedCustomerAliasCount()}건 유지) · 코드 변경 ${changed.length}건 · 확인 필요 ${warnings.length+salesWarnings.length}건</p>`;
    // 변경 내용은 업데이트 승인 전에 한 번만 보여준다. 장끼 파일에만 있는 불일치는 별도 통지한다.
    if(salesWarnings.length)showCustomerNotice('매출변환 시 확인할 사항',salesWarnings.map(x=>'확인 필요: '+x));
}

async function buildRuntimeCustomerMaps(){
  if(cloud.customers&&cloud.customers.length){
    const maps=rebuildCustomerMapsFromEntries(cloud.customers);
    return {maps,count:cloud.customers.length,fileName:cloud.customerMasterMeta?.fileName||'Firebase 거래처 기준정보'};
  }
  const files=selectedFiles.customer;
  if(!files.length)throw new Error('거래처 기준정보가 없습니다. 상단 거래처리스트 업데이트에서 최신 파일을 저장해 주세요.');
  const entries=parseCustomerEntries(await readWb(files[0]));
  const maps=rebuildCustomerMapsFromEntries(entries);
  return {maps,count:entries.length,fileName:files[0].name+' (임시)'};
}

function parseItemEntries(wb){let candidates=[]; for(const sh of wb.SheetNames){const a=aoaFromSheet(wb,sh); if(!a.length)continue; const hi=findHeader(a,['품목명','품목코드']); if(hi>=0){const h=a[hi].map(norm); candidates.push({priority:0,a,hi,src:h.indexOf('품목명'),dst:h.indexOf('품목코드')}); continue;} if(a[0]&&a[0].length>=2)candidates.push({priority:1,a,hi:0,src:0,dst:1});}
 if(!candidates.length)throw new Error('품목리스트에서 품목명/품목코드 데이터를 찾지 못했습니다.'); candidates.sort((a,b)=>a.priority-b.priority); const c=candidates[0],out=[],seen=new Set(); for(const r of c.a.slice(c.hi+1)){const name=norm(r[c.src]),code=norm(r[c.dst]); if(!name||!code||seen.has(code))continue; seen.add(code); out.push({code,name})} return out;}
async function batchMerge(collectionName,entries){const col=userCol(collectionName); let done=0; for(let p=0;p<entries.length;p+=400){const batch=db.batch(); for(const e of entries.slice(p,p+400)){const ref=col.doc(safeId(e.code)); batch.set(ref,{...e,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});} await batch.commit(); done+=Math.min(400,entries.length-p);} return done;}
async function importItems(){try{
  const files=selectedFiles.item;
  if(!files.length)throw new Error('품목리스트 파일을 선택해 주세요.');
  $('statusBox').innerHTML='<p>품목 기준정보 업데이트 중...</p>';
  let total=0;
  for(const f of files){
    const entries=parseItemEntries(await readWb(f));
    await batchMerge('items',entries);
    total+=entries.length;
  }
  await loadCloudData();
  $('statusBox').innerHTML=`<p class="ok">✓ 품목 ${total.toLocaleString()}건을 ${files.length}개 파일에서 순서대로 병합 업데이트했습니다. 같은 코드는 나중 파일 값으로 반영되었습니다.</p>`;
}catch(e){showError(e)}}

function classifyFile(file,wb){const sh=wb.SheetNames[0],a=aoaFromSheet(wb,sh); const hd=findHeader(a,['일자','No.','구분','상품명']); const hs=findHeader(a,['판매처','No.','현금액','장기비고']); let kind=hd>=0?'detail':hs>=0?'settlement':'unknown'; let loc=null; const fn=file.name; if(fn.includes('매장')||fn.includes('#Ub9e4#Uc7a5'))loc='store'; else if(fn.includes('창고')||fn.includes('#Ucc3d#Uace0'))loc='warehouse'; if(kind==='detail'&&!loc){const objs=objectsFromRows(a,hd); const giver=norm((objs.find(x=>norm(x['주는곳']))||{})['주는곳']); if(giver.includes('아도라진'))loc='store'; else if(giver.includes('아도라블'))loc='warehouse';} return {file,wb,a,kind,loc,header:kind==='detail'?hd:hs};}

