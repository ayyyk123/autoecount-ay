/* js/07-cloud-master-data.js — Firebase 기준정보 로드·업로드(거래처/품목)
   구 index.html 인라인 스크립트 L1699~L1935 (실행 순서 유지용 파일) */
async function loadCustomerMasterFromFirebase(){
  const metaSnap=await userCol('settings').doc('customerMaster').get();
  if(!metaSnap.exists)return {meta:null,entries:[]};
  const meta=metaSnap.data()||{};
  const version=String(meta.version||'');
  if(!version)return {meta,entries:[]};
  const snap=await userCol('customerMasterChunks').get();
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
  // 기존에 저장된 규칙 중 그룹명을 설정하지 않은 거래처는 서버에서도 정리한다.
  try{await pruneUngroupedCustomerAliases()}catch(e){console.error('그룹 미설정 거래처규칙 정리 실패',e);showCustomerNotice('거래처규칙 정리 확인', ['그룹 미설정 규칙의 서버 삭제가 완료되지 않았습니다. 다시 로그인하거나 거래처리스트 업데이트를 실행해 주세요.'])}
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
function confirmCustomerMasterUpdate(fileName,diffs){
  if(!diffs.length)return Promise.resolve(true);
  if(customerUpdatePreviewOpen)return Promise.resolve(false);
  const modal=$('customerUpdatePreviewModal'),list=$('customerUpdatePreviewList'),summary=$('customerUpdatePreviewSummary');
  if(!modal||!list||!summary)throw new Error('거래처 변경사항 확인창을 찾지 못했습니다. 규칙을 보호하기 위해 업데이트하지 않았습니다.');
  const count={};for(const d of diffs)count[d.category]=(count[d.category]||0)+1;
  summary.textContent=`${fileName} · 기존 규칙과 다른 거래처 ${diffs.length.toLocaleString()}건 (${Object.entries(count).map(([k,v])=>k+' '+v+'건').join(' · ')})`;
  // 텍스트는 HTML로 실행하지 않고 특수문자를 이스케이프해 표시한다.
  list.innerHTML=`<table class="customerUpdateReviewTable"><thead><tr><th>장끼명 / 변경항목</th><th>현재 저장된 정보</th><th>새 거래처리스트 정보</th></tr></thead><tbody>${diffs.slice(0,250).map(d=>`<tr><td><b>${esc(d.key)}</b><small>${esc(d.category)} · ${esc(d.reasons)}</small></td><td>${esc(d.oldText)}</td><td>${esc(d.newText)}</td></tr>`).join('')}</tbody></table>${diffs.length>250?`<p class="rulesHint">변경사항 ${diffs.length}건 중 250건만 표시합니다. 모든 변경사항은 승인 시 함께 적용됩니다.</p>`:''}`;
  const apply=$('customerUpdatePreviewApply'),cancel=$('customerUpdatePreviewCancel');
  const prior=document.activeElement;
  customerUpdatePreviewOpen=true;modal.hidden=false;cancel.focus();
  return new Promise(resolve=>{
    const finish=ok=>{
      customerUpdatePreviewOpen=false;modal.hidden=true;
      apply.removeEventListener('click',yes);cancel.removeEventListener('click',no);document.removeEventListener('keydown',key);
      prior?.focus?.();resolve(ok);
    };
    const yes=()=>finish(true),no=()=>finish(false),key=e=>{if(e.key==='Escape'){e.preventDefault();finish(false)}};
    apply.addEventListener('click',yes);cancel.addEventListener('click',no);document.addEventListener('keydown',key);
  });
}
async function importCustomers(){
  if(customerImportActive)return;
  customerImportActive=true;
  try{
    if(!selectedFiles.customer.length)throw new Error('최신 전체 거래처리스트 파일을 선택해 주세요.');
    if(!user)throw new Error('로그인이 필요합니다.');
    const file=selectedFiles.customer[selectedFiles.customer.length-1];
    $('statusBox').innerHTML='<p>거래처 기준정보 업데이트 중...</p>';
    const entries=parseCustomerEntries(await readWb(file));
    if(!entries.length)throw new Error('거래처리스트에서 거래처를 찾지 못했습니다.');
    const diffs=customerMasterRuleDiffs(entries);
    if(diffs.length&&!await confirmCustomerMasterUpdate(file.name,diffs)){
      $('statusBox').innerHTML='<p>거래처 업데이트를 취소했어. 기존 규칙과 거래처리스트는 그대로 유지돼.</p>';
      return;
    }
    // 저장 전 기존 규칙의 현재 코드와 적용일을 기록한다.
    const before=new Map();
    const oldNames=new Set([...(cloud.customerMaps?.jangki?.keys?.()||[]),...(cloud.customerAliases?.keys?.()||[])]);
    for(const c of cloud.runtimeCustomers||[])if(!norm(c.jangkiName)&&norm(c.name))oldNames.add(norm(c.name));
    for(const key of oldNames){
      const alias=cloud.customerAliases?.get(key);
      if(alias?.disabled)continue;
      before.set(key,{result:resolveCustomerAtDate(cloud.customerMaps,key),alias});
    }
    await saveCustomerMasterToFirebase(entries,file.name);
    cloud.customers=entries;
    rebuildCustomerMapsFromEntries(entries);
    const removedRules=await pruneUngroupedCustomerAliases();
    const changed=[],warnings=[],salesWarnings=[],updates=[];
    for(const [key,old] of before){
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
    $('statusBox').innerHTML=`<p class="ok">✓ 거래처 기준정보 ${entries.length.toLocaleString()}개를 <b>${esc(file.name)}</b> 기준으로 업데이트했습니다. · 그룹 미설정 규칙 삭제 ${removedRules}건 · 코드 변경 ${changed.length}건 · 확인 필요 ${warnings.length+salesWarnings.length}건</p>`;
    // 변경 내용은 업데이트 승인 전에 한 번만 보여준다. 장끼 파일에만 있는 불일치는 별도 통지한다.
    if(salesWarnings.length)showCustomerNotice('매출변환 시 확인할 사항',salesWarnings.map(x=>'확인 필요: '+x));
  }catch(e){showError(e)}finally{customerImportActive=false}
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

