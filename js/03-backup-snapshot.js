/* js/03-backup-snapshot.js — 데이터 안전관리: 백업 패키지 수집 · 수동 스냅샷
   구 index.html 인라인 스크립트 L790~L1161 (실행 순서 유지용 파일) */
// ===== 데이터 안전관리 / 백업 =====
// 장기간 보존해야 하는 운영데이터만 백업한다.
// 매출변환 job의 대용량 원본 Excel chunk는 임시/작업 데이터이므로 이 백업에서 제외한다.
const OPERATIONAL_BACKUP_COLLECTIONS=[
  'settings',
  'customerMasterChunks',
  'customerMasterPendingChunks',
  'customerMasterReviewDecisions',
  'items',
  'itemAliases',
  'customerAliases',
  'customerAuditDecisions',
  'vatRules',
  'bizRegRequestExclusions',
  'taxInvoiceChecks',
  'taxPurchaseMasters',
  'taxMonthlyBooks',
  'generalOpeningBalances',
  'generalReceiptActions',
  'generalReceiptTransactions',
  'generalReceiptCustomerSettings',
  'activityLogs',
  'arHistoryChunks',
  'arWeeks',
  'arWeekChunks',
  'arWeekActions',
  'arCustomerSettings',
  'monthlySalesCompareHistory',
  'monthlySalesCompareFiles',
  'shinsangDepositAliases',
  'shinsangCompareHistory',
  'shinsangCompareWork',
  'shinsangCompareFiles'
];
// v4.81: ZIP 다운로드에 누락되었던 정산/매출비교 작업 상태 5개 저장소도 포함합니다.
// 서버 '최신자료 저장' 기능은 기존 범위를 유지하며, ZIP 구버전 복원은 구버전 범위만 복원합니다.
const OPERATIONAL_BACKUP_ZIP_COLLECTIONS=[
  ...OPERATIONAL_BACKUP_COLLECTIONS,
  'cashCloseMonths','monthlySalesCompareAdjustments','monthlySalesCompareExclusions',
  'monthlySalesCompareMerges','purchaseSalesCompareReviews'
];
// v4.81: 메뉴별 백업 범위. 공유 settings는 선택 메뉴의 문서만 읽고 복원합니다.
const OPERATIONAL_BACKUP_CATEGORIES=[
  {id:'sales',label:'매출변환',collections:[
    'generalOpeningBalances','generalReceiptActions','generalReceiptTransactions',
    'generalReceiptCustomerSettings','monthlySalesCompareHistory','monthlySalesCompareFiles',
    'shinsangCompareHistory','shinsangCompareWork','shinsangCompareFiles',
    'cashCloseMonths','monthlySalesCompareAdjustments','monthlySalesCompareExclusions',
    'monthlySalesCompareMerges','purchaseSalesCompareReviews'
   ],settings:['generalReceipt'],localKeys:['autoecount-ay-monthly-compare-month-v1','autoecount-ay-shinsang-compare-month-v1']},
  {id:'tax',label:'세금계산서',collections:[
    'bizRegRequestExclusions','taxInvoiceChecks','taxPurchaseMasters','taxMonthlyBooks'
   ],settings:['taxGlobalNotes','bizRegConditionalSeed_v307','taxNotesMigration_v326','taxHistory2026_v305','migrationTax202609To202608_v305'],localKeys:['autoecount-ay-tax-list-heights-v1','autoecount-ay-tax-last-month-v1']},
  {id:'ar',label:'미수관리',collections:[
    'arHistoryChunks','arWeeks','arWeekChunks','arWeekActions','arCustomerSettings'
   ],settings:['arHistoryMeta','arTablePresets','arRetentionV484'],localKeys:['autoecount-ay-ar-last-week-v1','autoecount-ay-ar-filter-v1']},
  {id:'rules',label:'규칙관리',collections:[
    'customerMasterChunks','customerMasterPendingChunks','customerMasterReviewDecisions','items','itemAliases','customerAliases','customerAuditDecisions','vatRules','shinsangDepositAliases'
   ],settings:['customerMaster','customerMasterPending'],localKeys:[]},
  {id:'activity',label:'작업기록',collections:['activityLogs'],settings:[],localKeys:[]}
];
function operationalBackupScope(categoryIds=null){
  const valid=new Map(OPERATIONAL_BACKUP_CATEGORIES.map(c=>[c.id,c]));
  if(categoryIds!==null&&(!Array.isArray(categoryIds)||!categoryIds.length||categoryIds.some(x=>!valid.has(x))||new Set(categoryIds).size!==categoryIds.length))throw new Error('백업할 메뉴를 올바르게 선택해 주세요.');
  const full=categoryIds===null||categoryIds.length===OPERATIONAL_BACKUP_CATEGORIES.length;
  if(full)return {full:true,categoryIds:OPERATIONAL_BACKUP_CATEGORIES.map(x=>x.id),categories:OPERATIONAL_BACKUP_CATEGORIES,collections:[...OPERATIONAL_BACKUP_ZIP_COLLECTIONS],settingsIds:null,localKeys:[...OPERATIONAL_BACKUP_LOCAL_KEYS]};
  const categories=OPERATIONAL_BACKUP_CATEGORIES.filter(c=>categoryIds.includes(c.id));
  const names=new Set(categories.flatMap(c=>c.collections));
  const settingsIds=new Set(categories.flatMap(c=>c.settings));
  const cols=OPERATIONAL_BACKUP_ZIP_COLLECTIONS.filter(n=>names.has(n)||(n==='settings'&&settingsIds.size>0));
  return {full:false,categoryIds:categories.map(x=>x.id),categories,collections:cols,settingsIds,localKeys:OPERATIONAL_BACKUP_LOCAL_KEYS.filter(k=>categories.some(c=>c.localKeys.includes(k)))};
}
function selectedBackupCategoryIds(){
  return [...document.querySelectorAll('[data-backup-category]:checked')].map(el=>el.dataset.backupCategory);
}
function backupByteText(bytes){const n=Number(bytes)||0;return n>=1048576?(n/1048576).toFixed(1)+'MB':n>=1024?(n/1024).toFixed(0)+'KB':n+'B'}
function backupTimeText(ms){return ((Number(ms)||0)/1000).toFixed(1)+'초'}
function showBackupPerformance(manifest){
  const el=$('backupPerformance');if(!el)return;
  const metrics=manifest?.metrics;if(!metrics){el.textContent='';return}
  const groups=(metrics.groups||[]).filter(g=>g&&g.collections>0);
  const label=manifest.selection?.mode==='partial'?'선택 백업':'전체 백업';
  const rows=groups.map(g=>`${g.label} ${backupByteText(g.bytes)} · 조회 ${backupTimeText(g.readMs)} (${g.documents.toLocaleString()}건)`);
  const slow=groups.slice().sort((a,b)=>b.readMs-a.readMs)[0],large=groups.slice().sort((a,b)=>b.bytes-a.bytes)[0];
  const storageNames={arHistoryChunks:'판매·입금 거래이력',arWeeks:'주간 정리 목록',arWeekChunks:'주간 결과표',arWeekActions:'수기 체크·메모',arCustomerSettings:'거래처별 규칙·설정'};
  const storages=Object.entries(metrics.collections||{}).filter(([k])=>k!=='settings');
  const topSlow=storages.slice().sort((a,b)=>b[1].readMs-a[1].readMs)[0];
  const topLarge=storages.slice().sort((a,b)=>b[1].bytes-a[1].bytes)[0];
  el.textContent=`${label} 분석: ${rows.join(' / ')}${slow?' · 메뉴 조회 최장 '+slow.label:''}${topSlow?' · 저장소 조회 최장 '+(storageNames[topSlow[0]]||topSlow[0])+' '+backupTimeText(topSlow[1].readMs):''}${topLarge?' · 저장소 데이터 최대 '+(storageNames[topLarge[0]]||topLarge[0])+' '+backupByteText(topLarge[1].bytes):''}${metrics.zipMs>0?' · ZIP 압축 '+backupTimeText(metrics.zipMs):''}`;
}
const OPERATIONAL_BACKUP_LOCAL_KEYS=[
  'autoecount-ay-menu-prefs-v1',
  'autoecount-ay-tax-list-heights-v1',
  'autoecount-ay-job-list-height-v1',
  'autoecount-ay-tax-last-month-v1',
  'autoecount-ay-ar-last-week-v1',
  'autoecount-ay-ar-filter-v1',
  'autoecount-ay-monthly-compare-month-v1',
  'autoecount-ay-shinsang-compare-month-v1'
];
const MANUAL_SNAPSHOT_KEEP=5;
const MANUAL_SNAPSHOT_CHUNK_CHARS=180000;
const MANUAL_SNAPSHOT_BATCH_CHUNKS=10; // Firestore 10MiB 요청 제한을 넘지 않도록 대용량 백업을 여러 요청으로 분할

function setDataSafetyStatus(text,type=''){
  const el=$('dataSafetyStatus');if(!el)return;
  el.textContent=text||'';
  el.classList.toggle('saved',type==='saved');
  el.classList.toggle('error',type==='error');
}
function backupSerializeValue(v){
  if(v===null||v===undefined||typeof v==='string'||typeof v==='number'||typeof v==='boolean')return v??null;
  if(Array.isArray(v))return v.map(backupSerializeValue);
  if(typeof Date!=='undefined'&&v instanceof Date)return {__aeType:'date',ms:v.getTime()};
  if(v&&typeof v.toMillis==='function'&&typeof v.seconds==='number'){
    return {__aeType:'timestamp',ms:v.toMillis()};
  }
  if(v&&typeof v.latitude==='number'&&typeof v.longitude==='number'){
    return {__aeType:'geopoint',latitude:v.latitude,longitude:v.longitude};
  }
  if(v&&typeof v.path==='string'&&v.firestore){
    return {__aeType:'reference',path:v.path};
  }
  if(typeof v==='object'){
    const o={};
    for(const [k,x] of Object.entries(v))o[k]=backupSerializeValue(x);
    return o;
  }
  return String(v);
}
function backupDeserializeValue(v){
  if(v===null||v===undefined||typeof v!=='object')return v;
  if(Array.isArray(v))return v.map(backupDeserializeValue);
  if(v.__aeType==='timestamp')return firebase.firestore.Timestamp.fromMillis(Number(v.ms||0));
  if(v.__aeType==='date')return new Date(Number(v.ms||0));
  if(v.__aeType==='geopoint')return new firebase.firestore.GeoPoint(Number(v.latitude||0),Number(v.longitude||0));
  if(v.__aeType==='reference'&&v.path)return db.doc(v.path);
  const o={};
  for(const [k,x] of Object.entries(v))o[k]=backupDeserializeValue(x);
  return o;
}
async function sha256Text(text){
  if(!window.crypto?.subtle)throw new Error('이 브라우저에서는 백업 무결성 검사를 사용할 수 없습니다.');
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
function backupCorePackage(pkg){
  const x={...pkg};
  delete x.integrity;
  return x;
}
async function verifyBackupPackage(pkg){
  if(!pkg||pkg.app!=='autoecount-ay'||Number(pkg.schemaVersion)!==1)throw new Error('이 프로그램의 백업파일이 아니거나 지원하지 않는 형식입니다.');
  if(!pkg.integrity?.sha256)throw new Error('백업 무결성 정보가 없습니다.');
  const actual=await sha256Text(JSON.stringify(backupCorePackage(pkg)));
  if(actual!==pkg.integrity.sha256)throw new Error('백업파일 무결성 검사가 실패했습니다. 파일이 손상되었거나 내용이 변경되었습니다.');
  return true;
}
async function readOperationalCollection(name){
  const snap=await userCol(name).get();
  return snap.docs
    .filter(d=>!(name==='settings'&&d.id==='latestDataSave'))
    .map(d=>({id:d.id,data:backupSerializeValue(d.data()||{})}));
}
async function collectOperationalBackupPackage(reason='manual'){
  if(!user)throw new Error('로그인이 필요합니다.');
  setDataSafetyStatus('현재 운영데이터를 읽는 중…');
  const collections={};
  const counts={};
  for(const name of OPERATIONAL_BACKUP_COLLECTIONS){
    const docs=await readOperationalCollection(name);
    collections[name]=docs;
    counts[name]=docs.length;
  }
  const localStorageData={};
  for(const key of OPERATIONAL_BACKUP_LOCAL_KEYS){
    try{
      const v=localStorage.getItem(key);
      if(v!==null)localStorageData[key]=v;
    }catch(e){}
  }
  const core={
    schemaVersion:1,
    app:'autoecount-ay',
    appVersion:'v4.60',
    createdAtIso:new Date().toISOString(),
    createdAtMs:Date.now(),
    reason,
    collections,
    localStorage:localStorageData,
    notes:{
      scope:'기준정보·세금계산서·현금영수증대장·매칭규칙·UI설정 등 장기 운영데이터',
      excluded:'검수중 매출변환 job 원본 Excel/Firestore 대용량 chunk'
    },
    counts
  };
  const hash=await sha256Text(JSON.stringify(core));
  return {...core,integrity:{algorithm:'SHA-256',sha256:hash}};
}
function backupSummaryText(pkg){
  const c=pkg?.counts||{};
  if(pkg?.selection?.mode==='partial'){
    return (pkg.selection.categoryIds||[]).map(id=>{
      const cat=OPERATIONAL_BACKUP_CATEGORIES.find(x=>x.id===id);
      if(!cat)return '';
      const count=cat.collections.reduce((n,k)=>n+Number(c[k]||0),0);
      return `${cat.label} ${count.toLocaleString()}건`;
    }).filter(Boolean).join(' · ');
  }
  const tax=(c.taxMonthlyBooks||0)+(c.taxInvoiceChecks||0);
  return `거래처기준 ${c.customerMasterChunks||0}조각 · 품목 ${c.items||0} · 세금계산서 월자료 ${tax} · 요청제외 ${c.bizRegRequestExclusions||0}`;
}
async function deleteSnapshotDoc(ref){
  const chunks=await ref.collection('chunks').get();
  for(let p=0;p<chunks.docs.length;p+=350){
    const batch=db.batch();
    chunks.docs.slice(p,p+350).forEach(d=>batch.delete(d.ref));
    await batch.commit();
  }
  await ref.delete();
}
async function pruneManualSnapshots(){
  const snap=await userCol('manualSnapshots').orderBy('createdAtMs','desc').get();
  const old=snap.docs.slice(MANUAL_SNAPSHOT_KEEP);
  for(const d of old)await deleteSnapshotDoc(d.ref);
}
async function saveManualDataSnapshot(reason='사용자 수동저장'){
  if(!user)throw new Error('로그인이 필요합니다.');
  setDataSafetyStatus('최신자료 저장 중…');
  const pkg=await collectOperationalBackupPackage(reason);
  const text=JSON.stringify(pkg);
  const id='s_'+String(pkg.createdAtMs);
  const root=userCol('manualSnapshots').doc(id);
  const chunks=[];
  for(let i=0;i<text.length;i+=MANUAL_SNAPSHOT_CHUNK_CHARS)chunks.push(text.slice(i,i+MANUAL_SNAPSHOT_CHUNK_CHARS));

  // 중요: Firestore는 한 번의 Commit 요청이 약 10MiB를 넘으면 실패한다.
  // 백업 조각은 문서당 충분히 작더라도 여러 조각을 한 batch에 넣으면 요청 전체가 커질 수 있으므로
  // 소수의 조각씩 여러 번 저장한다. 모든 조각 저장이 끝난 뒤에만 메타/최신저장 포인터를 확정한다.
  try{
    for(let p=0;p<chunks.length;p+=MANUAL_SNAPSHOT_BATCH_CHUNKS){
      const part=chunks.slice(p,p+MANUAL_SNAPSHOT_BATCH_CHUNKS);
      const batch=db.batch();
      part.forEach((chunk,j)=>{
        const idx=p+j;
        batch.set(root.collection('chunks').doc(String(idx).padStart(5,'0')),{index:idx,text:chunk});
      });
      await batch.commit();
      const done=Math.min(p+part.length,chunks.length);
      setDataSafetyStatus(`최신자료 저장 중… ${done}/${chunks.length}조각`);
    }

    // 조각이 모두 성공한 저장본만 목록/복원 대상으로 보이게 한다.
    await root.set({
      createdAtMs:pkg.createdAtMs,
      createdAt:firebase.firestore.FieldValue.serverTimestamp(),
      appVersion:pkg.appVersion,
      reason,
      sha256:pkg.integrity.sha256,
      chunkCount:chunks.length,
      charLength:text.length,
      counts:pkg.counts,
      complete:true
    });
    await userCol('settings').doc('latestDataSave').set({
      snapshotId:id,
      savedAtMs:pkg.createdAtMs,
      savedAt:firebase.firestore.FieldValue.serverTimestamp(),
      appVersion:pkg.appVersion,
      reason,
      sha256:pkg.integrity.sha256,
      summary:backupSummaryText(pkg)
    },{merge:true});
    await pruneManualSnapshots();
    setDataSafetyStatus(`✓ 최신자료 저장 완료 · ${formatMasterUpdateTime(pkg.createdAtMs)} · ${chunks.length}조각 분할저장 · Firebase 최근 ${MANUAL_SNAPSHOT_KEEP}개 보관`,'saved');
    return pkg;
  }catch(e){
    // 중간 실패한 미완성 저장본은 제거하고, 기존 '최근 수동저장' 포인터는 건드리지 않는다.
    try{await deleteSnapshotDoc(root)}catch(cleanupErr){console.warn('불완전 수동백업 정리 실패',cleanupErr)}
    throw e;
  }
}
async function loadLatestDataSaveStatus(){
  if(!user){setDataSafetyStatus('로그인 후 백업 기능을 사용할 수 있습니다.');return}
  try{
    const snap=await userCol('settings').doc('latestDataSave').get();
    if(!snap.exists){setDataSafetyStatus('아직 수동 저장본 없음 · 자동저장은 계속 작동 중');return}
    const d=snap.data()||{};
    setDataSafetyStatus(`최근 수동저장 ${formatMasterUpdateTime(d.savedAtMs)} · ${d.summary||''}`,'saved');
  }catch(e){
    setDataSafetyStatus('수동 저장본 상태 확인 실패: '+(e.message||e),'error');
  }
}
function downloadTextFile(text,fileName,type='application/json'){
  const blob=new Blob([text],{type});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.href=url;a.download=fileName;document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1500);
}
// v4.74: 운영데이터를 컬렉션별 소량의 JSON 조각으로 백업합니다.
// 전체 데이터를 거대한 JSON 문자열로 합치는 방식은 대용량에서 Invalid string length가 발생할 수 있습니다.
// 백업 다운로드 경로는 Firestore 읽기 전용입니다. 기존 데이터/설정에는 쓰지 않습니다.
const OPERATIONAL_BACKUP_ZIP_SCHEMA=2;
const OPERATIONAL_BACKUP_PAGE_DOCS=12;
// v5.0: 백업은 컬렉션 4개를 동시에 읽는다(컬렉션 안 페이지 순서는 그대로).
// 너무 높이면 Firestore 동시 요청과 메모리가 늘어나므로 4로 제한한다.
const OPERATIONAL_BACKUP_CONCURRENCY=4;
// v4.82: 대용량 미수거래 이력은 페이지를 작게 읽어 UI/메모리 급증을 완화합니다.
const OPERATIONAL_BACKUP_AR_PAGE_DOCS=16;  // v4.85: 현재 버전 이력만 16개 단위로 조회해 왕복 횟수 감소
const OPERATIONAL_BACKUP_AR_WEEK_PAGE_DOCS=6;
// v4.85: 백업 완료 보고서의 거래이력 통계. 실제 데이터는 별도의 상주 배열로 복사하지 않는다.
async function backupActiveArHistoryInfo(){
  const snap=await userCol('settings').doc('arHistoryMeta').get();
  if(!snap.exists){
    // 메타가 사라졌는데 이력 문서만 남은 손상/이행 상태에서는 무조건 빈 백업을 만들지 않는다.
    const probe=await userCol('arHistoryChunks').limit(1).get();
    if(!probe.empty)throw new Error('미수 거래이력 메타가 없으나 서버에 이력 문서가 있습니다. 백업을 중단했습니다. 미수 거래이력 진단으로 확인해 주세요.');
    return {version:'',expectedRows:0,salesCount:0,paymentCount:0};
  }
  const data=snap.data()||{},version=String(data.version||'');
  if(!version)throw new Error('현재 미수 거래이력의 버전 정보가 비어 있습니다. 안전을 위해 백업을 중단했습니다.');
  const salesCount=Number(data.salesCount),paymentCount=Number(data.paymentCount);
  if(!Number.isSafeInteger(salesCount)||!Number.isSafeInteger(paymentCount)||salesCount<0||paymentCount<0)
    throw new Error('미수 거래이력 건수 정보가 올바르지 않습니다. 안전을 위해 백업을 중단했습니다.');
  return {version,expectedRows:salesCount+paymentCount,salesCount,paymentCount};
}
async function backupArHistoryCount(query){
  // Firestore 집계 쿼리는 실제 거래 160건이 담긴 문서를 다운로드하지 않는다.
  if(typeof query.count!=='function')throw new Error('현재 브라우저의 Firebase SDK가 문서 수 집계(count)를 지원하지 않습니다. 전체 데이터를 불러오지 않고 진단을 중단합니다.');
  const snap=await query.count().get(),count=Number(snap.data()?.count);
  if(!Number.isSafeInteger(count)||count<0)throw new Error('서버에서 정확한 문서 수를 받지 못했습니다.');
  return count;
}
async function diagnoseArHistoryV485(){
  const btn=$('diagnoseArHistoryBtn'),el=$('arHistoryDiagnostics');
  if(!user){alert('로그인 후 진단해 주세요.');return}
  if(btn)btn.disabled=true;
  if(el)el.textContent='현재/과거 거래이력 문서 수 확인 중… 거래자료 다운로드 없음';
  try{
    const t0=performance.now();
    const metaSnap=await userCol('settings').doc('arHistoryMeta').get();
    const meta=metaSnap.exists?(metaSnap.data()||{}):null;
    const version=String(meta?.version||'');
    const col=userCol('arHistoryChunks');
    // count() 결과는 거래자료 페이로드를 전송하지 않으며 서버에 쓰기도 하지 않는다.
    const [total,active,weeks,weekChunks,actions,customers]=await Promise.all([
      backupArHistoryCount(col),
      version?backupArHistoryCount(col.where('version','==',version)):Promise.resolve(0),
      backupArHistoryCount(userCol('arWeeks')),
      backupArHistoryCount(userCol('arWeekChunks')),
      backupArHistoryCount(userCol('arWeekActions')),
      backupArHistoryCount(userCol('arCustomerSettings'))
    ]);
    if(active>total)throw new Error('현재 버전 문서 수가 전체보다 많습니다. 결과를 다시 확인해 주세요.');
    const stale=total-active;
    const text=`미수 거래이력: 전체 ${total.toLocaleString()}문서 / 현재 사용 ${active.toLocaleString()}문서 / 이전·미사용 ${stale.toLocaleString()}문서
주간 정리목록 ${weeks.toLocaleString()}문서 · 주간 결과표 ${weekChunks.toLocaleString()}문서 · 수기 체크/메모 ${actions.toLocaleString()}문서 · 거래처별 설정 ${customers.toLocaleString()}문서
현재 이력 ${Number(meta?.salesCount||0).toLocaleString()}건 판매 + ${Number(meta?.paymentCount||0).toLocaleString()}건 입금 · 진단 ${(performance.now()-t0)/1000<0.1?'<0.1':((performance.now()-t0)/1000).toFixed(1)}초
백업은 현재 ${active.toLocaleString()}문서만 포함 · 오래된 문서는 서버에서 삭제하지 않음`;
    if(el)el.textContent=text;
    setDataSafetyStatus('✓ 미수 거래이력 진단 완료 · 현재 '+active.toLocaleString()+'문서 / 과거 '+stale.toLocaleString()+'문서 · 서버 데이터 변경 없음','saved');
  }catch(e){
    if(el)el.textContent='진단 실패: '+(e?.message||e);
    setDataSafetyStatus('미수 거래이력 진단 실패: '+(e?.message||e),'error');
  }finally{if(btn)btn.disabled=false}
}
let operationalBackupRunning=false;
let operationalBackupCancelRequested=false;
function backupPageSizeFor(name){return name==='arHistoryChunks'?OPERATIONAL_BACKUP_AR_PAGE_DOCS:name==='arWeekChunks'?OPERATIONAL_BACKUP_AR_WEEK_PAGE_DOCS:OPERATIONAL_BACKUP_PAGE_DOCS}
function backupThrowIfCanceled(){
  if(operationalBackupCancelRequested){const e=new Error('사용자가 백업을 중단했습니다. 서버 자료는 변경되지 않았습니다.');e.code='BACKUP_CANCELLED';throw e}
}
function backupYieldToBrowser(){return new Promise(resolve=>setTimeout(resolve,0))}
function backupFailureMessage(e,prefix){
  if(e?.code==='BACKUP_CANCELLED'){setDataSafetyStatus('백업 중단 완료 · 서버 데이터 변경 없음');return}
  setDataSafetyStatus(prefix+': '+(e?.message||e),'error');
}
