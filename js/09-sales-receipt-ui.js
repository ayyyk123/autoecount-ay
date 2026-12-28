/* js/09-sales-receipt-ui.js — 일일 매출 화면 · 현금영수증 체크 UI
   구 index.html 인라인 스크립트 L2165~L2501 (실행 순서 유지용 파일) */
function formatDisplayDate(ymdStr){
  const s=String(ymdStr||'');
  if(!/^\d{8}$/.test(s))return s;
  return `${Number(s.slice(4,6))}/${Number(s.slice(6,8))}`;
}

function renderDailySalesTop(dayTotals){
  const sec=$('dailySalesTopSection'),box=$('dailySalesTop');
  if(!dayTotals||!dayTotals.length){
    sec.classList.add('hidden');
    box.innerHTML='';
    return;
  }
  sec.classList.remove('hidden');

  let h='<div class="dailyTotalWrap">';
  const one=dayTotals.length===1;
  for(const r of dayTotals){
    const label=one
      ? `오늘 최종매출 · ${formatDisplayDate(r.date)}`
      : `${formatDisplayDate(r.date)} 최종매출`;
    h+=`<div class="dailyTotalCard"><small>${label}</small><b>${Number(r.finalTotal||0).toLocaleString('ko-KR')}원</b></div>`;
  }
  h+='</div>';
  box.innerHTML=h;
}

function renderSettlementSummaries(summaries,dayTotals){
  const sec=$('settlementSummarySection'),box=$('settlementSummaryTable');
  if(!summaries.length){sec.classList.add('hidden');box.innerHTML='';return;}
  sec.classList.remove('hidden');

  const m=v=>Number(v||0).toLocaleString('ko-KR');
  let h='<table><thead><tr><th>일자</th><th>구분</th><th>파일</th><th>판매액</th><th>반품액</th><th>S/P판매액</th><th>S/P반품액</th><th>최종합계</th></tr></thead><tbody>';
  for(const r of summaries){
    h+=`<tr><td>${r.date}</td><td>${r.loc==='store'?'매장':'창고'}</td><td>${esc(r.fileName)}</td><td>${m(r.sales)}</td><td>${m(r.returns)}</td><td>${m(r.spSales)}</td><td>${m(r.spReturns)}</td><td><b>${m(r.finalTotal)}</b></td></tr>`;
  }
  h+='</tbody></table>';

  if(dayTotals.length){
    h+='<div style="margin-top:12px"><b>날짜별 합계</b></div><table><thead><tr><th>일자</th><th>판매액</th><th>반품액</th><th>S/P판매액</th><th>S/P반품액</th><th>최종합계</th></tr></thead><tbody>';
    for(const r of dayTotals){
      h+=`<tr><td>${r.date}</td><td>${m(r.sales)}</td><td>${m(r.returns)}</td><td>${m(r.spSales)}</td><td>${m(r.spReturns)}</td><td><b>${m(r.finalTotal)}</b></td></tr>`;
    }
    h+='</tbody></table>';
  }
  box.innerHTML=h;
}


function dateInputToYmd(v){return String(v||'').replace(/-/g,'')}
function ymdToInput(v){const s=String(v||'');return /^\d{8}$/.test(s)?`${s.slice(0,4)}-${s.slice(4,6)}-${s.slice(6,8)}`:''}
function appendMemoText(base,addition){base=norm(base);addition=norm(addition);if(!addition)return base||null;if(!base)return addition;if(base.split('/').join('|').includes(addition.split('/').join('|')))return base;return base+'/'+addition}
function receiptConfirmationPendingCount(){return (state.cashReceiptRows||[]).filter(r=>!currentReceiptConfirmations[r.id]?.confirmed).length}
function confirmedReceiptMemo(r){const c=currentReceiptConfirmations[r.id];if(!(c?.confirmed&&c.issueDate))return'';const approval=norm(c.approvalNo||'');return approval?`${c.issueDate}/자진발급/승인번호 ${approval}`:`${c.issueDate}/자진발급`}
function applyAllSalesMemos(){
  if(!(state.baseSalesRows||[]).length)return;
  state.salesRows=state.baseSalesRows.map(r=>[...r]);
  const meta=state.salesRowMeta||[];
  for(const r of state.cashReceiptRows||[]){
    const memo=confirmedReceiptMemo(r);if(!memo)continue;
    const i=meta.findIndex(x=>x.first&&x.ticketKey===r.ticketKey);if(i>=0)state.salesRows[i][16]=appendMemoText(state.salesRows[i][16],memo);
  }
  for(const a of generalActions||[]){
    let memo='';
    if(a.type==='issue'&&a.status==='issued'&&a.issueDate)memo=generalActionMemoText(a);
    if(a.type==='cancel'&&a.status==='cancelled'&&a.cancelDate){const aps=(a.targets||[]).map(t=>t.approvalNo).filter(Boolean).join(',');memo=`${a.cancelDate}/자진발급취소 ${Number(a.amount||0).toLocaleString('ko-KR')}${aps?'/승인번호 '+aps:''}`;}
    if(!memo)continue;
    for(const entryId of a.entryIds||[]){const i=meta.findIndex(x=>x.first&&x.ticketKey===entryId);if(i>=0)state.salesRows[i][16]=appendMemoText(state.salesRows[i][16],memo);}
  }
  /* 재고관리 '매출 수동 추가' 보정의 적요(inventorySalesAdjustments.summary)도 같은 판매 적요(r[16])에 합친다 — 금액·수량은 건드리지 않는다 */
  try{if(typeof invAdjApplySummariesToSalesRows==='function')invAdjApplySummariesToSalesRows();}catch(e){}
}
async function saveReceiptDraftState(){
  if(!user)return;
  if(!activeJobId)activeJobId=jobIdForCurrentState();
  if(!activeJobId)return;
  await cloudJobDoc(activeJobId).set({
    receiptDraftDates:currentReceiptDraftDates,
    receiptDraftApprovals:currentReceiptDraftApprovals,
    receiptBulkDate:currentReceiptBulkDate||'',
    updatedAtMs:Date.now(),
    updatedAt:firebase.firestore.FieldValue.serverTimestamp()
  },{merge:true});
}
async function saveReceiptConfirmation(id,confirmed,issueDate,approvalNo){
  if(!activeJobId)activeJobId=jobIdForCurrentState();
  if(confirmed&&!issueDate)throw new Error('발급일을 먼저 선택해 주세요.');

  const approval=norm(approvalNo||'');
  if(issueDate)currentReceiptDraftDates[id]=issueDate;
  if(approval)currentReceiptDraftApprovals[id]=approval;
  else if(!currentReceiptConfirmations[id]?.confirmed)delete currentReceiptDraftApprovals[id];

  if(confirmed){
    currentReceiptConfirmations[id]={
      confirmed:true,
      issueDate:dateInputToYmd(issueDate),
      approvalNo:approval,
      updatedAtMs:Date.now()
    };
  }else{
    delete currentReceiptConfirmations[id];
  }

  applyAllSalesMemos();
  if(user&&activeJobId){
    const pending=receiptConfirmationPendingCount();
    const snap=await cloudJobDoc(activeJobId).get(),d=snap.exists?snap.data():{};
    const metrics={...(d.metrics||jobMetrics(state)),receiptConfirmPending:pending};
    await cloudJobDoc(activeJobId).set({
      receiptConfirmations:currentReceiptConfirmations,
      receiptDraftDates:currentReceiptDraftDates,
      receiptDraftApprovals:currentReceiptDraftApprovals,
      receiptBulkDate:currentReceiptBulkDate||'',
      receiptConfirmedCount:(state.cashReceiptRows||[]).length-pending,
      receiptConfirmPending:pending,
      metrics,
      updatedAtMs:Date.now(),
      updatedAt:firebase.firestore.FieldValue.serverTimestamp()
    },{merge:true});
    await refreshJobCache();
  }
  finishRender();
}
window.onReceiptCheck=async function(id,el){
  try{
    const dom=safeDomId(id);
    const dateEl=document.getElementById('receiptDate_'+dom);
    const approvalEl=document.getElementById('receiptApproval_'+dom);
    const v=dateEl?.value||currentReceiptDraftDates[id]||'';
    const approval=norm(approvalEl?.value||currentReceiptDraftApprovals[id]||currentReceiptConfirmations[id]?.approvalNo||'');
    if(el.checked&&!v){
      el.checked=false;
      throw new Error('이 건의 자진발급 날짜를 먼저 선택해 주세요.');
    }
    if(el.checked&&!approval){
      el.checked=false;
      throw new Error('이 건의 승인번호를 입력해 주세요.');
    }
    if(v)currentReceiptDraftDates[id]=v;
    if(approval)currentReceiptDraftApprovals[id]=approval;
    await saveReceiptConfirmation(id,el.checked,v,approval);
  }catch(e){alert(e.message||e)}
}
function safeDomId(s){return simpleHash(String(s))}
window.onReceiptDateChange=function(id,v){
  if(v)currentReceiptDraftDates[id]=v;
  else delete currentReceiptDraftDates[id];
  const c=currentReceiptConfirmations[id];
  if(c?.confirmed){
    const approval=norm(currentReceiptDraftApprovals[id]||c.approvalNo||document.getElementById('receiptApproval_'+safeDomId(id))?.value||'');
    saveReceiptConfirmation(id,true,v,approval).catch(e=>alert(e.message||e));
  }else{
    saveReceiptDraftState().catch(e=>console.warn('현금영수증 임시 발급일 저장 실패',e));
  }
}
window.onReceiptApprovalChange=function(id,v){
  const approval=norm(v||'');
  if(approval)currentReceiptDraftApprovals[id]=approval;
  else delete currentReceiptDraftApprovals[id];
  const c=currentReceiptConfirmations[id];
  if(c?.confirmed){
    const issueDate=document.getElementById('receiptDate_'+safeDomId(id))?.value||currentReceiptDraftDates[id]||ymdToInput(c.issueDate||'');
    saveReceiptConfirmation(id,true,issueDate,approval).catch(e=>alert(e.message||e));
  }else{
    saveReceiptDraftState().catch(e=>console.warn('현금영수증 임시 승인번호 저장 실패',e));
  }
}
window.onReceiptBulkDateChange=function(v){
  currentReceiptBulkDate=v||'';
  saveReceiptDraftState().catch(e=>console.warn('현금영수증 일괄 발급일 저장 실패',e));
}
async function applyBulkReceiptDate(){
  const v=$('receiptBulkDate')?.value||currentReceiptBulkDate;
  if(!v){alert('일괄 적용할 발급일을 선택해 주세요.');return}
  currentReceiptBulkDate=v;
  for(const r of state.cashReceiptRows||[]){
    if(currentReceiptConfirmations[r.id]?.confirmed)continue;
    currentReceiptDraftDates[r.id]=v;
    const el=$('receiptDate_'+safeDomId(r.id));
    if(el)el.value=v;
  }
  try{await saveReceiptDraftState()}catch(e){console.warn('현금영수증 일괄 발급일 저장 실패',e)}
}
window.applyBulkReceiptDate=applyBulkReceiptDate;

/* v4.71 현금영수증 발급완료 전체체크: 실제 홈택스 발급행위와 구별되는 프로그램 확인기록만 일괄 변경. */
let receiptBulkConfirmBusyV471=false;
function syncReceiptAllCheckboxV471(){
  const el=document.getElementById('receiptAllCheckbox');if(!el)return;
  const rows=state.cashReceiptRows||[],done=rows.filter(r=>currentReceiptConfirmations[r.id]?.confirmed).length;
  el.checked=rows.length>0&&done===rows.length;
  el.indeterminate=done>0&&done<rows.length;
  el.disabled=receiptBulkConfirmBusyV471;
}
window.onReceiptCheckAll=async function(el){
  if(receiptBulkConfirmBusyV471){syncReceiptAllCheckboxV471();return}
  const checked=!!el.checked,rows=state.cashReceiptRows||[];
  const targets=rows.filter(r=>!!currentReceiptConfirmations[r.id]?.confirmed!==checked);
  if(!targets.length){syncReceiptAllCheckboxV471();return}
  const bulkDate=document.getElementById('receiptBulkDate')?.value||currentReceiptBulkDate||'';
  const prepared=[],missingDates=[],missingApprovals=[];
  for(const r of targets){
    const id=r.id,old=currentReceiptConfirmations[id]||{},dom=safeDomId(id);
    const dateEl=document.getElementById('receiptDate_'+dom),approvalEl=document.getElementById('receiptApproval_'+dom);
    // 화면 입력값을 가장 먼저 반영한다. 일괄 발급일을 지정했다면 날짜 미입력 행에도 사용한다.
    const issueDate=dateEl?.value||currentReceiptDraftDates[id]||ymdToInput(old.issueDate||'')||bulkDate;
    const approval=norm(approvalEl?approvalEl.value:(currentReceiptDraftApprovals[id]||old.approvalNo||''));
    prepared.push({id,issueDate,approval,old});
    if(checked&&!issueDate)missingDates.push(r);
    if(checked&&!approval)missingApprovals.push(r);
  }
  if(checked&&missingDates.length){
    alert(`발급일이 없는 거래가 ${missingDates.length}건 있습니다.\n\n상단 '발급일 일괄선택'에서 실제 발급일을 지정한 후 다시 전체 체크해 주세요.`);
    syncReceiptAllCheckboxV471();return;
  }
  const warning=checked&&missingApprovals.length?`\n\n주의: 승인번호 미입력 ${missingApprovals.length}건이 있습니다. 미입력 승인번호는 공란으로 남으며 추후 건별로 보완할 수 있습니다.`:'';
  const message=checked
    ?`홈택스에서 실제 발급한 ${targets.length}건을 프로그램에서 발급완료로 일괄 표시할까요?\n\n이 버튼은 홈택스 현금영수증을 발급하지 않습니다.${warning}`
    :`기존 발급완료 ${targets.length}건의 프로그램 완료표시를 모두 해제할까요?\n\n홈택스의 실제 발급내역은 취소되지 않으며, 기존 발급일/승인번호 입력값은 보존됩니다.`;
  if(!confirm(message)){syncReceiptAllCheckboxV471();return}
  const backup={confirmations:currentReceiptConfirmations,dates:currentReceiptDraftDates,approvals:currentReceiptDraftApprovals};
  const newConfirmations={...backup.confirmations},newDates={...backup.dates},newApprovals={...backup.approvals};
  const now=Date.now();
  for(const x of prepared){
    if(checked){
      newConfirmations[x.id]={confirmed:true,issueDate:dateInputToYmd(x.issueDate),approvalNo:x.approval,updatedAtMs:now};
      newDates[x.id]=x.issueDate;
      if(x.approval)newApprovals[x.id]=x.approval;else delete newApprovals[x.id];
    }else{
      delete newConfirmations[x.id];
      if(x.issueDate)newDates[x.id]=x.issueDate;
      if(x.approval)newApprovals[x.id]=x.approval;
    }
  }
  receiptBulkConfirmBusyV471=true;
  syncReceiptAllCheckboxV471();
  try{
    if(!activeJobId)activeJobId=jobIdForCurrentState();
    if(user&&activeJobId){
      const pending=rows.filter(r=>!newConfirmations[r.id]?.confirmed).length;
      const snap=await cloudJobDoc(activeJobId).get(),d=snap.exists?snap.data():{};
      const metrics={...(d.metrics||jobMetrics(state)),receiptConfirmPending:pending};
      // 한 건씩 저장하면 중간실패·중복 요청 위험이 있어 한 번에 저장한다.
      await cloudJobDoc(activeJobId).set({
        receiptConfirmations:newConfirmations,
        receiptDraftDates:newDates,
        receiptDraftApprovals:newApprovals,
        receiptBulkDate:bulkDate,
        receiptConfirmedCount:rows.length-pending,
        receiptConfirmPending:pending,
        metrics,
        updatedAtMs:Date.now(),
        updatedAt:firebase.firestore.FieldValue.serverTimestamp()
      },{merge:true});
    }
    currentReceiptConfirmations=newConfirmations;
    currentReceiptDraftDates=newDates;
    currentReceiptDraftApprovals=newApprovals;
    currentReceiptBulkDate=bulkDate;
    applyAllSalesMemos();
    finishRender();
    if(user&&activeJobId){try{await refreshJobCache()}catch(e){console.warn('발급완료 일괄처리 작업목록 갱신 실패',e)}}
  }catch(e){
    alert('발급완료 일괄처리를 저장하지 못했습니다: '+(e.message||e));
  }finally{
    receiptBulkConfirmBusyV471=false;
    syncReceiptAllCheckboxV471();
  }
};
function renderReceiptSummary(rows,warnings){
  const sec=$('receiptSection'),box=$('receiptSummary'),rv=state.receiptValidation=normalizeReceiptValidationV470(state.receiptValidation);
  if(!rows.length && !warnings.length && !(rv?.mismatches?.length)){sec.classList.add('hidden');box.innerHTML='';return;}
  sec.classList.remove('hidden');
  const m=v=>Number(v||0).toLocaleString('ko-KR'),pending=rows.filter(r=>!currentReceiptConfirmations[r.id]?.confirmed).length,total=rows.reduce((s,r)=>s+r.total,0),rm=state.meta||{};
  let h=`<p><b>발급대상 ${rows.length.toLocaleString()}건 · 총 ${m(total)}원</b> · ${pending?`<span class="statusPill warn">발급확인 ${pending}건 남음</span>`:'<span class="statusPill ok">전건 발급확인 완료</span>'}</p>`;
  if(rm.receiptBasis==='sales'){
    h+=`<div class="receiptReconcile"><span class="ok">✓ 기준: 거래처명 ‘일반거래처’ 판매장끼</span><span class="ok">판매 ${Number(rm.receiptSalesCount||rows.length).toLocaleString()}건 · ${m(rm.receiptSalesTotal||total)}원</span><span>입금·수금·이월잔액은 발급금액 계산에서 제외</span></div>`;
  }
  if(rv&&((rows.length)||(rv.mismatches?.length))){
    if(rv.ok){
      h+=`<div class="receiptReconcile"><span class="ok">✓ 금액 교차검증 통과</span><span class="ok">일별정산 ${Number(rv.expectedCount||0).toLocaleString()}건 · ${m(rv.expectedTotal||0)}원</span><span class="ok">발급파일 ${Number(rv.receiptCount||0).toLocaleString()}건 · ${m(rv.receiptTotal||0)}원</span></div>`;
    }else{
      h+=`<div class="cashCloseEquation bad" style="margin:8px 0"><b>현금영수증 금액 교차검증 실패 ${Number(rv.mismatches?.length||0).toLocaleString()}건</b><br><span class="small">일별정산의 원 판매금액과 판매내역 장끼합계·현금영수증 생성금액을 비교했습니다. 불일치가 있으면 일괄발급 파일 다운로드가 차단됩니다.</span></div>`;
      h+='<table><thead><tr><th>판매일</th><th>No.</th><th>일별정산 원금액</th><th>판매내역 장끼합계</th><th>현금영수증 생성금액</th><th>차이</th><th>원인</th></tr></thead><tbody>';
      for(const x of rv.mismatches||[]){
        const ev=x.expectedAmount==null?'-':m(x.expectedAmount),dv=x.detailAmount==null?'-':m(x.detailAmount),diff=x.diff==null?'-':m(x.diff);
        h+=`<tr><td>${esc(formatDisplayDate(x.date))}</td><td>${Number(x.no)||''}</td><td>${ev}</td><td>${dv}</td><td>${m(x.receiptAmount||0)}</td><td class="bad"><b>${diff}</b></td><td>${esc(x.reason||'')}</td></tr>`;
      }
      h+='</tbody></table>';
    }
  }
  if(rows.length){
    h+=`<div class="receiptConfirmTop"><label>발급일 일괄선택 <input id="receiptBulkDate" type="date" value="${escAttr(currentReceiptBulkDate||'')}" onchange="onReceiptBulkDateChange(this.value)"></label><button type="button" class="btn light" onclick="applyBulkReceiptDate()">미확인 건 날짜 일괄적용</button><button type="button" class="btn light" onclick="downloadReceiptAuditList()">발급대상 목록 엑셀</button>${pending===0?'<button type="button" class="btn light" onclick="downloadCashReceipt(activeJobId,true)">일괄발급 파일 다시받기</button>':''}<span class="small">판매일 기준 일반거래처 판매건입니다. 홈택스 실제 발급일과 승인번호를 입력한 뒤 건별 체크하세요.</span></div>`;
    h+='<table><thead><tr><th>발급완료 <label class="receiptAllCheck" title="발급완료 전체 체크/해제"><input id="receiptAllCheckbox" type="checkbox" onchange="onReceiptCheckAll(this)">전체</label></th><th>발급일</th><th>승인번호</th><th>판매일</th><th>No.</th><th>총거래금액</th><th>공급가액</th><th>부가세액</th><th>원 적요</th><th>판매 적요 반영</th></tr></thead><tbody>';
    for(const r of rows){const c=currentReceiptConfirmations[r.id]||{},dom=safeDomId(r.id),issueInput=c.confirmed?ymdToInput(c.issueDate||''):(currentReceiptDraftDates[r.id]||''),approvalInput=c.approvalNo||currentReceiptDraftApprovals[r.id]||'',memoPreview=confirmedReceiptMemo(r);h+=`<tr class="${c.confirmed?'receiptDoneRow':''}"><td><input type="checkbox" ${c.confirmed?'checked':''} onchange="onReceiptCheck('${escAttr(r.id)}',this)"></td><td><input id="receiptDate_${dom}" class="receiptRowDate" type="date" value="${escAttr(issueInput)}" onchange="onReceiptDateChange('${escAttr(r.id)}',this.value)"></td><td><input id="receiptApproval_${dom}" class="receiptApproval" type="text" inputmode="numeric" value="${escAttr(approvalInput)}" placeholder="승인번호" onchange="onReceiptApprovalChange('${escAttr(r.id)}',this.value)"></td><td>${formatDisplayDate(r.date)}</td><td>${r.no}</td><td>${m(r.total)}</td><td>${m(r.supply)}</td><td>${m(r.tax)}</td><td><span class="small">${esc((typeof invAdjReceiptMemoText==='function'?invAdjReceiptMemoText(r):r.memo)||'-')}</span></td><td>${c.confirmed?`<b>${esc(memoPreview)}</b>`:'-'}</td></tr>`;}
    h+='</tbody></table>';
  }
  const confirmedWithoutApproval=rows.filter(r=>currentReceiptConfirmations[r.id]?.confirmed&&!norm(currentReceiptConfirmations[r.id]?.approvalNo||'')).length;
  if(confirmedWithoutApproval)h+=`<p class="warn">발급완료 표시 중 승인번호 미입력 ${confirmedWithoutApproval.toLocaleString()}건 · 실제 홈택스 발급내역과 대조하고 승인번호를 보완해 주세요.</p>`;
  if(warnings.length){h+='<p class="warn"><b>자동 제외된 확인 필요 건</b> · 이 항목은 현금영수증 파일에 자동으로 넣지 않습니다.</p><ul>';for(const w of warnings)h+=`<li>${esc(w)}</li>`;h+='</ul>';}
  box.innerHTML=h;
  syncReceiptAllCheckboxV471();
}
function decodeBase64Bytes(b64){
  const bin=atob(b64);
  const arr=new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++)arr[i]=bin.charCodeAt(i);
  return arr;
}

function findReceiptHeader(ws){
  const aoa=XLSX.utils.sheet_to_json(ws,{header:1,defval:null,raw:true,blankrows:true});
  for(let r=0;r<Math.min(aoa.length,50);r++){
    const row=(aoa[r]||[]).map(norm);
    if(row.includes('용도구분') && row.includes('발급수단번호'))return {rowIndex:r,headers:row};
  }
  throw new Error('현금영수증 양식의 헤더(용도구분/발급수단번호)를 찾지 못했습니다.');
}

function setReceiptCell(ws,row,col,value){
  const addr=XLSX.utils.encode_cell({r:row,c:col});
  if(value===null||value===undefined||value===''){
    delete ws[addr];
    return;
  }
  ws[addr]={t:typeof value==='number'?'n':'s',v:value};
}

function receiptRowsToWorkbook(rows,memoFn){
  const bytes=decodeBase64Bytes(window.CASH_RECEIPT_TEMPLATE_B64);
  const wb=XLSX.read(bytes,{type:'array',cellStyles:true,cellFormula:true});
  const sheetName=wb.SheetNames.includes('엑셀업로드양식')?'엑셀업로드양식':wb.SheetNames[0],ws=wb.Sheets[sheetName],info=findReceiptHeader(ws),h=info.headers;
  const idxPurpose=h.indexOf('용도구분'),idxNumber=h.indexOf('발급수단번호'),idxTotal=h.findIndex(x=>x.includes('총거래금액')),idxSupply=h.indexOf('공급가액'),idxTax=h.findIndex(x=>x.includes('부가가치세')||x.includes('부가세')),idxMemo=h.indexOf('메모');
  if([idxPurpose,idxNumber,idxTotal,idxSupply,idxTax].some(x=>x<0))throw new Error('현금영수증 양식의 필수 열을 찾지 못했습니다.');
  rows.forEach((r,i)=>{const rr=info.rowIndex+1+i;setReceiptCell(ws,rr,idxPurpose,r.purpose||'0');setReceiptCell(ws,rr,idxNumber,r.issueNumber||'010-000-1234');setReceiptCell(ws,rr,idxTotal,r.total);setReceiptCell(ws,rr,idxSupply,r.supply);setReceiptCell(ws,rr,idxTax,r.tax);if(idxMemo>=0)setReceiptCell(ws,rr,idxMemo,memoFn?memoFn(r):'');});
  const ref=XLSX.utils.decode_range(ws['!ref']||'A1:A1');ref.e.r=Math.max(ref.e.r,info.rowIndex+rows.length);ref.e.c=Math.max(ref.e.c,Math.max(idxPurpose,idxNumber,idxTotal,idxSupply,idxTax,idxMemo));ws['!ref']=XLSX.utils.encode_range(ref);return wb;
}
