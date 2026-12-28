/* js/24-job-manager.js — 매출변환 작업 목록/저장 · 불러오기
   구 index.html 인라인 스크립트 L9712~L10328 (실행 순서 유지용 파일) */
function finishRender(){
  const issues=state.issues||[],salesRows=state.salesRows||[],cashRows=state.cashRows||[],vatPending=state.vatPending||[],meta=state.meta||{},unclassifiedFiles=meta.unclassifiedFiles||[];
  const d=dedupeIssues(issues),custN=d.filter(x=>x.type.includes('거래처')&&x.type!=='S/P·SP 거래처 매출 입력선택').length,itemN=d.filter(x=>x.type.startsWith('품목')).length,receiptPending=receiptConfirmationPendingCount();
  renderDailySalesTop(state.settlementDayTotals||[]);renderSettlementSummaries(state.settlementSummaries||[],state.settlementDayTotals||[]);renderReceiptSummary(state.cashReceiptRows||[],state.receiptWarnings||[]);$('stats').classList.remove('hidden');$('sSales').textContent=salesRows.length;$('sCash').textContent=cashRows.length;$('sVat').textContent=vatPending.length;$('sCust').textContent=custN;$('sItem').textContent=itemN;renderVat(vatPending);renderAutoVat(state.autoVatApplied||[]);$('issueSection').classList.remove('hidden');renderIssues(issues,meta);renderGeneralLedger();
  const samplePending=d.filter(x=>x.type==='S/P·SP 거래처 매출 입력선택'&&!x.sampleDecision).reduce((sum,x)=>sum+(Number(x.count)||1),0);
  const blocking=receiptPending>0||vatPending.length>0||samplePending>0||d.some(x=>x.type.includes('미매칭')||x.type.includes('중복')||x.type==='파일'||x.type.includes('파일 날짜'))||unclassifiedFiles.length>0;
  const receiptAmountBlocked=!!(state.receiptValidation&&state.receiptValidation.ok===false);
  $('salesBtn').disabled=blocking;$('cashBtn').disabled=d.some(x=>x.type.startsWith('현금 거래처'))||unclassifiedFiles.length>0;$('receiptBtn').disabled=!(state.cashReceiptRows||[]).length||receiptAmountBlocked;$('receiptBtn').textContent=receiptAmountBlocked?'현금영수증 금액 불일치 확인 필요':(receiptPending?'현금영수증 일괄발급 다운로드':'현금영수증 전체대상 다시받기');$('reviewBtn').disabled=false;
  let msg=`<p><b>판매 ${salesRows.length.toLocaleString()}행</b>, 현금 ${cashRows.length.toLocaleString()}행을 만들었습니다.</p>`;if(meta.customerFileName)msg+=`<p class="ok">✓ 이번 실행 거래처 기준: <b>${esc(meta.customerFileName)}</b> · ${Number(meta.customerCount||0).toLocaleString()}개</p>`;if((state.cashReceiptRows||[]).length||receiptAmountBlocked)msg+=`<p class="${receiptAmountBlocked?'bad':(receiptPending?'warn':'ok')}">현금영수증 일반거래처 대상 ${(state.cashReceiptRows||[]).length.toLocaleString()}건 · ${receiptAmountBlocked?`금액 교차검증 불일치 ${Number(state.receiptValidation?.mismatches?.length||0).toLocaleString()}건 · 다운로드 차단`:(receiptPending?`실제 발급확인 ${receiptPending}건 남음`:'전건 발급확인 완료')}</p>`;if((state.autoVatApplied||[]).length)msg+=`<p class="ok">✓ VAT 규칙으로 자동 처리된 장끼 ${(state.autoVatApplied||[]).length.toLocaleString()}개가 있습니다.</p>`;
  if(meta?.bizRegConditionalReview?.removed?.length)msg+=`<p class="warn">사업자등록증 요청제외 해제: ${meta.bizRegConditionalReview.removed.map(esc).join(', ')}</p>`;if(Number(meta.sampleDetectedTickets||0)){const si=Number(meta.sampleIncluded||0),se=Number(meta.sampleExcluded||0);msg+=`<p class="${samplePending?'warn':'ok'}">${samplePending?'⚠':'✓'} S/P·SP 거래처 매출 ${Number(meta.sampleDetectedTickets||0).toLocaleString()}장끼 · 매출입력 ${si.toLocaleString()}건 · 입력제외 ${se.toLocaleString()}건${samplePending?` · 선택대기 ${samplePending.toLocaleString()}건` : ''}</p>`;}if(blocking)msg+='<p class="warn">판매입력 완료본은 아직 잠겨 있습니다. VAT/미매칭/S/P·SP 매출 입력여부 선택과 일반거래처 현금영수증 발급확인을 모두 완료해 주세요.</p>';else msg+='<p class="ok">✓ 검수 및 현금영수증 발급확인 완료. 판매입력 완료본을 다운로드할 수 있습니다.</p>';$('statusBox').innerHTML=msg;
}
function makeWorkbook(headers,rows,sheetName){const ws=XLSX.utils.aoa_to_sheet([headers,...rows]); ws['!cols']=headers.map((h,i)=>({wch:[8,7,17,18,10,10,8,8,20,18,10,10,12,12,14,12,28,12][i]||14})); const wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb,ws,sheetName); return wb}
function downloadSales(jobId=activeJobId){try{if(typeof applyAllSalesMemos==='function')applyAllSalesMemos();}catch(e){} XLSX.writeFile(makeWorkbook(SALES_HEADERS,state.salesRows,'1_판매입력'),'이카운트_판매입력_자동완성.xlsx');if(jobId)recordJobDownload(jobId,'sales')}
function downloadCash(jobId=activeJobId){XLSX.writeFile(makeWorkbook(CASH_HEADERS,state.cashRows,'입금보고서'),'이카운트_현금입력_자동완성.xlsx');if(jobId)recordJobDownload(jobId,'cash')}
function downloadReview(){const wb=XLSX.utils.book_new(); const issues=dedupeIssues(state.issues).map(x=>[x.type,x.value,x.count,x.detail||'']); XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['구분','값','건수','상세'],...issues]),'미매칭_오류'); const vat=state.vatPending.map(t=>[t.date,t.no,t.cust,t.loc,t.pendingKind||'',t.hasVat?'Y':'N',t.rows.length]); XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['일자','No.','거래처','구분','검수유형','부가세행','원본행수'],...vat]),'VAT검수'); const vatAuto=(state.autoVatApplied||[]).map(r=>[r.date,r.no,r.cust,r.mode,r.source,r.productCount,r.originalTotal,r.supplyTotal,r.taxTotal]); XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['일자','No.','거래처','처리방식','적용근거','품목수','원금액합계','공급가합계','부가세합계'],...vatAuto]),'VAT자동적용'); const settlementRows=(state.settlementSummaries||[]).map(r=>[r.date,r.loc==='store'?'매장':'창고',r.fileName,r.sales,r.returns,r.spSales,r.spReturns,r.shinsangMarketAmount||0,r.finalTotal]); XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['일자','구분','파일명','판매액','반품액','S/P판매액','S/P반품액','신상마켓금액','최종합계'],...settlementRows]),'일별정산합계'); const receiptRows=(state.cashReceiptRows||[]).map(r=>{const c=currentReceiptConfirmations[r.id]||{};return [r.date,r.no,'0','010-000-1234',r.total,r.supply,r.tax,(typeof invAdjReceiptMemoText==='function'?invAdjReceiptMemoText(r):(r.memo||'')),c.confirmed?'확인완료':'미확인',c.issueDate||'',c.approvalNo||currentReceiptDraftApprovals[r.id]||''];}); XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['판매일','판매 No.','용도구분','발급수단번호','총거래금액','공급가액','부가세액','원 적요','발급확인','실제 발급일','승인번호'],...receiptRows]),'현금영수증대상'); const sum=[['항목','값'],['원본 판매품목수',state.meta.sourceProductCount||0],['생성 판매행',state.salesRows.length],['현금입금행',state.cashRows.length],['이번 거래처리스트',state.meta.customerFileName||''],['거래처수',state.meta.customerCount||0],['S/P·SP 거래처 감지 장끼',state.meta.sampleDetectedTickets||0],['S/P·SP 거래처 감지 품목',state.meta.sampleDetectedRows||0],['S/P·SP 선택대기',state.meta.sampleReviewPending||0],['S/P·SP 매출입력 선택',state.meta.sampleIncluded||0],['S/P·SP 입력제외 선택',state.meta.sampleExcluded||0],['판매내역 파일수',state.meta.detailFiles||0],['일별정산 파일수',state.meta.settlementFiles||0],['판별실패 파일',(state.meta.unclassifiedFiles||[]).join(', ')]]; XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(sum),'요약'); XLSX.writeFile(wb,'매출자동화_검수보고서.xlsx')}



const JOB_LIST_HEIGHT_KEY='autoecount-ay-job-list-height-v1';
const JOB_FILE_CHUNK_SIZE=450*1024;
let jobCache=[],activeJobId=null,loadingJob=false,jobSyncBusy=false;

function setJobSyncStatus(msg,kind=''){
  const el=$('jobSyncStatus');
  if(el){
    el.className='small '+(kind||'');
    el.textContent=msg||'';
  }
  const auto=$('autosaveStatus');
  if(auto){
    if(kind==='bad')setAutoSaveWriteError();
    else if(msg&&msg.includes('저장 중'))setAutoSaveWriting();
  }
}
function simpleHash(str){let h=2166136261;for(let i=0;i<str.length;i++){h^=str.charCodeAt(i);h=Math.imul(h,16777619);}return (h>>>0).toString(16)}
function currentJobSignature(){return [...selectedFiles.jangki.map(f=>'J:'+fileKey(f)),...selectedFiles.customer.map(f=>'C:'+fileKey(f))].sort().join('||')}
function deriveJobName(st){const d=(st.settlementDayTotals||[]).map(x=>String(x.date||'')).filter(x=>/^\d{8}$/.test(x)).sort();if(!d.length)return'날짜미확인';const a=d[0].slice(4),b=d[d.length-1].slice(4);return a===b?a:`${a}-${b}`}
function jobIdForCurrentState(){return 'job_'+simpleHash(currentJobSignature()||JSON.stringify((state.settlementDayTotals||[]).map(x=>x.date)))}

function cloudJobDoc(id){
  if(!user)throw new Error('로그인이 필요합니다.');
  return userCol('jobs').doc(id);
}
function jobFileDoc(jobId,fileId){return cloudJobDoc(jobId).collection('files').doc(fileId)}
function jobFileId(kind,file){return `${kind}_${simpleHash(fileKey(file))}`}

async function localPutJob(job){
  const dbx=await openDraftDB();
  await new Promise((res,rej)=>{const tx=dbx.transaction(JOB_STORE,'readwrite');tx.objectStore(JOB_STORE).put(job);tx.oncomplete=res;tx.onerror=()=>rej(tx.error)});
  dbx.close();
}
async function localGetAllJobs(){
  const dbx=await openDraftDB();
  const rows=await new Promise((res,rej)=>{const tx=dbx.transaction(JOB_STORE,'readonly'),q=tx.objectStore(JOB_STORE).getAll();q.onsuccess=()=>res(q.result||[]);q.onerror=()=>rej(q.error)});
  dbx.close();return rows;
}

async function uploadJobFile(jobId,kind,file){
  const fileId=jobFileId(kind,file),metaRef=jobFileDoc(jobId,fileId);
  const existing=await metaRef.get();
  if(existing.exists){
    const d=existing.data()||{};
    if(Number(d.size)===Number(file.size)&&Number(d.lastModified)===Number(file.lastModified)&&d.complete===true){
      return {kind,fileId,name:file.name,size:file.size,lastModified:file.lastModified,type:file.type||'',chunkCount:d.chunkCount||0};
    }
  }

  const bytes=new Uint8Array(await file.arrayBuffer());
  const chunkCount=Math.ceil(bytes.length/JOB_FILE_CHUNK_SIZE);
  await metaRef.set({
    kind,name:file.name,size:file.size,lastModified:file.lastModified,type:file.type||'',
    chunkCount,complete:false,updatedAt:firebase.firestore.FieldValue.serverTimestamp()
  },{merge:true});

  for(let i=0;i<chunkCount;i++){
    const chunk=bytes.slice(i*JOB_FILE_CHUNK_SIZE,Math.min(bytes.length,(i+1)*JOB_FILE_CHUNK_SIZE));
    await metaRef.collection('chunks').doc(String(i).padStart(5,'0')).set({
      index:i,
      data:firebase.firestore.Blob.fromUint8Array(chunk)
    });
  }
  await metaRef.set({complete:true,chunkCount,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
  return {kind,fileId,name:file.name,size:file.size,lastModified:file.lastModified,type:file.type||'',chunkCount};
}

async function downloadJobFile(jobId,ref){
  const metaSnap=await jobFileDoc(jobId,ref.fileId).get();
  if(!metaSnap.exists)throw new Error(`저장된 원본파일을 찾지 못했습니다: ${ref.name}`);
  const meta=metaSnap.data()||{};
  const snaps=await jobFileDoc(jobId,ref.fileId).collection('chunks').orderBy('index').get();
  const chunks=snaps.docs.map(d=>d.data().data.toUint8Array());
  const total=chunks.reduce((s,a)=>s+a.length,0),all=new Uint8Array(total);
  let pos=0;for(const c of chunks){all.set(c,pos);pos+=c.length}
  return new File([all],meta.name||ref.name,{type:meta.type||ref.type||'',lastModified:Number(meta.lastModified||ref.lastModified||Date.now())});
}
window.downloadJobReference=async function(jobId,fileId){
  try{
    if(!user)throw new Error('로그인이 필요합니다.');
    const job=jobCache.find(j=>j.id===jobId)||await getCloudJob(jobId);
    if(!job)throw new Error('저장된 작업을 찾지 못했습니다.');
    const ref=(job.fileRefs||[]).find(r=>r.fileId===fileId);
    if(!ref)throw new Error('참고자료 파일정보를 찾지 못했습니다.');
    const f=await downloadJobFile(jobId,ref);
    const url=URL.createObjectURL(f),a=document.createElement('a');
    a.href=url;a.download=f.name||ref.name||'참고자료.xlsx';document.body.appendChild(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch(e){showError(e)}
}


function purchaseSlipTicketAmount(t){
  let total=0;
  for(const o of t?.rows||[]){
    const kind=norm(o['구분']);if(!['판매','반품'].includes(kind))continue;
    const amt=num(o['금액']);
    if(kind==='판매')total+=amt;else total-=amt;
  }
  return Math.round(total);
}
function purchaseSlipTicketSnapshot(st){
  const tickets=st?.parsed?.tickets;
  if(!tickets?.values)return [];
  const out=[];
  for(const t of tickets.values()){
    let code='';
    try{const rr=resolveCustomer(cloud.customerMaps||{jangki:new Map(),ecount:new Map()},t.cust||'');if(rr?.ok)code=norm(rr.value)}catch(e){}
    out.push({key:t.key||keyTicket(t.loc,t.date,t.no,t.cust),date:String(t.date||''),loc:t.loc||'',no:Number(t.no)||0,cust:t.cust||'',code,amount:purchaseSlipTicketAmount(t)});
  }
  return out;
}


/* ===== v4.38 매출 세부금액: SAMPLE/택배비/화물비 장끼 모아보기 ===== */
function compactSpecialTicketLine(o){
  return {
    kind:norm(o?.['구분']||''),
    item:norm(o?.['상품명']||''),
    spec:norm(o?.['치수']||''),
    qty:Number(num(o?.['수량']||0)),
    unit:Number(num(o?.['단가']||0)),
    amount:Math.round(Number(num(o?.['금액']||0)))
  };
}
function isSampleMemoText(v){
  return /SAMPLE/i.test(normalizeMemo(v||''));
}
function isDeliveryFeeItem(v){
  return norm(v).replace(/\s+/g,'').includes('택배비');
}
function isFreightFeeItem(v){
  return norm(v).replace(/\s+/g,'').includes('화물비');
}
function buildSpecialTicketSnapshot(st){
  const tickets=st?.parsed?.tickets;
  const memoMap=st?.parsed?.memo;
  if(!tickets?.values)return [];
  const out=[];
  for(const t of tickets.values()){
    const productRows=(t.rows||[]).filter(o=>['판매','반품'].includes(norm(o['구분']))&&norm(o['상품명'])!=='부가세');
    if(!productRows.length)continue;
    const memo=normalizeMemo(memoMap?.get?.(t.key)||'');
    const sample=isSampleMemoText(memo);
    const delivery=productRows.filter(o=>isDeliveryFeeItem(o['상품명']));
    const freight=productRows.filter(o=>isFreightFeeItem(o['상품명']));
    if(!sample&&!delivery.length&&!freight.length)continue;
    out.push({
      key:t.key||keyTicket(t.loc,t.date,t.no,t.cust),
      date:String(t.date||''),
      loc:t.loc||'',
      no:Number(t.no)||0,
      cust:t.cust||'',
      memo,
      sample,
      sampleRows:sample?productRows.map(compactSpecialTicketLine):[],
      deliveryRows:delivery.map(compactSpecialTicketLine),
      freightRows:freight.map(compactSpecialTicketLine)
    });
  }
  return out.sort((a,b)=>String(a.date).localeCompare(String(b.date))||((a.loc==='store'?0:1)-(b.loc==='store'?0:1))||Number(a.no||0)-Number(b.no||0));
}
function specialTicketRowsForJob(job,date,loc){
  return (job?.specialTicketSummary||[]).filter(x=>String(x.date||'')===String(date||'')&&x.loc===loc);
}
function specialTicketRowsFromCurrentState(date,loc){
  return buildSpecialTicketSnapshot(state||{}).filter(x=>String(x.date||'')===String(date||'')&&x.loc===loc);
}
function renderSpecialTicketLines(lines){
  if(!lines?.length)return '<div class="jobSpecialEmpty">해당 항목 없음</div>';
  const m=v=>Number(v||0).toLocaleString('ko-KR');
  return `<div>${lines.map(x=>`<div class="jobSpecialLine">
    <span class="item">${esc(x.kind||'')} · <b>${esc(x.item||'')}</b>${x.spec?` <span class="small">${esc(x.spec)}</span>`:''}</span>
    <span class="qty">${m(x.qty)}개</span>
    <span class="amt">${m(x.amount)}원</span>
  </div>`).join('')}</div>`;
}
function renderSpecialTicketPanel(title,rows,type){
  const count=(rows||[]).length;
  const body=!count
    ?'<div class="jobSpecialEmpty">해당 거래처 없음</div>'
    :(rows||[]).map(t=>{
      const lines=type==='sample'?t.sampleRows:type==='delivery'?t.deliveryRows:t.freightRows;
      const total=(lines||[]).reduce((sum,x)=>sum+Number(x.amount||0),0);
      return `<div class="jobSpecialTicket">
        <div class="jobSpecialTicketHead">
          <b>${esc(t.cust||'')}</b>
          <span>No.${Number(t.no||0)}</span>
        </div>
        ${type==='sample'&&t.memo?`<div class="jobSpecialMemo">적요: ${esc(t.memo)}</div>`:''}
        ${renderSpecialTicketLines(lines)}
        <div class="jobSpecialTotal">${type==='sample'?'장끼 표시금액':'해당 항목 합계'} <b>${Number(total||0).toLocaleString('ko-KR')}원</b></div>
      </div>`;
    }).join('');
  return `<details class="jobSpecialPanel">
    <summary><span>${esc(title)}</span><span class="jobSpecialCount">${count}</span></summary>
    <div class="jobSpecialBody">${body}</div>
  </details>`;
}
function renderJobSpecialTickets(rows){
  rows=rows||[];
  const sample=rows.filter(x=>x.sample);
  const delivery=rows.filter(x=>(x.deliveryRows||[]).length);
  const freight=rows.filter(x=>(x.freightRows||[]).length);
  return `<div class="jobSpecialWrap">
    ${renderSpecialTicketPanel('SAMPLE 적요 장끼',sample,'sample')}
    ${renderSpecialTicketPanel('택배비 항목 거래처',delivery,'delivery')}
    ${renderSpecialTicketPanel('화물비 항목 거래처',freight,'freight')}
  </div>`;
}

function compactJobRecord(st,old={}){
  return {
    name:deriveJobName(st),
    createdAtMs:old.createdAtMs||Date.now(),
    updatedAtMs:Date.now(),
    downloads:old.downloads||{},
    salesSummary:aggregateJobSales(st),
    /* v5.02: 위쪽 최종매출·판매액·반품액 = 일별정산 원본 − 반영제외, salesSummaryOriginal = 원본 일별정산 요약(원본 보존 · '원본 ○○원' 병기용) */
    salesSummaryOriginal:aggregateJobSales({settlementSummaries:(st.settlementSummariesOriginal||st.settlementSummaries||[])}),
    itemExclusionSummary:st.itemExclusionSummary||{},
    ticketSales:purchaseSlipTicketSnapshot(st),
    specialTicketSummary:buildSpecialTicketSnapshot(st),
    metrics:jobMetrics(st),
    cashReceiptCount:(st.cashReceiptRows||[]).length,
    receiptConfirmations:{...currentReceiptConfirmations},
    bizRegConditionalReviews:{...currentBizRegConditionalReviews},
    sampleConfirmations:{...currentSampleConfirmations},
    itemOneTimeAliases:{...currentItemOneTimeAliases},
    itemOneTimeExclusions:{...currentItemOneTimeExclusions},
    receiptConfirmedCount:(st.cashReceiptRows||[]).length-receiptConfirmationPendingCount(),
    receiptConfirmPending:receiptConfirmationPendingCount(),
    generalCustomerRows:(st.generalCustomerRows||[]),
    ticketOverrides:{...(st.parsed?.ticketOverrides||{})},
    counts:{salesRows:(st.salesRows||[]).length,cashRows:(st.cashRows||[]).length},
    customerFileName:st.meta?.customerFileName||'',
    customerCount:st.meta?.customerCount||0
  };
}

async function syncGeneralTransactionsForJob(jobId,rows){if(!user||!jobId)return;const colRef=userCol('generalReceiptTransactions'),old=await colRef.where('sourceJobId','==',jobId).get();for(let i=0;i<old.docs.length;i+=350){const b=db.batch();old.docs.slice(i,i+350).forEach(d=>b.delete(d.ref));await b.commit()}const clean=(rows||[]).filter(r=>String(r.date||'')>=generalStartDate).map(r=>{const ident=generalCustomerIdentity(r.sourceCustomerName||r.cust||'',r.custCode||r.customerCode||'',r.custCodeSource||r.customerCodeSource||'');return {...r,cust:ident.cust||r.cust,custCode:ident.code||r.custCode||'',custCodeSource:ident.codeSource||r.custCodeSource||''}});for(let i=0;i<clean.length;i+=350){const b=db.batch();for(const r of clean.slice(i,i+350)){const rid='GT_'+simpleHash(r.id||r.ticketKey||JSON.stringify(r));b.set(colRef.doc(rid),{...r,id:r.id||r.ticketKey,sourceJobId:jobId,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true})}await b.commit()}}

async function persistCurrentJob(){
  if(loadingJob||!user)return;
  const id=jobIdForCurrentState();activeJobId=id;
  jobSyncBusy=true;setJobSyncStatus('Firebase에 작업 원본과 진행상태 저장 중…');
  try{
    const docRef=cloudJobDoc(id),oldSnap=await docRef.get(),old=oldSnap.exists?oldSnap.data():{};
    const refs=[];
    for(const f of selectedFiles.jangki)refs.push(await uploadJobFile(id,'jangki',f));
    for(const f of selectedFiles.customer)refs.push(await uploadJobFile(id,'customer',f));
    const compact=compactJobRecord(state,old);
    await docRef.set({...compact,fileRefs:refs,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
    await syncGeneralTransactionsForJob(id,state.generalCustomerRows||[]);
    await loadGeneralLedgerData();

    // local cache: enough to recover quickly on this PC
    await localPutJob({id,...compact,state,files:{jangki:[...selectedFiles.jangki],customer:[...selectedFiles.customer]}});
    const _savedNow=new Date();
    setJobSyncStatus(`자동저장 완료 ${String(_savedNow.getHours()).padStart(2,'0')}:${String(_savedNow.getMinutes()).padStart(2,'0')}`,'ok');
    noteAutoSaveSuccess(_savedNow.getTime());
    await refreshJobCache();
  }catch(e){
    setJobSyncStatus('Firebase 작업 저장 실패: '+(e.message||e),'bad');
    throw e;
  }finally{jobSyncBusy=false}
}

async function getCloudJob(id){
  const snap=await cloudJobDoc(id).get();
  return snap.exists?{id,...snap.data()}:null;
}
async function getAllCloudJobs(){
  if(!user)return[];
  const snap=await userCol('jobs').orderBy('updatedAtMs','desc').get();
  return snap.docs.map(d=>({id:d.id,...d.data()}));
}
async function refreshJobCache(){
  if(!user){jobCache=[];renderJobList();return}
  try{
    jobCache=await getAllCloudJobs();
    renderJobList();renderGeneralLedger();
  }catch(e){console.warn('Firebase 작업목록 불러오기 실패',e)}
}

async function migrateLocalJobsToFirebase(){
  if(!user)return;
  try{
    const rows=await localGetAllJobs();
    if(!rows.length)return;
    for(const j of rows){
      const exists=await cloudJobDoc(j.id).get();
      if(exists.exists)continue;
      if(!(j.files?.jangki?.length)||!(j.files?.customer?.length))continue;
      setJobSyncStatus(`기존 작업 ${j.name||j.id} Firebase로 이전 중…`);
      const refs=[];
      for(const f of j.files.jangki)refs.push(await uploadJobFile(j.id,'jangki',f));
      for(const f of j.files.customer)refs.push(await uploadJobFile(j.id,'customer',f));
      const compact=compactJobRecord(j.state||{},j);
      await cloudJobDoc(j.id).set({...compact,fileRefs:refs,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
    }
    await refreshJobCache();
    setJobSyncStatus('✓ 작업목록 Firebase 동기화 완료','ok');
  }catch(e){console.warn('기존 작업 Firebase 이전 실패',e)}
}

function jobMetrics(st){
  const d=dedupeIssues(st.issues||[]),cnt=fn=>d.filter(fn).reduce((s,x)=>s+(Number(x.count)||1),0);
  const salesCust=cnt(x=>x.type.startsWith('판매 거래처')&&(x.type.includes('미매칭')||x.type.includes('중복')));
  const cashCust=cnt(x=>x.type.startsWith('현금 거래처')&&(x.type.includes('미매칭')||x.type.includes('중복')));
  const item=cnt(x=>x.type.startsWith('품목')&&(x.type.includes('미매칭')||x.type.includes('중복')));
  const receipt=cnt(x=>x.type==='현금영수증 확인');
  const receiptAmountMismatch=Number(st.receiptValidation?.mismatches?.length||0);
  const fatal=cnt(x=>x.type==='파일'||x.type.includes('파일 날짜')||x.type.includes('매장/창고 구분'))+(st.meta?.unclassifiedFiles?.length||0);
  const vat=(st.vatPending||[]).length;
  const sample=cnt(x=>x.type==='S/P·SP 거래처 매출 입력선택'&&!x.sampleDecision);
  const receiptConfirmPending=Number(st.receiptConfirmPending!==undefined?st.receiptConfirmPending:receiptConfirmationPendingCount());return{salesCust,cashCust,item,receipt,receiptAmountMismatch,receiptConfirmPending,fatal,vat,sample,salesBlocking:vat+salesCust+item+fatal+receiptConfirmPending+sample,cashBlocking:cashCust+fatal};
}
function metricsForJob(job){const m={...(job.metrics||jobMetrics(job.state||{}))};if(m.receiptAmountMismatch===undefined)m.receiptAmountMismatch=Number(job.state?.receiptValidation?.mismatches?.length||0);if(m.sample===undefined)m.sample=Number((job.state?.issues||[]).filter(x=>x.type==='S/P·SP 거래처 매출 입력선택'&&!x.sampleDecision).length||0);if(job.receiptConfirmPending!==undefined)m.receiptConfirmPending=Number(job.receiptConfirmPending||0);m.salesBlocking=Number(m.vat||0)+Number(m.salesCust||0)+Number(m.item||0)+Number(m.fatal||0)+Number(m.receiptConfirmPending||0)+Number(m.sample||0);return m}
function jobStatusInfo(job){const m=metricsForJob(job);if(m.fatal)return{cls:'red',title:`파일 오류 ${m.fatal}건`};if(m.salesBlocking||m.cashBlocking||m.receipt||m.receiptAmountMismatch||m.receiptConfirmPending)return{cls:'yellow',title:'검수 또는 미매칭 항목이 남아 있음'};return{cls:'green',title:'검수 완료'}}

function aggregateJobSales(st){const m=new Map();for(const r of(st.settlementSummaries||[])){const k=`${r.date}|${r.loc}`;if(!m.has(k))m.set(k,{date:r.date,loc:r.loc,sales:0,returns:0,spSales:0,spReturns:0,shinsangMarketAmount:0,finalTotal:0});const x=m.get(k);x.sales+=Number(r.sales||0);x.returns+=Number(r.returns||0);x.spSales+=Number(r.spSales||0);x.spReturns+=Number(r.spReturns||0);if(r.shinsangMarketAmount!==undefined)x.shinsangMarketAmount+=Number(r.shinsangMarketAmount||0);else x.shinsangMarketAmount=undefined;x.finalTotal+=Number(r.finalTotal||0)}return[...m.values()].sort((a,b)=>String(a.date).localeCompare(String(b.date))||((a.loc==='store'?0:1)-(b.loc==='store'?0:1)))}
function salesForJob(job){return job.salesSummary||aggregateJobSales(job.state||{})}
function fmtJobDate(d){const s=String(d||'');return/^\d{8}$/.test(s)?s.slice(4):s}
function fmtJobDownloadTime(iso){if(!iso)return'';const d=new Date(iso);if(Number.isNaN(d.getTime()))return'';return`${d.getMonth()+1}/${d.getDate()} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')} 다운로드`}


function jobDownloadRequirements(job){
  const dl=job.downloads||{};
  const receiptNeeded=Number(job.cashReceiptCount||0)>0;
  const salesDone=!!dl.sales;
  const cashDone=!!dl.cash;
  const receiptDone=!receiptNeeded||!!dl.receipt;
  return {receiptNeeded,salesDone,cashDone,receiptDone,allDone:salesDone&&cashDone&&receiptDone};
}

async function deleteCollectionDocs(querySnap,batchSize=350){
  const docs=querySnap.docs||[];
  for(let i=0;i<docs.length;i+=batchSize){
    const batch=db.batch();
    for(const d of docs.slice(i,i+batchSize))batch.delete(d.ref);
    await batch.commit();
  }
}

async function jobLinkedGeneralCleanupInfo(jobId){
  const txSnap=await userCol('generalReceiptTransactions').where('sourceJobId','==',jobId).get();
  const txIds=new Set(txSnap.docs.map(d=>{const x=d.data()||{};return String(x.id||d.id||'')}).filter(Boolean));
  const actSnap=await userCol('generalReceiptActions').get();
  const linkedActions=actSnap.docs.map(d=>({id:d.id,...(d.data()||{})})).filter(a=>
    String(a.sourceJobId||'')===String(jobId)||((a.entryIds||[]).some(id=>txIds.has(String(id))))
  );
  const lockedStatuses=new Set(['issued','cancelled','issue_requested','cancel_requested','carried']);
  const locked=linkedActions.filter(a=>lockedStatuses.has(String(a.status||''))||a.type==='legacyIssue'||a.type==='returnCarry');
  const removable=linkedActions.filter(a=>!locked.includes(a));
  return {txSnap,txIds,linkedActions,locked,removable};
}
async function purgeUnfinishedGeneralDataForJob(jobId){
  const info=await jobLinkedGeneralCleanupInfo(jobId);
  if(info.locked.length){
    const sample=info.locked.slice(0,4).map(a=>`${a.cust||'-'} · ${a.type||'-'} · ${a.status||'-'}`).join('\n');
    throw new Error(`이 작업에는 이미 홈택스 요청/완료 또는 반품잔액 이월로 확정된 일반- 정산 ${info.locked.length}건이 연결되어 있어 자동삭제할 수 없습니다.\n\n${sample}${info.locked.length>4?'\n외 '+(info.locked.length-4)+'건':''}\n\n현금영수증 원장에서 해당 처리상태를 먼저 확인해 주세요.`);
  }
  if(info.removable.length){
    for(let i=0;i<info.removable.length;i+=350){
      const b=db.batch();
      info.removable.slice(i,i+350).forEach(a=>b.delete(userCol('generalReceiptActions').doc(a.id)));
      await b.commit();
    }
  }
  await deleteCollectionDocs(info.txSnap);
  return {transactions:info.txSnap.size||0,actions:info.removable.length};
}

async function deleteFirebaseJob(jobId){
  if(!user)throw new Error('로그인이 필요합니다.');
  const job=jobCache.find(j=>j.id===jobId)||await getCloudJob(jobId);
  if(!job)throw new Error('삭제할 작업을 찾지 못했습니다.');

  const req=jobDownloadRequirements(job),incomplete=!req.allDone;
  const ok=confirm(incomplete
    ?`${job.name||'이 작업'}은 필요한 다운로드가 끝나지 않은 작업입니다. 잘못 넣은 파일이라면 지금 삭제할 수 있습니다.\n\n삭제되는 것: 이 작업의 원본파일·작업상태·다운로드기록 + 이 작업에서 들어간 미처리 일반- 판매/반품 및 미완료 정산\n\n※ 이미 홈택스 발급/취소 요청 또는 완료 처리된 일반- 정산이 연결돼 있으면 안전을 위해 삭제를 중단합니다.\n\n정말 삭제할까요?`
    :`${job.name||'이 작업'}의 Firebase 자료를 완전히 삭제할까요?\n\n삭제되는 것: 원본 장끼/일별정산, 거래처리스트, 작업 진행상태, 다운로드 기록\n삭제 후 다른 PC에서도 이 작업을 다시 열 수 없습니다. 일반- 현금영수증 장기 원장은 별도로 유지됩니다.`
  );
  if(!ok)return;

  setJobSyncStatus(incomplete?'잘못된 작업 및 연결 미처리자료 삭제 중…':'Firebase 자료 삭제 중…');
  let cleanup={transactions:0,actions:0};
  if(incomplete)cleanup=await purgeUnfinishedGeneralDataForJob(jobId);

  const jobRef=cloudJobDoc(jobId);
  const filesSnap=await jobRef.collection('files').get();

  for(const fileDoc of filesSnap.docs){
    const chunksSnap=await fileDoc.ref.collection('chunks').get();
    await deleteCollectionDocs(chunksSnap);
    await fileDoc.ref.delete();
  }

  await jobRef.delete();

  // local cache copy also remove
  try{
    const dbx=await openDraftDB();
    await new Promise((res,rej)=>{
      const tx=dbx.transaction(JOB_STORE,'readwrite');
      tx.objectStore(JOB_STORE).delete(jobId);
      tx.oncomplete=res; tx.onerror=()=>rej(tx.error);
    });
    dbx.close();
  }catch(e){console.warn('로컬 작업캐시 삭제 실패',e)}

  if(activeJobId===jobId)activeJobId=null;
  if(incomplete){try{await loadGeneralLedgerData()}catch(e){console.warn('일반- 원장 새로고침 실패',e)}}
  await refreshJobCache();
  const d=new Date(),detail=incomplete&&cleanup.transactions?` · 일반- 거래 ${cleanup.transactions}건/미완료 정산 ${cleanup.actions}건 정리`:'';
  setJobSyncStatus(`Firebase 자료삭제 완료 ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}${detail}`,'ok');
}
window.deleteFirebaseJob=deleteFirebaseJob;

function jobOutputCell(job,type){
  const m=metricsForJob(job),dl=job.downloads||{};let lines=[],can=false;
  if(type==='receipt'){if(m.receipt)lines.push(`<button class="jobIssueBtn" onclick="focusJobSection('${job.id}','receipt')">검수 ${m.receipt}건 남음</button>`);if(Number(m.receiptAmountMismatch||0))lines.push(`<button class="jobIssueBtn danger" onclick="focusJobSection('${job.id}','receipt')">금액불일치 ${Number(m.receiptAmountMismatch)}건</button>`);if(Number(job.cashReceiptCount||0)){const rp=job.receiptConfirmPending===undefined?Number(job.cashReceiptCount||0):Number(job.receiptConfirmPending||0);if(rp)lines.push(`<button class="jobIssueBtn" onclick="focusJobSection('${job.id}','receipt')">발급확인 ${rp}건</button>`);else lines.push('<span class="jobComplete">발급확인 완료</span>');lines.push(`<button class="jobIssueBtn" onclick="focusJobSection('${job.id}','receipt')">목록보기</button>`);can=Number(m.receiptAmountMismatch||0)===0;}else if(Number(m.receiptAmountMismatch||0))lines.push('<span class="small bad">금액검증 실패 · 대상 재생성 필요</span>');else lines.push('<span class="jobComplete">대상없음</span>');}
  if(type==='cash'){if(m.cashCust)lines.push(`<button class="jobIssueBtn danger" onclick="focusJobSection('${job.id}','issues')">거래처 미매칭 ${m.cashCust}건</button>`);else lines.push('<span class="jobComplete">완료</span>');can=m.cashBlocking===0}
  if(type==='sales'){if(m.vat)lines.push(`<button class="jobIssueBtn" onclick="focusJobSection('${job.id}','vatPending')">VAT 검수 ${m.vat}건</button>`);if(m.sample)lines.push(`<button class="jobIssueBtn danger" onclick="focusJobSection('${job.id}','issues')">S/P·SP 선택 ${m.sample}건</button>`);if(m.salesCust)lines.push(`<button class="jobIssueBtn danger" onclick="focusJobSection('${job.id}','issues')">거래처 미매칭 ${m.salesCust}건</button>`);if(m.item)lines.push(`<button class="jobIssueBtn danger" onclick="focusJobSection('${job.id}','issues')">품목 미매칭 ${m.item}건</button>`);if(Number(m.receiptConfirmPending||0))lines.push(`<button class="jobIssueBtn" onclick="focusJobSection('${job.id}','receipt')">현금영수증 확인 ${Number(m.receiptConfirmPending)}건</button>`);if(!m.vat&&!m.sample&&!m.salesCust&&!m.item&&!m.fatal&&!Number(m.receiptConfirmPending||0))lines.push('<span class="jobComplete">완료</span>');can=m.salesBlocking===0}
  const stamp=fmtJobDownloadTime(dl[type]),btnLabel=(type==='receipt'&&stamp)?'다시받기':'다운로드';lines.push(`<div><button class="jobDownloadBtn" ${can?'':'disabled'} onclick="downloadJobOutput('${job.id}','${type}')">${btnLabel}</button></div>`);if(stamp)lines.push(`<div class="jobDownloadTime">${stamp}</div>`);return lines.join('')
}
function jobReferenceCell(job){
  const refs=Array.isArray(job.fileRefs)?job.fileRefs:[];
  if(!refs.length)return '<span class="small">없음</span>';
  const unique=[],seen=new Set();
  for(const r of refs){
    const name=String(r.name||'').trim(),fileId=String(r.fileId||'').trim();
    const key=fileId||`${r.kind||''}|${name}`;
    if(!name||seen.has(key))continue;
    seen.add(key);unique.push({name,kind:r.kind||'',fileId});
  }
  if(!unique.length)return '<span class="small">없음</span>';
  return `<div class="jobRefList">${unique.map(r=>r.fileId?`<div class="jobRefName ${r.kind==='customer'?'customer':''}"><button type="button" class="jobRefDownload" title="원본파일 다시 다운로드" onclick="downloadJobReference('${escAttr(job.id)}','${escAttr(r.fileId)}')"><span class="downloadMark">↓</span><span>${esc(r.name)}</span></button></div>`:`<div class="jobRefName ${r.kind==='customer'?'customer':''}">${esc(r.name)}</div>`).join('')}</div>`;
}
function jobWorkDateRange(job){
  const dates=salesForJob(job).map(r=>String(r.date||'')).filter(d=>/^\d{8}$/.test(d)).sort();
  return {first:dates[0]||'',last:dates[dates.length-1]||''};
}
function jobFixedSort(a,b){
  const ad=jobWorkDateRange(a),bd=jobWorkDateRange(b);
  // 실제 매출 작업일자가 최신인 작업을 위에 고정한다. updatedAt/클릭/다운로드 시각은 정렬에 쓰지 않는다.
  const lastCmp=String(bd.last||'').localeCompare(String(ad.last||''));
  if(lastCmp)return lastCmp;
  const firstCmp=String(bd.first||'').localeCompare(String(ad.first||''));
  if(firstCmp)return firstCmp;
  const nameCmp=String(a.name||'').localeCompare(String(b.name||''),'ko');
  if(nameCmp)return nameCmp;
  return String(a.id||'').localeCompare(String(b.id||''));
}
/* ── 작업 목록 '매출액' 열 = 세부금액 상단 카드(보정 + 반영제외 반영)와 같은 값 ──
   · 세부금액 카드(jobSalesDetailGridHtml → invAdjJobCardNumbers)와 같은 계산을 공유해
     목록 매출액 · 세부금액 최종매출 · 매출 내역 합계 3곳이 0원 일치한다.
   · 기준은 원본 일별정산(salesSummaryOriginal, 없으면 salesSummary)이고, 달라지면 숫자 아래
     작게 '원본 ○○원'을 병기한다(보정·반영제외가 없으면 원본과 1원도 다르지 않다).
   · PR #10 이전에 저장돼 salesSummary 에 아직 보정 전 금액만 있는 예전 작업도,
     itemOneTimeExclusions(반영제외) 또는 재고관리 보정(invState.salesAdjustments)이 있는 날짜·채널은
     매출변환 원본(장끼)을 자동으로 읽어(invAdjEnsureJobSalesRows) 클릭하기 전부터 목록 숫자를 맞춰 둔다. */
function jobRowExclusionCount(job,dateYmd,loc){
  try{
    const maps=[job&&job.itemOneTimeExclusions,job&&job.state&&job.state.itemOneTimeExclusions];
    for(const ex of maps){
      if(!ex)continue;
      for(const k of Object.keys(ex)){
        let s=String(k);try{s=decodeURIComponent(s);}catch(e){}
        if(s.startsWith(`itemrow|${loc}|${dateYmd}|`))return 1;
      }
    }
  }catch(e){}
  return 0;
}
function jobRowAdjustmentCount(dateYmd,loc){
  try{
    const list=(typeof invState!=='undefined'&&invState&&invState.salesAdjustments)||[];
    let n=0;
    for(const a of list){
      if(!a)continue;
      const d=typeof invDashToYmd==='function'?invDashToYmd(a.date):String(a.date||'').replace(/\D/g,'');
      if(d!==dateYmd)continue;
      if((a.channel==='store'?'store':'warehouse')===loc)n++;
    }
    return n;
  }catch(e){return 0;}
}
function jobListSalesView(job,r){
  const date=String(r.date||''),loc=r.loc==='store'?'store':(r.loc==='warehouse'?'warehouse':'');
  const origRow=(typeof jobSalesDetailRawRow==='function'?jobSalesDetailRawRow(job,date,loc):null);
  const raw=origRow||r;
  const rawTotal=Number(raw.finalTotal||0);
  let entry=null,card=null;
  try{
    if(typeof invAdjJobSalesCache!=='undefined'&&typeof invAdjJobSalesKey==='function'&&job.id){
      entry=invAdjJobSalesCache.get(invAdjJobSalesKey(job.id,date,loc))||null;
      if(entry&&typeof invAdjJobCardNumbers==='function')card=invAdjJobCardNumbers(entry,raw,date,loc);
    }
  }catch(e){card=null;}
  const ready=!!(card&&card.ready);
  const shown=ready?Number((card.display||{}).finalTotal||0):Number(r.finalTotal||0);
  const hasExcl=jobRowExclusionCount(job,date,loc)>0;
  const hasAdj=jobRowAdjustmentCount(date,loc)>0;
  /* salesSummaryOriginal 이 있고 salesSummary 와 다르면 이미 일별정산에 반영제외가 적용된 새 작업(PR #10 이후 저장) —
     목록 숫자가 이미 맞으므로 원본을 새로 받지 않는다. 예전 작업(원본 요약 없음)이나 아직 반영 전이면 원본(장끼)을 읽어 맞춘다. */
  const exclAlreadyInSummary=!!origRow&&Number(r.finalTotal||0)!==rawTotal;
  const needLoad=!ready&&((hasExcl&&!exclAlreadyInSummary)||hasAdj);
  if(needLoad&&job.id&&typeof invAdjEnsureJobSalesRows==='function'){
    try{invAdjEnsureJobSalesRows(job.id,date,loc);}catch(e){}
  }
  return {date,loc,rawTotal,shown,changed:Number(shown)!==Number(rawTotal),ready,hasExcl,hasAdj,needLoad};
}
function refreshJobListSalesAmounts(){
  const box=$('jobListTable');
  if(!box||!user)return;
  const v=$('jobListViewport');
  const top=v?v.scrollTop:0;
  renderJobList();
  if(v)v.scrollTop=top;
}
window.refreshJobListSalesAmounts=refreshJobListSalesAmounts;
function renderJobList(){
  const box=$('jobListTable');if(!box)return;
  if(!user){box.innerHTML='<div class="jobEmpty">로그인하면 Firebase에 저장된 작업목록을 불러옵니다.</div>';return}
  if(!jobCache.length){box.innerHTML='<div class="jobEmpty">아직 Firebase에 저장된 매출변환 작업이 없습니다.</div>';return}
  /* 재고관리 보정(invState.salesAdjustments)이 아직 안 불러졌으면 불러온 뒤 목록 숫자를 다시 맞춘다. */
  try{if(typeof invState!=='undefined'&&invState&&!invState.loaded&&typeof invEnsureInventoryLoadedForAdjust==='function')invEnsureInventoryLoadedForAdjust();}catch(e){}
  const _view=$('jobListViewport'),_top=_view?_view.scrollTop:0;
  const jobs=[...jobCache].sort(jobFixedSort);
  let h='<table class="jobTable"><thead><tr><th>상태</th><th>작업</th><th>일자</th><th>구분</th><th>매출액</th><th>현금영수증변환</th><th>현금입력변환</th><th>판매입력변환</th><th title="파일명을 누르면 Firebase에 저장된 원본을 다시 다운로드합니다.">참고자료 ↓</th></tr></thead><tbody>';
  for(const job of jobs){
    const sales=salesForJob(job),rows=sales.length?sales:[{date:'',loc:'',finalTotal:0}],rs=rows.length,si=jobStatusInfo(job);
    rows.forEach((r,i)=>{
      h+='<tr>';
      if(i===0){
        const _req=jobDownloadRequirements(job);
        h+=`<td rowspan="${rs}"><span class="jobDot ${si.cls}" title="${escAttr(si.title)}"></span></td>`;
        h+=`<td rowspan="${rs}"><button class="jobNameBtn" onclick="openJobAll('${job.id}')">${esc(job.name||'매출변환')}</button><span class="jobSub">매출변환</span><button class="jobDeleteBtn" onclick="deleteFirebaseJob('${job.id}')">${_req.allDone?'Firebase 자료삭제':'잘못된 작업 삭제'}</button>${_req.allDone?'':'<div class="jobDeleteHint">다운로드 미완료여도 삭제 가능 · 연결된 미처리 일반- 자료도 함께 정리</div>'}</td>`;
      }
      h+=`<td><button type="button" class="inv-date-link" onclick="showJobSalesDetail('${job.id}','${r.date}','${r.loc}')" title="날짜를 누르면 이 날짜의 거래처별 매출 수정·추가·삭제 패널이 열립니다">${fmtJobDate(r.date)}</button></td><td>${r.loc==='store'?'매장':r.loc==='warehouse'?'창고':''}</td>`;
      const sv=jobListSalesView(job,r);
      h+=`<td><button class="jobAmountBtn" onclick="showJobSalesDetail('${job.id}','${r.date}','${r.loc}')">${Number(sv.shown||0).toLocaleString('ko-KR')}</button>${sv.changed?`<small class="jobAmountOrig" title="보정·반영제외 전 원본 일별정산 최종매출">원본 ${Number(sv.rawTotal||0).toLocaleString('ko-KR')}</small>`:''}</td>`;
      if(i===0){
        h+=`<td rowspan="${rs}">${jobOutputCell(job,'receipt')}</td>`;
        h+=`<td rowspan="${rs}">${jobOutputCell(job,'cash')}</td>`;
        h+=`<td rowspan="${rs}">${jobOutputCell(job,'sales')}</td>`;
        h+=`<td rowspan="${rs}">${jobReferenceCell(job)}</td>`;
      }
      h+='</tr>';
    });
  }
  h+='</tbody></table>';
  box.innerHTML=h;
  if(_view)_view.scrollTop=_top;
}

async function recordJobDownload(id,type){
  if(!id||!user)return;
  const stamp=new Date().toISOString();
  await cloudJobDoc(id).set({downloads:{[type]:stamp},updatedAtMs:Date.now(),updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
  // Firestore merge on map may replace nested downloads in some cases; explicitly re-read and preserve others.
  const snap=await cloudJobDoc(id).get(),d=snap.data()||{},downloads={...(d.downloads||{}),[type]:stamp};
  await cloudJobDoc(id).set({downloads,updatedAtMs:Date.now(),updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
  await refreshJobCache();
}

async function activateJob(id){
  if(!user)throw new Error('로그인이 필요합니다.');
  const job=await getCloudJob(id);if(!job)throw new Error('Firebase에서 저장된 작업을 찾지 못했습니다.');
  loadingJob=true;activeJobId=id;setJobSyncStatus(`${job.name||'작업'} 원본파일 불러오는 중…`);
  try{
    const refs=job.fileRefs||[],jangki=[],customer=[];
    for(const r of refs){
      const f=await downloadJobFile(id,r);
      if(r.kind==='jangki')jangki.push(f);else if(r.kind==='customer')customer.push(f);
    }
    if(!jangki.length)throw new Error('이 작업의 원본 장끼가 Firebase에 없습니다.');
    selectedFiles.jangki=jangki;selectedFiles.customer=customer;
    ['jangki','customer'].forEach(renderSelectedFiles);
    loadingJob=false;
    await processAll(job.ticketOverrides||{});
    activeJobId=id;
    const _loadNow=new Date();
    setJobSyncStatus(`작업 불러오기 완료 ${String(_loadNow.getHours()).padStart(2,'0')}:${String(_loadNow.getMinutes()).padStart(2,'0')}`,'ok');
    return job;
  }catch(e){loadingJob=false;throw e}
}
function expandMenu(id){
  if(!menuBoard)return null;
  if(id==='vatPending'||id==='issues')return expandReviewItem(id);
  const p=menuBoard.querySelector(`:scope > .menuPanel[data-menu-id="${CSS.escape(id)}"]`);
  if(!p)return null;
  openPanelTab(p);
  p.classList.remove('source-hidden');
  setMenuCollapsed(p,false,false);
  return p;
}
async function openJobAll(id){
  try{
    await activateJob(id);
    menuBoard?.scrollIntoView({behavior:'smooth',block:'start'});
  }catch(e){showError(e)}
}
async function focusJobSection(id,section){
  try{
    await activateJob(id);
    const target=expandMenu(section);
    target?.scrollIntoView({behavior:'smooth',block:'start'});
  }catch(e){showError(e)}
}
async function showJobSalesDetail(id,date,loc){
  let j=jobCache.find(x=>x.id===id);
  let r=j&&salesForJob(j).find(x=>String(x.date)===String(date)&&x.loc===loc);
  const box=$('jobSalesDetail');
  if(!r||!box)return;

  const key=`${id}|${date}|${loc}`;
  if(!box.classList.contains('hidden')&&box.dataset.detailKey===key){
    box.classList.add('hidden');
    box.dataset.detailKey='';
    box.innerHTML='';
    return;
  }

  // 이전 작업은 신상마켓금액 또는 v4.38 특이장끼 요약이 없을 수 있으므로
  // 저장된 원본으로 한 번만 다시 계산하여 Firebase에 보강한다.
  const needsSpecialRestore=!Array.isArray(j?.specialTicketSummary);
  const needsShinsangRestore=loc==='store'&&r.shinsangMarketAmount===undefined;
  if(needsSpecialRestore||needsShinsangRestore){
    box.dataset.detailKey=key;
    box.classList.remove('hidden');
    box.innerHTML='<div class="small">SAMPLE·택배비·화물비 장끼 확인을 위해 저장된 원본을 다시 불러오는 중입니다…</div>';
    try{
      await activateJob(id);
      j=jobCache.find(x=>x.id===id);
      r=j&&salesForJob(j).find(x=>String(x.date)===String(date)&&x.loc===loc);
      if(!r)throw new Error('매출 세부금액을 다시 계산하지 못했습니다.');
    }catch(e){
      box.classList.add('hidden');
      box.dataset.detailKey='';
      showError(e);
      return;
    }
  }

  box.dataset.detailKey=key;
  box.classList.remove('hidden');

  let specialRows=specialTicketRowsForJob(j,date,loc);
  // 막 재계산한 직후 캐시 반영 지연이 생기는 경우 현재 state에서 즉시 사용
  if(!specialRows.length&&activeJobId===id)specialRows=specialTicketRowsFromCurrentState(date,loc);

  box.innerHTML=`<div class="jobSalesDetailHead"><b>${fmtJobDate(r.date)} · ${r.loc==='store'?'매장':'창고'} 세부금액</b></div>
    ${jobSalesDetailGridHtml(j,r,date,loc)}
    ${renderJobSpecialTickets(specialRows)}`;
  /* 기존 세부금액·샘플·택배비·화물비 표시는 그대로 두고, 그 아래에 매출 보정(수정·추가·삭제) 섹션을 별도로 붙인다.
     패널을 새로 열 때마다 거래처 세부내역은 기본 접힘으로 시작한다. */
  if(typeof invSalesDatePanelHtml==='function'){
    if(typeof invSalesAdjResetOpen==='function')invSalesAdjResetOpen();
    box.innerHTML+=invSalesDatePanelHtml(date,loc,'invJobSalesAdjMount',false,id);
  }
}
/* 매출변환 세부금액 상단 카드: 원본 일별정산(salesSummaryOriginal) 기준 + 아래 패널과 같은 보정·반영제외 적용 합계.
   · 보정·반영제외가 없으면 원본과 1원도 다르지 않은 숫자를 그대로 보여 준다.
   · 달라지면 작게 '원본 ○○원 (차이)' 병기. 아래 패널 데이터 로드가 끝나면 jobSalesDetailRefreshCard()가 카드만 다시 그린다. */
function jobSalesDetailRawRow(job,date,loc){
  const raw=(job&&Array.isArray(job.salesSummaryOriginal))?job.salesSummaryOriginal:null;
  if(!raw)return null;
  return raw.find(x=>String(x.date)===String(date)&&x.loc===loc)||null;
}
function jobSalesDetailGridHtml(job,r,date,loc){
  const m=v=>Number(v||0).toLocaleString('ko-KR');
  const raw=jobSalesDetailRawRow(job,date,loc)||r; /* 원본 일별정산 기준 */
  let card=null;
  try{
    if(typeof invAdjJobCardNumbers==='function'&&typeof invAdjJobSalesCache!=='undefined'){
      const entry=invAdjJobSalesCache.get(invAdjJobSalesKey(job.id,date,loc));
      card=invAdjJobCardNumbers(entry,raw,date,loc);
    }
  }catch(e){card=null;}
  const d=(card&&card.ready)?card.display:{sales:r.sales,returns:r.returns,spSales:r.spSales,spReturns:r.spReturns,shinsangMarketAmount:r.shinsangMarketAmount,finalTotal:r.finalTotal};
  const origTotal=Number(raw.finalTotal||0),shownTotal=Number(d.finalTotal||0),diff=shownTotal-origTotal;
  const shinsang=loc==='store'?`<div><small>신상마켓 금액</small><b>${m(d.shinsangMarketAmount)}원</b></div>`:'';
  const origNote=(origTotal!==shownTotal)?`<small class="jobSalesDetailOrig">원본 ${m(origTotal)}원 (${diff<0?'−':'+'}${m(Math.abs(diff))})</small>`:'';
  const notes=[];
  if(card&&card.ready&&card.excludedCount)notes.push(`<div class="small jobSalesDetailNote">반영제외 ${m(card.excludedCount)}건이 판매액·반품액·최종매출에서 빠졌습니다.</div>`);
  if(card&&card.ready&&card.adjustedCount)notes.push(`<div class="small jobSalesDetailNote">재고관리 보정 ${m(card.adjustedCount)}건이 반영된 값입니다.</div>`);
  if(!card||!card.ready)notes.push(`<div class="small jobSalesDetailNote">아래 매출 내역의 보정·반영제외를 반영해 다시 계산 중…</div>`);
  return `<div class="jobSalesDetailGrid">
      <div><small>판매액</small><b>${m(d.sales)}원</b></div>
      <div><small>반품액</small><b>${m(d.returns)}원</b></div>
      <div><small>S/P 판매액</small><b>${m(d.spSales)}원</b></div>
      <div><small>S/P 반품액</small><b>${m(d.spReturns)}원</b></div>
      ${shinsang}
      <div><small>최종매출</small><b class="jobSalesDetailFinal">${m(shownTotal)}원</b>${origNote}</div>
    </div>${notes.join('')}`;
}
function jobSalesDetailRefreshCard(){
  const box=document.getElementById('jobSalesDetail');
  if(!box||box.classList.contains('hidden'))return;
  const key=box.dataset.detailKey||'';
  if(!key)return;
  const parts=key.split('|');
  if(parts.length<3)return;
  const loc=parts[parts.length-1],date=parts[parts.length-2],id=parts.slice(0,-2).join('|');
  const j=jobCache.find(x=>x.id===id);
  if(!j)return;
  const r=salesForJob(j).find(x=>String(x.date)===String(date)&&x.loc===loc);
  if(!r)return;
  const grid=box.querySelector('.jobSalesDetailGrid');
  if(!grid)return;
  const holder=document.createElement('div');
  holder.innerHTML=jobSalesDetailGridHtml(j,r,date,loc);
  const newGrid=holder.querySelector('.jobSalesDetailGrid');
  if(!newGrid)return;
  box.querySelectorAll('.jobSalesDetailNote').forEach(n=>n.remove());
  grid.replaceWith(newGrid);
  let ref=newGrid;
  for(const n of holder.querySelectorAll('.jobSalesDetailNote')){ref.insertAdjacentElement('afterend',n);ref=n;}
}
window.jobSalesDetailRefreshCard=jobSalesDetailRefreshCard;
async function downloadJobOutput(id,type){try{await activateJob(id);if(type==='sales')downloadSales(id);else if(type==='cash')downloadCash(id);else if(type==='receipt')await downloadCashReceipt(id)}catch(e){showError(e)}}
function setupJobListResize(){const v=$('jobListViewport'),h=$('jobResizeHandle');if(!v||!h)return;const saved=Number(localStorage.getItem(JOB_LIST_HEIGHT_KEY));if(saved>=150&&saved<=720)v.style.height=saved+'px';h.addEventListener('pointerdown',e=>{e.preventDefault();const y=e.clientY,hh=v.getBoundingClientRect().height;h.setPointerCapture(e.pointerId);const move=ev=>v.style.height=Math.max(150,Math.min(720,hh+(ev.clientY-y)))+'px';const up=ev=>{h.releasePointerCapture(ev.pointerId);localStorage.setItem(JOB_LIST_HEIGHT_KEY,String(Math.round(v.getBoundingClientRect().height)));h.removeEventListener('pointermove',move);h.removeEventListener('pointerup',up)};h.addEventListener('pointermove',move);h.addEventListener('pointerup',up)})}

window.openJobAll=openJobAll;window.focusJobSection=focusJobSection;window.showJobSalesDetail=showJobSalesDetail;window.downloadJobOutput=downloadJobOutput;

