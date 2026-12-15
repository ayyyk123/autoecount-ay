/* js/21-tax-purchase.js — 세금계산서 부가세 신고자료(매입·매출 장부)
   구 index.html 인라인 스크립트 L7724~L8399 (실행 순서 유지용 파일) */
async function addTaxNote(){
  const text=String($('taxNoteInput').value||'').trim();if(!text)return;
  const scope=$('taxNoteScope')?.value||'monthly';
  if(scope==='global'){
    taxGlobalNotes.push({id:`global_${Date.now()}`,text,done:false});
    await saveTaxGlobalNotes();
  }else{
    taxCheckState.notes=taxCheckState.notes||[];
    const id=`monthly_${Date.now()}`;
    taxCheckState.notes.push({id,lineageId:id,text,done:false,originMonth:taxCheckState.month||'',carriedFromMonth:''});
    await saveTaxMonth();
  }
  $('taxNoteInput').value='';
  renderTaxCheck();
}


function taxMoney(v){return Number(v||0).toLocaleString('ko-KR')}
function parseTaxMoney(v){const n=Number(String(v??'').replace(/[^\d.-]/g,''));return Number.isFinite(n)?n:0}
function taxShiftMonth(month,delta){
  const m=/^(\d{4})-(\d{2})$/.exec(String(month||''));
  if(!m)return '';
  const d=new Date(Number(m[1]),Number(m[2])-1+delta,1);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
}
function taxHistoricalPurchaseFallback(book){
  const rows=book?.purchases||[];
  const v=book?.purchaseTotalOverride;
  return !rows.length&&v!==null&&v!==undefined&&v!==''?Number(v||0):null;
}
function taxBookPurchaseTotal(book){
  if(book?.finalPurchaseTotalOverride!==null&&book?.finalPurchaseTotalOverride!==undefined&&book?.finalPurchaseTotalOverride!==''){
    return Number(book.finalPurchaseTotalOverride||0);
  }
  const fallback=taxHistoricalPurchaseFallback(book);
  if(fallback!==null)return fallback;
  return (book?.purchases||[]).reduce((s,r)=>s+(r.received?Number(r.actualAmount||0):Number(r.expectedAmount||0)),0);
}
function taxBookExpectedTotal(book){
  const fallback=taxHistoricalPurchaseFallback(book);
  if(fallback!==null)return fallback;
  return (book?.purchases||[]).reduce((s,r)=>s+Number(r.expectedAmount||0),0);
}
function taxBookReceivedActualTotal(book){
  const fallback=taxHistoricalPurchaseFallback(book);
  if(fallback!==null)return fallback;
  return (book?.purchases||[]).filter(r=>r.received).reduce((s,r)=>s+Number(r.actualAmount||0),0);
}
function taxBookReceivedCount(book){return (book?.purchases||[]).filter(r=>r.received).length}
function taxBookMismatchCount(book){return (book?.purchases||[]).filter(r=>r.received&&Number(r.actualAmount||0)!==Number(r.expectedAmount||0)).length}

async function loadTaxPurchaseMasters(){
  let snap=await userCol('taxPurchaseMasters').get();
  if(snap.empty){
    const batch=db.batch();
    for(const x of DEFAULT_TAX_PURCHASE_MASTERS){
      batch.set(userCol('taxPurchaseMasters').doc(x.id),{
        name:x.name,fixed:true,lastAmount:x.lastAmount,order:x.order,
        seededFrom:'세금계산서 유의사항정리.xlsx',
        createdAt:firebase.firestore.FieldValue.serverTimestamp(),
        updatedAt:firebase.firestore.FieldValue.serverTimestamp()
      });
    }
    await batch.commit();
    snap=await userCol('taxPurchaseMasters').get();
  }
  taxPurchaseMasters=snap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>Number(a.order||9999)-Number(b.order||9999)||String(a.name||'').localeCompare(String(b.name||'')));
  return taxPurchaseMasters;
}

function makeTaxBookRow(master,amount){
  return {
    id:`m_${master.id}`,
    masterId:master.id,
    name:master.name||'',
    fixed:master.fixed!==false,
    expectedAmount:Number(amount||0),
    expectedConfirmed:false,
    received:false,
    actualAmount:Number(amount||0),
    reason:'',
    manualInvoice:null
  };
}


function historicalJulyPurchaseRows(){
  return DEFAULT_TAX_PURCHASE_MASTERS.map(x=>({
    id:`m_${x.id}`,masterId:x.id,name:x.name,fixed:true,
    expectedAmount:Number(x.lastAmount||0),expectedConfirmed:true,
    received:true,actualAmount:Number(x.lastAmount||0),reason:''
  }));
}

async function seed2026TaxHistory(){
  if(!user)return;
  const flagRef=userCol('settings').doc('taxHistory2026_v305');
  const flag=await flagRef.get();
  if(flag.exists&&flag.data()?.done)return;

  for(const h of TAX_HISTORY_2026){
    const ref=userCol('taxMonthlyBooks').doc(h.month);
    const snap=await ref.get();
    if(snap.exists)continue;
    const isJuly=h.month==='2026-07';
    await ref.set({
      purchases:isJuly?historicalJulyPurchaseRows():[],
      salesTax:Number(h.salesTax||0),
      salesCash:Number(h.salesCash||0),
      purchaseTotalOverride:isJuly?null:Number(h.purchase||0),
      historicalSummary:!isJuly,
      seededFrom:'세금계산서 유의사항정리.xlsx',
      sourceYearNote:'원본 시트명은 2025년이나 사용자 확인에 따라 2026년 자료로 등록',
      updatedAt:firebase.firestore.FieldValue.serverTimestamp()
    });
  }
  await flagRef.set({done:true,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
}

function mergeTaxBizRegs(a,b){
  const m=new Map();
  for(const r of [...(a||[]),...(b||[])])m.set(norm(r.name)||norm(r.code),{...r});
  return [...m.values()];
}
function mergeTaxClosed(a,b){
  const m=new Map();
  for(const r of [...(a||[]),...(b||[])])m.set(norm(r.code)||norm(r.name),{...r});
  return [...m.values()];
}
function mergeTaxNotes(a,b){
  const m=new Map();
  for(const r of [...(a||[]),...(b||[])])m.set(norm(r.text),{...r});
  return [...m.values()];
}

async function migrateCurrentSeptemberTaxWorkToAugustV305(){
  if(!user)return false;
  const flagRef=userCol('settings').doc('migrationTax202609To202608_v305');
  const flag=await flagRef.get();
  if(flag.exists&&flag.data()?.done)return false;

  const sepCheckRef=userCol('taxInvoiceChecks').doc('2026-09');
  const augCheckRef=userCol('taxInvoiceChecks').doc('2026-08');
  const sepBookRef=userCol('taxMonthlyBooks').doc('2026-09');
  const augBookRef=userCol('taxMonthlyBooks').doc('2026-08');

  const [sepCheck,augCheck,sepBook,augBook]=await Promise.all([
    sepCheckRef.get(),augCheckRef.get(),sepBookRef.get(),augBookRef.get()
  ]);

  let moved=false;

  if(sepCheck.exists){
    const s=sepCheck.data()||{},a=augCheck.exists?(augCheck.data()||{}):{};
    await augCheckRef.set({
      bizRegs:mergeTaxBizRegs(a.bizRegs,s.bizRegs),
      closed:mergeTaxClosed(a.closed,s.closed),
      notes:mergeTaxNotes(a.notes,s.notes),
      migratedFromSeptember:true,
      updatedAt:firebase.firestore.FieldValue.serverTimestamp()
    },{merge:true});
    await sepCheckRef.delete();
    moved=true;
  }

  if(sepBook.exists){
    const s=sepBook.data()||{},a=augBook.exists?(augBook.data()||{}):{};
    const sRows=Array.isArray(s.purchases)?s.purchases:[];
    const aRows=Array.isArray(a.purchases)?a.purchases:[];
    await augBookRef.set({
      purchases:sRows.length?sRows:aRows,
      salesTax:Number(s.salesTax||a.salesTax||0),
      salesCash:Number(s.salesCash||a.salesCash||0),
      purchaseTotalOverride:s.purchaseTotalOverride??a.purchaseTotalOverride??null,
      historicalSummary:!!(s.historicalSummary??a.historicalSummary),
      migratedFromSeptember:true,
      updatedAt:firebase.firestore.FieldValue.serverTimestamp()
    },{merge:true});
    await sepBookRef.delete();
    moved=true;
  }

  await flagRef.set({done:true,moved,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
  if(moved){
    try{localStorage.setItem(TAX_LAST_MONTH_KEY,'2026-08')}catch(e){}
    if($('taxCheckMonth'))$('taxCheckMonth').value='2026-08';
  }
  return moved;
}

function renderTaxPurchaseSourceOptions(){
  const sel=$('taxPurchaseSourceMonth');if(!sel)return;
  const current=taxBookState.month||$('taxCheckMonth')?.value||'';
  const year=current.slice(0,4)||'2026';
  const map=new Map(taxYearBooks.map(b=>[b.month,b]));
  const previous=taxShiftMonth(current,-1);
  const old=sel.value;
  sel.innerHTML='';
  for(let m=1;m<=12;m++){
    const mk=`${year}-${String(m).padStart(2,'0')}`,b=map.get(mk);
    const count=Array.isArray(b?.purchases)?b.purchases.length:0;
    const opt=document.createElement('option');
    opt.value=mk;
    opt.textContent=`${m}월${count?` · 상세 ${count}건`:b?.purchaseTotalOverride!=null?' · 합계만':''}`;
    sel.appendChild(opt);
  }
  const wanted=(old&&old!==current)?old:previous;
  if([...sel.options].some(o=>o.value===wanted))sel.value=wanted;
}


/* ===== v4.38 세금계산서 월별합산 금액 보존 =====
   - 고정매입 가져오기 시 현재 점검월에 이미 입력한 월별/날짜별 합산내역을 우선 보존
   - 새 달에 처음 가져오는 항목은 직전월 합산사용 여부만 이어받고,
     빈 합산내역으로 만들지 않고 현재월 금액 1줄을 생성
   - 과거 버그로 manualInvoice.enabled=true인데 lines/dateLines가 비어 있는 자료는
     현재 저장된 들어올 금액을 이용해 해당 점검월 1줄로 안전 복구
*/
function cloneTaxManualInvoice(mi){
  if(!mi||typeof mi!=='object')return null;
  return {
    enabled:!!mi.enabled,
    mode:mi.mode==='date'?'date':'month',
    receiveMonth:String(mi.receiveMonth||''),
    groupId:String(mi.groupId||''),
    received:!!mi.received,
    receivedAtMonth:String(mi.receivedAtMonth||''),
    allocationVersion:Number(mi.allocationVersion||0),
    syncedMonths:Array.isArray(mi.syncedMonths)?mi.syncedMonths.map(x=>String(x||'')).filter(Boolean):[],
    lines:Array.isArray(mi.lines)?mi.lines.map((x,k)=>({
      id:String(x?.id||`line_${Date.now()}_${k}`),
      month:String(x?.month||''),
      amount:Number(x?.amount||0)
    })):[],
    dateLines:Array.isArray(mi.dateLines)?mi.dateLines.map((x,k)=>({
      id:String(x?.id||`date_${Date.now()}_${k}`),
      date:String(x?.date||''),
      amount:Number(x?.amount||0)
    })):[],
    monthCollapsed:!!mi.monthCollapsed,
    dateCollapsed:typeof mi.dateCollapsed==='boolean'?mi.dateCollapsed:true,
    detailOpen:!!mi.detailOpen
  };
}
function taxManualInvoiceMonthsFromObject(mi){
  if(!mi||!mi.enabled)return [];
  const set=new Set();
  if(mi.mode==='date'){
    for(const x of (mi.dateLines||[])){
      const month=String(x?.date||'').slice(0,7);
      if(/^\d{4}-\d{2}$/.test(month))set.add(month);
    }
  }else{
    for(const x of (mi.lines||[])){
      const month=String(x?.month||'');
      if(/^\d{4}-\d{2}$/.test(month))set.add(month);
    }
  }
  if(/^\d{4}-\d{2}$/.test(String(mi.receiveMonth||'')))set.add(String(mi.receiveMonth));
  return [...set].sort();
}
function taxManualInvoiceAmountForMonthObject(mi,month){
  if(!mi?.enabled||!month)return 0;
  if(mi.mode==='date'){
    return (mi.dateLines||[]).reduce((sum,x)=>String(x?.date||'').slice(0,7)===month?sum+Number(x?.amount||0):sum,0);
  }
  return (mi.lines||[]).reduce((sum,x)=>String(x?.month||'')===month?sum+Number(x?.amount||0):sum,0);
}
function taxManualInvoiceHasLines(mi){
  return !!(mi&&(
    (Array.isArray(mi.lines)&&mi.lines.length)||
    (Array.isArray(mi.dateLines)&&mi.dateLines.length)
  ));
}
function repairEmptyTaxManualInvoice(r,month){
  if(!r?.manualInvoice?.enabled)return false;
  const m=normalizeTaxManualInvoice(r);
  if(taxManualInvoiceHasLines(m))return false;
  const amount=Number(r.expectedAmount||0);
  if(!Number.isFinite(amount)||amount===0)return false;
  if(m.mode==='date'){
    m.dateLines=[{id:`date_repair_${Date.now()}`,date:`${month}-01`,amount}];
  }else{
    m.mode='month';
    m.lines=[{id:`line_repair_${Date.now()}`,month,amount}];
  }
  if(!m.receiveMonth)m.receiveMonth=month;
  return true;
}


async function viewTaxPurchaseSourceMonth(){
  const month=$('taxPurchaseSourceMonth')?.value;
  if(!month)throw new Error('조회할 월을 선택해 주세요.');
  const checkMonth=taxCheckState.month||$('taxCheckMonth')?.value||'';
  await loadTaxBookMonth(month);
  if($('taxPurchaseSourceMonth'))$('taxPurchaseSourceMonth').value=month;
  const status=$('taxPurchaseImportStatus');
  if(status)status.textContent=`${Number(month.slice(5))}월 저장 매입자료를 조회 중입니다. 복사하지 않았습니다.`;
  const label=$('taxBookMonthLabel');
  if(label&&month!==checkMonth)label.textContent=`${month} · 매입자료 조회중 (점검월 ${checkMonth||'-'})`;
}

async function importTaxPurchasesFromMonth(){
  const sourceMonth=$('taxPurchaseSourceMonth')?.value;
  const targetMonth=taxBookState.month||$('taxCheckMonth')?.value;
  if(!sourceMonth||!targetMonth)throw new Error('가져올 월과 현재 점검월을 확인해 주세요.');
  if(sourceMonth===targetMonth)throw new Error('현재 점검월과 다른 월을 선택해 주세요.');

  const snap=await userCol('taxMonthlyBooks').doc(sourceMonth).get();
  if(!snap.exists)throw new Error(`${Number(sourceMonth.slice(5))}월 저장자료가 없습니다.`);
  const source=snap.data()||{},rows=Array.isArray(source.purchases)?source.purchases:[];
  if(!rows.length){
    throw new Error(`${Number(sourceMonth.slice(5))}월은 매입합계만 저장된 과거자료라 거래처별 상세목록을 가져올 수 없습니다.`);
  }

  const fixedRows=rows.filter(r=>r.fixed!==false);
  if(!fixedRows.length)throw new Error(`${Number(sourceMonth.slice(5))}월에 고정으로 설정된 매입항목이 없습니다.`);

  if((taxBookState.purchases||[]).length){
    if(!confirm(`${Number(targetMonth.slice(5))}월의 현재 매입목록을 ${Number(sourceMonth.slice(5))}월 고정매입 ${fixedRows.length}건으로 교체할까요?\n금액확인·매입수취 상태는 새달 기준으로 초기화됩니다.`))return;
  }

  const currentRows=Array.isArray(taxBookState.purchases)?taxBookState.purchases:[];
  const currentByMaster=new Map(currentRows.filter(x=>x?.masterId).map(x=>[String(x.masterId),x]));
  const currentByName=new Map(currentRows.filter(x=>x?.name).map(x=>[norm(x.name),x]));

  taxBookState.purchases=fixedRows.map((r,i)=>{
    const amount=r.received?Number(r.actualAmount||0):Number(r.expectedAmount||0);
    const existing=(r.masterId&&currentByMaster.get(String(r.masterId)))||currentByName.get(norm(r.name||''))||null;
    let manualInvoice=null;

    // 현재 점검월에 사용자가 이미 입력해 둔 합산내역이 있으면 그것을 최우선 보존한다.
    if(existing?.manualInvoice?.enabled){
      manualInvoice=cloneTaxManualInvoice(existing.manualInvoice);
      if(manualInvoice){
        manualInvoice.receiveMonth=manualInvoice.receiveMonth||targetMonth;
        // 과거 버그로 현재월 합산내역이 비어 있다면 현재 저장금액으로 1줄 복구
        if(!taxManualInvoiceHasLines(manualInvoice)){
          const repairAmount=Number(existing.expectedAmount||amount||0);
          if(manualInvoice.mode==='date'){
            manualInvoice.dateLines=[{id:`date_import_repair_${Date.now()}_${i}`,date:`${targetMonth}-01`,amount:repairAmount}];
          }else{
            manualInvoice.mode='month';
            manualInvoice.lines=[{id:`line_import_repair_${Date.now()}_${i}`,month:targetMonth,amount:repairAmount}];
          }
        }
      }
    }else if(r.manualInvoice?.enabled){
      const sourceManual=cloneTaxManualInvoice(r.manualInvoice);
      const sourceMonths=taxManualInvoiceMonthsFromObject(sourceManual);
      if(sourceMonths.includes(targetMonth)){
        // 이미 여러 달 합산그룹에 포함된 달이면 같은 그룹 정의를 그대로 이어받는다.
        manualInvoice=sourceManual;
      }else{
        // 단순 월 반복항목을 다음 달로 가져오는 경우에는 새달용 새 그룹으로 시작한다.
        const mode=r.manualInvoice.mode==='date'?'date':'month';
        manualInvoice={
          enabled:true,
          mode,
          receiveMonth:targetMonth,
          groupId:`mi_${Date.now()}_${i}`,
          received:false,
          receivedAtMonth:'',
          allocationVersion:2,
          syncedMonths:[targetMonth],
          lines:mode==='month'?[{id:`line_import_${Date.now()}_${i}`,month:targetMonth,amount}]:[],
          dateLines:mode==='date'?[{id:`date_import_${Date.now()}_${i}`,date:`${targetMonth}-01`,amount}]:[],
          monthCollapsed:false,
          dateCollapsed:true,
          detailOpen:false
        };
      }
    }

    const expected=manualInvoice?.enabled
      ?taxManualInvoiceAmountForMonthObject(manualInvoice,targetMonth)
      :amount;

    return {
      id:r.masterId?`m_${r.masterId}`:`copy_${Date.now()}_${i}`,
      masterId:r.masterId||'',
      name:r.name||'',
      fixed:r.fixed!==false,
      expectedAmount:expected,
      expectedConfirmed:false,
      received:false,
      actualAmount:expected,
      reason:'',
      manualInvoice
    };
  });
  taxBookState.purchaseTotalOverride=null;
  taxBookState.historicalSummary=false;

  // Chosen source becomes the explicit baseline for fixed masters.
  for(const r of taxBookState.purchases){
    if(r.masterId&&r.fixed){
      await updateTaxPurchaseMaster(r.masterId,{
        name:r.name||'',
        fixed:true,
        lastAmount:Number(r.expectedAmount||0)
      });
    }
  }

  await saveTaxBook();
  const status=$('taxPurchaseImportStatus');
  if(status)status.textContent=`${Number(sourceMonth.slice(5))}월 고정매입 ${fixedRows.length}건을 ${Number(targetMonth.slice(5))}월로 가져왔습니다.`;
}

async function loadTaxYearBooks(year){
  if(!user||!year)return;
  const snap=await userCol('taxMonthlyBooks').get();
  taxYearBooks=snap.docs
    .filter(d=>String(d.id).startsWith(year+'-'))
    .map(d=>({month:d.id,...d.data()}));
}

async function loadTaxBookMonth(month,requestId=null){
  if(!user||!month)return false;
  const isCurrent=()=>requestId===null||requestId===taxMonthLoadSeq;

  await loadTaxPurchaseMasters();
  if(!isCurrent())return false;

  const ref=userCol('taxMonthlyBooks').doc(month);
  const snap=await ref.get();
  if(!isCurrent())return false;

  const book=snap.exists?{month,...snap.data()}:{
    month,purchases:[],salesTax:0,salesCash:0,
    purchaseTotalOverride:null,historicalSummary:false
  };
  if(!Array.isArray(book.purchases))book.purchases=[];
  let repairedManualInvoice=false;
  for(const r of book.purchases){
    if(repairEmptyTaxManualInvoice(r,month))repairedManualInvoice=true;
  }

  const nextBookState={
    month,
    purchases:book.purchases,
    salesTax:Number(book.salesTax||0),
    salesCash:Number(book.salesCash||0),
    purchaseTotalOverride:book.purchaseTotalOverride??null,
    finalPurchaseTotalOverride:book.finalPurchaseTotalOverride??null,
    historicalSummary:!!book.historicalSummary
  };

  const yearSnap=await userCol('taxMonthlyBooks').get();
  if(!isCurrent())return false;
  const nextYearBooks=yearSnap.docs
    .filter(d=>String(d.id).startsWith(month.slice(0,4)+'-'))
    .map(d=>({month:d.id,...d.data()}));

  const prev=taxShiftMonth(month,-1);
  let nextPrev={month:'',salesTax:0,salesCash:0,purchaseTotal:0,purchaseEditable:false};
  if(prev){
    const prevSnap=await userCol('taxMonthlyBooks').doc(prev).get();
    if(!isCurrent())return false;
    const d=prevSnap.exists?(prevSnap.data()||{}):{};
    nextPrev={
      month:prev,
      salesTax:Number(d.salesTax||0),
      salesCash:Number(d.salesCash||0),
      purchaseTotal:taxBookPurchaseTotal({month:prev,...d}),
      purchaseEditable:prev==='2026-07'
    };
  }

  if(!isCurrent())return false;
  taxBookState=nextBookState;
  taxYearBooks=nextYearBooks;
  taxPrevSalesState=nextPrev;

  // v4.50: 기존 다개월 수기계산서도 각 월 배분액으로 자동 전환하고 관련 월에 동기화
  let migratedAllocation=false;
  for(const r of (taxBookState.purchases||[])){
    if(!r?.manualInvoice?.enabled)continue;
    const m=normalizeTaxManualInvoice(r);
    const allocated=taxManualInvoiceAmountForMonthObject(m,month);
    const needsMigration=Number(m.allocationVersion||0)<2||
      Number(r.expectedAmount||0)!==Number(allocated||0)||
      taxManualInvoiceMonthsFromObject(m).length>1&&!m.syncedMonths?.length;
    if(needsMigration){
      syncTaxManualInvoiceExpected(r,month);
      await syncTaxManualInvoiceAcrossMonths(r,month,{skipRender:true,skipYearReload:true});
      migratedAllocation=true;
    }
  }
  if(repairedManualInvoice&&!migratedAllocation){
    await saveTaxBook(false);
  }
  if(migratedAllocation){
    await loadTaxYearBooks(month.slice(0,4));
  }
  renderTaxBook();
  renderPreviousTaxSales();
  return true;
}
function syncCurrentTaxBookToYear(){
  const idx=taxYearBooks.findIndex(x=>x.month===taxBookState.month);
  const cur={month:taxBookState.month,purchases:taxBookState.purchases.map(x=>({...x})),salesTax:Number(taxBookState.salesTax||0),salesCash:Number(taxBookState.salesCash||0),purchaseTotalOverride:taxBookState.purchaseTotalOverride??null,finalPurchaseTotalOverride:taxBookState.finalPurchaseTotalOverride??null,historicalSummary:!!taxBookState.historicalSummary};
  if(idx>=0)taxYearBooks[idx]=cur;else taxYearBooks.push(cur);
}

async function saveTaxBook(render=true){
  if(!user||!taxBookState.month)return;
  await userCol('taxMonthlyBooks').doc(taxBookState.month).set({
    purchases:taxBookState.purchases||[],
    salesTax:Number(taxBookState.salesTax||0),
    salesCash:Number(taxBookState.salesCash||0),
    purchaseTotalOverride:taxBookState.purchaseTotalOverride??null,
    finalPurchaseTotalOverride:taxBookState.finalPurchaseTotalOverride??null,
    historicalSummary:!!taxBookState.historicalSummary,
    updatedAt:firebase.firestore.FieldValue.serverTimestamp()
  },{merge:true});
  syncCurrentTaxBookToYear();
  if(render)renderTaxBook();
}

async function updateTaxPurchaseMaster(masterId,patch){
  if(!masterId)return;
  await userCol('taxPurchaseMasters').doc(masterId).set({
    ...patch,
    updatedAt:firebase.firestore.FieldValue.serverTimestamp()
  },{merge:true});
  const i=taxPurchaseMasters.findIndex(x=>x.id===masterId);
  if(i>=0)taxPurchaseMasters[i]={...taxPurchaseMasters[i],...patch};
}

window.toggleTaxPurchaseFixed=async function(i,checked){
  const r=taxBookState.purchases[i];if(!r)return;
  r.fixed=checked;
  if(checked&&!r.masterId){
    const ref=userCol('taxPurchaseMasters').doc();
    r.masterId=ref.id;r.id=`m_${ref.id}`;
    const order=(taxPurchaseMasters.reduce((m,x)=>Math.max(m,Number(x.order||0)),0)||0)+1;
    await ref.set({name:r.name||'새 매입처',fixed:true,lastAmount:Number(r.expectedAmount||0),order,createdAt:firebase.firestore.FieldValue.serverTimestamp(),updatedAt:firebase.firestore.FieldValue.serverTimestamp()});
    taxPurchaseMasters.push({id:ref.id,name:r.name||'새 매입처',fixed:true,lastAmount:Number(r.expectedAmount||0),order});
  }else if(r.masterId){
    await updateTaxPurchaseMaster(r.masterId,{fixed:checked,name:r.name||'',lastAmount:Number(r.expectedAmount||0)});
  }
  await saveTaxBook();
}

window.editTaxPurchaseName=async function(i,v){
  const r=taxBookState.purchases[i];if(!r)return;
  r.name=String(v||'').trim();
  if(r.masterId)await updateTaxPurchaseMaster(r.masterId,{name:r.name});
  await saveTaxBook();
}

window.editTaxPurchaseExpected=async function(i,v){
  const r=taxBookState.purchases[i];if(!r)return;
  if(r.manualInvoice?.enabled){
    alert('월별합산을 사용 중인 항목은 아래 월별금액을 수정해 주세요. 들어올 금액은 월별 합계로 자동 계산됩니다.');
    renderTaxBook();
    return;
  }
  const amount=parseTaxMoney(v);
  r.expectedAmount=amount;
  r.expectedConfirmed=false;
  if(!r.received)r.actualAmount=amount;
  if(r.masterId&&r.fixed)await updateTaxPurchaseMaster(r.masterId,{lastAmount:amount});
  await saveTaxBook();
}

window.toggleTaxExpectedConfirmed=async function(i,checked){
  const r=taxBookState.purchases[i];if(!r)return;
  r.expectedConfirmed=checked;
  await saveTaxBook();
}

window.editTaxPurchaseActual=async function(i,v){
  const r=taxBookState.purchases[i];if(!r)return;
  r.actualAmount=parseTaxMoney(v);
  if(r.received&&Number(r.actualAmount||0)===Number(r.expectedAmount||0))r.reason='';
  await saveTaxBook();
}

window.editTaxPurchaseReason=async function(i,v){
  const r=taxBookState.purchases[i];if(!r)return;
  r.reason=String(v||'').trim();
  await saveTaxBook(false);
  renderTaxBook();
}

window.toggleTaxPurchaseReceived=async function(i){
  const r=taxBookState.purchases[i];if(!r)return;

  if(r.manualInvoice?.enabled){
    const m=normalizeTaxManualInvoice(r);
    const receiveMonth=m.receiveMonth||taxBookState.month||'';

    if(receiveMonth&&receiveMonth!==taxBookState.month&&!m.received){
      alert(`이 수기계산서는 ${Number(receiveMonth.slice(5))}월에 여러 달분을 한 번에 받도록 설정되어 있습니다.\n${Number(receiveMonth.slice(5))}월 자료에서 '매입수취'를 한 번만 눌러 주세요.`);
      return;
    }
    if(receiveMonth&&receiveMonth!==taxBookState.month&&m.received){
      alert(`${Number(receiveMonth.slice(5))}월에서 이미 일괄수취 완료된 항목입니다. 수취취소도 ${Number(receiveMonth.slice(5))}월 자료에서 처리해 주세요.`);
      return;
    }

    if(m.received){
      if(!confirm('이 수기계산서의 여러 달분 일괄수취 완료처리를 취소할까요?'))return;
      m.received=false;
      m.receivedAtMonth='';
      r.received=false;
      r.expectedConfirmed=false;
    }else{
      const total=taxManualInvoiceTotal(r);
      if(!confirm(`${Number(receiveMonth.slice(5))}월에 이 수기계산서를 한 번에 수취완료 처리할까요?\n합산 계산서 금액: ${taxMoney(total)}원\n각 월 매입합계에는 각 월 배분액만 유지됩니다.`))return;
      m.received=true;
      m.receivedAtMonth=receiveMonth||taxBookState.month||'';
      r.received=true;
      r.expectedConfirmed=true;
    }
    await saveTaxManualInvoiceGroup(r);
    return;
  }

  if(r.received){
    if(!confirm('매입수취 완료처리를 취소할까요?'))return;
    r.received=false;
    await saveTaxBook();
    return;
  }
  if(r.actualAmount===null||r.actualAmount===undefined||r.actualAmount==='')r.actualAmount=Number(r.expectedAmount||0);
  const diff=Number(r.actualAmount||0)-Number(r.expectedAmount||0);
  if(diff!==0&&!String(r.reason||'').trim()){
    alert('예상금액과 실제 수취금액이 다릅니다. 불일치 사유를 먼저 적어 주세요.');
    return;
  }
  r.received=true;
  r.expectedConfirmed=true;
  if(r.masterId&&r.fixed)await updateTaxPurchaseMaster(r.masterId,{lastAmount:Number(r.actualAmount||0)});
  await saveTaxBook();
}
window.deleteTaxPurchaseRow=async function(i){
  const r=taxBookState.purchases[i];if(!r)return;
  const msg=r.fixed?'이 항목을 이번 달 목록에서만 삭제할까요? 고정 체크가 켜져 있어 다음 달에는 다시 생성됩니다.':'이 매입항목을 이번 달에서 삭제할까요?';
  if(!confirm(msg))return;
  taxBookState.purchases.splice(i,1);
  await saveTaxBook();
}


function normalizeTaxManualInvoice(r){
  if(!r.manualInvoice||typeof r.manualInvoice!=='object'){
    r.manualInvoice={
      enabled:false,
      mode:'month',
      receiveMonth:taxBookState.month||'',
      lines:[],
      dateLines:[],
      monthCollapsed:false,
      dateCollapsed:true,
      detailOpen:false
    };
  }
  if(!Array.isArray(r.manualInvoice.lines))r.manualInvoice.lines=[];
  if(!Array.isArray(r.manualInvoice.dateLines))r.manualInvoice.dateLines=[];
  if(!Array.isArray(r.manualInvoice.syncedMonths))r.manualInvoice.syncedMonths=[];
  if(!r.manualInvoice.receiveMonth)r.manualInvoice.receiveMonth=taxBookState.month||'';
  if(!r.manualInvoice.groupId)r.manualInvoice.groupId=`mi_${safeId(r.masterId||r.id||r.name||'row')}_${Date.now()}`;
  if(!['month','date'].includes(r.manualInvoice.mode))r.manualInvoice.mode='month';
  if(typeof r.manualInvoice.received!=='boolean')r.manualInvoice.received=!!r.received;
  if(typeof r.manualInvoice.receivedAtMonth!=='string')r.manualInvoice.receivedAtMonth='';
  if(typeof r.manualInvoice.allocationVersion!=='number')r.manualInvoice.allocationVersion=0;
  if(typeof r.manualInvoice.monthCollapsed!=='boolean')r.manualInvoice.monthCollapsed=false;
  if(typeof r.manualInvoice.dateCollapsed!=='boolean')r.manualInvoice.dateCollapsed=true;
  if(typeof r.manualInvoice.detailOpen!=='boolean')r.manualInvoice.detailOpen=false;
  return r.manualInvoice;
}
