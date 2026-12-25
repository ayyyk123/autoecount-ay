/* js/23-tax-render-import.js — 세금계산서 장부 렌더 · 발행점검 엑셀 내려받기
   구 index.html 인라인 스크립트 L8900~L9711 (실행 순서 유지용 파일) */
async function loadPreviousTaxSalesForCurrentMonth(){
  const cur=taxBookState.month||$('taxCheckMonth')?.value||'';
  const prev=taxShiftMonth(cur,-1);
  if(!prev){
    taxPrevSalesState={month:'',salesTax:0,salesCash:0,purchaseTotal:0,purchaseEditable:false};
    renderPreviousTaxSales();
    return;
  }
  const snap=await userCol('taxMonthlyBooks').doc(prev).get();
  const d=snap.exists?(snap.data()||{}):{};
  taxPrevSalesState={
    month:prev,
    salesTax:Number(d.salesTax||0),
    salesCash:Number(d.salesCash||0),
    purchaseTotal:taxBookPurchaseTotal({month:prev,...d}),
    purchaseEditable:prev==='2026-07'
  };
  renderPreviousTaxSales();
}
function renderPreviousTaxSales(){
  const title=$('taxPrevSalesTitle'),
        st=$('taxPrevSalesInvoiceAmount'),
        sc=$('taxPrevSalesCashAmount'),
        purchaseRow=$('taxPrevPurchaseFinalRow'),
        purchaseInput=$('taxPrevPurchaseFinalAmount'),
        sum=$('taxPrevSalesSummary'),
        status=$('taxPrevSalesStatus');
  if(!title||!st||!sc||!sum)return;

  const m=taxPrevSalesState.month;
  if(!m){
    title.textContent='전월 매출 최종수정';
    st.value='';sc.value='';sum.innerHTML='';
    if(purchaseInput)purchaseInput.value='';
    if(purchaseRow)purchaseRow.classList.add('hidden');
    st.disabled=true;sc.disabled=true;
    if(status)status.textContent='';
    return;
  }

  st.disabled=false;sc.disabled=false;
  const monthNo=Number(m.slice(5));
  title.textContent=`${monthNo}월 매출 최종수정`;
  st.value=taxMoney(taxPrevSalesState.salesTax||0);
  sc.value=taxMoney(taxPrevSalesState.salesCash||0);

  if(purchaseRow&&purchaseInput){
    purchaseRow.classList.toggle('hidden',!taxPrevSalesState.purchaseEditable);
    purchaseInput.value=taxMoney(taxPrevSalesState.purchaseTotal||0);
    purchaseInput.disabled=!taxPrevSalesState.purchaseEditable;
  }

  const total=Number(taxPrevSalesState.salesTax||0)+Number(taxPrevSalesState.salesCash||0);
  sum.innerHTML=`
    <div><small>${monthNo}월 세금계산서 매출</small><b>${taxMoney(taxPrevSalesState.salesTax||0)}원</b></div>
    <div><small>${monthNo}월 현금영수증 매출</small><b>${taxMoney(taxPrevSalesState.salesCash||0)}원</b></div>
    <div><small>${monthNo}월 최종 매출합</small><b>${taxMoney(total)}원</b></div>
    <div><small>${monthNo}월 매입확정</small><b>${taxMoney(taxPrevSalesState.purchaseTotal||0)}원</b></div>`;
}

async function savePreviousPurchaseFinal(v){
  if(!user||taxPrevSalesState.month!=='2026-07')return;
  const n=parseTaxMoney(v);
  taxPrevSalesState.purchaseTotal=n;

  await userCol('taxMonthlyBooks').doc('2026-07').set({
    finalPurchaseTotalOverride:n,
    updatedAt:firebase.firestore.FieldValue.serverTimestamp()
  },{merge:true});

  await loadTaxYearBooks('2026');
  renderPreviousTaxSales();
  renderTaxYearSummary();

  const status=$('taxPrevSalesStatus');
  if(status){
    status.textContent='7월 매입 최종금액 저장완료';
    setTimeout(()=>{if(status)status.textContent=''},1800);
  }
}
async function savePreviousTaxSalesField(field,v){
  if(!user||!taxPrevSalesState.month)return;
  const n=parseTaxMoney(v);
  if(field==='salesTax')taxPrevSalesState.salesTax=n;
  if(field==='salesCash')taxPrevSalesState.salesCash=n;

  await userCol('taxMonthlyBooks').doc(taxPrevSalesState.month).set({
    [field]:n,
    updatedAt:firebase.firestore.FieldValue.serverTimestamp()
  },{merge:true});

  await loadTaxYearBooks((taxBookState.month||taxPrevSalesState.month).slice(0,4));
  renderPreviousTaxSales();
  renderTaxYearSummary();

  const status=$('taxPrevSalesStatus');
  if(status){
    status.textContent=`저장완료 ${new Date().toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit'})}`;
    setTimeout(()=>{if(status)status.textContent=''},1800);
  }
}
function renderTaxSelectedMonth(){
  const label=$('taxBookMonthLabel');
  if(label){
    const checkMonth=taxCheckState.month||$('taxCheckMonth')?.value||'';
    label.textContent=(taxBookState.month&&checkMonth&&taxBookState.month!==checkMonth)
      ?`${taxBookState.month} · 매입자료 조회중 (점검월 ${checkMonth})`
      :`${taxBookState.month||''} · 점검월과 연동`;
  }
  const salesTax=$('taxSalesInvoiceAmount'),salesCash=$('taxSalesCashAmount');
  if(salesTax)salesTax.value=taxMoney(taxBookState.salesTax||0);
  if(salesCash)salesCash.value=taxMoney(taxBookState.salesCash||0);
  const sales=Number(taxBookState.salesTax||0)+Number(taxBookState.salesCash||0),
        purchase=taxBookPurchaseTotal(taxBookState),
        diff=sales-purchase,
        box=$('taxSelectedMonthSummary');
  if(box)box.innerHTML=`
    <div><small>월 매출합계</small><b>${taxMoney(sales)}원</b></div>
    <div><small>월 매입합계</small><b>${taxMoney(purchase)}원</b></div>
    <div><small>매출-매입</small><b>${taxMoney(diff)}원</b></div>
    <div><small>매입수취</small><b>${taxBookReceivedCount(taxBookState)}/${(taxBookState.purchases||[]).length}</b></div>`;
}

function renderTaxYearSummary(){
  const box=$('taxYearSummary'),ratio=$('taxRatioSummary');if(!box||!ratio)return;
  const year=(taxBookState.month||$('taxCheckMonth')?.value||'').slice(0,4);
  if(!year){box.innerHTML='';ratio.innerHTML='';return}
  const map=new Map(taxYearBooks.map(b=>[b.month,b]));
  let totalSalesTax=0,totalSalesCash=0,totalPurchase=0;
  let h='<table><thead><tr><th>월</th><th>세금계산서 매출</th><th>현금영수증 매출</th><th>매출합</th><th>매입합계</th><th>매입수취</th><th>매출-매입</th></tr></thead><tbody>';
  for(let m=1;m<=12;m++){
    const month=`${year}-${String(m).padStart(2,'0')}`,b=map.get(month);
    const st=Number(b?.salesTax||0),sc=Number(b?.salesCash||0),sales=st+sc,purchase=b?taxBookPurchaseTotal(b):0;
    totalSalesTax+=st;totalSalesCash+=sc;totalPurchase+=purchase;
    const rc=b?taxBookReceivedCount(b):0,tc=b?.purchases?.length||0;
    h+=`<tr>
      <td><button class="taxYearMonthBtn" onclick="selectTaxBookMonth('${month}')">${m}월</button></td>
      <td>${st?taxMoney(st):'-'}</td><td>${sc?taxMoney(sc):'-'}</td>
      <td>${sales?taxMoney(sales):'-'}</td><td>${purchase?taxMoney(purchase):'-'}</td>
      <td>${tc?`${rc}/${tc}`:'-'}</td><td>${sales||purchase?taxMoney(sales-purchase):'-'}</td>
    </tr>`;
  }
  const totalSales=totalSalesTax+totalSalesCash;
  h+=`<tr><th>연간합계</th><th>${taxMoney(totalSalesTax)}</th><th>${taxMoney(totalSalesCash)}</th><th>${taxMoney(totalSales)}</th><th>${taxMoney(totalPurchase)}</th><th>-</th><th>${taxMoney(totalSales-totalPurchase)}</th></tr>`;
  box.innerHTML=h+'</tbody></table>';

  const ratios=[0.91,0.90,0.89,0.88];
  ratio.innerHTML=`<table><thead><tr><th>기준</th><th>매출 기준금액</th><th>현재 연간매입</th><th>차이</th></tr></thead><tbody>${
    ratios.map(r=>{const target=Math.round(totalSales*r);return `<tr><td>${Math.round(r*100)}%</td><td>${taxMoney(target)}</td><td>${taxMoney(totalPurchase)}</td><td>${taxMoney(target-totalPurchase)}</td></tr>`}).join('')
  }</tbody></table>`;
}

function renderTaxBook(){
  renderTaxBookSummary();
  renderTaxPurchaseList();
  renderTaxSelectedMonth();
  renderTaxYearSummary();
  renderTaxPurchaseSourceOptions();
  renderPreviousTaxSales();
}

const TAX_LIST_HEIGHT_KEY='autoecount-ay-tax-list-heights-v1';

function getTaxListHeights(){
  try{return JSON.parse(localStorage.getItem(TAX_LIST_HEIGHT_KEY)||'{}')||{}}
  catch(e){return {}}
}
function saveTaxListHeight(id,height){
  const v=getTaxListHeights();
  v[id]=Math.round(height);
  try{localStorage.setItem(TAX_LIST_HEIGHT_KEY,JSON.stringify(v))}catch(e){}
}
function setupTaxListResize(){
  const saved=getTaxListHeights();
  for(const handle of document.querySelectorAll('.taxResizeHandle[data-tax-resize]')){
    const id=handle.dataset.taxResize,target=$(id);
    if(!target||handle.dataset.ready==='1')continue;
    handle.dataset.ready='1';

    const h=Number(saved[id]);
    if(h>=120&&h<=900)target.style.height=h+'px';

    handle.addEventListener('pointerdown',e=>{
      e.preventDefault();
      const startY=e.clientY,startH=target.getBoundingClientRect().height;
      handle.setPointerCapture(e.pointerId);
      const move=ev=>{
        const next=Math.max(120,Math.min(900,startH+(ev.clientY-startY)));
        target.style.height=next+'px';
      };
      const up=ev=>{
        try{handle.releasePointerCapture(ev.pointerId)}catch(_){}
        saveTaxListHeight(id,target.getBoundingClientRect().height);
        handle.removeEventListener('pointermove',move);
        handle.removeEventListener('pointerup',up);
        handle.removeEventListener('pointercancel',up);
      };
      handle.addEventListener('pointermove',move);
      handle.addEventListener('pointerup',up);
      handle.addEventListener('pointercancel',up);
    });
  }
}


function truthyExcelFlag(v){
  const s=norm(v).toUpperCase();
  return ['Y','YES','TRUE','1','O','예','완료','제외','수취완료'].includes(s);
}
async function syncExclusionFromImportedRow(row){
  const id=safeId(norm(row.code)||norm(row.name));
  if(row.excluded){
    const old=bizRegDynamicExclusions.get(id);
    const data={
      code:row.code||'',
      name:row.name||'',
      jangkiName:row.jangkiName||'',
      mode:old?.mode||'permanent',
      source:old?.source||'tax_check_excel_import',
      updatedAt:firebase.firestore.FieldValue.serverTimestamp()
    };
    await userCol('bizRegRequestExclusions').doc(id).set(data,{merge:true});
    bizRegDynamicExclusions.set(id,{id,...data,updatedAt:null});
    taxCheckState.closed=(taxCheckState.closed||[]).filter(x=>!exclusionMatchesCustomer(row,x));
  }else if(bizRegDynamicExclusions.has(id)){
    await userCol('bizRegRequestExclusions').doc(id).delete();
    bizRegDynamicExclusions.delete(id);
  }
}

async function importClosedTaxCheckSheet(wb){
  let source=null;
  for(const sh of wb.SheetNames){
    if(!String(sh).includes('휴업폐업')&&!String(sh).includes('휴업·폐업'))continue;
    const a=aoaFromSheet(wb,sh);
    const hi=findHeader(a,['거래처','코드']);
    if(hi>=0){source={a,hi};break}
  }
  if(!source)return {changed:0,added:0};

  const h=source.a[source.hi].map(norm);
  const idx=(names)=>{for(const n of names){const i=h.indexOf(n);if(i>=0)return i}return -1};
  const recvI=idx(['수취상태','수취']),
        exclI=idx(['제외']),
        normalI=idx(['일반']),
        deferredI=idx(['다음달 수취']),
        legacyReqI=idx(['사업자등록증 요청','사업자등록증요청','요청']),
        nameI=idx(['거래처','거래처명']),
        codeI=idx(['코드','거래처코드']),
        statusI=idx(['상태','휴폐업상태','휴/폐업상태']),
        nampyeonghwaI=idx(['남평화 여부','남평화']),
        memoI=idx(['메모']),
        manualI=idx(['등록구분']);

  const current=taxCheckState.closed||[];
  const byCode=new Map(current.map((r,i)=>[norm(r.code),i])),
        byName=new Map(current.map((r,i)=>[norm(r.name),i]));
  let changed=0,added=0;

  for(const r of source.a.slice(source.hi+1)){
    const name=nameI>=0?norm(r[nameI]):'',
          code=codeI>=0?norm(r[codeI]):'';
    if(!name&&!code)continue;

    const recv=recvI>=0?norm(r[recvI]):'',
          excluded=exclI>=0?truthyExcelFlag(r[exclI]):false,
          normalFlag=!excluded&&((normalI>=0&&truthyExcelFlag(r[normalI]))||recv==='일반'),
          received=!excluded&&!normalFlag&&(recv.includes('수취완료')||truthyExcelFlag(recv)),
          deferred=!excluded&&!normalFlag&&!received&&((deferredI>=0&&truthyExcelFlag(r[deferredI]))||recv==='다음달 수취'),
          legacyRequested=legacyReqI>=0?truthyExcelFlag(r[legacyReqI]):false,
          status=statusI>=0?norm(r[statusI]):'',
          nampyeonghwaFlag=nampyeonghwaI>=0?/남평화|Y|YES|TRUE|1/i.test(norm(r[nampyeonghwaI])):false,
          memo=memoI>=0?String(r[memoI]??'').trim():'',
          manual=manualI>=0?norm(r[manualI])==='직접추가':false;

    let i=byCode.get(code);
    if(i===undefined)i=byName.get(name);
    if(i===undefined){
      current.push({name,code,status,nampyeonghwaFlag,received,excluded,normal:normalFlag,deferUntilMonth:deferred?taxNextCheckMonth(taxCheckState.month):'',manual,memo});
      i=current.length-1;
      if(code)byCode.set(code,i);
      if(name)byName.set(name,i);
      added++;
    }else{
      const x=current[i];
      x.name=name||x.name;
      x.code=code||x.code;
      x.status=status||x.status||'';
      if(nampyeonghwaI>=0)x.nampyeonghwaFlag=nampyeonghwaFlag;
      if(manualI>=0)x.manual=manual;
      if(recvI>=0||exclI>=0){
        x.received=received;
        x.excluded=excluded;
        x.normal=normalFlag;
        x.deferUntilMonth=deferred?taxNextCheckMonth(taxCheckState.month):'';
      }else if(legacyReqI>=0){
        x.received=false;
        x.excluded=false;
      }
      x.memo=memo;
      changed++;
    }
  }

  taxCheckState.closed=current;
  for(const row of current){
    if(!row.excluded)continue;
    const key=safeId(norm(row.code)||norm(row.name));
    const data={
      code:row.code||'',
      name:row.name||'',
      jangkiName:row.jangkiName||'',
      nampyeonghwaFlag:!!row.nampyeonghwaFlag,
      mode:'permanent',
      source:'closed_tax_check_excel_import',
      updatedAt:firebase.firestore.FieldValue.serverTimestamp()
    };
    await userCol('bizRegRequestExclusions').doc(key).set(data,{merge:true});
    bizRegDynamicExclusions.set(key,{id:key,...data,updatedAt:null});
  }
  return {changed,added};
}

async function importTaxCheckExcel(file){
  if(!file)throw new Error('불러올 엑셀 파일을 선택해 주세요.');
  if(!taxCheckState.month)throw new Error('먼저 점검월을 선택해 주세요.');
  const wb=await readWb(file);
  let source=null;
  for(const sh of wb.SheetNames){
    if(!String(sh).includes('사업자등록증 요청대상'))continue;
    const a=aoaFromSheet(wb,sh);
    const hi=findHeader(a,['거래처','임시코드']);
    if(hi>=0){source={a,hi};break}
  }
  if(!source)throw new Error('엑셀에서 `사업자등록증 요청대상` 시트를 찾지 못했습니다.');

  const h=source.a[source.hi].map(norm);
  const idx=(names)=>{for(const n of names){const i=h.indexOf(n);if(i>=0)return i}return -1};
  const nameI=idx(['거래처','거래처명']),
        codeI=idx(['임시코드','거래처코드']),
        jangkiI=idx(['장끼거래처명']),
        memoI=idx(['메모']),
        nampyeonghwaI=idx(['남평화 여부','남평화']),
        recvI=idx(['수취상태','수취']),
        exclI=idx(['제외']),
        normalI=idx(['일반']),
        deferredI=idx(['다음달 수취']),
        procI=idx(['처리구분','상태']),
        manualI=idx(['등록구분']);

  const current=taxCheckState.bizRegs||[];
  const byCode=new Map(current.map((r,i)=>[norm(r.code),i])),
        byName=new Map(current.map((r,i)=>[norm(r.name),i]));
  let changed=0,added=0;

  for(const r of source.a.slice(source.hi+1)){
    const name=nameI>=0?norm(r[nameI]):'',
          code=codeI>=0?norm(r[codeI]):'';
    if(!name&&!code)continue;
    const proc=procI>=0?norm(r[procI]):'',
          recv=recvI>=0?norm(r[recvI]):'',
          exclRaw=exclI>=0?norm(r[exclI]):'',
          excluded=truthyExcelFlag(exclRaw)||recv==='제외'||proc==='제외',
          normalFlag=!excluded&&((normalI>=0&&truthyExcelFlag(r[normalI]))||recv==='일반'||proc==='일반'),
          received=!excluded&&!normalFlag&&(recv.includes('수취완료')||proc==='완료'||proc==='자동완료'),
          deferred=!excluded&&!normalFlag&&!received&&((deferredI>=0&&truthyExcelFlag(r[deferredI]))||recv==='다음달 수취'||proc==='다음달 수취'),
          memo=memoI>=0?String(r[memoI]??'').trim():'',
          jangki=jangkiI>=0?norm(r[jangkiI]):'',
          nampyeonghwaFlag=nampyeonghwaI>=0?/남평화|Y|YES|TRUE|1/i.test(norm(r[nampyeonghwaI])):false,
          manual=manualI>=0?norm(r[manualI])==='직접추가':false;

    let i=byCode.get(code);
    if(i===undefined)i=byName.get(name);
    if(i===undefined){
      current.push({name,code,jangkiName:jangki,nampyeonghwaFlag,received,excluded,normal:normalFlag,deferUntilMonth:deferred?taxNextCheckMonth(taxCheckState.month):'',auto:proc==='자동완료',manual,memo});
      i=current.length-1;
      if(code)byCode.set(code,i);if(name)byName.set(name,i);
      added++;
    }else{
      const x=current[i];
      x.name=name||x.name;x.code=code||x.code;x.jangkiName=jangki||x.jangkiName||'';
      if(nampyeonghwaI>=0)x.nampyeonghwaFlag=nampyeonghwaFlag;
      if(manualI>=0)x.manual=manual;
      x.received=received;x.excluded=excluded;x.normal=normalFlag;x.deferUntilMonth=deferred?taxNextCheckMonth(taxCheckState.month):'';x.auto=proc==='자동완료';x.memo=memo;
      changed++;
    }
    await syncExclusionFromImportedRow(current[i]);
  }

  taxCheckState.bizRegs=current;
  const closedResult=await importClosedTaxCheckSheet(wb);
  await saveTaxMonth();
  renderTaxCheck();
  renderBizRegExclusionList();
  $('taxScanStatus').textContent=`엑셀 반영 완료 · 사업자등록증 수정 ${changed}건/추가 ${added}건 · 휴폐업 수정 ${closedResult.changed}건/추가 ${closedResult.added}건 · 점검월 ${taxCheckState.month}`;
}

function downloadTaxCheckExcel(){
  try{
    if(typeof XLSX==='undefined')throw new Error('엑셀 라이브러리를 불러오지 못했습니다.');
    const biz=taxCheckState.bizRegs||[],closed=taxCheckState.closed||[];
    if(!biz.length&&!closed.length)throw new Error('저장할 월초점검 결과가 없습니다. 먼저 월초점검을 실행해 주세요.');

    const wb=XLSX.utils.book_new();

    const bizRows=[
      ['수취상태','제외','일반','다음달 수취','거래처','남평화 여부','임시코드','장끼거래처명','메모','처리구분','등록구분'],
      ...biz.map(r=>[
        (r.received&&!taxLegacyManualAutoMistake(r))?'수취완료':r.normal?'일반':r.excluded?'제외':taxDeferredThisMonth(r)?'다음달 수취':'요청필요',
        r.excluded?'Y':'N',
        r.normal?'Y':'N',
        taxDeferredThisMonth(r)?'Y':'N',
        r.name||'',
        r.nampyeonghwaFlag?'남평화':'',
        r.code||'',
        r.jangkiName||'',
        r.memo||'',
        r.excluded?'제외':r.normal?'일반':r.auto&&!r.manual?'자동완료':r.received&&!taxLegacyManualAutoMistake(r)?'완료':taxDeferredThisMonth(r)?'다음달 수취':'미완료',
        r.manual?'직접추가':'자동'
      ])
    ];
    const bizWs=XLSX.utils.aoa_to_sheet(bizRows);
    bizWs['!cols']=[{wch:12},{wch:8},{wch:8},{wch:14},{wch:28},{wch:12},{wch:18},{wch:28},{wch:36},{wch:12},{wch:12}];
    XLSX.utils.book_append_sheet(wb,bizWs,'사업자등록증 요청대상');

    const closedRows=[
      ['수취상태','제외','일반','다음달 수취','거래처','남평화 여부','코드','상태','메모','등록구분'],
      ...closed.map(r=>[
        (r.received&&!taxLegacyManualAutoMistake(r))?'수취완료':r.normal?'일반':r.excluded?'제외':taxDeferredThisMonth(r)?'다음달 수취':'요청필요',
        r.excluded?'Y':'N',
        r.normal?'Y':'N',
        taxDeferredThisMonth(r)?'Y':'N',
        r.name||'',
        r.nampyeonghwaFlag?'남평화':'',
        r.code||'',
        r.status||'',
        r.memo||'',
        r.manual?'직접추가':'자동'
      ])
    ];
    const closedWs=XLSX.utils.aoa_to_sheet(closedRows);
    closedWs['!cols']=[{wch:12},{wch:8},{wch:8},{wch:14},{wch:30},{wch:12},{wch:18},{wch:14},{wch:40},{wch:12}];
    XLSX.utils.book_append_sheet(wb,closedWs,'휴업폐업 확인');

    if(taxBookState.month){
      const pRows=[
        ['순서','고정','매입처/항목','이달 배분금액','금액확인','매입수취','실제 수취금액','차이','불일치 사유','합산사용','반영방식','계산서 수취월','전체 합산금액','월별금액 상세','날짜별금액 상세'],
        ...(taxBookState.purchases||[]).map((r,i)=>[
          i+1,r.fixed?'Y':'N',r.name||'',Number(r.expectedAmount||0),r.expectedConfirmed?'Y':'N',
          r.received?'Y':'N',Number(r.actualAmount||0),
          r.received?Number(r.actualAmount||0)-Number(r.expectedAmount||0):'',
          r.reason||'',
          r.manualInvoice?.enabled?'Y':'N',
          r.manualInvoice?.enabled?(r.manualInvoice.mode==='date'?'날짜별':'월별'):'',
          r.manualInvoice?.enabled?(r.manualInvoice.receiveMonth||''):'',
          r.manualInvoice?.enabled?taxManualInvoiceTotal(r):'',
          r.manualInvoice?.enabled?(r.manualInvoice.lines||[]).map(x=>`${x.month||''}:${Number(x.amount||0)}`).join(' / '):'',
          r.manualInvoice?.enabled?(r.manualInvoice.dateLines||[]).map(x=>`${x.date||''}:${Number(x.amount||0)}`).join(' / '):''
        ])
      ];
      const pWs=XLSX.utils.aoa_to_sheet(pRows);
      pWs['!cols']=[{wch:8},{wch:8},{wch:30},{wch:16},{wch:10},{wch:10},{wch:16},{wch:14},{wch:38},{wch:14},{wch:12},{wch:14},{wch:45},{wch:55}];
      XLSX.utils.book_append_sheet(wb,pWs,`매입_${taxBookState.month.replace('-','')}`);

      const year=taxBookState.month.slice(0,4),map=new Map(taxYearBooks.map(b=>[b.month,b]));
      const yRows=[['월','세금계산서 매출','현금영수증 매출','매출합','매입합계','수취건수','전체건수','매출-매입']];
      let ySalesTax=0,ySalesCash=0,yPurchase=0;
      for(let m=1;m<=12;m++){
        const mk=`${year}-${String(m).padStart(2,'0')}`,b=map.get(mk),st=Number(b?.salesTax||0),sc=Number(b?.salesCash||0),sales=st+sc,p=b?taxBookPurchaseTotal(b):0;
        ySalesTax+=st;ySalesCash+=sc;yPurchase+=p;
        yRows.push([`${m}월`,st,sc,sales,p,b?taxBookReceivedCount(b):0,b?.purchases?.length||0,sales-p]);
      }
      yRows.push(['연간합계',ySalesTax,ySalesCash,ySalesTax+ySalesCash,yPurchase,'','',(ySalesTax+ySalesCash)-yPurchase]);
      const yWs=XLSX.utils.aoa_to_sheet(yRows);
      yWs['!cols']=[{wch:10},{wch:18},{wch:18},{wch:18},{wch:18},{wch:10},{wch:10},{wch:18}];
      XLSX.utils.book_append_sheet(wb,yWs,`연간요약_${year}`);
    }

    const month=String(taxCheckState.month||$('taxCheckMonth')?.value||'').replace('-','')||'월초점검';
    XLSX.writeFile(wb,`세금계산서_월초점검_${month}.xlsx`);
  }catch(e){alert(e.message||e)}
}


function taxCombinedStatus(r){
  // 직접추가에 남아 있는 옛 자동완료 기록은 표시상으로도 절대 수취 취급하지 않는다.
  if(taxLegacyManualAutoMistake(r))return 'pending';
  if(r?.auto&&r?.received)return 'auto';
  if(r?.received)return 'received';
  if(r?.normal)return 'normal';
  if(r?.excluded)return 'excluded';
  if(taxDeferredThisMonth(r))return 'deferred';
  return 'pending';
}
function taxCombinedStatusLabel(r){
  const s=taxCombinedStatus(r);
  return s==='auto'?'정식코드 자동완료':s==='received'?'수취완료':s==='normal'?'일반':s==='excluded'?'제외':s==='deferred'?'다음달 수취':'미수취';
}
function taxCombinedTypeLabel(x){
  if(x.source==='biz')return '사업자등록증';
  return x.record?.status==='폐업'?'폐업':'휴업';
}
function taxCombinedTypeBadge(x){
  const type=taxCombinedTypeLabel(x);
  if(type==='폐업')return '<span class="taxTypeBadge closed">폐업</span>';
  if(type==='휴업')return '<span class="taxTypeBadge suspended">휴업</span>';
  return '<span class="taxTypeBadge">사업자등록증</span>';
}
function taxCombinedSortRank(r){
  const s=taxCombinedStatus(r);
  if(s==='pending')return 0;
  if(s==='deferred')return 1;
  if(s==='normal')return 2;
  if(s==='excluded')return 3;
  if(s==='received')return 4;
  return 5; // 정식코드 자동완료는 맨 아래
}
function taxCombinedRows(){
  const out=[];
  (taxCheckState.bizRegs||[]).forEach((r,i)=>out.push({source:'biz',index:i,record:r}));
  (taxCheckState.closed||[]).forEach((r,i)=>out.push({source:'closed',index:i,record:r}));
  return out;
}
function downloadTaxCombinedExcel(){
  try{
    if(typeof XLSX==='undefined')throw new Error('엑셀 라이브러리를 불러오지 못했습니다.');
    const rows=taxCombinedRows();
    if(!rows.length)throw new Error('저장할 통합관리 목록이 없습니다. 먼저 월초점검을 실행해 주세요.');

    rows.sort((a,b)=>{
      const ra=taxCombinedSortRank(a.record),rb=taxCombinedSortRank(b.record);
      if(ra!==rb)return ra-rb;
      const ta=taxCombinedTypeLabel(a),tb=taxCombinedTypeLabel(b);
      if(ta!==tb)return ta.localeCompare(tb,'ko');
      return String(a.record?.name||'').localeCompare(String(b.record?.name||''),'ko');
    });

    const aoa=[
      ['구분','처리상태','거래처','남평화 여부','코드','장끼거래처명','메모','등록구분','자동완료월','자동완료 정식코드','자동완료 거래처명'],
      ...rows.map(x=>{
        const r=x.record||{},auto=r.autoCompletion||{};
        return [
          taxCombinedTypeLabel(x),
          taxCombinedStatusLabel(r),
          r.name||'',
          r.nampyeonghwaFlag?'남평화':'',
          r.code||'',
          r.jangkiName||'',
          r.memo||'',
          r.manual?'직접추가':'자동',
          auto.completedMonth||'',
          auto.currentCode||'',
          auto.currentName||''
        ];
      })
    ];
    const ws=XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols']=[{wch:16},{wch:18},{wch:30},{wch:12},{wch:18},{wch:28},{wch:40},{wch:12},{wch:14},{wch:18},{wch:30}];
    const wb=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb,ws,'통합관리');
    const month=String(taxCheckState.month||$('taxCheckMonth')?.value||'').replace('-','')||new Date().toISOString().slice(0,7).replace('-','');
    XLSX.writeFile(wb,`사업자등록증_휴업폐업_통합관리_${month}.xlsx`);
  }catch(e){alert(e.message||e)}
}
async function clearTaxRowDynamicExclusion(r){
  const key=safeId(norm(r?.code)||norm(r?.name));
  if(!key)return;
  await userCol('bizRegRequestExclusions').doc(key).delete().catch(()=>{});
  bizRegDynamicExclusions.delete(key);
}
window.toggleBizRegNormal=async function(i,checked){
  const r=taxCheckState.bizRegs[i];if(!r)return;
  r.normal=checked;
  if(checked){r.received=false;r.excluded=false;r.auto=false;r.deferUntilMonth='';await clearTaxRowDynamicExclusion(r)}
  await saveTaxMonth();renderTaxCheck();renderBizRegExclusionList();
}
window.toggleClosedBizRegNormal=async function(i,checked){
  const r=taxCheckState.closed[i];if(!r)return;
  r.normal=checked;
  if(checked){r.received=false;r.excluded=false;r.deferUntilMonth='';await clearTaxRowDynamicExclusion(r)}
  await saveTaxMonth();renderTaxCheck();renderBizRegExclusionList();
}
let taxNoteAutoResizeFrame=0;
function autoResizeTaxNoteTextarea(el){
  if(!el||!el.matches||!el.matches('textarea'))return;
  const cs=getComputedStyle(el);
  const border=(parseFloat(cs.borderTopWidth)||0)+(parseFloat(cs.borderBottomWidth)||0);
  const minHeight=parseFloat(cs.minHeight)||0;
  el.style.height='auto';
  el.style.height=Math.max(minHeight,el.scrollHeight+border)+'px';
}
function autoResizeTaxNoteTextareas(scope=document){
  (scope||document).querySelectorAll('#taxMonthlyChecklist textarea, #taxGlobalChecklist textarea').forEach(autoResizeTaxNoteTextarea);
}
function scheduleTaxNoteAutoResize(){
  if(taxNoteAutoResizeFrame)return;
  taxNoteAutoResizeFrame=requestAnimationFrame(()=>{
    taxNoteAutoResizeFrame=0;
    autoResizeTaxNoteTextareas();
  });
}

function renderTaxCheck(){
  const list=$('taxCustomerCombinedList'),
        countBox=$('taxCustomerCombinedCount'),
        mn=$('taxMonthlyChecklist'),gn=$('taxGlobalChecklist');
  if(!list||!countBox||!mn||!gn)return;

  const search=String($('taxCustomerSearch')?.value||'').trim().toLowerCase();
  const typeFilter=$('taxCustomerTypeFilter')?.value||'all';
  const processFilter=$('taxCustomerProcessFilter')?.value||'all';

  const all=taxCombinedRows();
  const base=all.filter(x=>{
    const r=x.record||{},type=taxCombinedTypeLabel(x);
    if(typeFilter!=='all'){
      if(typeFilter==='biz'&&x.source!=='biz')return false;
      if(typeFilter!=='biz'&&type!==typeFilter)return false;
    }
    if(search){
      const hay=[r.name,r.code,r.jangkiName,r.memo,type,r.nampyeonghwaFlag?'남평화':'',taxCombinedStatusLabel(r)]
        .map(v=>String(v||'').toLowerCase()).join(' ');
      if(!hay.includes(search))return false;
    }
    return true;
  });

  const counts={
    received:base.filter(x=>taxCombinedStatus(x.record)==='received').length,
    auto:base.filter(x=>taxCombinedStatus(x.record)==='auto').length,
    pending:base.filter(x=>taxCombinedStatus(x.record)==='pending').length,
    deferred:base.filter(x=>taxCombinedStatus(x.record)==='deferred').length,
    normal:base.filter(x=>taxCombinedStatus(x.record)==='normal').length,
    excluded:base.filter(x=>taxCombinedStatus(x.record)==='excluded').length
  };

  let rows=base.filter(x=>processFilter==='all'||taxCombinedStatus(x.record)===processFilter);
  rows.sort((a,b)=>{
    const ra=taxCombinedSortRank(a.record),rb=taxCombinedSortRank(b.record);
    if(ra!==rb)return ra-rb;
    const ta=taxCombinedTypeLabel(a),tb=taxCombinedTypeLabel(b);
    if(ta!==tb)return ta.localeCompare(tb,'ko');
    return String(a.record?.name||'').localeCompare(String(b.record?.name||''),'ko');
  });

  countBox.innerHTML=`
    <span class="statusPill">표시 ${rows.length}/${base.length}건</span>
    <span class="statusPill ok">수취 ${counts.received}건</span>
    <span class="statusPill ok">자동완료 ${counts.auto}건</span>
    <span class="statusPill ${counts.pending?'warn':'ok'}">미수취 ${counts.pending}건</span>
    <span class="statusPill">다음달 수취 ${counts.deferred}건</span>
    <span class="statusPill">일반 ${counts.normal}건</span>
    <span class="statusPill">제외 ${counts.excluded}건</span>`;

  list.innerHTML=rows.length
    ? `<table><thead><tr>
        <th>처리</th><th>거래처</th><th>구분</th><th>남평화</th><th>코드</th><th>메모</th><th>관리</th>
      </tr></thead><tbody>${rows.map(x=>{
        const r=x.record,i=x.index,source=x.source,status=taxCombinedStatus(r);
        const toggleReceived=source==='biz'?`toggleBizReg(${i},this.checked)`:`toggleClosedBizRegReceived(${i},this.checked)`;
        const toggleExcluded=source==='biz'?`toggleBizRegExclude(${i},this.checked)`:`toggleClosedBizRegExclude(${i},this.checked)`;
        const toggleNormal=source==='biz'?`toggleBizRegNormal(${i},this.checked)`:`toggleClosedBizRegNormal(${i},this.checked)`;
        const toggleDeferred=source==='biz'?`toggleBizRegDeferred(${i},this.checked)`:`toggleClosedBizRegDeferred(${i},this.checked)`;
        const saveMemo=source==='biz'?`saveBizMemo(${i},this.value)`:`saveClosedBizMemo(${i},this.value)`;
        const del=source==='biz'?`deleteManualBizRegTarget(${i})`:`deleteManualClosedTarget(${i})`;
        const rowClass=(status==='received'||status==='auto')?'taxCombinedReceivedRow':status==='normal'?'taxCombinedNormalRow':status==='excluded'?'taxCombinedExcludedRow':status==='deferred'?'taxCombinedDeferredRow':'';
        const stateBadge=status==='auto'
          ?'<span class="statusPill ok">정식코드 자동완료</span>'
          :status==='received'
          ?'<span class="statusPill ok">수취완료</span>'
          :status==='normal'
            ?'<span class="statusPill">일반</span>'
            :status==='excluded'
              ?'<span class="statusPill warn">제외</span>'
              :status==='deferred'
                ?`<span class="statusPill">${esc(taxNextCheckMonth(taxCheckState.month))} 수취 예정</span>`
                :'<span class="statusPill bad">미수취</span>';

        return `<tr class="${rowClass}">
          <td>
            <div class="taxProcessChecks">
              <label><input type="checkbox" ${r.received&&!taxLegacyManualAutoMistake(r)?'checked':''} onchange="${toggleReceived}"> 수취</label>
              <label><input type="checkbox" ${r.excluded?'checked':''} onchange="${toggleExcluded}"> 제외</label>
              <label><input type="checkbox" ${r.normal?'checked':''} onchange="${toggleNormal}"> 일반</label>
              <label class="taxDeferCheck"><input type="checkbox" ${taxDeferredThisMonth(r)?'checked':''} onchange="${toggleDeferred}"> 다음달 수취</label>
            </div>
            <div style="margin-top:4px">${stateBadge}</div>
          </td>
          <td><b>${esc(r.name||'')}</b>${r.jangkiName?`<div class="small">장끼: ${esc(r.jangkiName)}</div>`:''}</td>
          <td>${taxCombinedTypeBadge(x)}</td>
          <td>${nampyeonghwaBadge(r)||'<span class="small">-</span>'}</td>
          <td>${esc(r.code||'')}</td>
          <td><input value="${escAttr(r.memo||'')}" placeholder="메모" onchange="${saveMemo}" style="width:100%;min-width:220px;box-sizing:border-box"></td>
          <td>${r.manual?`<span class="statusPill warn">직접추가</span> <button class="btn light" onclick="${del}">삭제</button><div class="small" style="margin-top:4px">${esc(taxManualRowUiLabel(r,taxCheckState.month))}</div>`:r.auto&&r.autoCompletion?`<span class="statusPill ok">자동완료</span><div class="small" style="margin-top:4px">${esc(r.autoCompletion.completedMonth||'')} · ${esc(r.autoCompletion.matchedBy||'')}<br>정식코드 ${esc(r.autoCompletion.currentCode||'-')}<br>${esc(r.autoCompletion.currentName||'')}${r.autoCompletion.currentJangkiName?` / 장끼 ${esc(r.autoCompletion.currentJangkiName)}`:''}</div>`:'-'}</td>
        </tr>`;
      }).join('')}</tbody></table>`
    : '<div class="small" style="padding:10px">조건에 맞는 거래처가 없습니다.</div>';

  const monthNo=Number(String(taxCheckState.month||'').slice(5))||'';
  const monthlyTitle=$('taxMonthlyNoteTitle');
  if(monthlyTitle){
    const titleText=`월별 유의사항${monthNo?' · '+monthNo+'월':''}`;
    const textNode=[...monthlyTitle.childNodes].find(n=>n.nodeType===Node.TEXT_NODE);
    if(textNode)textNode.textContent=titleText;
    else monthlyTitle.insertBefore(document.createTextNode(titleText),monthlyTitle.firstChild);
  }

  const monthly=taxCheckState.notes||[];
  mn.innerHTML=monthly.length?monthly.map((x,i)=>{
    const origin=x.originMonth||taxCheckState.month||'';
    const carried=origin&&origin!==taxCheckState.month;
    return `<div class="taxNoteRow ${x.done?'done':''}">
      <input type="checkbox" ${x.done?'checked':''} onchange="toggleMonthlyTaxNote(${i},this.checked)">
      <div class="taxNoteTextWrap">
        <textarea rows="1" onchange="editMonthlyTaxNote(${i},this.value)">${esc(x.text||'')}</textarea>
        ${carried?`<span class="taxNoteCarry">${esc(taxNoteMonthLabel(origin))}에서 이월</span>`:''}
      </div>
      <select onchange="changeTaxNoteScope('monthly',${i},this.value)">
        <option value="monthly" selected>월별</option>
        <option value="global">상시로 이동</option>
      </select>
      <button class="taxNoteDeleteBtn" onclick="deleteMonthlyTaxNote(${i})">삭제</button>
    </div>`;
  }).join(''):'<div class="small">이 달에 등록된 유의사항 없음</div>';

  gn.innerHTML=taxGlobalNotes.length?taxGlobalNotes.map((x,i)=>`
    <div class="taxNoteRow ${x.done?'done':''}">
      <input type="checkbox" ${x.done?'checked':''} onchange="toggleGlobalTaxNote(${i},this.checked)">
      <div class="taxNoteTextWrap">
        <textarea rows="1" onchange="editGlobalTaxNote(${i},this.value)">${esc(x.text||'')}</textarea>
      </div>
      <select onchange="changeTaxNoteScope('global',${i},this.value)">
        <option value="global" selected>상시</option>
        <option value="monthly">이번달로 이동</option>
      </select>
      <button class="taxNoteDeleteBtn" onclick="deleteGlobalTaxNote(${i})">삭제</button>
    </div>`).join(''):'<div class="small">등록된 상시 유의사항 없음</div>';
  autoResizeTaxNoteTextareas();
}

function findConditionalExclusionsInSales(tickets,customerMaps){
  const conditional=[...bizRegDynamicExclusions.values()].filter(x=>(x.mode||'permanent')==='conditional');
  if(!conditional.length)return[];
  const found=new Map();
  for(const t of tickets.values()){
    const custName=norm(t.cust);
    const cm=resolveCustomer(customerMaps,t.cust);
    for(const x of conditional){
      const matchByName=[norm(x.name),norm(x.jangkiName)].filter(Boolean).includes(custName);
      const matchByCode=cm.ok&&norm(x.code)&&norm(cm.value)===norm(x.code);
      if(matchByName||matchByCode){
        if(!found.has(x.id))found.set(x.id,{...x,dates:new Set(),tickets:0});
        const f=found.get(x.id);
        f.dates.add(String(t.date||''));
        f.tickets++;
      }
    }
  }
  return [...found.values()].map(x=>({...x,dates:[...x.dates].filter(Boolean).sort()}));
}

async function addUnexcludedCustomerToCurrentTaxCheck(x){
  if(!taxCheckState.month)return;
  const c=(cloud.customers||[]).find(c=>exclusionMatchesCustomer(x,c));
  if(!c||!isTargetTaxGroup(c)||!isTempCustomerCode(c.code))return;
  const exists=(taxCheckState.bizRegs||[]).some(r=>exclusionMatchesCustomer(c,r));
  if(exists)return;
  taxCheckState.bizRegs.push({
    name:c.name,code:c.code,jangkiName:c.jangkiName||'',nampyeonghwaFlag:isNampyeonghwaCustomer(c),
    received:false,excluded:false,auto:false,memo:'판매내역 발생으로 요청제외 해제'
  });
  await saveTaxMonth();
  renderTaxCheck();
}

async function reviewConditionalExclusionsForSales(tickets,customerMaps){
  const found=findConditionalExclusionsInSales(tickets,customerMaps);
  const removed=[],kept=[];
  for(const x of found){
    if(currentBizRegConditionalReviews[x.id])continue;
    const dates=x.dates.length?`\n판매일: ${x.dates.map(d=>fmtJobDate(d)).join(', ')}`:'';
    const yes=confirm(
      `[사업자등록증 요청제외 확인]\n\n${x.name||x.jangkiName||x.code} 거래처가 이번 판매데이터에 있습니다.${dates}\n\n`+
      `사업자등록증 요청제외에서 뺄까요?\n\n확인 = 제외 해제\n취소 = 계속 제외`
    );
    if(yes){
      await userCol('bizRegRequestExclusions').doc(x.id).delete();
      bizRegDynamicExclusions.delete(x.id);
      currentBizRegConditionalReviews[x.id]='removed';
      removed.push(x.name||x.code);
      await addUnexcludedCustomerToCurrentTaxCheck(x);
    }else{
      currentBizRegConditionalReviews[x.id]='kept';
      kept.push(x.name||x.code);
    }
  }
  renderBizRegExclusionList();
  return {removed,kept};
}

async function processAll(ticketOverrides={}){try{
  if(!user||!cloud.ready)throw new Error('로그인 후 Firebase 기준정보 동기화를 완료해 주세요.');
  if(typeof XLSX==='undefined')throw new Error('엑셀 라이브러리를 불러오지 못했습니다.');
  const jangki=selectedFiles.jangki;if(!jangki.length)throw new Error('매장·창고 장끼 엑셀을 선택해 주세요.');if(!cloud.customers.length&&!selectedFiles.customer.length)throw new Error('거래처 기준정보가 없습니다. 상단 거래처리스트 업데이트에서 최신 파일을 저장해 주세요.');if(!cloud.items.length)throw new Error('최초 1회 품목리스트를 업데이트해 주세요.');
  $('statusBox').innerHTML='<p>장끼 파일을 읽고 변환 중입니다...</p>';
  const targetId=jobIdForCurrentState(),existing=await cloudJobDoc(targetId).get();
  currentReceiptConfirmations=existing.exists?{...(existing.data().receiptConfirmations||{})}:{};
  currentReceiptDraftDates=existing.exists?{...(existing.data().receiptDraftDates||{})}:{};
  currentReceiptDraftApprovals=existing.exists?{...(existing.data().receiptDraftApprovals||{})}:{};
  currentReceiptBulkDate=existing.exists?String(existing.data().receiptBulkDate||''):'';
  for(const [id,c] of Object.entries(currentReceiptConfirmations)){
    if(c?.issueDate&&!currentReceiptDraftDates[id])currentReceiptDraftDates[id]=ymdToInput(c.issueDate);
    if(c?.approvalNo&&!currentReceiptDraftApprovals[id])currentReceiptDraftApprovals[id]=String(c.approvalNo);
  }
  currentBizRegConditionalReviews=existing.exists?{...(existing.data().bizRegConditionalReviews||{})}:{};
  currentSampleConfirmations=existing.exists?{...(existing.data().sampleConfirmations||{})}:{};
  currentItemOneTimeAliases=existing.exists?{...(existing.data().itemOneTimeAliases||{})}:{};
  currentItemOneTimeExclusions=existing.exists?{...(existing.data().itemOneTimeExclusions||{})}:{};
  const jwbs=await Promise.all(jangki.map(readWb)),classified=jangki.map((f,i)=>classifyFile(f,jwbs[i])),details=classified.filter(x=>x.kind==='detail'),sets=classified.filter(x=>x.kind==='settlement'),unclassified=classified.filter(x=>x.kind==='unknown'||!x.loc).map(x=>x.file.name),issues=[];
  if(!details.length)issues.push({type:'파일',value:'판매내역',detail:'판매내역(생성) 파일을 찾지 못함'});if(!sets.length)issues.push({type:'파일',value:'일별정산',detail:'일별정산 파일을 찾지 못함'});
  const runtimeCustomer=await buildRuntimeCustomerMaps(),settlementAnalysis=analyzeSettlements(sets,issues),mc=buildMemoAndCash(sets,runtimeCustomer.maps,issues),gd=groupDetails(details),tickets=gd.tickets;
  // 변환 대상 판매장끼명이 이카운트에만 같은 이름으로 있고 장끼명은 다르면 경고한다.
  const customerNameWarnings=[];
  for(const t of tickets.values()){
    const r=resolveCustomer(runtimeCustomer.maps,t.cust,t.date);
    if(r.type==='jangkiMismatch'||r.warning)customerNameWarnings.push(`${t.date} · ${t.cust} → ${r.customer?.name||''} (${r.ok?r.value:(r.values||[]).join(', ')}) / 이카운트 장끼명: ${r.customer?.jangkiName||'-'} · ${r.detail||r.warning||'이름 확인 필요'}`);
  }
  const uniqueCustomerWarnings=[...new Set(customerNameWarnings)];
  const mismatchKey=JSON.stringify({file:runtimeCustomer.fileName,warnings:uniqueCustomerWarnings.sort()});
  if(uniqueCustomerWarnings.length&&window.__lastCustomerMismatchNoticeKey!==mismatchKey){
    window.__lastCustomerMismatchNoticeKey=mismatchKey;
    showCustomerNotice('판매 장끼명 ↔ 이카운트 장끼명 불일치',uniqueCustomerWarnings);
  }
  recentSalesJangkiNames=new Set([...tickets.values()].map(t=>norm(t.cust)).filter(Boolean));
  const sampleTickets=gd.sampleTickets||[];
  const samplePending=sampleTickets.filter(t=>!['include','exclude'].includes(currentSampleConfirmations[t.key]?.decision));
  const sampleIncluded=sampleTickets.filter(t=>currentSampleConfirmations[t.key]?.decision==='include');
  const sampleExcluded=sampleTickets.filter(t=>currentSampleConfirmations[t.key]?.decision==='exclude');
  for(const t of sampleTickets){
    const productRows=(t.rows||[]).filter(o=>['판매','반품'].includes(norm(o['구분']))&&norm(o['상품명'])!=='부가세');
    const gross=productRows.reduce((sum,o)=>sum+num(o['금액']),0);
    const decision=currentSampleConfirmations[t.key]?.decision||'';
    issues.push({type:'S/P·SP 거래처 매출 입력선택',value:t.cust,source:t.loc==='store'?'매장 판매내역':'창고 판매내역',detail:`${formatDisplayDate(t.date)} · No.${t.no} · ${gross.toLocaleString('ko-KR')}원`,ticketKey:t.key,ticketKeys:[t.key],sampleDecision:decision,sampleDecisionPending:!decision});
  }
  const salesTickets=new Map([...tickets].filter(([key,t])=>!t.sampleCustomer||currentSampleConfirmations[key]?.decision==='include'));
  const receiptLink=buildReceiptRowsFromSales(salesTickets,mc.memo),receiptValidation=validateCashReceiptAmounts(salesTickets,settlementAnalysis.receiptExpectedRows||[],receiptLink.rows),br=buildSales(salesTickets,mc.memo,runtimeCustomer.maps,cloud.itemMap,ticketOverrides,issues);
  const canonicalGeneralRows=attachGeneralCodesFromSalesTickets(settlementAnalysis.generalRows||[],salesTickets,runtimeCustomer.maps);
  const bizRegConditionalReview=await reviewConditionalExclusionsForSales(salesTickets,runtimeCustomer.maps);
  /* v5.02: 반영제외(itemOneTimeExclusions)된 품목행은 판매입력 엑셀만이 아니라 위쪽 판매액·반품액·최종매출(일별정산 요약)에서도 뺀다.
     · 원본 일별정산 파일(sets)과 analyzeSettlements 원본 요약은 그대로 보존하고, 표시·집계용 summaries만 보정한다.
     · 제외 금액은 매출 내역 패널(invAdjParseSalesWorkbookWithVat)과 같은 부가세 배분 방식으로 계산해 0원 일치를 맞춘다. */
  const rawSettlementSummaries=settlementAnalysis.summaries;
  const rawSettlementDayTotals=settlementAnalysis.dayTotals;
  let itemExclusionSummary={},itemExcludedCount=0;
  try{
    if(typeof invAdjParseSalesWorkbookWithVat==='function'&&typeof invAdjBuildExclusionSummary==='function'&&Object.keys(currentItemOneTimeExclusions||{}).length){
      const exRecs=[];
      for(const df of details){
        if(!df||!df.wb)continue;
        try{invAdjParseSalesWorkbookWithVat(df.wb,{fileName:(df.file&&df.file.name)||'',exclusions:currentItemOneTimeExclusions,excludedOut:exRecs});}catch(e){console.warn('반영제외 계산 실패',df.file&&df.file.name,e);}
      }
      if(exRecs.length){
        itemExclusionSummary=invAdjBuildExclusionSummary(exRecs);
        itemExcludedCount=exRecs.length;
        if(typeof settlementSummaryWithExclusion==='function'&&typeof aggregateSettlementDayTotals==='function'){
          settlementAnalysis.summaries=settlementAnalysis.summaries.map(r=>settlementSummaryWithExclusion(r,itemExclusionSummary[`${r.date}|${r.loc==='store'?'store':'warehouse'}`]));
          settlementAnalysis.dayTotals=aggregateSettlementDayTotals(settlementAnalysis.summaries);
        }
      }
    }
  }catch(e){console.warn('반영제외 요약 계산 오류',e);}
  state={salesRows:br.out.map(r=>[...r]),baseSalesRows:br.out.map(r=>[...r]),salesRowMeta:br.rowMeta,cashRows:mc.cash,cashReceiptRows:receiptLink.rows,receiptValidation,settlementSummaries:settlementAnalysis.summaries,settlementDayTotals:settlementAnalysis.dayTotals,settlementSummariesOriginal:rawSettlementSummaries,settlementDayTotalsOriginal:rawSettlementDayTotals,itemExclusionSummary,generalCustomerRows:canonicalGeneralRows,receiptWarnings:[...(settlementAnalysis.receiptWarnings||[]),...(receiptLink.warnings||[])],issues,vatPending:br.pending,autoVatApplied:br.autoVatApplied,meta:{customerFileName:runtimeCustomer.fileName,customerCount:runtimeCustomer.count,sourceProductCount:br.sourceProductCount,sampleDetectedRows:gd.sampleDetectedRows,sampleDetectedTickets:gd.sampleDetectedTickets,sampleReviewPending:samplePending.length,sampleIncluded:sampleIncluded.length,sampleExcluded:sampleExcluded.length,unclassifiedFiles:unclassified,detailFiles:details.length,settlementFiles:sets.length,itemExcludedCount,bizRegConditionalReview,...(receiptLink.meta||{})},parsed:{tickets,memo:mc.memo,ticketOverrides}};
  applyAllSalesMemos();finishRender();await persistCurrentJob();
  await safeLogActivity('매출변환','자동 변환·검수',deriveJobName(state),`판매 ${state.salesRows.length.toLocaleString()}행 · 현금 ${state.cashRows.length.toLocaleString()}행 · 일반- 거래 ${state.generalCustomerRows.length.toLocaleString()}건`);
}catch(e){showError(e)}}
