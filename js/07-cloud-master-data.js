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
  const [is,as,cas,vs,cm]=await Promise.all([
    userCol('items').get(),
    userCol('itemAliases').get(),
    userCol('customerAliases').get(),
    userCol('vatRules').get(),
    loadCustomerMasterFromFirebase()
  ]);
  cloud.customers=cm.entries||[];
  cloud.customerMasterMeta=cm.meta||null;
  cloud.items=is.docs.map(d=>d.data());
  cloud.aliases=new Map(as.docs.map(d=>[norm(d.data().alias),d.data()]));
  renderItemRuleManager();
  cloud.customerAliases=new Map(cas.docs.map(d=>[norm(d.data().alias),d.data()]));
  cloud.vatRules=new Map(vs.docs.map(d=>[norm(d.data().customer),d.data().mode]));
  rebuildCloudMaps();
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

async function importCustomers(){
  try{
    if(!selectedFiles.customer.length)throw new Error('최신 전체 거래처리스트 파일을 선택해 주세요.');
    if(!user)throw new Error('로그인이 필요합니다.');
    const file=selectedFiles.customer[selectedFiles.customer.length-1];
    $('statusBox').innerHTML='<p>거래처 기준정보 업데이트 중...</p>';
    const entries=parseCustomerEntries(await readWb(file));
    if(!entries.length)throw new Error('거래처리스트에서 거래처를 찾지 못했습니다.');
    await saveCustomerMasterToFirebase(entries,file.name);
    cloud.customers=entries;
    rebuildCustomerMapsFromEntries(entries);
    updateMasterStats();
    $('statusBox').innerHTML=`<p class="ok">✓ 거래처 기준정보 ${entries.length.toLocaleString()}개를 <b>${esc(file.name)}</b> 기준으로 업데이트했습니다.</p>`;
  }catch(e){showError(e)}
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

