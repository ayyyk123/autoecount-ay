/* js/31-ar-v453-v486.js — 미수관리 v4.53~v4.86 보정 로직
   구 index.html 인라인 스크립트 L14010~L14537 (실행 순서 유지용 파일) */
function v453ResetTabLoadState(){
  v453TabLoadState.sales=false;v453TabLoadState.tax=false;v453TabLoadState.expense=false;v453TabLoadState.ar=false;
  v453TabLoadState.rules=false;v453TabLoadState.activity=false;
  v453TabLoadState.promises={};v453TabLoadState.shinsangPromise=null;
}
async function v453LoadShinsangData(){
  if(v453TabLoadState.shinsangPromise)return v453TabLoadState.shinsangPromise;
  v453TabLoadState.shinsangPromise=(async()=>{
    await loadShinsangDepositAliases();
    await loadShinsangCompareHistory();
    await loadShinsangCompareWork($('shinsangCompareMonth')?.value||'',{quiet:true});
  })();
  try{await v453TabLoadState.shinsangPromise}
  catch(e){v453TabLoadState.shinsangPromise=null;throw e}
}
async function v453LoadTaxData(){
  await Promise.all([
    v453LoadShinsangData(),
    (async()=>{
      await loadTaxPurchaseMasters();
      await seedConditionalBizRegExclusionsV307();
      await loadBizRegDynamicExclusions();
      await migrateLegacyTaxNotesV326();
      await seed2026TaxHistory();
      const migrated=await migrateCurrentSeptemberTaxWorkToAugustV305();
      const month=$('taxCheckMonth')?.value;
      if(month)await loadTaxMonth(month);
      if(migrated&&$('taxScanStatus'))$('taxScanStatus').textContent='기존 2026년 9월 월초작업을 8월 자료로 이동했습니다.';
    })()
  ]);
}
async function ensureWorkTabDataV453(tab){
  tab=WORK_TABS.includes(tab)?tab:'sales';
  if(!user)return;
  if(v453TabLoadState[tab])return;
  if(v453TabLoadState.promises[tab])return v453TabLoadState.promises[tab];

  const p=(async()=>{
    if(tab==='ar')await loadArData();
    else if(tab==='tax')await v453LoadTaxData();
    else if(tab==='activity')await loadActivityLogs();
    else if(tab==='rules'){
      // 신상마켓 영구매칭 목록만 필요 시 함께 준비
      if(!v453TabLoadState.shinsangPromise){
        try{await loadShinsangDepositAliases()}catch(e){console.warn('규칙관리 신상마켓 규칙 지연로딩 실패',e)}
      }
      renderRulesDashboard();
    }
    v453TabLoadState[tab]=true;
  })();
  v453TabLoadState.promises[tab]=p;
  try{await p}
  finally{delete v453TabLoadState.promises[tab]}
}
const _applyWorkTab453=applyWorkTab;
applyWorkTab=function(tab,save=true){
  _applyWorkTab453(tab,save);
  tab=activeWorkTab;
  if(user&&cloud.ready){
    ensureWorkTabDataV453(tab).catch(e=>{
      console.warn(`${tab} 탭 지연로딩 실패`,e);
      setFirebaseSyncStatus(`${tab==='ar'?'미수관리':tab==='tax'?'세금계산서':tab==='expense'?'경비정리':tab==='activity'?'작업기록':'메뉴'} 자료 불러오기 실패`,'error');
    });
  }
};

// 기존에는 로그인 시 세금계산서/미수/작업기록까지 전부 순차로 읽었다.
// v4.53은 공통 기준정보 + 기본 매출화면 자료만 먼저 준비하고,
// AR/세금계산서/작업기록은 탭을 실제로 열 때 한 번만 읽는다.
// v4.97: 매출변환에 필요한 거래처/품목/규칙/일반 원장 준비만 완료 대기.
// 과거 작업 이전, 과거 작업목록 및 월별 마감 이력은 완료 표시 이후 비차단 로딩.
// 저장 자료는 지우거나 변경하지 않고, 부가기능의 Firebase 작업 순서만 조정한다.
loadCloudData=async function(){
  cloud.ready=false;
  v453ResetTabLoadState();
  updateAuthUI();
  const activeUid=user?.uid;
  let stage='거래처·품목 기준정보';
  const loadingStage=(message)=>{
    stage=message;
    if(!cloud.ready)setFirebaseSyncStatus(`Firebase ${message} 불러오는 중…`,'loading');
  };
  loadingStage(stage);
  $('statusBox').innerHTML='<p>매출변환에 필요한 기준정보를 불러오는 중입니다...</p>';
  // 연결이 매우 늦어질 때 어떤 단계에서 지연되는지 알 수 있게 한다.
  // 일정 시간이 지나도 자료를 건너뛰거나 빈 자료로 시작하지 않는다.
  const slowNotice=setTimeout(()=>{
    if(user?.uid===activeUid&&!cloud.ready){
      setFirebaseSyncStatus(`${stage} 응답 지연 · 연결 상태를 확인해 주세요`,'loading');
    }
  },15000);
  try{
    const [is,as,cas,vs,cm,cad]=await Promise.all([
      userCol('items').get(),
      userCol('itemAliases').get(),
      userCol('customerAliases').get(),
      userCol('vatRules').get(),
      loadCustomerMasterFromFirebase(),
      userCol('customerAuditDecisions').get().catch(e=>{console.warn('유사명 확정 기록 조회 실패',e);return {docs:[]}})
    ]);

    if(user?.uid!==activeUid)return;
    cloud.customers=cm.entries||[];
    cloud.customerMasterMeta=cm.meta||null;
    cloud.items=is.docs.map(d=>d.data());
    cloud.aliases=new Map(as.docs.map(d=>[norm(d.data().alias),d.data()]));
    renderItemRuleManager();
    cloud.customerAliases=new Map(cas.docs.map(d=>[norm(d.data().alias),d.data()]));
    cloud.customerAuditDecisions=new Map(cad.docs.map(d=>[d.id,d.data()]));
    cloud.vatRules=new Map(vs.docs.map(d=>[norm(d.data().customer),d.data().mode]));
    rebuildCloudMaps();

    loadingStage('거래처 변경 검토 내역');
    try{await loadCustomerPendingReview()}catch(e){
      console.error('거래처 변경 검토 대기자료 불러오기 실패',e);
      cloud.customerPending=null;
      showCustomerNotice('거래처 검토자료 불러오기 실패',[e.message||String(e)]);
    }
    // v5.0 (B): 로그인할 때도 저장된 거래처규칙을 서버에서 지우지 않는다(보존).
    loadingStage('기존 거래처 규칙');
    try{await pruneUngroupedCustomerAliases()}catch(e){
      console.error('거래처규칙 확인 실패',e);
      showCustomerNotice('거래처규칙 확인',['저장된 거래처규칙을 확인하지 못했습니다. 규칙은 삭제되지 않았습니다.']);
    }
    // 유사명 전체 대조는 규칙관리 탭에 들어올 때 진행해 첫 화면을 막지 않는다.
    updateMasterStats();
    updateAuthUI();

    loadingStage('현금영수증 원장 및 메뉴 설정');
    await Promise.all([loadGeneralLedgerData(),loadRemoteMenuPrefs()]);
    if(user?.uid!==activeUid)return;

    cloud.ready=true;
    v453TabLoadState.sales=true;
    updateAuthUI();
    $('statusBox').innerHTML=`<p class="ok">✓ 매출변환 기준정보 준비 완료: 거래처 ${cloud.customers.length.toLocaleString()}개 · 품목 ${cloud.items.length.toLocaleString()}개 · 수동매칭 ${cloud.aliases.size.toLocaleString()}개</p>`;
    const now=new Date();
    setFirebaseSyncStatus(`✓ 매출변환 준비 완료 ${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}:${String(now.getSeconds()).padStart(2,'0')} · 기타 이력은 별도로 불러오는 중`,'ok');

    // 변환 준비 완료 후, 독립적인 과거 자료를 병렬로 가져온다.
    // 하나의 과거 자료가 느리거나 실패해도 기준정보/매출변환 버튼을 다시 잠그지 않는다.
    const extraJobs=[
      (async()=>{await refreshJobCache();await migrateLocalJobsToFirebase();})(),
      loadCashCloseHistory(),
      loadMonthlySalesCompareHistory()
    ];
    Promise.allSettled(extraJobs).then(results=>{
      if(user?.uid!==activeUid)return;
      results.forEach((r,i)=>{if(r.status==='rejected')console.warn(['작업목록','현금마감','월매출비교'][i]+' 추가자료 불러오기 실패',r.reason)});
      const failed=results.filter(r=>r.status==='rejected').length;
      if(failed)setFirebaseSyncStatus(`✓ 매출변환 준비 완료 · 추가 자료 ${failed}종 불러오기 실패(해당 메뉴에서 다시 확인)`,'ok');
      else setFirebaseSyncStatus('✓ 매출변환 및 기타 이력 불러오기 완료','ok');
    });
    if(activeWorkTab!=='sales'){
      ensureWorkTabDataV453(activeWorkTab).catch(e=>console.warn('현재 탭 지연로딩 실패',e));
    }
    loadLatestDataSaveStatus().catch(e=>console.warn('수동저장 상태 불러오기 실패',e));
  }finally{
    clearTimeout(slowNotice);
  }
};


/* ===== v4.59 미수관리: 2026-10-19부터 단순 주간반영 규칙 ===== */
const AR_SIMPLE_RULE_START_V459='20261019';

function arUseSimpleRuleDateV459(runDate,mode='weekly'){
  return mode==='weekly' && String(runDate||'')>=AR_SIMPLE_RULE_START_V459;
}
function arIsSimpleRowV459(r){
  return !!(r?.simpleWeeklyV459 || (arState.weekMeta?.simpleWeeklyV459 && String(r?.weekKey||arState.activeWeek||'')===String(arState.weekMeta?.weekKey||arState.activeWeek||'')));
}
function arV459PaymentEvents(code,cutoff,through='99999999'){
  code=norm(code);
  return (arState.payments||[]).filter(x=>norm(x.code)===code&&x.date&&x.date>cutoff&&x.date<=through&&Number(x.amount||0)>0).map(x=>({date:x.date,key:String(x.key||''),amount:Math.max(0,Math.round(Number(x.amount||0)))})).sort((a,b)=>a.date.localeCompare(b.date)||a.key.localeCompare(b.key));
}
function arV459Intervals(){const xs=Array.isArray(arState.weekMeta?.salesApplyIntervals)?arState.weekMeta.salesApplyIntervals:[];return arMergeIntervals(xs.map(x=>({min:ymd(x.min),max:ymd(x.max)})).filter(x=>x.min&&x.max));}
function arV459DateInSalesIntervals(date){return arInIntervals(date,arV459Intervals())}
function arV459SalesEvents(r,through='99999999'){
  if(!arIsSimpleRowV459(r)||r.v459TrackingEligible!==true||!arHasScheduledPaymentDay(r.paymentDay))return [];
  const code=norm(r.code),cutoff=ymd(r.cutoff)||'00000000',out=[];
  for(const x of (arState.sales||[])){
    if(norm(x.code)!==code||!x.date||x.date<cutoff||x.date>through||!arV459DateInSalesIntervals(x.date))continue;
    const amount=Math.round(Number(x.amount||0));
    if(x.date===cutoff&&amount<=0)continue;
    if(x.date===cutoff&&amount>0)out.push({date:x.date,key:String(x.key||''),kind:'sale',amount});
    else if(x.date>cutoff&&amount!==0)out.push({date:x.date,key:String(x.key||''),kind:amount>0?'sale':'return',amount});
  }
  return out.sort((a,b)=>a.date.localeCompare(b.date)||a.key.localeCompare(b.key));
}
function arV459CalcRow(r,through='99999999'){
  const base=Math.round(Number(r.baseBalance||0)),payments=arV459PaymentEvents(r.code,r.cutoff,through),sales=arV459SalesEvents(r,through);
  const paid=payments.reduce((s,x)=>s+x.amount,0),addedSales=sales.filter(x=>x.kind==='sale').reduce((s,x)=>s+Math.max(0,x.amount),0),returned=sales.filter(x=>x.kind==='return').reduce((s,x)=>s+Math.abs(Math.min(0,x.amount)),0),salesNet=Math.round(addedSales-returned),current=Math.round(base+salesNet-paid);
  const daily=new Map();for(const x of sales){const v=x.kind==='return'?-Math.abs(x.amount):Math.max(0,x.amount);daily.set(x.date,(daily.get(x.date)||0)+v)}for(const x of payments)daily.set(x.date,(daily.get(x.date)||0)-x.amount);
  let running=base,completedDate='';for(const [date,delta] of [...daily.entries()].sort((a,b)=>a[0].localeCompare(b[0]))){running=Math.round(running+delta);if(running<=0&&!completedDate)completedDate=date;if(running>0)completedDate=''}if(current>0)completedDate='';
  return {base,paid,addedSales,returned,salesNet,current,completedDate,payments,sales};
}

const _arReconcileWeeklyBase459=arReconcileWeeklyBase;
arReconcileWeeklyBase=function(b,cutoff){const runDate=arState?.__v459RunDate||'';if(arUseSimpleRuleDateV459(runDate,'weekly')){const fileBalance=Math.round(Number(b?.balance||0));return {fileBalance,balance:fileBalance,adjustment:0,applied:false,start:cutoff||'',sales:0,paid:0,through:cutoff||'',sourceMode:'v459FileSnapshot'}}return _arReconcileWeeklyBase459(b,cutoff)};

const _arClassifyRow459=arClassifyRow;
arClassifyRow=function(b,runDate,cutoff,mode='weekly'){
  const simple=arUseSimpleRuleDateV459(runDate,mode);if(simple)arState.__v459RunDate=runDate;
  try{const r=_arClassifyRow459(b,runDate,cutoff,mode);if(simple){const mondayPaid=arV459PaymentEvents(b.code,cutoff,runDate).reduce((sum,x)=>sum+x.amount,0),startAfterPayment=Math.round(Number(b.balance||0)-mondayPaid);Object.assign(r,{simpleWeeklyV459:true,v459TrackingEligible:startAfterPayment>0,v459StartBalanceAfterMondayPayment:startAfterPayment,fileBaseBalance:Math.round(Number(b.balance||0)),historyBalanceAdjustment:0,historyBalanceAdjusted:false,historyBalanceStart:cutoff||'',historyPeriodSales:0,historyPeriodReceipts:0,baseBalance:Math.round(Number(b.balance||0))})}return r}finally{if(simple)arState.__v459RunDate=''}
};

const _saveArWeekBase459=saveArWeekBase;
saveArWeekBase=async function(runDate,cutoff,rows,periodText='',mode='weekly'){
  const simple=arUseSimpleRuleDateV459(runDate,mode);if(simple)for(const r of rows||[]){r.simpleWeeklyV459=true;if(typeof r.v459TrackingEligible!=='boolean')r.v459TrackingEligible=false}
  await _saveArWeekBase459(runDate,cutoff,rows,periodText,mode);
  if(simple&&user){const patch={simpleWeeklyV459:true,rulesVersion:'v4.61',rulesStartedAt:'2026-10-19',salesApplyIntervals:[],updatedAtMs:Date.now()};await arCol('arWeeks').doc(safeId(runDate)).set({...patch,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});arState.weekMeta={...(arState.weekMeta||{}),...patch};const idx=(arState.weeks||[]).findIndex(x=>String(x.weekKey||'')===String(runDate));if(idx>=0)arState.weeks[idx]={...arState.weeks[idx],...patch};refreshArWeekPayments();renderArAll()}
};

syncArHistoryFromSelected=async function(salesFiles,paymentFiles){
  if(!user)throw new Error('로그인이 필요합니다.');let changed=false,salesParsed=null,paymentParsed=null;
  if(salesFiles?.length){salesParsed=await parseArSalesFiles(salesFiles);arState.sales=arState.sales.filter(x=>!arInIntervals(x.date,salesParsed.intervals));const m=new Map(arState.sales.map(x=>[x.key,x]));for(const x of salesParsed.rows)m.set(x.key,x);arState.sales=[...m.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.key.localeCompare(b.key));changed=true}
  if(paymentFiles?.length){paymentParsed=await parseArPaymentFiles(paymentFiles);arState.payments=arState.payments.filter(x=>!arInIntervals(x.date,paymentParsed.intervals));const m=new Map(arState.payments.map(x=>[x.key,x]));for(const x of paymentParsed.rows)m.set(x.key,x);arState.payments=[...m.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.key.localeCompare(b.key));changed=true}
  if(!changed)throw new Error('동기화할 판매 또는 입금 파일을 선택해 주세요.');await saveArHistory();return {salesIntervals:salesParsed?.intervals||[],paymentIntervals:paymentParsed?.intervals||[],salesCount:salesParsed?.rows?.length||0,paymentCount:paymentParsed?.rows?.length||0};
};
async function arV459RegisterSalesIntervals(intervals){
  const meta=arState.weekMeta||{};if(!meta.simpleWeeklyV459||!arState.activeWeek)return {registered:[],historyOnly:intervals||[]};
  const cutoff=ymd(meta.cutoff)||'',registered=[],historyOnly=[];for(const x of intervals||[]){const min=ymd(x.min),max=ymd(x.max);if(!min||!max)continue;if(cutoff&&min<cutoff)historyOnly.push({min,max});else registered.push({min,max})}
  if(registered.length){const merged=arMergeIntervals([...(meta.salesApplyIntervals||[]),...registered]);arState.weekMeta={...meta,salesApplyIntervals:merged};await arCol('arWeeks').doc(safeId(arState.activeWeek)).set({salesApplyIntervals:merged,rulesVersion:'v4.61',updatedAtMs:Date.now(),updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});const idx=(arState.weeks||[]).findIndex(x=>String(x.weekKey||'')===String(arState.activeWeek));if(idx>=0)arState.weeks[idx]={...arState.weeks[idx],salesApplyIntervals:merged,rulesVersion:'v4.61'}}
  return {registered,historyOnly};
}

const _refreshArWeekPayments459=refreshArWeekPayments;
refreshArWeekPayments=function(){
  _refreshArWeekPayments459();const latest=arLatestHistoryDate()||'99999999';
  for(const r of arState.weekRows||[]){if(!arIsSimpleRowV459(r))continue;const calc=arV459CalcRow(r,latest);r.v459AddedSales=calc.addedSales;r.v459Returned=calc.returned;r.v459SalesNet=calc.salesNet;r.v459CurrentBalance=calc.current;r.runDatePaid=calc.paid;r.runDateReturned=calc.returned;r.runDateAddedSales=calc.addedSales;r.runDateRelief=Math.round(calc.paid+calc.returned);r.runDateResolved=r.v459TrackingEligible===true&&calc.current<=0;r.runDatePartial=r.v459TrackingEligible===true&&!r.runDateResolved&&calc.current>0&&(calc.paid>0||calc.returned>0);r.paymentCompletedDate=calc.completedDate||'';r.resolutionCompletedDate=calc.completedDate||'';r.resolutionCause=calc.paid>0&&calc.returned>0?'입금+반품':calc.paid>0?'입금':calc.returned>0?'반품':'';r.weekPaid=calc.paid;r.weekReturned=calc.returned;r.remaining=Math.max(0,calc.current);r.lastPayment=arLastPayment(r.code,latest)||r.lastPaymentAtCutoff||'';if(!r.lastPaymentAtCutoff)r.lastPaymentAtCutoff=arLastPayment(r.code,r.cutoff);if(calc.current>0&&r.v459TrackingEligible===true){
    // 잔액파일은 일요일 반품까지 반영, 일요일 양수 판매는 미반영.
    // 기존 미수에서 미결제분이 남아 있으면 그 날짜를 신규 일요일 매출보다 우선한다(FIFO).
    const base=Math.max(0,Math.round(Number(r.fileBaseBalance??r.baseBalance??0)));
    const relief=Math.max(0,Math.round(Number(calc.paid||0)+Number(calc.returned||0)));
    const oldRemaining=Math.max(0,Math.min(base,base-relief));
    let est;
    if(oldRemaining>0){
      est=arEstimateOutstandingStart(r.code,oldRemaining,r.cutoff,{excludeCutoffPositive:true});
      r.outstandingSourceV484='잔액파일 기존 미수';
    }else{
      // 기존 미수가 모두 해소된 경우에만 이후 반영된 신규 양수 판매의 시작일을 찾는다.
      est=arEstimateOutstandingStart(r.code,calc.current,latest,{minDate:r.cutoff});
      r.outstandingSourceV484='잔액파일 이후 신규 매출';
    }
    r.outstandingLabel=est.label;r.outstandingExact=est.exact;r.outstandingDate=est.date;r.outstandingDiff=est.diff;
  }else if(calc.current>0){
    const remain=Math.max(0,Math.round(Number(r.baseBalance||0)-Number(calc.paid||0)-Number(calc.returned||0)));
    const est=arEstimateOutstandingStart(r.code,remain||calc.current,r.cutoff,{excludeCutoffPositive:true});
    r.outstandingLabel=est.label;r.outstandingExact=est.exact;r.outstandingDate=est.date;r.outstandingDiff=est.diff;r.outstandingSourceV484='잔액파일 기존 미수';
  }else{r.outstandingLabel='';r.outstandingExact=true;r.outstandingDate='';r.outstandingDiff=0;r.outstandingSourceV484=''}r.paidCandidate=arIsResolved(r)}
};

const _arDisplayCurrentBalance459=arDisplayCurrentBalance;
arDisplayCurrentBalance=function(r){if(arIsSimpleRowV459(r)&&Number.isFinite(Number(r?.v459CurrentBalance)))return Math.round(Number(r.v459CurrentBalance));return _arDisplayCurrentBalance459(r)};
const _arBalanceBeforeOffset459=arBalanceBeforeOffset;
arBalanceBeforeOffset=function(r){if(arIsSimpleRowV459(r))return Math.round(Number(arDisplayCurrentBalance(r)||0));return _arBalanceBeforeOffset459(r)};
function arDisplaySalesV459(r){if(!arIsSimpleRowV459(r))return r?.periodSales;const base=r?.periodSales==null?0:Number(r.periodSales||0);return Math.round(base+Number(r.v459SalesNet||0))}

const _arPlainValue459=arPlainValue;
arPlainValue=function(r,key){if(arIsSimpleRowV459(r)&&key==='periodSales')return String(arDisplaySalesV459(r)??'');if(arIsSimpleRowV459(r)&&key==='baseBalance')return String(arDisplayCurrentBalance(r));return _arPlainValue459(r,key)};
const _arCellHtml459=arCellHtml;
arCellHtml=function(r,key,boxKey){
  if(!arIsSimpleRowV459(r))return _arCellHtml459(r,key,boxKey);
  if(key==='periodSales'){const total=arDisplaySalesV459(r),base=r.periodSales==null?0:Number(r.periodSales||0),add=Number(r.v459AddedSales||0),ret=Number(r.v459Returned||0),bits=[];if(add)bits.push(`추가판매 +${arMoney(add)}`);if(ret)bits.push(`반품 -${arMoney(ret)}`);return `<span class="arInlineCell" title="${escAttr(`잔액파일 매출 ${arMoney(base)}${bits.length?' · '+bits.join(' · '):''}`)}"><b>${esc(arMoney(total))}</b>${bits.length?`<span class="small">· ${esc(bits.join(' · '))}</span>`:''}</span>`}
  if(key==='baseBalance'){if(r.carriedOnly)return _arCellHtml459(r,key,boxKey);const cur=arDisplayCurrentBalance(r),base=Math.round(Number(r.baseBalance||0)),sale=Math.round(Number(r.v459AddedSales||0)),ret=Math.round(Number(r.v459Returned||0)),paid=Math.round(Number(r.runDatePaid||0)),formula=[`월요일 기준잔액 ${arMoney(base)}`],meta=[];if(sale){formula.push(`판매 +${arMoney(sale)}`);meta.push(`판매 +${arMoney(sale)}`)}if(ret){formula.push(`반품 -${arMoney(ret)}`);meta.push(`반품 -${arMoney(ret)}`)}if(paid){formula.push(`입금 -${arMoney(paid)}`);meta.push(`입금 -${arMoney(paid)}`)}return `<span class="arInlineCell" title="${escAttr(formula.join(' · '))}"><b>${esc(arMoney(cur))}</b>${meta.length?`<span class="small">· ${esc(meta.join(' · '))}</span>`:''}</span>`}
  return _arCellHtml459(r,key,boxKey);
};
const _arExportRowObject459=arExportRowObject;
arExportRowObject=function(r){const o=_arExportRowObject459(r);if(arIsSimpleRowV459(r)){o.periodSales=arDisplaySalesV459(r);o.periodReceipts=arDisplayReceipts(r);o.baseBalance=arDisplayCurrentBalance(r);o.adjustedBalance=arEffectiveBalance(r)}return o};

const _runArMonday459=runArMonday;
runArMonday=async function(){const runDate=arIsoToYmd($('arRunDate')?.value||'');await _runArMonday459();const d=arDateObj(runDate);if(runDate>=AR_SIMPLE_RULE_START_V459&&d&&d.getDay()===1&&$('arRunStatus')){const eligible=(arState.weekRows||[]).filter(r=>arIsSimpleRowV459(r)&&r.v459TrackingEligible===true).length;$('arRunStatus').innerHTML=`✓ ${arYmdToIso(runDate)} v4.60 주간정리 완료 · 잔액파일을 기준잔액으로 고정 · 당일 입금 반영 후 관리대상 ${eligible.toLocaleString()}곳 · 이후 판매는 입금요일 지정 거래처만, 반품·입금은 전체 관리대상에 반영합니다.`}};


// 입금요일을 새로 지정/해제하면 v4.59 판매반영 대상 여부도 즉시 다시 계산한다.
const _arEditPaymentDay459=window.arEditPaymentDay;
window.arEditPaymentDay=async function(code,value){
  await _arEditPaymentDay459(code,value);
  if(arState.weekMeta?.simpleWeeklyV459){
    const view=arCaptureViewPosition();
    refreshArWeekPayments();
    renderArAll();
    arRestoreViewPosition(view);
  }
};

const _setupArUI459=setupArUI;
setupArUI=function(){
  _setupArUI459();const btn=$('arSyncHistoryBtn');if(btn)btn.onclick=async()=>{try{arSetLoading(true,'판매·입금 자료 동기화 중…');const result=await syncArHistoryFromSelected(arSelectedFiles.sales,arSelectedFiles.payments),reg=await arV459RegisterSalesIntervals(result.salesIntervals||[]);refreshArWeekPayments();renderArAll();if(arState.weekMeta?.simpleWeeklyV459){const bits=[];if(result.paymentCount)bits.push(`입금 ${Number(result.paymentCount).toLocaleString()}건 · 전체 관리대상 반영`);if(reg.registered.length)bits.push(`판매자료 ${reg.registered.map(x=>`${arShortDate(x.min)}${x.max!==x.min?'~'+arShortDate(x.max):''}`).join(', ')} · 판매는 입금요일 지정 · 반품은 전체 관리대상 반영`);if(reg.historyOnly.length)bits.push(`과거/전체 판매범위 ${reg.historyOnly.map(x=>`${arShortDate(x.min)}~${arShortDate(x.max)}`).join(', ')} · 미수시작일 참조용만 갱신`);$('arRunStatus').textContent='✓ 자료 동기화 완료'+(bits.length?' · '+bits.join(' · '):'')}else $('arRunStatus').textContent='✓ 판매·입금 거래이력 동기화 완료 · 아직 v4.60 주간정리 전이므로 판매자료는 참조이력으로 저장했습니다.'}catch(e){alert(e.message||e)}finally{arSetLoading(false)}};
};


/* ===== v4.60 미수관리: 해소행 유지 + 오늘 동기화 표시 =====
   - v4.59 계산규칙은 그대로 유지한다.
   - 기준일 이후 입금/반품으로 0원 또는 마이너스가 된 거래처를 소액박스로 보내지 않고
     원래 자동정리 박스에 남긴 뒤 기존 '해소행 맨 아래' 정렬을 그대로 적용한다.
   - 자료 동기화 직전에는 미해소였고 동기화 직후 자동해소된 거래처 코드를 주차 메타에 저장한다.
   - 같은 날에는 해당 행을 파란 글씨로 표시하며, 다음 날짜에는 파란 표시는 자동 해제된다.
*/
function arV460LocalToday(){
  const d=new Date();
  return `${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}`;
}
function arV460SyncResolvedCodes(){
  const m=arState.weekMeta||{};
  if(String(m.syncResolvedDateV460||'')!==arV460LocalToday())return new Set();
  return new Set((Array.isArray(m.syncResolvedCodesV460)?m.syncResolvedCodesV460:[]).map(norm).filter(Boolean));
}
function arV460ResolvedToday(r){
  return !!(r&&arIsSimpleRowV459(r)&&r.runDateResolved===true&&arV460SyncResolvedCodes().has(norm(r.code)));
}
function arV460OriginBalance(r){
  const n=Number(r?.v459StartBalanceAfterMondayPayment);
  if(Number.isFinite(n))return Math.round(n);
  return Math.round(Number(r?.baseBalance||0));
}
function arV460BaseSampleOnly(r){
  if(typeof arManualSampleOnly==='function'&&arManualSampleOnly(r))return true;
  const base=Math.max(0,arV460OriginBalance(r)),m=r?.sampleMatch;
  return !!(m&&Number(m.generalAmount||0)<=0&&Number(m.amount||0)>=Math.max(0,base-1));
}
function arV460OriginBox(r){
  const base=arV460OriginBalance(r);
  if(base>0&&base<600)return 'low';
  if(arHasScheduledPaymentDay(r.paymentDay))return 'scheduled';
  if(arIsShinsangRow(r))return 'shinsang';
  const sampleOnly=arV460BaseSampleOnly(r);
  if(r.location==='nampyeonghwa')return sampleOnly?'nampyeonghwaSample':'nampyeonghwa';
  return sampleOnly?'warehouseSample':'warehouse';
}

const _arGroupRows460=arGroupRows;
arGroupRows=function(){
  const groups=_arGroupRows460();
  if(!arState.weekMeta?.simpleWeeklyV459)return groups;
  const managedKeys=['warehouse','warehouseSample','scheduled','nampyeonghwa','nampyeonghwaSample','shinsang','low'];
  const resolved=(arState.weekRows||[]).filter(r=>{
    if(!arIsSimpleRowV459(r)||r.v459TrackingEligible!==true||r.runDateResolved!==true)return false;
    r.action=arState.actions.get(norm(r.code))||r.action||{};
    if(arUncollectibleMatches(r))return false;
    if(arReviewRouteToBox(r))return false;
    return arV460OriginBalance(r)>0;
  });
  if(!resolved.length)return groups;
  const codes=new Set(resolved.map(r=>norm(r.code)));
  for(const key of managedKeys){
    if(Array.isArray(groups[key]))groups[key]=groups[key].filter(r=>!codes.has(norm(r.code)));
  }
  for(const r of resolved){
    const dest=arV460OriginBox(r);
    if(!Array.isArray(groups[dest]))groups[dest]=[];
    groups[dest].push(r);
  }
  for(const key of managedKeys){
    if(Array.isArray(groups[key]))groups[key].sort((a,b)=>Math.abs(Number(arEffectiveBalance(b)))-Math.abs(Number(arEffectiveBalance(a)))||String(a.name||'').localeCompare(String(b.name||''),'ko'));
  }
  return groups;
};

const _arResolutionPlain460=arResolutionPlain;
arResolutionPlain=function(r){
  if(arIsSimpleRowV459(r)&&!arHasManualResolution(r)&&r?.runDateResolved){
    const cause=arResolutionCause(r);
    if(cause==='입금')return '입금해소';
    if(cause==='반품')return '반품해소';
    if(cause==='입금+반품')return '입금+반품해소';
  }
  return _arResolutionPlain460(r);
};
const _arResolutionCell460=arResolutionCell;
arResolutionCell=function(r){
  let html=_arResolutionCell460(r);
  if(arIsSimpleRowV459(r)&&!arHasManualResolution(r)&&r?.runDateResolved){
    const cause=arResolutionCause(r),label=cause==='입금'?'입금해소':cause==='반품'?'반품해소':cause==='입금+반품'?'입금+반품해소':'해소';
    html=html.replace('>해소</label>',`>${label}</label>`);
  }
  return html;
};

// 최종 표 렌더링에 '오늘 동기화로 새로 해소' 행 클래스 추가
arRowsTable=function(rows,boxKey){
  const filtered=arRowsForBox(boxKey);if(!filtered.length)return '<div class="jobEmpty">현재 필터/검색에 해당하는 거래처가 없습니다.</div>';const order=arVisibleColumnOrder(),tw=arTableWidth(),cols=order.map(key=>`<col data-ar-col="${escAttr(key)}" style="width:${arColumnWidth(key)}px">`).join('');
  const head=`<table class="arDataTable" style="width:${tw}px;min-width:${tw}px"><colgroup>${cols}</colgroup><thead><tr>${arHeaderHtml(boxKey)}</tr></thead><tbody>`;
  const body=filtered.map(r=>{const blocked=r.action?.shipStatus==='X',resolved=arIsResolved(r),syncToday=arV460ResolvedToday(r),rowCls=[blocked?'arShipBlocked':'',resolved?'arPaymentResolved':'',syncToday&&!blocked?'arSyncResolvedTodayV460':''].filter(Boolean).join(' ');return `<tr data-ar-code="${escAttr(r.code)}" class="${rowCls}">${order.map(key=>`<td data-ar-col="${escAttr(key)}">${arCellHtml(r,key,boxKey)}</td>`).join('')}</tr>`}).join('');return head+body+'</tbody></table>';
};

async function arV460SaveSyncResolvedCodes(codes){
  if(!user||!arState.activeWeek||!arState.weekMeta?.simpleWeeklyV459)return;
  const today=arV460LocalToday(),meta=arState.weekMeta||{},prev=String(meta.syncResolvedDateV460||'')===today&&Array.isArray(meta.syncResolvedCodesV460)?meta.syncResolvedCodesV460:[];
  const merged=[...new Set([...prev,...(codes||[])].map(norm).filter(Boolean))];
  const patch={syncResolvedDateV460:today,syncResolvedCodesV460:merged,rulesVersion:'v4.61',updatedAtMs:Date.now()};
  await arCol('arWeeks').doc(safeId(arState.activeWeek)).set({...patch,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
  arState.weekMeta={...meta,...patch};
  const idx=(arState.weeks||[]).findIndex(x=>String(x.weekKey||'')===String(arState.activeWeek));
  if(idx>=0)arState.weeks[idx]={...arState.weeks[idx],...patch};
}

// v4.59 동기화 규칙은 유지하고, 동기화 전/후 상태를 비교해 '오늘 새로 해소'만 기록한다.
const _setupArUI460=setupArUI;
setupArUI=function(){
  _setupArUI460();
  const btn=$('arSyncHistoryBtn');
  if(btn)btn.onclick=async()=>{
    try{
      arSetLoading(true,'판매·입금 자료 동기화 중…');
      refreshArWeekPayments();
      const before=new Map((arState.weekRows||[]).filter(r=>arIsSimpleRowV459(r)).map(r=>[norm(r.code),{resolved:!!r.runDateResolved,balance:Number(arDisplayCurrentBalance(r)||0)}]));
      const result=await syncArHistoryFromSelected(arSelectedFiles.sales,arSelectedFiles.payments),reg=await arV459RegisterSalesIntervals(result.salesIntervals||[]);
      refreshArWeekPayments();
      const newlyResolved=[];
      for(const r of arState.weekRows||[]){
        if(!arIsSimpleRowV459(r))continue;
        const b=before.get(norm(r.code));if(!b)continue;
        const nowBalance=Number(arDisplayCurrentBalance(r)||0);
        if(!b.resolved&&r.runDateResolved===true&&nowBalance<=0)newlyResolved.push(norm(r.code));
      }
      await arV460SaveSyncResolvedCodes(newlyResolved);
      renderArAll();
      if(arState.weekMeta?.simpleWeeklyV459){
        const bits=[];
        if(result.paymentCount)bits.push(`입금 ${Number(result.paymentCount).toLocaleString()}건 · 전체 관리대상 반영`);
        if(reg.registered.length)bits.push(`판매자료 ${reg.registered.map(x=>`${arShortDate(x.min)}${x.max!==x.min?'~'+arShortDate(x.max):''}`).join(', ')} · 판매는 입금요일 지정 · 반품은 전체 관리대상 반영`);
        if(reg.historyOnly.length)bits.push(`과거/전체 판매범위 ${reg.historyOnly.map(x=>`${arShortDate(x.min)}~${arShortDate(x.max)}`).join(', ')} · 미수시작일 참조용만 갱신`);
        if(newlyResolved.length)bits.push(`오늘 새로 해소 ${newlyResolved.length.toLocaleString()}곳 · 원래 목록 하단 유지/파란표시`);
        $('arRunStatus').textContent='✓ 자료 동기화 완료'+(bits.length?' · '+bits.join(' · '):'');
      }else $('arRunStatus').textContent='✓ 판매·입금 거래이력 동기화 완료 · 아직 v4.60 주간정리 전이므로 판매자료는 참조이력으로 저장했습니다.';
    }catch(e){alert(e.message||e)}finally{arSetLoading(false)}
  };
};


/* ===== v4.66 세금계산서 통합관리 전용 엑셀 ===== */

/* ===== v4.65 미수관리 안정화 =====
   1) 마지막입금일은 거래처코드를 정규화해서 최신 양수 입금일을 다시 계산한다.
   2) 월요일 '미수 자동정리'에서 먼저 동기화한 판매파일의 적용구간이 주간기준 저장 과정에서 초기화되던 문제를 보정한다.
      자동정리 완료 직후 방금 동기화한 판매구간을 현재 주차에 다시 등록하고 즉시 재계산한다.
   3) 단순 주간규칙: 입금요일 지정 거래처는 판매+반품 반영, 미지정 거래처는 양수 판매는 제외하되 cutoff 이후 반품은 반영한다.
*/
const _arLastPayment465=arLastPayment;
arLastPayment=function(code,through='99999999'){
  const c=norm(code),limit=ymd(through)||'99999999';
  let best='';
  for(const x of (arState.payments||[])){
    const d=ymd(x.date);
    if(!d||d>limit||norm(x.code)!==c||Number(x.amount||0)<=0)continue;
    if(!best||d>best)best=d;
  }
  return best||_arLastPayment465(code,through)||'';
};

arV459SalesEvents=function(r,through='99999999'){
  if(!arIsSimpleRowV459(r)||r.v459TrackingEligible!==true)return [];
  const code=norm(r.code),cutoff=ymd(r.cutoff)||'00000000',scheduled=arHasScheduledPaymentDay(r.paymentDay),out=[];
  for(const x of (arState.sales||[])){
    if(norm(x.code)!==code||!x.date||x.date<cutoff||x.date>through||!arV459DateInSalesIntervals(x.date))continue;
    const amount=Math.round(Number(x.amount||0));
    if(!amount)continue;
    // cutoff일 반품은 잔액파일에 이미 들어간 것으로 보고 중복 반영하지 않는다.
    if(x.date===cutoff){
      if(amount>0&&scheduled)out.push({date:x.date,key:String(x.key||''),kind:'sale',amount});
      continue;
    }
    // cutoff 다음날부터는 양수 판매는 입금요일 지정 거래처만, 반품은 전체 관리대상에 반영.
    if(amount>0){if(scheduled)out.push({date:x.date,key:String(x.key||''),kind:'sale',amount});}
    else out.push({date:x.date,key:String(x.key||''),kind:'return',amount});
  }
  return out.sort((a,b)=>a.date.localeCompare(b.date)||a.key.localeCompare(b.key));
};

const _syncArHistoryFromSelected465=syncArHistoryFromSelected;
syncArHistoryFromSelected=async function(salesFiles,paymentFiles){
  const result=await _syncArHistoryFromSelected465(salesFiles,paymentFiles);
  arState.__lastSyncResultV465=result||null;
  return result;
};

const _runArMonday465=runArMonday;
runArMonday=async function(){
  arState.__lastSyncResultV465=null;
  await _runArMonday465();
  const runDate=arIsoToYmd($('arRunDate')?.value||''),d=arDateObj(runDate),result=arState.__lastSyncResultV465;
  if(runDate>=AR_SIMPLE_RULE_START_V459&&d&&d.getDay()===1&&arState.weekMeta?.simpleWeeklyV459){
    let reg={registered:[],historyOnly:[]};
    if(result?.salesIntervals?.length)reg=await arV459RegisterSalesIntervals(result.salesIntervals);
    refreshArWeekPayments();
    renderArAll();
    const latestPayment=(arState.payments||[]).map(x=>ymd(x.date)).filter(Boolean).sort().pop()||'';
    const bits=[];
    if(result?.paymentCount)bits.push(`입금 ${Number(result.paymentCount).toLocaleString()}건 반영${latestPayment?` · 최신 ${arShortDateWeekday(latestPayment)}`:''}`);
    if(reg.registered.length)bits.push(`판매자료 ${reg.registered.map(x=>`${arShortDate(x.min)}${x.max!==x.min?'~'+arShortDate(x.max):''}`).join(', ')} 적용`);
    bits.push('마지막입금일 최신 이력 재계산');
    if($('arRunStatus'))$('arRunStatus').textContent=`✓ ${arYmdToIso(runDate)} 주간 미수정리 완료 · ${bits.join(' · ')}`;
  }
};


/* ===== v4.86 미수관리: 이전 정리기록 날짜 검증·표시 개선 =====
  1) v4.85는 저장 주차의 자동 계산을 재실행하지만 수기 우선 표시로 겉보기엔 수정이 없는 것처럼 보였음.
  2) v3.93 이전 수기 선택용 arCellHtml이 v3.91 자동/수기 불일치 배지를 덮어썼던 문제를 해결.
  3) 자동계산 날짜를 기본 표시하되 기존 수기 날짜를 옆에 비교 표시. 토글로 수기 우선 보기도 가능.
  4) Firebase 저장 없이 화면상 재계산만 수행. 원본 엑셀은 앱에 따로 동기화된 경우에만 분석에 사용됨.
*/
let arAutoFirstDatesV486=true;
/* v4.87: `12/28`(하루)과 `12/28~`(계속)은 서로 다른 값이다.
   비교할 때 ~를 지우지 않고, 공백과 전각 물결표(～ → ~)만 맞춰서 비교한다. */
function arDateCompareKeyV487(v){
  return String(v||'').trim().replace(/～/g,'~').replace(/\s+/g,'');
}
function arDatePairV486(r,field){
  const isOutstanding=field==='outstanding';
  const manual=isOutstanding?String(r?.action?.manualOutstanding??'').trim():ymd(r?.action?.manualLastPayment||'');
  const automatic=isOutstanding?String(r?.outstandingLabel||'').trim():ymd(r?.lastPayment||'');
  const autoUsable=!!automatic && !(isOutstanding && /^거래이력 부족/.test(automatic));
  const preferred=arAutoFirstDatesV486 ? (autoUsable?automatic:manual) : (manual||automatic);
  const source=arAutoFirstDatesV486&&autoUsable?'자동':manual?'수기':'자동';
  const different=!!(manual&&automatic&&arDateCompareKeyV487(manual)!==arDateCompareKeyV487(automatic));
  return {manual,automatic,preferred:preferred||'',source,different,autoUsable};
}
const _arCellHtmlV486=arCellHtml;
arCellHtml=function(r,key,boxKey){
  if(key!=='lastPayment'&&key!=='outstanding')return _arCellHtmlV486(r,key,boxKey);
  const isOutstanding=key==='outstanding',p=arDatePairV486(r,key),value=p.preferred||'-';
  const formatted=isOutstanding?value:(ymd(value)?arShortDateWeekday(ymd(value)):value);
  const manualPrintable=isOutstanding?p.manual:(p.manual?arShortDate(p.manual):'');
  const autoPrintable=isOutstanding?p.automatic:(p.automatic?arShortDate(p.automatic):'');
  const altType=p.source==='자동'?'수기':'자동';
  const altValue=p.source==='자동'?manualPrintable:autoPrintable;
  const hint=`${isOutstanding?'미수시작일':'마지막입금일'} · 자동계산 ${autoPrintable||'없음'} · 수기수정 ${manualPrintable||'없음'} · 화면 ${p.source} 우선 · 더블클릭해 수정`;
  const sub=(p.different&&altValue)?`<span class="arDateCompareV486" title="${escAttr(hint)}">· ${esc(altType)} ${esc(altValue)}</span>`:'';
  const fallback=(isOutstanding&&!p.autoUsable&&p.manual)?'<span class="arDateCompareV486">· 자동 이력확인</span>':'';
  const arrow=isOutstanding?(typeof arOutstandingHistoryOptions==='function'?arOutstandingHistoryOptions(r.code):[]):[];
  const histBtn=isOutstanding&&arrow.length?`<button type="button" class="arOutstandingHistoryBtn" title="이전 수기입력 ${arrow.length}개" onclick="arOpenOutstandingHistory(event,'${escAttr(r.code)}')">▼</button>`:'';
  return `<span class="arOutstandingWrap"><span class="arEditableValue${p.source==='수기'?' manual':''} arDateMainV486" title="${escAttr(hint)}" ondblclick="arBeginFieldEdit(event,'${escAttr(r.code)}','${key}')">${esc(formatted)}</span>${sub}${fallback}${histBtn}</span>`;
};
const _arPlainValueV486=arPlainValue;
arPlainValue=function(r,key){
  if(key==='outstanding')return arDatePairV486(r,key).preferred;
  if(key==='lastPayment')return arDatePairV486(r,key).preferred;
  return _arPlainValueV486(r,key);
};
/* v4.87: 엑셀 내보내기도 화면과 같은 기준으로 수기입력값을 함께 적는다.
     자동 우선 → 12/24(목) · 수기 12/18  /  12/28 · 수기 12/28~
     수기 우선 → 12/18(금) · 자동 12/24  /  12/28~ · 자동 12/28
   이렇게 해야 수기입력한 마지막입금일과 미수시작일(~ 포함)이 엑셀에서 빠지지 않는다. */
function arDateExportTextV487(p,isOutstanding){
  if(!p)return '';
  const mainRaw=String(p.preferred||'');
  if(!mainRaw)return '';
  const mainTxt=isOutstanding?mainRaw:(ymd(mainRaw)?arShortDateWeekday(ymd(mainRaw)):mainRaw);
  if(!p.different)return mainTxt;
  if(p.source==='자동'){
    const manualRaw=String(p.manual||'');if(!manualRaw)return mainTxt;
    const manualTxt=isOutstanding?manualRaw:arShortDate(manualRaw);
    return manualTxt?`${mainTxt} · 수기 ${manualTxt}`:mainTxt;
  }
  if(!p.autoUsable)return mainTxt;
  const autoRaw=String(p.automatic||'');if(!autoRaw)return mainTxt;
  const autoTxt=isOutstanding?autoRaw:arShortDate(autoRaw);
  return autoTxt?`${mainTxt} · 자동 ${autoTxt}`:mainTxt;
}
const _arExportRowObjectV486=arExportRowObject;
arExportRowObject=function(r){
  const o=_arExportRowObjectV486(r);
  o.lastPayment=arDateExportTextV487(arDatePairV486(r,'lastPayment'),false);
  o.outstanding=arDateExportTextV487(arDatePairV486(r,'outstanding'),true);
  return o;
};
window.arRecalcSavedDatesV486=async function(){
  const status=$('arDateStatusV486'),btn=$('arRecalcDatesV486');
  if(!arState.activeWeek||!(arState.weekRows||[]).length){if(status)status.textContent='먼저 저장된 정리기록을 선택해 주세요.';return}
  if(btn)btn.disabled=true;
  if(status)status.textContent='저장된 거래이력으로 날짜 재계산 중…';
  try{
    await new Promise(resolve=>setTimeout(resolve,0));
    refreshArWeekPayments();
    const rows=arState.weekRows||[];
    let manualOutstanding=0,manualLast=0,unmatched=0,disagree=0;
    for(const r of rows){
      const a=arDatePairV486(r,'outstanding'),b=arDatePairV486(r,'lastPayment');
      if(a.manual)manualOutstanding++;
      if(b.manual)manualLast++;
      if(!a.autoUsable&&Math.round(Number(r.baseBalance||0))>0)unmatched++;
      if(a.different||b.different)disagree++;
    }
    renderArAll();
    const scope=arState.historyMeta;
    const coverage=scope?` · 저장 거래이력 ${arShortDate(scope.minDate)}~${arShortDate(scope.maxDate)}`:' · 저장된 거래이력 정보 없음';
    if(status)status.textContent=`✓ ${arShortDate(arState.activeWeek)} ${rows.length.toLocaleString()}곳 재계산 · 수기입금 ${manualLast}곳 · 수기미수 ${manualOutstanding}곳 · 자동/수기 불일치 ${disagree}곳${unmatched?` · 판매이력 부족 ${unmatched}곳`:''}${coverage} · 서버 기록 변경 없음`;
  }catch(err){if(status)status.textContent='날짜 재계산 오류: '+(err?.message||err);console.error('v4.86 날짜 재계산',err)}
  finally{if(btn)btn.disabled=false}
};

