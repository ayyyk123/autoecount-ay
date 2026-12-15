/* js/22-tax-manual-invoice.js — 수기 세금계산서 · 월 합계 동기화
   구 index.html 인라인 스크립트 L8400~L8899 (실행 순서 유지용 파일) */
function taxMonthAggregationTotal(r){
  const m=normalizeTaxManualInvoice(r);
  return (m.lines||[]).reduce((s,x)=>s+Number(x.amount||0),0);
}
function taxDateAggregationTotal(r){
  const m=normalizeTaxManualInvoice(r);
  return (m.dateLines||[]).reduce((s,x)=>s+Number(x.amount||0),0);
}
function taxManualInvoiceTotal(r){
  const m=r?.manualInvoice;
  if(!m?.enabled)return Number(r?.expectedAmount||0);
  normalizeTaxManualInvoice(r);
  return m.mode==='date'?taxDateAggregationTotal(r):taxMonthAggregationTotal(r);
}
function taxManualInvoiceAmountForMonth(r,month){
  const m=normalizeTaxManualInvoice(r);
  return taxManualInvoiceAmountForMonthObject(m,month||taxBookState.month||'');
}
function syncTaxManualInvoiceExpected(r,month=taxBookState.month||''){
  if(!r?.manualInvoice?.enabled)return;
  const m=normalizeTaxManualInvoice(r);
  const allocated=taxManualInvoiceAmountForMonthObject(m,month);
  r.expectedAmount=allocated;
  r.received=!!m.received;
  // 수기합산은 각 월별 배분액을 월 매입합계/실제수취합계에 사용한다.
  r.actualAmount=allocated;
  if(!m.received)r.expectedConfirmed=false;
}
function taxManualInvoiceSummaryText(r){
  if(!r?.manualInvoice?.enabled)return '';
  const m=normalizeTaxManualInvoice(r);
  const recv=m.receiveMonth?`${Number(m.receiveMonth.slice(5))}월 일괄수취${m.received?' 완료':''}`:'수취월 미지정';
  if(m.mode==='date'){
    const lines=(m.dateLines||[]).filter(x=>Number(x.amount||0)!==0||x.date);
    const detail=lines.map(x=>`${x.date||'날짜미정'} ${taxMoney(x.amount||0)}`).join(' + ');
    return `날짜별합산 · ${detail||'금액 미입력'} · ${recv}`;
  }
  const lines=(m.lines||[]).filter(x=>Number(x.amount||0)!==0||x.month);
  const detail=lines.map(x=>`${Number(String(x.month||'').slice(5))||'?'}월 ${taxMoney(x.amount||0)}`).join(' + ');
  return `월별합산 · ${detail||'금액 미입력'} · ${recv}`;
}

async function syncTaxManualInvoiceAcrossMonths(r,sourceMonth=taxBookState.month||'',options={}){
  if(!user||!r?.manualInvoice?.enabled)return;
  const m=normalizeTaxManualInvoice(r);
  if(!m.groupId)m.groupId=`mi_${safeId(r.masterId||r.id||r.name||'row')}_${Date.now()}`;
  const previous=[...(m.syncedMonths||[])];
  const targetMonths=taxManualInvoiceMonthsFromObject(m);
  if(sourceMonth&&!targetMonths.includes(sourceMonth)&&taxManualInvoiceAmountForMonthObject(m,sourceMonth)!==0)targetMonths.push(sourceMonth);
  const allMonths=[...new Set([...previous,...targetMonths])].filter(x=>/^\d{4}-\d{2}$/.test(x)).sort();

  m.allocationVersion=2;
  m.syncedMonths=[...targetMonths].sort();

  const snaps=await Promise.all(allMonths.map(month=>userCol('taxMonthlyBooks').doc(month).get()));
  const batch=db.batch();

  for(let n=0;n<allMonths.length;n++){
    const month=allMonths[n],snap=snaps[n],d=snap.exists?(snap.data()||{}):{};
    let rows=Array.isArray(d.purchases)?d.purchases.map(x=>({...x})):[];

    let idx=rows.findIndex(x=>String(x?.manualInvoice?.groupId||'')===m.groupId);
    if(idx<0&&month===sourceMonth){
      idx=rows.findIndex(x=>String(x?.id||'')===String(r.id||''));
      if(idx<0&&r.masterId)idx=rows.findIndex(x=>String(x?.masterId||'')===String(r.masterId));
      if(idx<0)idx=rows.findIndex(x=>norm(x?.name||'')===norm(r.name||''));
    }
    if(idx<0&&r.masterId){
      idx=rows.findIndex(x=>String(x?.masterId||'')===String(r.masterId)&&x?.manualInvoice?.enabled);
    }

    if(!targetMonths.includes(month)){
      // 과거 동기화월에서 빠진 달은 이 그룹의 복제행만 제거
      if(idx>=0&&String(rows[idx]?.manualInvoice?.groupId||'')===m.groupId)rows.splice(idx,1);
      batch.set(userCol('taxMonthlyBooks').doc(month),{
        purchases:rows,
        updatedAt:firebase.firestore.FieldValue.serverTimestamp()
      },{merge:true});
      continue;
    }

    const old=idx>=0?rows[idx]:null;
    const copyManual=cloneTaxManualInvoice(m);
    copyManual.allocationVersion=2;
    copyManual.syncedMonths=[...targetMonths].sort();

    const allocated=taxManualInvoiceAmountForMonthObject(copyManual,month);
    const row={
      ...(old||{}),
      id:old?.id||r.id||`mirow_${safeId(m.groupId)}_${month}`,
      masterId:old?.masterId||r.masterId||'',
      name:old?.name||r.name||'',
      fixed:old?.fixed!==undefined?old.fixed:r.fixed!==false,
      expectedAmount:allocated,
      expectedConfirmed:m.received?true:!!old?.expectedConfirmed,
      received:!!m.received,
      actualAmount:allocated,
      reason:old?.reason||r.reason||'',
      manualInvoice:copyManual
    };
    if(idx>=0)rows[idx]=row;else rows.push(row);

    batch.set(userCol('taxMonthlyBooks').doc(month),{
      purchases:rows,
      updatedAt:firebase.firestore.FieldValue.serverTimestamp()
    },{merge:true});
  }
  await batch.commit();

  // 현재 화면행도 동일 상태로 즉시 반영
  r.manualInvoice=cloneTaxManualInvoice(m);
  syncTaxManualInvoiceExpected(r,sourceMonth);
  if(m.received)r.expectedConfirmed=true;

  if(!options.skipYearReload){
    await loadTaxYearBooks((sourceMonth||taxBookState.month||'').slice(0,4));
  }
  if(!options.skipRender)renderTaxBook();
}
async function saveTaxManualInvoiceGroup(r){
  await syncTaxManualInvoiceAcrossMonths(r,taxBookState.month||'');
}

window.toggleTaxManualInvoice=async function(i,checked){
  const r=taxBookState.purchases[i];if(!r)return;
  const m=normalizeTaxManualInvoice(r);
  m.enabled=checked;
  if(checked){
    if(!m.lines.length&&!m.dateLines.length){
      m.lines=[{id:`line_${Date.now()}`,month:taxBookState.month||'',amount:Number(r.expectedAmount||0)}];
      m.mode='month';
    }
    if(!m.receiveMonth)m.receiveMonth=taxBookState.month||'';
    m.received=false;m.receivedAtMonth='';
    syncTaxManualInvoiceExpected(r);
    await saveTaxManualInvoiceGroup(r);
  }else{
    await saveTaxBook();
  }
}
window.setTaxAggregationMode=async function(i,mode){
  const r=taxBookState.purchases[i];if(!r)return;
  const m=normalizeTaxManualInvoice(r);
  if(!['month','date'].includes(mode))return;
  m.enabled=true;
  m.mode=mode;
  if(mode==='month'&&!m.lines.length){
    m.lines=[{id:`line_${Date.now()}`,month:taxBookState.month||'',amount:Number(r.expectedAmount||0)}];
  }
  if(mode==='date'&&!m.dateLines.length){
    const d=(taxBookState.month||'')+'-01';
    m.dateLines=[{id:`date_${Date.now()}`,date:d,amount:Number(r.expectedAmount||0)}];
  }
  syncTaxManualInvoiceExpected(r);
  await saveTaxManualInvoiceGroup(r);
}

window.toggleTaxAggregationDetail=async function(i){
  const r=taxBookState.purchases[i];if(!r)return;
  const m=normalizeTaxManualInvoice(r);
  m.detailOpen=!m.detailOpen;
  await saveTaxBook();
}
window.toggleTaxAggSection=async function(i,type){
  const r=taxBookState.purchases[i];if(!r)return;
  const m=normalizeTaxManualInvoice(r);
  if(type==='month')m.monthCollapsed=!m.monthCollapsed;
  if(type==='date')m.dateCollapsed=!m.dateCollapsed;
  await saveTaxBook();
}
window.addTaxManualInvoiceLine=async function(i){
  const r=taxBookState.purchases[i];if(!r)return;
  const m=normalizeTaxManualInvoice(r);
  m.enabled=true;
  m.mode='month';
  m.monthCollapsed=false;
  m.lines.push({id:`line_${Date.now()}_${m.lines.length}`,month:taxBookState.month||'',amount:0});
  syncTaxManualInvoiceExpected(r);
  await saveTaxManualInvoiceGroup(r);
}
window.editTaxManualInvoiceLineMonth=async function(i,j,v){
  const r=taxBookState.purchases[i];if(!r)return;
  const m=normalizeTaxManualInvoice(r);if(!m.lines[j])return;
  m.mode='month';
  m.lines[j].month=String(v||'');
  syncTaxManualInvoiceExpected(r);
  await saveTaxManualInvoiceGroup(r);
}
window.editTaxManualInvoiceLineAmount=async function(i,j,v){
  const r=taxBookState.purchases[i];if(!r)return;
  const m=normalizeTaxManualInvoice(r);if(!m.lines[j])return;
  m.mode='month';
  m.lines[j].amount=parseTaxMoney(v);
  syncTaxManualInvoiceExpected(r);
  if(r.masterId&&r.fixed)await updateTaxPurchaseMaster(r.masterId,{lastAmount:Number(r.expectedAmount||0)});
  await saveTaxManualInvoiceGroup(r);
}
window.deleteTaxManualInvoiceLine=async function(i,j){
  const r=taxBookState.purchases[i];if(!r)return;
  const m=normalizeTaxManualInvoice(r);
  m.mode='month';
  m.lines.splice(j,1);
  syncTaxManualInvoiceExpected(r);
  await saveTaxManualInvoiceGroup(r);
}
window.editTaxManualInvoiceReceiveMonth=async function(i,v){
  const r=taxBookState.purchases[i];if(!r)return;
  const m=normalizeTaxManualInvoice(r);
  m.receiveMonth=String(v||'');
  await saveTaxManualInvoiceGroup(r);
}
window.addTaxDateInvoiceLine=async function(i){
  const r=taxBookState.purchases[i];if(!r)return;
  const m=normalizeTaxManualInvoice(r);
  m.enabled=true;
  m.mode='date';
  m.dateCollapsed=false;
  const baseDate=(taxBookState.month||'')+'-01';
  m.dateLines.push({id:`date_${Date.now()}_${m.dateLines.length}`,date:baseDate,amount:0});
  syncTaxManualInvoiceExpected(r);
  await saveTaxManualInvoiceGroup(r);
}
window.editTaxDateInvoiceLineDate=async function(i,j,v){
  const r=taxBookState.purchases[i];if(!r)return;
  const m=normalizeTaxManualInvoice(r);if(!m.dateLines[j])return;
  m.dateLines[j].date=String(v||'');
  syncTaxManualInvoiceExpected(r);
  await saveTaxManualInvoiceGroup(r);
}
window.editTaxDateInvoiceLineAmount=async function(i,j,v){
  const r=taxBookState.purchases[i];if(!r)return;
  const m=normalizeTaxManualInvoice(r);if(!m.dateLines[j])return;
  m.mode='date';
  m.dateLines[j].amount=parseTaxMoney(v);
  syncTaxManualInvoiceExpected(r);
  if(r.masterId&&r.fixed)await updateTaxPurchaseMaster(r.masterId,{lastAmount:Number(r.expectedAmount||0)});
  await saveTaxManualInvoiceGroup(r);
}
window.deleteTaxDateInvoiceLine=async function(i,j){
  const r=taxBookState.purchases[i];if(!r)return;
  const m=normalizeTaxManualInvoice(r);
  m.dateLines.splice(j,1);
  syncTaxManualInvoiceExpected(r);
  await saveTaxManualInvoiceGroup(r);
}

async function persistTaxPurchaseOrder(){
  const fixed=(taxBookState.purchases||[]).filter(r=>r.fixed&&r.masterId);
  if(!fixed.length)return;
  const batch=db.batch();
  fixed.forEach((r,i)=>{
    batch.set(userCol('taxPurchaseMasters').doc(r.masterId),{
      order:(i+1)*10,
      updatedAt:firebase.firestore.FieldValue.serverTimestamp()
    },{merge:true});
    const mi=taxPurchaseMasters.findIndex(x=>x.id===r.masterId);
    if(mi>=0)taxPurchaseMasters[mi].order=(i+1)*10;
  });
  await batch.commit();
}
window.moveTaxPurchaseRow=async function(i,dir){
  const rows=taxBookState.purchases||[],j=i+dir;
  if(i<0||j<0||i>=rows.length||j>=rows.length)return;
  [rows[i],rows[j]]=[rows[j],rows[i]];
  await persistTaxPurchaseOrder();
  await saveTaxBook();
}
async function addTaxPurchaseRow(){
  taxBookState.purchases.push({
    id:`one_${Date.now()}`,masterId:'',name:'',fixed:false,
    expectedAmount:0,expectedConfirmed:false,received:false,actualAmount:0,reason:'',
    manualInvoice:null
  });
  await saveTaxBook();
}

window.saveTaxSalesField=async function(field,v){
  const n=parseTaxMoney(v);
  if(field==='salesTax')taxBookState.salesTax=n;
  if(field==='salesCash')taxBookState.salesCash=n;
  await saveTaxBook();
}

window.selectTaxBookMonth=async function(month){
  $('taxCheckMonth').value=month;
  await loadTaxMonth(month);
  $('taxInvoiceCheckSection')?.scrollIntoView({behavior:'smooth',block:'start'});
}

function taxPurchaseMatchesFilter(r){
  const expected=Number(r.expectedAmount||0),actual=Number(r.actualAmount||0),diff=actual-expected;
  if(taxPurchaseFilter==='unreceived')return !r.received;
  if(taxPurchaseFilter==='received')return !!r.received;
  if(taxPurchaseFilter==='unchecked')return !r.expectedConfirmed;
  if(taxPurchaseFilter==='mismatch')return !!r.received&&diff!==0;
  return true;
}
function getFilteredTaxPurchaseRows(){
  const all=taxBookState.purchases||[];
  const q=String(taxPurchaseSearch||'').trim().toLowerCase();
  return all.map((r,i)=>({r,i})).filter(({r})=>{
    if(!taxPurchaseMatchesFilter(r))return false;
    if(!q)return true;
    return [r.name,r.reason,taxManualInvoiceSummaryText(r)].some(v=>String(v||'').toLowerCase().includes(q));
  });
}
function downloadFilteredTaxPurchaseExcel(){
  try{
    if(typeof XLSX==='undefined')throw new Error('엑셀 라이브러리를 불러오지 못했습니다.');
    const rows=getFilteredTaxPurchaseRows();
    if(!rows.length)throw new Error('현재 필터에 해당하는 매입항목이 없습니다.');
    const filterLabel={all:'전체',unreceived:'미수취',received:'수취완료',unchecked:'금액확인전',mismatch:'불일치'}[taxPurchaseFilter]||'목록';
    const data=[
      ['순서','고정','매입처/항목','들어올 금액','금액확인','매입수취','실제 수취금액','차이','불일치 사유/메모','합산사용','반영방식','계산서 수취월','합산내역'],
      ...rows.map(({r,i})=>{
        const expected=Number(r.expectedAmount||0),actual=Number(r.actualAmount||0),diff=actual-expected;
        return [
          i+1,r.fixed?'Y':'N',r.name||'',expected,r.expectedConfirmed?'Y':'N',r.received?'수취완료':'미수취',
          actual,r.received?diff:'',r.reason||'',r.manualInvoice?.enabled?'Y':'N',
          r.manualInvoice?.enabled?(r.manualInvoice.mode==='date'?'날짜별':'월별'):'',
          r.manualInvoice?.enabled?(r.manualInvoice.receiveMonth||''):'',
          r.manualInvoice?.enabled?taxManualInvoiceSummaryText(r):''
        ];
      })
    ];
    const ws=XLSX.utils.aoa_to_sheet(data);
    ws['!cols']=[{wch:8},{wch:8},{wch:30},{wch:16},{wch:10},{wch:12},{wch:16},{wch:14},{wch:40},{wch:12},{wch:12},{wch:14},{wch:50}];
    const wb=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb,ws,'매입목록');
    const month=String(taxBookState.month||$('taxCheckMonth')?.value||'').replace('-','')||'월';
    const searchTag=String(taxPurchaseSearch||'').trim()?'_검색결과':'';
    XLSX.writeFile(wb,`매입세금계산서_${month}_${filterLabel}${searchTag}.xlsx`);
  }catch(e){alert(e.message||e)}
}
function renderTaxPurchaseFilterBar(){
  const all=taxBookState.purchases||[];
  const counts={
    all:all.length,
    unreceived:all.filter(r=>!r.received).length,
    received:all.filter(r=>!!r.received).length,
    unchecked:all.filter(r=>!r.expectedConfirmed).length,
    mismatch:all.filter(r=>!!r.received&&(Number(r.actualAmount||0)-Number(r.expectedAmount||0))!==0).length
  };
  document.querySelectorAll('[data-tax-purchase-filter]').forEach(btn=>{
    const key=btn.dataset.taxPurchaseFilter;
    const label={all:'전체',unreceived:'미수취',received:'수취완료',unchecked:'금액확인 전',mismatch:'불일치'}[key]||key;
    btn.textContent=`${label} ${counts[key]||0}`;
    btn.classList.toggle('active',key===taxPurchaseFilter);
  });
  const search=$('taxPurchaseSearch');if(search&&document.activeElement!==search)search.value=taxPurchaseSearch;
}
function renderTaxPurchaseList(){
  const box=$('taxPurchaseList');if(!box)return;
  const allRows=taxBookState.purchases||[];
  renderTaxPurchaseFilterBar();
  const rowsWithIndex=getFilteredTaxPurchaseRows();
  const count=$('taxPurchaseFilterCount');if(count)count.textContent=`표시 ${rowsWithIndex.length}/${allRows.length}`;
  if(!allRows.length){
    const fallback=taxHistoricalPurchaseFallback(taxBookState);
    box.innerHTML=fallback!==null
      ? `<div class="small" style="padding:12px">이 달은 과거자료에서 <b>매입합계 ${taxMoney(fallback)}원</b>만 등록되어 있고 거래처별 상세내역은 없습니다.</div>`
      : '<div class="small" style="padding:12px">매입항목 없음 · 위에서 가져올 월을 선택하거나 `매입받을 항목 추가`를 눌러 주세요.</div>';
    return;
  }
  if(!rowsWithIndex.length){
    box.innerHTML='<div class="small" style="padding:14px">현재 필터에 해당하는 매입항목이 없습니다.</div>';
    return;
  }

  let h='<table><thead><tr><th>고정</th><th>매입처/항목</th><th>들어올 금액</th><th>금액확인</th><th>매입수취</th><th>실제 수취금액</th><th>차이</th><th>불일치 사유</th><th>관리</th></tr></thead><tbody>';

  rowsWithIndex.forEach(({r,i})=>{
    const expected=Number(r.expectedAmount||0),actual=Number(r.actualAmount||0),diff=actual-expected;
    const cls=r.received?(diff===0?'taxReceivedRow':'taxMismatchRow'):(r.expectedConfirmed?'taxExpectedConfirmedRow':'');
    const status=r.received
      ? (diff===0?'<div class="taxStatusOk">✓ 일치 수취</div>':`<div class="taxStatusBad">불일치 ${taxMoney(diff)}원</div>`)
      : (r.expectedConfirmed?'<div class="taxStatusConfirm">이번달 금액 확인</div>':'<div class="taxStatusWait">확인 전</div>');
    const manualEnabled=!!r.manualInvoice?.enabled;
    const manualObj=manualEnabled?normalizeTaxManualInvoice(r):null;
    const manualReceiveOther=!!(manualEnabled&&manualObj?.receiveMonth&&manualObj.receiveMonth!==taxBookState.month&&!manualObj.received);
    const manualSummary=manualEnabled?`<div class="taxManualInvoiceSummary">${esc(taxManualInvoiceSummaryText(r))}</div>`:'';

    h+=`<tr class="${cls}">
      <td><input type="checkbox" ${r.fixed?'checked':''} onchange="toggleTaxPurchaseFixed(${i},this.checked)"></td>
      <td>
        <div class="taxPurchaseNameLine">
          <input class="taxPurchaseName" type="text" value="${escAttr(r.name||'')}" placeholder="매입처/항목명" onchange="editTaxPurchaseName(${i},this.value)">
          ${manualEnabled?`<button class="taxAggToggleBtn" onclick="toggleTaxAggregationDetail(${i})">${normalizeTaxManualInvoice(r).detailOpen?'합산내역 닫기':'합산내역'}</button>`:''}
        </div>
        ${manualSummary}
      </td>
      <td><input class="taxMoneyInput" type="text" inputmode="numeric" value="${escAttr(taxMoney(expected))}" ${manualEnabled?'readonly title="월별합산 금액으로 자동계산"':''} onchange="editTaxPurchaseExpected(${i},this.value)"></td>
      <td><div class="taxConfirmCell"><input type="checkbox" ${r.expectedConfirmed?'checked':''} onchange="toggleTaxExpectedConfirmed(${i},this.checked)">${status}</div></td>
      <td><button class="btn ${r.received?'light':''}" ${manualReceiveOther?'disabled title="지정 수취월에서 한 번에 처리"':''} onclick="toggleTaxPurchaseReceived(${i})">${r.received?'수취완료 ✓':manualReceiveOther?`${Number(manualObj.receiveMonth.slice(5))}월 일괄수취`:'매입수취'}</button></td>
      <td><input class="taxMoneyInput" type="text" inputmode="numeric" value="${escAttr(taxMoney(actual))}" ${manualEnabled?'readonly title="수기계산서의 이 달 배분액"':''} onchange="editTaxPurchaseActual(${i},this.value)"></td>
      <td>${r.received?(diff===0?'<span class="taxStatusOk">0</span>':`<span class="taxStatusBad">${taxMoney(diff)}</span>`):'-'}</td>
      <td><input class="taxReasonInput" type="text" value="${escAttr(r.reason||'')}" placeholder="${r.received&&diff!==0?'사유 필수':'메모/사유'}" onchange="editTaxPurchaseReason(${i},this.value)"></td>
      <td>
        <div class="taxPurchaseManageBtns">
          <button class="taxPurchaseMoveBtn" ${i===0?'disabled':''} onclick="moveTaxPurchaseRow(${i},-1)" title="위로">▲</button>
          <button class="taxPurchaseMoveBtn" ${i===allRows.length-1?'disabled':''} onclick="moveTaxPurchaseRow(${i},1)" title="아래로">▼</button>
          <label style="display:inline-flex;align-items:center;gap:3px"><input type="checkbox" ${manualEnabled?'checked':''} onchange="toggleTaxManualInvoice(${i},this.checked)">월별합산</label>
          <button class="btn light" onclick="deleteTaxPurchaseRow(${i})">삭제</button>
        </div>
      </td>
    </tr>`;

    if(manualEnabled&&normalizeTaxManualInvoice(r).detailOpen){
      const m=normalizeTaxManualInvoice(r);
      const monthTotal=taxMonthAggregationTotal(r);
      const dateTotal=taxDateAggregationTotal(r);
      h+=`<tr class="taxManualInvoiceRow"><td colspan="9">
        <div class="taxManualInvoiceBox">
          <div class="taxManualInvoiceHead">
            <b>세금계산서 합산내역</b>
            <label>계산서 받을 월
              <input type="month" value="${escAttr(m.receiveMonth||taxBookState.month||'')}" onchange="editTaxManualInvoiceReceiveMonth(${i},this.value)">
            </label>
            <span class="taxAggSummary">현재 반영: ${m.mode==='date'?'날짜별합산':'월별합산'}</span>
          </div>

          <div class="taxAggSections">
            <div class="taxAggSection ${m.monthCollapsed?'taxAggCollapsed':''}">
              <div class="taxAggHeader" onclick="toggleTaxAggSection(${i},'month')">
                <span>월별합산</span>
                <span class="taxAggSummary">${taxMoney(monthTotal)}원</span>
                <span class="taxAggCaret">${m.monthCollapsed?'▸':'▾'}</span>
              </div>
              <div class="taxAggBody">
                <div style="display:flex;gap:7px;align-items:center;margin-bottom:7px;flex-wrap:wrap">
                  <label style="display:inline-flex;align-items:center;gap:4px">
                    <input type="radio" name="taxAggMode_${i}" ${m.mode==='month'?'checked':''} onchange="setTaxAggregationMode(${i},'month')"> 이 합계를 들어올 금액에 반영
                  </label>
                  <button class="taxAggAddBtn" onclick="addTaxManualInvoiceLine(${i})">월별금액 추가</button>
                </div>
                <div class="taxManualInvoiceLines">
                  ${(m.lines||[]).map((x,j)=>`
                    <div class="taxManualInvoiceLine">
                      <input type="month" value="${escAttr(x.month||'')}" onchange="editTaxManualInvoiceLineMonth(${i},${j},this.value)">
                      <input type="text" inputmode="numeric" value="${escAttr(taxMoney(x.amount||0))}" placeholder="금액" onchange="editTaxManualInvoiceLineAmount(${i},${j},this.value)">
                      <button class="taxMiniDeleteBtn" onclick="deleteTaxManualInvoiceLine(${i},${j})">삭제</button>
                    </div>`).join('')||'<div class="small">월별금액을 추가해 주세요.</div>'}
                </div>
                <div class="taxManualInvoiceTotal">월별 합계 ${taxMoney(monthTotal)}원</div>
              </div>
            </div>

            <div class="taxAggSection ${m.dateCollapsed?'taxAggCollapsed':''}">
              <div class="taxAggHeader" onclick="toggleTaxAggSection(${i},'date')">
                <span>날짜별합산</span>
                <span class="taxAggSummary">${taxMoney(dateTotal)}원</span>
                <span class="taxAggCaret">${m.dateCollapsed?'▸':'▾'}</span>
              </div>
              <div class="taxAggBody">
                <div style="display:flex;gap:7px;align-items:center;margin-bottom:7px;flex-wrap:wrap">
                  <label style="display:inline-flex;align-items:center;gap:4px">
                    <input type="radio" name="taxAggMode_${i}" ${m.mode==='date'?'checked':''} onchange="setTaxAggregationMode(${i},'date')"> 이 합계를 들어올 금액에 반영
                  </label>
                  <button class="taxAggAddBtn" onclick="addTaxDateInvoiceLine(${i})">날짜별금액 추가</button>
                </div>
                <div class="taxManualInvoiceLines">
                  ${(m.dateLines||[]).map((x,j)=>`
                    <div class="taxManualInvoiceLine taxDateLine">
                      <input type="date" value="${escAttr(x.date||'')}" onchange="editTaxDateInvoiceLineDate(${i},${j},this.value)">
                      <input type="text" inputmode="numeric" value="${escAttr(taxMoney(x.amount||0))}" placeholder="금액" onchange="editTaxDateInvoiceLineAmount(${i},${j},this.value)">
                      <button class="taxMiniDeleteBtn" onclick="deleteTaxDateInvoiceLine(${i},${j})">삭제</button>
                    </div>`).join('')||'<div class="small">날짜별금액을 추가해 주세요.</div>'}
                </div>
                <div class="taxManualInvoiceTotal">날짜별 합계 ${taxMoney(dateTotal)}원</div>
              </div>
            </div>
          </div>

          <div class="taxManualInvoiceTotal">
            전체 계산서 합산금액 ${taxMoney(taxManualInvoiceTotal(r))}원 · 이 달 매입반영 ${taxMoney(taxManualInvoiceAmountForMonth(r,taxBookState.month))}원 · 계산서 ${m.receiveMonth?Number(m.receiveMonth.slice(5))+'월 일괄수취':'수취월 미지정'}
          </div>
        </div>
      </td></tr>`;
    }
  });

  box.innerHTML=h+'</tbody></table>';
}

function renderTaxBookSummary(){
  const box=$('taxPurchaseSummary');if(!box)return;
  const expected=taxBookExpectedTotal(taxBookState),
        current=taxBookPurchaseTotal(taxBookState),
        receivedActual=taxBookReceivedActualTotal(taxBookState),
        received=taxBookReceivedCount(taxBookState),
        total=(taxBookState.purchases||[]).length,
        mismatch=taxBookMismatchCount(taxBookState);
  box.innerHTML=`
    <div><small>예상 매입합계</small><b>${taxMoney(expected)}원</b></div>
    <div><small>현재 매입합계</small><b>${taxMoney(current)}원</b></div>
    <div><small>실제 수취합계</small><b>${taxMoney(receivedActual)}원</b></div>
    <div><small>매입수취 진행</small><b>${received}/${total}</b>${mismatch?`<div class="taxStatusBad">불일치 ${mismatch}건</div>`:'<div class="taxStatusOk">불일치 0건</div>'}</div>`;
}


