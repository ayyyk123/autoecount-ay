/* js/04-backup-restore.js — ZIP 백업 다운로드 · 백업 복원
   구 index.html 인라인 스크립트 L1162~L1473 (실행 순서 유지용 파일) */
async function downloadOperationalBackup(reason='백업 데이터 다운로드',categoryIds=null){
  if(!user)throw new Error('로그인이 필요합니다.');
  if(typeof JSZip==='undefined')throw new Error('ZIP 백업 모듈을 찾지 못했습니다. 페이지를 새로고침해 주세요.');
  const scope=operationalBackupScope(categoryIds);
  if(operationalBackupRunning)throw new Error('이미 백업 진행 중입니다. 완료하거나 백업 중단을 눌러 주세요.');
  operationalBackupRunning=true;
  operationalBackupCancelRequested=false;
  const cancelButton=$('cancelOperationalBackupBtn');
  if(cancelButton)cancelButton.style.display='';
  if($('downloadBackupDataBtn'))$('downloadBackupDataBtn').disabled=true;
  if($('downloadSelectedBackupDataBtn'))$('downloadSelectedBackupDataBtn').disabled=true;
  try{
  const scopeText=scope.full?'전체':scope.categories.map(c=>c.label).join('·');
  setDataSafetyStatus(`${scopeText} 운영데이터 ZIP 백업 준비 중…`);
  const zip=new JSZip();
  const d=new Date(),stamp=`${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}_${String(d.getHours()).padStart(2,'0')}${String(d.getMinutes()).padStart(2,'0')}`;
  const manifest={schemaVersion:OPERATIONAL_BACKUP_ZIP_SCHEMA,app:'autoecount-ay',format:'operational-backup-zip',appVersion:'v4.95',createdAtIso:d.toISOString(),createdAtMs:d.getTime(),reason,
    selection:{mode:scope.full?'full':'partial',categoryIds:scope.categoryIds},
    collections:{},counts:{},parts:[],localStorage:{},settingsScopeIds:scope.full?null:[...scope.settingsIds],
    notes:{scope:scope.full?'기존 백업 범위의 전체 운영데이터':'선택한 메뉴의 기존 운영 백업 범위',excluded:'매출변환 작업 원본 Excel/Firestore job 원본 청크, 과거 수동저장본 및 현재 사용하지 않는 미수 거래이력 버전은 제외(서버 데이터는 유지)'},
    metrics:{collections:{},groups:[],zipMs:0}};
  for(const key of scope.localKeys){
    try{const v=localStorage.getItem(key);if(v!==null)manifest.localStorage[key]=v}catch(e){}
  }
  // v4.85: 최신 거래이력 버전만 안전하게 백업. 서버에 오래된 버전이 남아 있어도 읽지 않는다.
  const arHistoryInfo=scope.collections.includes('arHistoryChunks')?await backupActiveArHistoryInfo():null;
  if(arHistoryInfo){manifest.metrics.arHistory={version:arHistoryInfo.version,expectedRows:arHistoryInfo.expectedRows,archivedRows:0,activeOnly:true}}
  let partTotal=0;
  // v5.0: 컬렉션 조회를 제한된 동시성으로 병렬 실행한다(모든 조회는 읽기 전용).
  // 컬렉션 안의 페이지 조회는 순서 보장을 위해 그대로 순차로 이어가고,
  // 조각/카운트는 순차 백업과 똑같은 순서로 아래에서 조립한다.
  for(const name of scope.collections){
    manifest.collections[name]=[];manifest.counts[name]=0;
    manifest.metrics.collections[name]={documents:0,bytes:0,readMs:0,pages:0};
  }
  let workerError=null,finishedCollections=0;
  const readOneCollection=async name=>{
    backupThrowIfCanceled();
    const stat=manifest.metrics.collections[name],parts=[];
    let partIndex=0,documents=0,archivedRows=0;
    // JSON 조각 단위로 저장하여 거대한 문자열/메모리 사용을 피합니다.
    const addPart=async rows=>{
      if(!rows.length)return;
      const json=JSON.stringify(rows),file=`collections/${name}/part_${String(partIndex).padStart(5,'0')}.json`;
      const sha256=await sha256Text(json);
      // JSZip에 큰 JS 문자열을 계속 보관하지 않고 Blob을 전달해 힙 점유를 완화합니다.
      // v5.0: Blob을 넘길 때는 binary:true 여야 한다. binary:false는 '문자열'로 읽어
      //        ZIP 압축 중 e.charCodeAt 오류로 멈춘다(백업이 끝나지 않던 원인).
      zip.file(file,new Blob([json],{type:'application/json'}),{binary:true,compression:'DEFLATE'});
      parts.push({file,count:rows.length,sha256});
      documents+=rows.length;
      stat.bytes+=new TextEncoder().encode(json).byteLength;
      partIndex++;
    };
    const report=detail=>setDataSafetyStatus(`${scopeText} 백업 읽는 중… 완료 ${finishedCollections}/${scope.collections.length} · ${detail} · 서버 데이터 읽기 전용`);
    if(name==='settings'&&!scope.full){
      // 선택 백업 시 공동 settings의 다른 메뉴 설정은 읽지 않습니다.
      const ids=[...scope.settingsIds];
      let rows=[];
      for(const id of ids){
        if(workerError)return {name,parts,archivedRows};
        const t0=performance.now(),snap=await userCol('settings').doc(id).get();
        stat.readMs+=performance.now()-t0;stat.pages++;
        if(snap.exists)rows.push({id:snap.id,data:backupSerializeValue(snap.data()||{})});
        if(rows.length>=OPERATIONAL_BACKUP_PAGE_DOCS){await addPart(rows);rows=[]}
        report(`${name} ${documents.toLocaleString()}건 · ${backupByteText(stat.bytes)} · ${stat.pages}회 조회`);
        backupThrowIfCanceled();
        await backupYieldToBrowser();
      }
      if(rows.length)await addPart(rows);
    }else{
      let lastDoc=null;
      for(;;){
        backupThrowIfCanceled();
        if(workerError)return {name,parts,archivedRows};
        // 미수 거래이력은 settings/arHistoryMeta.version으로 실제 로딩되는 데이터만 조회.
        // 구버전이나 중도 실패 때 남은 문서를 전부 읽는 기존 병목을 제거한다.
        if(name==='arHistoryChunks'&&!arHistoryInfo?.version)break;
        let query=userCol(name);
        if(name==='arHistoryChunks')query=query.where('version','==',arHistoryInfo.version);
        query=query.orderBy(firebase.firestore.FieldPath.documentId()).limit(backupPageSizeFor(name));
        if(lastDoc)query=query.startAfter(lastDoc);
        const t0=performance.now(),snap=await query.get();
        stat.readMs+=performance.now()-t0;stat.pages++;
        if(snap.empty)break;
        const rows=snap.docs.filter(x=>!(name==='settings'&&x.id==='latestDataSave')).map(x=>({id:x.id,data:backupSerializeValue(x.data()||{})}));
        if(name==='arHistoryChunks'){
          for(const row of rows){
            if(String(row.data.version||'')!==arHistoryInfo.version||!Array.isArray(row.data.rows))
              throw new Error('미수 거래이력 버전/형식 검증 실패: '+row.id);
            archivedRows+=row.data.rows.length;
          }
        }
        await addPart(rows);
        lastDoc=snap.docs[snap.docs.length-1];
        report(`${name} ${documents.toLocaleString()}건 · ${backupByteText(stat.bytes)} · ${stat.pages}회 조회`);
        backupThrowIfCanceled();
        await backupYieldToBrowser();
        if(snap.size<backupPageSizeFor(name))break;
      }
    }
    stat.documents=documents;
    finishedCollections++;
    report(`${name} ${documents.toLocaleString()}건 · ${backupByteText(stat.bytes)} · 서버조회 ${backupTimeText(stat.readMs)}`);
    return {name,parts,archivedRows};
  };
  const collectionResults=new Array(scope.collections.length);
  let nextCollection=0;
  const runBackupWorker=async()=>{
    for(;;){
      if(workerError)return;
      const index=nextCollection++;
      if(index>=scope.collections.length)return;
      try{
        collectionResults[index]=await readOneCollection(scope.collections[index]);
      }catch(e){
        workerError=e;throw e;
      }
    }
  };
  const workerCount=Math.max(1,Math.min(OPERATIONAL_BACKUP_CONCURRENCY,scope.collections.length));
  await Promise.all(Array.from({length:workerCount},runBackupWorker));
  if(workerError)throw workerError;
  // 순차 백업과 같은 순서(컬렉션 순서 → 조각 순서)로 manifest를 조립한다.
  for(const result of collectionResults){
    manifest.collections[result.name]=result.parts.map(x=>x.file);
    manifest.counts[result.name]=result.parts.reduce((n,x)=>n+x.count,0);
    for(const part of result.parts)manifest.parts.push({collection:result.name,file:part.file,count:part.count,sha256:part.sha256});
    partTotal+=result.parts.length;
    if(result.name==='arHistoryChunks'&&manifest.metrics.arHistory)manifest.metrics.arHistory.archivedRows=result.archivedRows;
  }
  if(scope.collections.includes('arHistoryChunks')&&manifest.metrics.arHistory&&manifest.metrics.arHistory.archivedRows!==arHistoryInfo.expectedRows)
    throw new Error(`미수 거래이력 일부가 누락되어 백업을 중단했습니다. 정상 ${arHistoryInfo.expectedRows.toLocaleString()}건 / 실제 ${manifest.metrics.arHistory.archivedRows.toLocaleString()}건. 서버 원본은 변경되지 않았습니다.`);
  // 메뉴별 데이터 저장소별로 집계합니다. settings는 여러 메뉴가 쓰는 공통 저장소이므로 별도 분리합니다.
  for(const cat of scope.categories){
    const cols=cat.collections.filter(n=>scope.collections.includes(n));
    manifest.metrics.groups.push({id:cat.id,label:cat.label,collections:cols.length,
      bytes:cols.reduce((sum,n)=>sum+(manifest.metrics.collections[n]?.bytes||0),0),
      readMs:cols.reduce((sum,n)=>sum+(manifest.metrics.collections[n]?.readMs||0),0),
      documents:cols.reduce((sum,n)=>sum+(manifest.metrics.collections[n]?.documents||0),0)});
  }
  if(scope.collections.includes('settings')){
    const st=manifest.metrics.collections.settings;
    manifest.metrics.groups.push({id:'shared',label:'공통설정',collections:1,bytes:st.bytes,readMs:st.readMs,documents:st.documents});
  }
  if(arHistoryInfo){
    // 백업 도중 다른 PC가 새 입금 자료를 동기화했다면 구/신버전이 섞인 ZIP을 만들지 않는다.
    const after=await userCol('settings').doc('arHistoryMeta').get();
    const latest=after.exists?(after.data()||{}):null;
    if(String(latest?.version||'')!==arHistoryInfo.version||Number(latest?.salesCount||0)+Number(latest?.paymentCount||0)!==arHistoryInfo.expectedRows)
      throw new Error('백업 진행 중 다른 PC에서 미수 거래이력이 갱신되어 중단했습니다. 다시 백업해 주세요.');
  }
  zip.file('manifest.json',JSON.stringify(manifest));
  backupThrowIfCanceled();
  setDataSafetyStatus(`ZIP 압축 준비 중… ${partTotal.toLocaleString()}개 조각 · 원본 변경 없음`);
  await backupYieldToBrowser();
  const zt=performance.now();
  let lastZipProgress=-1;
  const blob=await zip.generateAsync({type:'blob',compression:'DEFLATE',compressionOptions:{level:1},streamFiles:true},meta=>{
    const pct=Math.floor(Number(meta.percent||0));
    if(pct>=lastZipProgress+5){lastZipProgress=pct;setDataSafetyStatus(`ZIP 압축 중… ${pct}% · ${partTotal.toLocaleString()}개 조각 · 원본 변경 없음`)}
  });
  manifest.metrics.zipMs=performance.now()-zt;
  backupThrowIfCanceled();
  // ZIP 압축시간은 화면에만 표시되며 내부 manifest에는 압축 전 통계가 저장됩니다.
  const url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download=`매출자동화_${scope.full?'전체백업':scope.categories.map(c=>c.label).join('_')+'_선택백업'}_${stamp}.zip`;
  document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
  showBackupPerformance(manifest);
  setDataSafetyStatus(`✓ ${scopeText} 백업 ZIP 생성 완료 · ${stamp} · ${partTotal.toLocaleString()}개 조각 · ${backupSummaryText(manifest)} · 다운로드 폴더를 확인해 주세요.`,'saved');
  return manifest;
  }finally{
    operationalBackupRunning=false;
    operationalBackupCancelRequested=false;
    const cancelButton=$('cancelOperationalBackupBtn');
    if(cancelButton)cancelButton.style.display='none';
    if($('downloadBackupDataBtn'))$('downloadBackupDataBtn').disabled=false;
    if($('downloadSelectedBackupDataBtn'))$('downloadSelectedBackupDataBtn').disabled=false;
  }
}


// 복원할 때는 모든 ZIP 조각/개수/해시를 미리 검사하여 손상된 백업으로 덮어쓰지 않습니다.
async function restoreOperationalBackupArchive(file){
  if(!user)throw new Error('로그인이 필요합니다.');
  if(typeof JSZip==='undefined')throw new Error('ZIP 모듈을 찾지 못했습니다.');
  setDataSafetyStatus('ZIP 백업파일 무결성 검증 중…');
  const zip=await JSZip.loadAsync(file,{checkCRC32:true});
  const manifestFile=zip.file('manifest.json');
  if(!manifestFile)throw new Error('ZIP 백업에 manifest.json이 없습니다.');
  const manifest=JSON.parse(await manifestFile.async('string'));
  if(manifest.app!=='autoecount-ay'||Number(manifest.schemaVersion)!==OPERATIONAL_BACKUP_ZIP_SCHEMA||manifest.format!=='operational-backup-zip')throw new Error('지원하지 않는 ZIP 백업 형식입니다.');
  const isPartial=manifest.selection?.mode==='partial';
  const scope=operationalBackupScope(isPartial?manifest.selection.categoryIds:null);
  // v4.80 이전 ZIP에는 추가 5개 저장소가 없으므로 이전 범위만 복원합니다.
  // 없던 저장소를 빈 것으로 간주해 삭제하지 않습니다.
  if(!manifest.selection){scope.collections=[...OPERATIONAL_BACKUP_COLLECTIONS]}
  if(isPartial&&scope.full)throw new Error('선택 백업파일의 메뉴 정보가 올바르지 않습니다.');
  if(manifest.selection?.mode&&!['full','partial'].includes(manifest.selection.mode))throw new Error('알 수 없는 백업 범위입니다.');
  const allowed=new Set(scope.collections),parts=manifest.parts||[],validated=new Map(),validatedIds=new Map();
  if(!Array.isArray(parts)||!manifest.collections||!manifest.counts)throw new Error('ZIP 백업 구성 정보가 없습니다.');
  for(const name of scope.collections){validated.set(name,[]);validatedIds.set(name,new Set())}
  if(Object.keys(manifest.collections).some(k=>!allowed.has(k))||Object.keys(manifest.counts).some(k=>!allowed.has(k)))throw new Error('선택 범위에 없는 데이터가 백업파일에 포함되어 있습니다.');
  const seenPaths=new Set();
  for(let i=0;i<parts.length;i++){
    const part=parts[i];
    if(!part||!allowed.has(part.collection)||typeof part.file!=='string'||!/^collections\/[A-Za-z0-9]+\/part_[0-9]{5}\.json$/.test(part.file)||!part.file.startsWith(`collections/${part.collection}/`)||seenPaths.has(part.file)||!manifest.collections[part.collection]?.includes(part.file))throw new Error('ZIP 백업 조각 목록이 올바르지 않습니다.');
    seenPaths.add(part.file);
    const entry=zip.file(part.file);
    if(!entry)throw new Error('백업 조각이 누락되었습니다: '+part.file);
    const json=await entry.async('string');
    if((await sha256Text(json))!==part.sha256)throw new Error('백업 조각 손상/해시 불일치: '+part.file);
    const rows=JSON.parse(json);
    if(!Array.isArray(rows)||rows.length!==part.count||rows.some(r=>!r||typeof r.id!=='string'||!r.data||typeof r.data!=='object'))throw new Error('백업 데이터 형식이 올바르지 않습니다: '+part.file);
    const ids=validatedIds.get(part.collection);
    for(const r of rows){
      if(ids.has(r.id))throw new Error('백업파일에 중복 문서가 있습니다: '+part.collection+'/'+r.id);
      if(isPartial&&part.collection==='settings'&&!scope.settingsIds.has(r.id))throw new Error('선택하지 않은 메뉴의 설정 데이터가 포함되어 있습니다: '+r.id);
      ids.add(r.id);
    }
    validated.get(part.collection).push(part.file);
    setDataSafetyStatus(`ZIP 백업 검사 중… ${i+1}/${parts.length}개 조각`);
  }
  for(const name of scope.collections){
    const expected=manifest.collections[name],listed=validated.get(name);
    if(!Array.isArray(expected)||expected.length!==listed.length||expected.some(p=>!listed.includes(p)))throw new Error(`${name} 백업 조각이 누락되었습니다.`);
    if(validatedIds.get(name).size!==Number(manifest.counts[name]))throw new Error(`${name} 백업 건수가 일치하지 않습니다.`);
  }
  const when=new Date(Number(manifest.createdAtMs||0)),whenText=Number.isNaN(when.getTime())?'알 수 없음':when.toLocaleString('ko-KR');
  const area=scope.full?'전체 운영데이터':scope.categories.map(c=>c.label).join('·');
  if(!confirm(`${file.name}을 복원할까요?\n백업 시각: ${whenText}\n복원 범위: ${area}\n${backupSummaryText(manifest)}\n\n${scope.full?'전체 운영데이터':'선택된 메뉴의 데이터만'} 백업 시점으로 교체합니다. ${scope.full?'':'다른 메뉴는 변경하지 않습니다. '}먼저 복원 직전 현재 상태를 동일한 범위의 ZIP으로 내려받습니다.`))return false;
  if(prompt('복원을 진행하려면 정확히 "복원"이라고 입력해 주세요.')!=='복원')return false;
  await downloadOperationalBackup('ZIP 복원 직전 자동 백업',scope.full?null:scope.categoryIds);
  if(!confirm('복원 직전 백업 ZIP이 실제 다운로드 폴더에 저장되었나요? 파일을 확인하지 않았다면 "취소"를 선택하세요.'))return false;
  setDataSafetyStatus(`${area} 백업파일을 Firebase에 복원하는 중…`);
  for(const name of scope.collections){
    const keep=validatedIds.get(name);
    const col=userCol(name);
    let existing;
    if(isPartial&&name==='settings'){
      // v4.85 백업은 저장 대상 설정 문서 ID를 manifest에 명시한다.
      // 구버전 메뉴별 ZIP에 없던 arRetentionV484 설정은 복원할 때 임의 삭제하지 않는다.
      const priorIds=Array.isArray(manifest.settingsScopeIds)?manifest.settingsScopeIds:
        [...scope.settingsIds].filter(id=>id!=='arRetentionV484');
      if(priorIds.some(id=>!scope.settingsIds.has(id)))throw new Error('백업의 설정 문서 범위가 올바르지 않습니다.');
      existing=await Promise.all(priorIds.map(id=>col.doc(id).get()));
    }else{
      existing=(await col.get()).docs;
    }
    const preserve=new Set(name==='settings'?['latestDataSave']:[]);
    const deletes=existing.filter(d=>d.exists!==false&&!preserve.has(d.id)&&!keep.has(d.id));
    for(let p=0;p<deletes.length;p+=200){const batch=db.batch();for(const d of deletes.slice(p,p+200))batch.delete(d.ref);await batch.commit()}
    for(const partPath of manifest.collections[name]){
      const rows=JSON.parse(await zip.file(partPath).async('string'));
      for(let p=0;p<rows.length;p+=200){
        const batch=db.batch();
        for(const r of rows.slice(p,p+200)){
          if(name==='settings'&&r.id==='latestDataSave')continue;
          batch.set(col.doc(r.id),backupDeserializeValue(r.data));
        }
        await batch.commit();
      }
    }
  }
  for(const key of scope.localKeys){
    try{if(Object.prototype.hasOwnProperty.call(manifest.localStorage||{},key))localStorage.setItem(key,String(manifest.localStorage[key]))}catch(e){}
  }
  await loadCloudData();await loadLatestDataSaveStatus();
  showBackupPerformance(manifest);
  setDataSafetyStatus(`✓ ${area} ZIP 복원 완료 · 백업시각 ${whenText}`,'saved');
  return true;
}
async function loadSnapshotPackage(snapshotId){
  if(!snapshotId)throw new Error('저장본 ID가 없습니다.');
  const root=userCol('manualSnapshots').doc(snapshotId);
  const meta=await root.get();
  if(!meta.exists)throw new Error('해당 최신자료 저장본을 찾지 못했습니다.');
  const snap=await root.collection('chunks').orderBy('index').get();
  const text=snap.docs.map(d=>String((d.data()||{}).text||'')).join('');
  const pkg=JSON.parse(text);
  await verifyBackupPackage(pkg);
  return pkg;
}
async function replaceCollectionFromBackup(name,rows){
  const col=userCol(name);
  const existing=await col.get();
  const preserve=new Set(name==='settings'?['latestDataSave']:[]);
  const keep=new Set((rows||[]).map(r=>String(r.id)));
  const deletes=existing.docs.filter(d=>!preserve.has(d.id)&&!keep.has(d.id));
  for(let p=0;p<deletes.length;p+=350){
    const batch=db.batch();
    deletes.slice(p,p+350).forEach(d=>batch.delete(d.ref));
    await batch.commit();
  }
  for(let p=0;p<(rows||[]).length;p+=350){
    const batch=db.batch();
    for(const r of rows.slice(p,p+350)){
      if(name==='settings'&&r.id==='latestDataSave')continue;
      batch.set(col.doc(String(r.id)),backupDeserializeValue(r.data||{}));
    }
    await batch.commit();
  }
}
async function restoreOperationalBackupPackage(pkg,sourceLabel='백업파일'){
  await verifyBackupPackage(pkg);
  const when=new Date(Number(pkg.createdAtMs||Date.parse(pkg.createdAtIso)||0));
  const whenText=Number.isNaN(when.getTime())?'알 수 없음':formatMasterUpdateTime(when.getTime());
  const summary=backupSummaryText(pkg);
  if(!confirm(`${sourceLabel}을 복원할까요?\n\n백업시각: ${whenText}\n${summary}\n\n복원 직전 현재 상태도 자동으로 별도 저장합니다.`))return false;
  const word=prompt('실수 방지를 위해 아래 칸에 정확히 "복원"이라고 입력해 주세요.');
  if(word!=='복원')return false;

  setDataSafetyStatus('복원 직전 현재자료 안전저장 중…');
  await saveManualDataSnapshot('복원 직전 자동백업');

  setDataSafetyStatus('운영데이터 복원 중…');
  for(const name of OPERATIONAL_BACKUP_COLLECTIONS){
    if(!Object.prototype.hasOwnProperty.call(pkg.collections||{},name))continue;
    await replaceCollectionFromBackup(name,pkg.collections[name]||[]);
  }
  for(const key of OPERATIONAL_BACKUP_LOCAL_KEYS){
    try{
      if(Object.prototype.hasOwnProperty.call(pkg.localStorage||{},key))localStorage.setItem(key,String(pkg.localStorage[key]));
    }catch(e){}
  }
  await loadCloudData();
  await loadLatestDataSaveStatus();
  setDataSafetyStatus(`✓ 복원 완료 · 백업시점 ${whenText}`,'saved');
  return true;
}
async function restoreOperationalBackupFile(file){
  if(!file)throw new Error('복원할 ZIP 또는 JSON 백업파일을 선택해 주세요.');
  if(/\.zip$/i.test(file.name||''))return restoreOperationalBackupArchive(file);
  let pkg;
  try{pkg=JSON.parse(await file.text())}
  catch(e){throw new Error('백업 JSON 파일을 읽을 수 없습니다.')}
  return restoreOperationalBackupPackage(pkg,file.name);
}
async function restoreLatestManualSnapshot(){
  if(!user)throw new Error('로그인이 필요합니다.');
  const latest=await userCol('settings').doc('latestDataSave').get();
  if(!latest.exists)throw new Error('최근 수동 저장본이 없습니다.');
  const d=latest.data()||{};
  const pkg=await loadSnapshotPackage(d.snapshotId);
  return restoreOperationalBackupPackage(pkg,`최근 저장본 (${formatMasterUpdateTime(d.savedAtMs)})`);
}
