/* js/28-ar-render.js — 미수관리 화면(요약/박스 표 · 필터·정렬)
   구 index.html 인라인 스크립트 L12331~L12760 (실행 순서 유지용 파일) */
function showError(e){console.error(e); $('statusBox').innerHTML='<p class="bad"><b>오류:</b> '+esc(e.message||e)+'</p>'}


$('noticeBtn')?.addEventListener('click',e=>{
  e.stopPropagation();
  $('noticePop')?.classList.toggle('hidden');
});
document.addEventListener('click',e=>{
  const pop=$('noticePop'),btn=$('noticeBtn');
  if(pop&&!pop.classList.contains('hidden')&&!pop.contains(e.target)&&e.target!==btn)pop.classList.add('hidden');
});

$('loginBtn').onclick=async()=>{try{if(!auth)throw new Error('Firebase 연결이 초기화되지 않았습니다. 페이지를 새로고침해 주세요.');await auth.signInWithEmailAndPassword(norm($('email').value),$('password').value)}catch(e){showError(e)}};
$('signupBtn').onclick=async()=>{try{if(!auth)throw new Error('Firebase 연결이 초기화되지 않았습니다. 페이지를 새로고침해 주세요.');const email=norm($('email').value),pw=$('password').value;if(!email||pw.length<6)throw new Error('이메일과 6자리 이상의 비밀번호를 입력해 주세요.');await auth.createUserWithEmailAndPassword(email,pw)}catch(e){showError(e)}};
$('logoutBtn').onclick=()=>auth.signOut(); $('importCustomerBtn').onclick=importCustomers; $('importItemBtn').onclick=importItems; $('processBtn').onclick=()=>processAll({}); $('salesBtn').onclick=downloadSales; $('cashBtn').onclick=downloadCash; $('receiptBtn').onclick=downloadCashReceipt; $('reviewBtn').onclick=downloadReview;
if($('vatRuleLookupBtn')){$('vatRuleLookupBtn').onclick=lookupVatRuleManager;$('vatRuleSaveBtn').onclick=saveVatRuleManager;$('vatRuleDeleteBtn').onclick=deleteVatRuleManager;$('vatRuleCustomerInput').addEventListener('change',lookupVatRuleManager)}
if($('itemRuleRefreshBtn')){$('itemRuleRefreshBtn').onclick=renderItemRuleManager;$('itemRuleSearchInput').addEventListener('input',renderItemRuleManager);$('itemRuleManagerBox').addEventListener('toggle',()=>{if($('itemRuleManagerBox').open)renderItemRuleManager()})}
$('clearDraftBtn').onclick=async()=>{if(!confirm('현재 선택된 로컬 원본파일만 비울까요? Firebase 작업목록과 저장된 작업 원본은 유지됩니다.'))return; activeJobId=null; await clearDraftFiles(); selectedFiles.jangki=[]; selectedFiles.customer=[]; selectedFiles.item=[]; ['jangki','customer','item'].forEach(renderSelectedFiles); state={salesRows:[],baseSalesRows:[],salesRowMeta:[],cashRows:[],cashReceiptRows:[],receiptValidation:null,settlementSummaries:[],generalCustomerRows:[],issues:[],vatPending:[],autoVatApplied:[],meta:{},parsed:null}; currentReceiptConfirmations={}; currentReceiptDraftDates={}; currentReceiptDraftApprovals={}; currentReceiptBulkDate=''; currentSampleConfirmations={}; currentItemOneTimeAliases={}; currentItemOneTimeExclusions={}; $('stats').classList.add('hidden'); $('dailySalesTopSection').classList.add('hidden'); $('settlementSummarySection').classList.add('hidden'); $('receiptSection').classList.add('hidden'); $('vatSection').classList.add('hidden'); $('vatAutoSection').classList.add('hidden'); $('issueSection').classList.add('hidden'); $('salesBtn').disabled=true; $('cashBtn').disabled=true; $('receiptBtn').disabled=true; $('reviewBtn').disabled=true; $('statusBox').innerHTML='<p>검수 중 파일을 모두 비웠습니다.</p>';};

// 신규 월마감/원장 기능 이벤트
$('saveGeneralStartBtn').onclick=()=>saveGeneralStartDate().catch(e=>alert(e.message||e));
$('rebuildGeneralLedgerBtn').onclick=()=>rebuildGeneralTransactionsFromJobHistory(true).catch(e=>alert(e.message||e));
if($('saveOpeningBtn'))$('saveOpeningBtn').onclick=()=>saveGeneralOpening().catch(e=>alert(e.message||e));
if($('openingBalanceFile'))$('openingBalanceFile').addEventListener('change',()=>{const f=$('openingBalanceFile').files[0];if(f)importOpeningBalances(f).catch(e=>alert(e.message||e))});
if($('saveReceiptProfileBtn'))$('saveReceiptProfileBtn').onclick=()=>saveReceiptProfile().catch(e=>alert(e.message||e));
if($('saveManualGeneralSaleBtn'))$('saveManualGeneralSaleBtn').onclick=()=>saveManualGeneralSale().catch(e=>alert(e.message||e));
if($('receiptProfileMethod'))$('receiptProfileMethod').addEventListener('change',()=>{if($('receiptProfilePhone'))$('receiptProfilePhone').disabled=$('receiptProfileMethod').value!=='mobile'});
$('saveLegacyApprovalBtn').onclick=()=>saveLegacyApproval().catch(e=>alert(e.message||e));
$('createGeneralSettlementBtn').onclick=()=>createGeneralSettlements().catch(e=>alert(e.message||e));
$('downloadGeneralReceiptBtn').onclick=downloadGeneralReceiptBatch;
$('downloadGeneralMemoBtn').onclick=downloadGeneralMemoChecklist;
$('hometaxResultFile').addEventListener('change',()=>{const f=$('hometaxResultFile').files[0];if(f)importHometaxResult(f)});
$('purchaseExpenseFile').addEventListener('change',()=>{const f=$('purchaseExpenseFile').files[0];if(f)loadPurchaseExpense(f)});
$('cashCollectionFile').addEventListener('change',()=>{const f=$('cashCollectionFile').files[0];if(f)loadCashCollection(f)});
$('bankDepositTotal').addEventListener('input',recalcCashClose);if($('cashFloatDelta'))$('cashFloatDelta').addEventListener('input',recalcCashClose);$('recalcCashCloseBtn').onclick=()=>{recalcCashClose();saveCashCloseMonth({bankDepositTotal:num($('bankDepositTotal')?.value),cashFloatDelta:num($('cashFloatDelta')?.value),bankAdjustments:cashCloseState.bankAdjustments}).catch(e=>alert(e.message||e))};if($('downloadCashCloseFinalBtn'))$('downloadCashCloseFinalBtn').onclick=downloadCashCloseFinalExcel;if($('addCashAdjustBtn'))$('addCashAdjustBtn').onclick=()=>addCashAdjustment().catch(e=>alert(e.message||e));if($('cashCloseMonth'))$('cashCloseMonth').addEventListener('change',()=>{const m=$('cashCloseMonth').value;loadCashCloseMonthState(m,{restoreRows:true}).catch(e=>console.warn(e));if($('cashAdjustDate'))$('cashAdjustDate').value=m?m+'-01':''});
$('usePurchaseTotalBtn').onclick=()=>{$('comboTarget').value=Math.round(cashCloseState.purchaseTotal||0);renderCombo()};
$('addComboUnitBtn').onclick=()=>{cashCloseState.comboUnits.push({label:'단위 '+String.fromCharCode(65+cashCloseState.comboUnits.length),amount:0,qty:0});renderCombo()};
$('autoComboBtn').onclick=autoCombo;$('comboTarget').addEventListener('input',renderCombo);
$('runBalanceCompareBtn').onclick=()=>runCompare('balance');$('runMonthlyCompareBtn').onclick=()=>runCompare('sales');$('confirmMonthlyCompareBtn').onclick=()=>confirmMonthlyCompare().catch(e=>alert(e.message||e));$('monthlyCompareMonth').addEventListener('change',e=>{try{localStorage.setItem(MONTHLY_COMPARE_MONTH_KEY,e.target.value||'')}catch(err){}renderMonthlySalesCompareHistory()});
document.querySelectorAll('[data-cmp-loc]').forEach(b=>b.onclick=()=>{document.querySelectorAll('[data-cmp-loc]').forEach(x=>x.classList.remove('active'));b.classList.add('active');compareState.loc=b.dataset.cmpLoc;renderCompare()});
$('compareMismatchOnlyBtn').onclick=()=>{compareState.mismatchOnly=!compareState.mismatchOnly;$('compareMismatchOnlyBtn').classList.toggle('active',compareState.mismatchOnly);renderCompare()};$('downloadCompareExcelBtn').onclick=downloadCompareExcel;$('saveLatestDataBtn').onclick=()=>saveManualDataSnapshot().catch(e=>setDataSafetyStatus('저장 실패: '+(e.message||e),'error'));
$('downloadBackupDataBtn').onclick=()=>downloadOperationalBackup().catch(e=>backupFailureMessage(e,'백업 다운로드 실패'));
$('cancelOperationalBackupBtn').onclick=()=>{
  if(!operationalBackupRunning)return;
  operationalBackupCancelRequested=true;
  setDataSafetyStatus('백업 중단 요청 중… 진행 중인 서버 조회를 마친 후 중단됩니다. 서버 데이터는 변경되지 않습니다.');
};
$('downloadSelectedBackupDataBtn').onclick=()=>{
  const ids=selectedBackupCategoryIds();
  if(!ids.length){alert('백업할 메뉴를 하나 이상 선택해 주세요.');return}
  downloadOperationalBackup('선택 메뉴 백업',ids).catch(e=>backupFailureMessage(e,'메뉴별 백업 다운로드 실패'));
};
$('diagnoseArHistoryBtn').onclick=()=>diagnoseArHistoryV485();
$('selectAllBackupCategoriesBtn').onclick=()=>{
  const checks=[...document.querySelectorAll('[data-backup-category]')];
  const all=checks.every(c=>c.checked);
  checks.forEach(c=>c.checked=!all);
  $('selectAllBackupCategoriesBtn').textContent=all?'전체 선택':'전체 해제';
};
$('restoreBackupDataFile').addEventListener('change',()=>{const f=$('restoreBackupDataFile').files[0];if(f)restoreOperationalBackupFile(f).catch(e=>{alert(e.message||e);setDataSafetyStatus('복원 실패: '+(e.message||e),'error')});$('restoreBackupDataFile').value=''});
$('restoreLatestSnapshotBtn').onclick=()=>restoreLatestManualSnapshot().catch(e=>{alert(e.message||e);setDataSafetyStatus('최근 저장본 복원 실패: '+(e.message||e),'error')});
$('taxCheckMonth').addEventListener('change',()=>{
  const month=$('taxCheckMonth').value;
  try{localStorage.setItem(TAX_LAST_MONTH_KEY,month)}catch(e){}
  loadTaxMonth(month).catch(e=>alert('월별 자료를 불러오지 못했습니다.\n'+(e.message||e)));
});$('scanTaxCustomersBtn').onclick=()=>scanTaxCustomers().catch(e=>alert(e.message||e));$('downloadTaxCombinedBtn').onclick=downloadTaxCombinedExcel;$('addManualBizRegBtn').onclick=()=>addManualBizRegTarget().catch(e=>alert(e.message||e));$('addManualClosedBizRegBtn').onclick=()=>addManualClosedBizRegTarget().catch(e=>alert(e.message||e));$('downloadTaxCheckBtn').onclick=downloadTaxCheckExcel;$('taxCheckImportFile').addEventListener('change',()=>{const f=$('taxCheckImportFile').files[0];if(f)importTaxCheckExcel(f).catch(e=>alert(e.message||e));$('taxCheckImportFile').value=''});$('addBizRegExcludeBtn').onclick=()=>addBizRegExclusion().catch(e=>alert(e.message||e));$('taxCustomerSearch').addEventListener('input',renderTaxCheck);$('taxCustomerTypeFilter').addEventListener('change',renderTaxCheck);$('taxCustomerProcessFilter').addEventListener('change',renderTaxCheck);$('bizRegExcludeSearch').addEventListener('input',renderBizRegExclusionList);$('addTaxNoteBtn').onclick=addTaxNote;$('viewTaxPurchaseMonthBtn').onclick=()=>viewTaxPurchaseSourceMonth().catch(e=>alert(e.message||e));$('loadTaxPurchasesFromMonthBtn').onclick=()=>importTaxPurchasesFromMonth().catch(e=>alert(e.message||e));$('addTaxPurchaseBtn').onclick=()=>addTaxPurchaseRow().catch(e=>alert(e.message||e));$('taxPurchaseSearch').value=taxPurchaseSearch;$('taxPurchaseSearch').addEventListener('input',e=>{taxPurchaseSearch=e.target.value||'';localStorage.setItem('autoecount-ay-tax-purchase-search-v1',taxPurchaseSearch);renderTaxPurchaseList()});document.querySelectorAll('[data-tax-purchase-filter]').forEach(btn=>btn.addEventListener('click',()=>{taxPurchaseFilter=btn.dataset.taxPurchaseFilter||'all';localStorage.setItem('autoecount-ay-tax-purchase-filter-v1',taxPurchaseFilter);renderTaxPurchaseList()}));$('downloadTaxPurchaseListBtn').onclick=downloadFilteredTaxPurchaseExcel;$('taxSalesInvoiceAmount').onchange=()=>saveTaxSalesField('salesTax',$('taxSalesInvoiceAmount').value);$('taxSalesCashAmount').onchange=()=>saveTaxSalesField('salesCash',$('taxSalesCashAmount').value);$('taxPrevSalesInvoiceAmount').onchange=()=>savePreviousTaxSalesField('salesTax',$('taxPrevSalesInvoiceAmount').value).catch(e=>alert(e.message||e));$('taxPrevSalesCashAmount').onchange=()=>savePreviousTaxSalesField('salesCash',$('taxPrevSalesCashAmount').value).catch(e=>alert(e.message||e));$('taxPrevPurchaseFinalAmount').onchange=()=>savePreviousPurchaseFinal($('taxPrevPurchaseFinalAmount').value).catch(e=>alert(e.message||e));
(function initNewModuleDates(){const d=new Date(),today=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`,month=today.slice(0,7);if($('monthlyCompareMonth')){const prev=new Date(d.getFullYear(),d.getMonth()-1,1);let cm=`${prev.getFullYear()}-${String(prev.getMonth()+1).padStart(2,'0')}`;try{const saved=localStorage.getItem(MONTHLY_COMPARE_MONTH_KEY);if(/^\d{4}-\d{2}$/.test(saved||''))cm=saved}catch(e){}$('monthlyCompareMonth').value=cm;}if($('arRunDate')){const md=new Date(d);const dow=md.getDay();const back=dow===0?6:dow-1;md.setDate(md.getDate()-back);$('arRunDate').value=`${md.getFullYear()}-${String(md.getMonth()+1).padStart(2,'0')}-${String(md.getDate()).padStart(2,'0')}`;}let taxMonth=month;try{const saved=localStorage.getItem(TAX_LAST_MONTH_KEY);if(/^\d{4}-\d{2}$/.test(saved||''))taxMonth=saved}catch(e){}if($('shinsangCompareMonth')){let sm=month;try{const saved=localStorage.getItem(SHINSANG_COMPARE_MONTH_KEY);if(/^\d{4}-\d{2}$/.test(saved||''))sm=saved}catch(e){}$('shinsangCompareMonth').value=sm;}$('generalCutoffDate').value=today;if($('openingBasisDate'))$('openingBasisDate').value=today;if($('manualGeneralSaleDate'))$('manualGeneralSaleDate').value=today;if($('manualGeneralIssueDate'))$('manualGeneralIssueDate').value=today;if($('receiptProfilePhone'))$('receiptProfilePhone').disabled=true;$('cashCloseMonth').value=month;if($('cashAdjustDate'))$('cashAdjustDate').value=month+'-01';$('taxCheckMonth').value=taxMonth;$('generalStartDate').value='2026-09-07';renderCombo();})();
setupDropZone('jangki','jangkiFiles','jangkiDrop'); setupDropZone('customer','customerFile','customerDrop'); setupDropZone('item','itemFile','itemDrop');
setupGenericFileInputs();

/* ===== v3.79 미수관리 보강 (v3.78 기반) ===== */
function arCaptureViewPosition(){
  const state={x:window.scrollX||0,y:window.scrollY||0,bodies:{}};
  document.querySelectorAll('.arResultBox[data-ar-box]').forEach(box=>{const key=box.dataset.arBox,body=box.querySelector('.arResultBody');if(key&&body)state.bodies[key]={top:body.scrollTop,left:body.scrollLeft}});
  return state;
}
function arRestoreViewPosition(state){if(!state)return;requestAnimationFrame(()=>{window.scrollTo(state.x||0,state.y||0);for(const [key,p] of Object.entries(state.bodies||{})){const box=document.querySelector(`.arResultBox[data-ar-box="${CSS.escape(key)}"]`),body=box?.querySelector('.arResultBody');if(body){body.scrollTop=p.top||0;body.scrollLeft=p.left||0}}})}
function arRenderKeepPosition(){const p=arCaptureViewPosition();renderArAll();arRestoreViewPosition(p)}

function arWeekRowByCode(code){return (arState.weekRows||[]).find(r=>norm(r.code)===norm(code))||null}
function arOffsetPartnerCode(code){const s=arState.customerSettings.get(norm(code))||{};return norm(s.offsetPartnerCode||'')}
function arBalanceBeforeOffset(r){return Math.round(Number(r?.baseBalance||0))}
function arOffsetInfo(r){
  const code=norm(r?.code),setting=arState.customerSettings.get(code)||{},partnerCode=arOffsetPartnerCode(code),base=arBalanceBeforeOffset(r);
  if(!partnerCode)return {registered:false,partnerCode:'',partner:null,base,applied:0,after:base,valid:false,reason:'',mode:''};
  const partner=arWeekRowByCode(partnerCode),partnerSetting=arState.customerSettings.get(partnerCode)||{};
  if(!partner)return {registered:true,partnerCode,partner:null,base,applied:0,after:base,valid:false,reason:'상대 거래처가 이번 잔액파일에 없음',mode:''};
  const reciprocal=norm(partnerSetting.offsetPartnerCode||'')===code,other=arBalanceBeforeOffset(partner);
  if(!reciprocal)return {registered:true,partnerCode,partner,base,other,applied:0,after:base,valid:false,reason:'상대방 연결 확인 필요',mode:''};
  if(!base||!other)return {registered:true,partnerCode,partner,base,other,applied:0,after:base,valid:false,reason:'0원 잔액은 상계/합산하지 않음',mode:''};
  if(Math.sign(base)===Math.sign(other)){
    const primary=norm(setting.offsetPrimaryCode||partnerSetting.offsetPrimaryCode||[code,partnerCode].sort((a,b)=>String(a).localeCompare(String(b)))[0]);
    const isPrimary=primary===code;
    const after=isPrimary?Math.round(base+other):0;
    return {registered:true,partnerCode,partner,base,other,applied:Math.abs(other),after,valid:true,reason:'',mode:'merge',primaryCode:primary,isPrimary};
  }
  const applied=Math.min(Math.abs(base),Math.abs(other));
  const after=base>0?base-applied:base+applied;
  return {registered:true,partnerCode,partner,base,other,applied,after:Math.round(after),valid:true,reason:'',mode:'offset',primaryCode:''};
}
function arBalanceAfterOffset(r){return arOffsetInfo(r).after}
function arEffectiveBalance(r){
  const a=r?.action||{};
  if(a.reviewStatus==='done'&&Number.isFinite(Number(a.reviewedBalance)))return Math.round(Number(a.reviewedBalance));
  return arBalanceAfterOffset(r);
}
function arUncollectibleMatches(r){const n=arUncollectibleAmount(r.code),cur=arEffectiveBalance(r);return n>0&&cur>0&&n===Math.round(cur)}
function arSampleOnly(r){const bal=arEffectiveBalance(r);return bal>0&&!!(r.sampleMatch&&Number(r.sampleMatch.generalAmount||0)<=0&&Number(r.sampleMatch.amount||0)>=Math.max(0,bal-1))}

const _arPlainValue377=arPlainValue;
arPlainValue=function(r,key){
  if(key==='baseBalance')return r.carriedOnly?'':String(Math.round(Number(r.baseBalance||0)));
  if(key==='offset'){const i=arOffsetInfo(r);if(!i.registered)return '미등록';const nm=i.partner?.name||arCustomerMaster(i.partnerCode)?.name||i.partnerCode;return `${nm}${i.valid?(i.mode==='merge'?` / 합산 후 ${Math.round(i.after)}`:` / 상계 ${Math.round(i.applied)}`):' / 확인필요'}`;}
  if(key==='adjustedBalance')return String(arEffectiveBalance(r));
  return _arPlainValue377(r,key);
}

function arOffsetCell(r){
  const i=arOffsetInfo(r);
  if(!i.registered)return `<button class="arTinyAction" type="button" onclick="arOpenOffsetPicker('${escAttr(r.code)}')">상계/합산 등록</button>`;
  const partnerName=i.partner?.name||arCustomerMaster(i.partnerCode)?.name||i.partnerCode;
  const detail=i.valid?(i.mode==='merge'?(i.isPrimary?`합산 ${arMoney(i.base)} + ${arMoney(i.other)} = ${arMoney(i.after)}`:`합산됨 · 대표 거래처에 ${arMoney(i.base+i.other)} 표시`):`상계 ${arMoney(i.applied)} · 남음 ${arMoney(i.after)}`):i.reason;
  return `<span class="arInlineCell"><span class="arOffsetTag${i.valid?'':' arOffsetWarn'}" title="${escAttr(detail)}">↔ ${esc(partnerName)} · ${esc(detail)}</span><button class="arTinyAction danger" type="button" onclick="arClearOffset('${escAttr(r.code)}')">해제</button></span>`;
}
const _arCellHtml377=arCellHtml;
arCellHtml=function(r,key,boxKey){
  if(key==='baseBalance')return r.carriedOnly?'<span class="small">잔액파일 미등장</span>':`<b>${arMoney(Math.round(Number(r.baseBalance||0)))}</b>`;
  if(key==='offset')return arOffsetCell(r);
  if(key==='adjustedBalance'){const eff=arEffectiveBalance(r),changed=!r.carriedOnly&&eff!==Math.round(Number(r.baseBalance||0));return `<span class="arInlineCell"><b>${arMoney(eff)}</b>${changed?'<span class="small">· 조정</span>':''}</span>`;}
  if(key==='name')return `<div class="arNameTwoLine"><div><b>${esc(r.name||'')}</b></div>${r.jangkiName?`<div class="small">(${esc(r.jangkiName)})</div>`:''}</div>`;
  return _arCellHtml377(r,key,boxKey);
}

function arReviewRouteToBox(r){
  const a=r.action||{};
  if(a.reviewStatus==='need')return true;
  if(a.reviewStatus==='done'){const bal=Number.isFinite(Number(a.reviewedBalance))?Math.round(Number(a.reviewedBalance)):arBalanceAfterOffset(r);if(bal===0)return true;return !a.reviewReturnToList;}
  return false;
}
function arGroupRows(){
  const groups={warehouse:[],warehouseSample:[],scheduled:[],nampyeonghwa:[],nampyeonghwaSample:[],shinsang:[],low:[],review:[],excludedUncollectible:[]};
  for(const r of arState.weekRows||[]){
    r.action=arState.actions.get(norm(r.code))||r.action||{};
    if(r.carriedOnly&&r.action?.reviewStatus==='need'){groups.review.push(r);continue;}
    if(arUncollectibleMatches(r)){groups.excludedUncollectible.push(r);continue;}
    if(arReviewRouteToBox(r)){groups.review.push(r);continue;}
    const bal=arEffectiveBalance(r),raw=Math.round(Number(r.baseBalance||0));
    if(raw<0||bal<=0||Math.abs(bal)<600){groups.low.push(r);continue;}
    if(arHasScheduledPaymentDay(r.paymentDay)){groups.scheduled.push(r);continue;}
    if(arIsShinsangRow(r)){groups.shinsang.push(r);continue;}
    const sampleOnly=arSampleOnly(r);
    if(r.location==='nampyeonghwa')groups[sampleOnly?'nampyeonghwaSample':'nampyeonghwa'].push(r);
    else groups[sampleOnly?'warehouseSample':'warehouse'].push(r);
  }
  for(const xs of Object.values(groups))xs.sort((a,b)=>Math.abs(Number(arEffectiveBalance(b)))-Math.abs(Number(arEffectiveBalance(a)))||String(a.name||'').localeCompare(String(b.name||''),'ko'));
  return groups;
}
function renderArSummary(){
  const groups=arGroupRows(),rows=['warehouse','warehouseSample','scheduled','nampyeonghwa','nampyeonghwaSample','shinsang','low','review'].flatMap(k=>groups[k]);
  const resolved=rows.filter(r=>arIsResolved(r)).length;
  if($('arSumCount'))$('arSumCount').textContent=`${rows.length.toLocaleString()}곳`;
  if($('arSumBalance'))$('arSumBalance').textContent=arMoney(rows.reduce((s,x)=>s+Math.max(0,Number(arEffectiveBalance(x)||0)),0));
  if($('arSumResolved'))$('arSumResolved').textContent=`${resolved.toLocaleString()}곳`;
}

// 600원 미만 박스에 마이너스와 상계완료 잔액도 함께 보관
const lowDef377=AR_BOX_DEFS.find(x=>x.key==='low');
if(lowDef377){lowDef377.title='600원 미만 · 0원 · 마이너스/상계 잔액';lowDef377.hint='0원, 600원 미만 소액, 마이너스 잔액, 상계 후 0원 이하가 된 거래처를 한곳에 모아 표시 · 확인/상계가 필요한 거래처를 놓치지 않도록 잔액 0원도 유지';}

function arBoxHtml(def,rows){
  const total=rows.reduce((s,r)=>s+Number(arEffectiveBalance(r)||0),0),open=arBoxIsOpen(def.key),filtered=arRowsForBox(def.key);
  return `<details data-ar-box="${escAttr(def.key)}" class="arResultBox ${def.cls||''}" ${open?'open':''} ontoggle="arRememberBoxOpen('${escAttr(def.key)}',this.open)"><summary><span>${esc(def.title)}</span><span class="arBoxMeta">${rows.length.toLocaleString()}곳 · ${arMoney(total)}${filtered.length!==rows.length?` · 필터 ${filtered.length}곳`:''}</span><span class="arBoxActions"><button class="btn light" type="button" onclick="event.preventDefault();event.stopPropagation();arExportBoxExcel('${escAttr(def.key)}')">이 박스 엑셀</button></span></summary><div class="arBoxHint">${esc(def.hint||'')}</div><div class="arResultBody">${arRowsTable(rows,def.key)}</div></details>`;
}
function arUncollectibleManagerHtml(){
  const entries=[...arState.customerSettings.entries()].map(([code,x])=>({code,amount:Number(x?.uncollectibleAmount||0),reason:norm(x?.uncollectibleReason||''),name:arWeekRowByCode(code)?.name||arCustomerMaster(code)?.name||''})).filter(x=>Number.isFinite(x.amount)&&x.amount>0).sort((a,b)=>a.name.localeCompare(b.name,'ko'));
  const open=arBoxIsOpen('uncollectibleManager');
  const body=entries.length?`<table class="arManagerTable"><thead><tr><th>거래처코드</th><th>거래처명</th><th>못 받는 확정금액</th><th>사유</th><th>현재 상계후잔액</th><th>현재 제외상태</th><th>관리</th></tr></thead><tbody>${entries.map(x=>{const r=arWeekRowByCode(x.code),cur=r?arEffectiveBalance(r):null,match=r&&Math.round(cur)===Math.round(x.amount);return `<tr><td><b>${esc(x.code)}</b></td><td>${esc(x.name||'')}</td><td>${arMoney(x.amount)}</td><td class="arManagerReason">${esc(x.reason||'-')}</td><td>${cur==null?'-':arMoney(cur)}</td><td>${match?'<span class="arUncollectibleTag arUncollectibleMatch">금액 일치 · 자동정리 제외</span>':'금액 불일치'}</td><td><button class="arTinyAction danger" onclick="arClearUncollectible('${escAttr(x.code)}')">등록삭제</button></td></tr>`}).join('')}</tbody></table>`:'<div class="jobEmpty">등록된 못 받는 확정금액이 없습니다. 각 거래처 행의 ‘못받음 등록’에서 금액과 사유를 등록할 수 있습니다.</div>';
  return `<details data-ar-box="uncollectibleManager" class="arResultBox arBoxManager" ${open?'open':''} ontoggle="arRememberBoxOpen('uncollectibleManager',this.open)"><summary><span>못 받는 금액 확정 관리</span><span class="arBoxMeta">${entries.length.toLocaleString()}곳</span></summary><div class="arBoxHint">거래처별 확정금액과 현재 <b>상계 후/확인 후 남은 잔액</b>이 정확히 같을 때만 자동정리 결과에서 제외합니다. 등록삭제하면 현재 잔액이 남아 있는 거래처는 즉시 원래 해당 박스로 돌아갑니다.</div><div class="arResultBody">${body}</div></details>`;
}
function renderArResultTable(){
  const box=$('arResultTable');if(!box)return;
  if(!(arState.weekRows||[]).length){box.innerHTML='<div class="jobEmpty">미수 자동정리를 실행하면 결과가 표시됩니다.</div>'+arUncollectibleManagerHtml();return;}
  const groups=arGroupRows();box.innerHTML=AR_BOX_DEFS.map(d=>arBoxHtml(d,groups[d.key]||[])).join('')+arUncollectibleManagerHtml();
}

// 화면 위치를 유지한 채 액션 저장

/* ===== v4.51 미수표 빠른 저장: UI 즉시반영 + Firebase 백그라운드 저장 ===== */
const arActionWriteQueue=new Map();
const arCustomerWriteQueue=new Map();

function arQueueFirestoreMerge(queue,key,writeFn,patch){
  let q=queue.get(key);
  if(!q){q={pending:{},running:false};queue.set(key,q)}
  Object.assign(q.pending,patch||{});
  if(q.running)return;

  q.running=true;
  queueMicrotask(async()=>{
    try{
      while(Object.keys(q.pending).length){
        const payload={...q.pending};
        q.pending={};
        try{
          await writeFn(payload);
          if(typeof noteAutoSaveSuccess==='function')noteAutoSaveSuccess();
        }catch(e){
          // 실패한 값은 다시 pending에 합쳐 두어 다음 저장 때 재시도 가능
          q.pending={...payload,...q.pending};
          console.error('미수표 백그라운드 저장 실패',e);
          const status=$('arRunStatus');
          if(status)status.textContent='⚠ 일부 입력값의 Firebase 저장이 지연되고 있습니다. 인터넷 연결을 확인해 주세요.';
          break;
        }
      }
    }finally{
      q.running=false;
      if(!Object.keys(q.pending).length)queue.delete(key);
    }
  });
}
function arQueueActionWrite(code,patch){
  if(!user||!arState.activeWeek)return;
  const weekKey=arState.activeWeek,docKey=safeId(`${weekKey}|${code}`),queueKey=`${weekKey}|${code}`;
  arQueueFirestoreMerge(arActionWriteQueue,queueKey,
    payload=>userCol('arWeekActions').doc(docKey).set({
      weekKey,code,...payload,updatedAt:firebase.firestore.FieldValue.serverTimestamp()
    },{merge:true}),
    patch
  );
}
function arQueueCustomerSettingWrite(code,patch){
  if(!user)return;
  const key=norm(code);
  arQueueFirestoreMerge(arCustomerWriteQueue,key,
    payload=>userCol('arCustomerSettings').doc(arSafeCode(key)).set({
      code:key,...payload,updatedAt:firebase.firestore.FieldValue.serverTimestamp()
    },{merge:true}),
    patch
  );
}

saveArAction=async function(code,patch){
  if(!user||!arState.activeWeek)return;
  const view=arCaptureViewPosition();
  code=norm(code);
  const prev=arState.actions.get(code)||{};

  if(Object.prototype.hasOwnProperty.call(patch,'shipStatus')&&!Object.prototype.hasOwnProperty.call(patch,'shipAutoCarry')){
    patch={...patch,shipAutoCarry:false,shipCarryFromWeek:null};
  }
  if(Object.prototype.hasOwnProperty.call(patch,'reviewStatus')&&!Object.prototype.hasOwnProperty.call(patch,'reviewAutoCarry')){
    patch={...patch,reviewAutoCarry:false,reviewCarryFromWeek:null};
  }

  const localPatch={...patch};
  const next={...prev,...localPatch,weekKey:arState.activeWeek,code,updatedAtMs:Date.now()};
  arState.actions.set(code,next);

  // 화면은 네트워크 저장 완료를 기다리지 않고 즉시 갱신
  renderArAll();
  arRestoreViewPosition(view);

  // Firebase 저장은 뒤에서 처리
  arQueueActionWrite(code,{...localPatch,updatedAtMs:next.updatedAtMs});
  return next;
}
window.arSetShipStatus=(code,value)=>saveArAction(code,{shipStatus:value==='X'?'X':'O',shipAutoCarry:false,shipCarryFromWeek:null}).catch(e=>alert(e.message||e));
window.arToggleReview=async function(code){try{const prev=arState.actions.get(norm(code))||{};if(prev.reviewStatus==='need'){if(!confirm('별표 확인필요를 취소하고 원래 박스로 돌릴까요?'))return;await saveArAction(code,{reviewStatus:'',reviewedBalance:null,reviewReturnToList:false,reviewCompletedAtMs:null,reviewAutoCarry:false,reviewCarryFromWeek:null});}else await saveArAction(code,{reviewStatus:'need',reviewedBalance:null,reviewReturnToList:false,reviewCompletedAtMs:null,reviewAutoCarry:false,reviewCarryFromWeek:null});}catch(e){alert(e.message||e)}};
window.arMarkReviewAgain=async function(code){try{if(!confirm('이 거래처를 다시 거래내역 확인 필요(노란 별)로 바꿀까요?'))return;await saveArAction(code,{reviewStatus:'need',reviewReturnToList:false,reviewCompletedAtMs:null,reviewAutoCarry:false,reviewCarryFromWeek:null});}catch(e){alert(e.message||e)}};
window.arCompleteReview=async function(code){try{const id=arSafeCode(code),input=$(`arReviewBalance_${id}`),sel=$(`arReviewReturn_${id}`),n=Number(input?.value);if(!Number.isFinite(n))throw new Error('확인 후 잔액을 숫자로 입력해 주세요.');const bal=Math.round(n),ret=bal!==0&&(sel?.value==='return');await saveArAction(code,{reviewStatus:'done',reviewedBalance:bal,reviewReturnToList:ret,reviewCompletedAtMs:Date.now(),reviewAutoCarry:false,reviewCarryFromWeek:null});}catch(e){alert(e.message||e)}};
window.arReturnReviewed=async function(code){try{const a=arState.actions.get(norm(code))||{},bal=Number(a.reviewedBalance||0);if(bal===0)throw new Error('확인 후 잔액이 0원이면 원래 미수박스로 보낼 필요가 없습니다.');await saveArAction(code,{reviewStatus:'done',reviewReturnToList:true});}catch(e){alert(e.message||e)}};

window.arRegisterUncollectible=async function(code){try{
  const view=arCaptureViewPosition(),r=arWeekRowByCode(code),prev=arUncollectibleAmount(code),setting=arState.customerSettings.get(norm(code))||{},base=r?Math.max(0,Math.round(Number(arEffectiveBalance(r)||0))):prev;
  const ans=prompt('이 거래처에서 실제로 못 받는 것으로 확정된 금액을 입력하세요.\n현재 상계 후/확인 후 잔액이 이 금액과 정확히 같을 때 자동정리에서 제외됩니다.',String(prev||base||''));if(ans===null)return;
  const n=Number(String(ans).replace(/,/g,''));if(!Number.isFinite(n)||n<=0)throw new Error('1원 이상의 확정금액을 입력해 주세요.');
  const reason=prompt('못 받는 금액의 사유를 입력하세요.\n예: 폐업, 연락두절, 거래종료 후 미수 확정',norm(setting.uncollectibleReason||''));if(reason===null)return;
  await saveArCustomerSetting(code,{uncollectibleAmount:Math.round(n),uncollectibleReason:norm(reason),uncollectibleRegisteredAtMs:Date.now()});renderArAll();arRestoreViewPosition(view);
}catch(e){alert(e.message||e)}};
window.arClearUncollectible=async function(code){try{if(!confirm('이 거래처의 못 받는 확정금액 등록을 삭제할까요?\n현재 잔액이 남아 있으면 자동정리의 원래 해당 박스로 다시 표시됩니다.'))return;const view=arCaptureViewPosition();await saveArCustomerSetting(code,{uncollectibleAmount:null,uncollectibleReason:null,uncollectibleRegisteredAtMs:null});renderArAll();arRestoreViewPosition(view);}catch(e){alert(e.message||e)}};

// 상계/합산 상대 거래처 선택/등록
window.arCloseOffsetPicker=function(){document.querySelector('.arOffsetPopupBackdrop')?.remove()};
window.arOpenOffsetPicker=function(code){
  arCloseOffsetPicker();const src=arWeekRowByCode(code);if(!src){alert('현재 자동정리에서 거래처를 찾지 못했습니다.');return;}
  const srcBal=arBalanceBeforeOffset(src),rows=(arState.weekRows||[]).filter(r=>norm(r.code)!==norm(code)&&!r.carriedOnly&&Number(r.baseBalance||0)!==0).slice().sort((a,b)=>{const ao=Math.sign(srcBal)!==Math.sign(Number(a.baseBalance||0))?0:1,bo=Math.sign(srcBal)!==Math.sign(Number(b.baseBalance||0))?0:1;return ao-bo||Math.abs(Number(b.baseBalance||0))-Math.abs(Number(a.baseBalance||0))});
  const back=document.createElement('div');back.className='arOffsetPopupBackdrop';back.innerHTML=`<div class="arOffsetPopup"><div class="arOffsetPopupHead"><b>상계/합산 상대 거래처 선택 · ${esc(src.name||src.code)} (${arMoney(srcBal)})</b><button class="arTinyAction" type="button" onclick="arCloseOffsetPicker()">닫기</button></div><div class="arOffsetPopupBody"><input class="arOffsetSearch" placeholder="거래처코드 또는 거래처명 검색"><div class="arOffsetCandidates"></div></div></div>`;
  document.body.appendChild(back);back.addEventListener('mousedown',e=>{if(e.target===back)arCloseOffsetPicker()});
  const search=back.querySelector('.arOffsetSearch'),list=back.querySelector('.arOffsetCandidates');
  const draw=()=>{const q=norm(search.value).toLowerCase();const filtered=rows.filter(r=>!q||[r.code,r.name,r.jangkiName].map(norm).join(' ').toLowerCase().includes(q));list.innerHTML=filtered.length?filtered.map(r=>{const n=Number(r.baseBalance||0),cls=n<0?'neg':'pos';return `<button type="button" class="arOffsetCandidate ${cls}" onclick="arChooseOffset('${escAttr(code)}','${escAttr(r.code)}')"><span><b>${esc(r.code)}</b></span><span>${esc(r.name||'')}${r.jangkiName?` <span class="small">(${esc(r.jangkiName)})</span>`:''}</span><span class="amt">${arMoney(n)}</span></button>`}).join(''):'<div class="jobEmpty">검색 결과가 없습니다.</div>';};
  search.oninput=draw;draw();search.focus();
};
window.arChooseOffset=async function(code,partnerCode){try{
  const a=arWeekRowByCode(code),b=arWeekRowByCode(partnerCode);if(!a||!b)throw new Error('상계할 두 거래처를 현재 자동정리에서 찾지 못했습니다.');
  const av=Number(a.baseBalance||0),bv=Number(b.baseBalance||0);if(!av||!bv)throw new Error('0원 잔액은 상계할 수 없습니다.');
  const sa=arState.customerSettings.get(norm(code))||{},sb=arState.customerSettings.get(norm(partnerCode))||{},oldA=norm(sa.offsetPartnerCode||''),oldB=norm(sb.offsetPartnerCode||'');
  if((oldA&&oldA!==norm(partnerCode))||(oldB&&oldB!==norm(code))){if(!confirm('기존에 다른 상계 상대가 등록되어 있습니다. 기존 연결을 해제하고 새 거래처로 변경할까요?'))return;}
  const view=arCaptureViewPosition();
  if(oldA&&oldA!==norm(partnerCode)){const os=arState.customerSettings.get(oldA)||{};if(norm(os.offsetPartnerCode||'')===norm(code))await saveArCustomerSetting(oldA,{offsetPartnerCode:null,offsetRegisteredAtMs:null,offsetPrimaryCode:null});}
  if(oldB&&oldB!==norm(code)){const os=arState.customerSettings.get(oldB)||{};if(norm(os.offsetPartnerCode||'')===norm(partnerCode))await saveArCustomerSetting(oldB,{offsetPartnerCode:null,offsetRegisteredAtMs:null,offsetPrimaryCode:null});}
  const now=Date.now(),primaryCode=norm(code);await saveArCustomerSetting(code,{offsetPartnerCode:norm(partnerCode),offsetRegisteredAtMs:now,offsetPrimaryCode:primaryCode});await saveArCustomerSetting(partnerCode,{offsetPartnerCode:norm(code),offsetRegisteredAtMs:now,offsetPrimaryCode:primaryCode});
  arCloseOffsetPicker();renderArAll();arRestoreViewPosition(view);
}catch(e){alert(e.message||e)}};
window.arClearOffset=async function(code){try{
  const partner=arOffsetPartnerCode(code);if(!partner)return;if(!confirm('이 거래처의 상계/합산 연결을 해제할까요?'))return;const view=arCaptureViewPosition();
  const ps=arState.customerSettings.get(partner)||{};await saveArCustomerSetting(code,{offsetPartnerCode:null,offsetRegisteredAtMs:null,offsetPrimaryCode:null});if(norm(ps.offsetPartnerCode||'')===norm(code))await saveArCustomerSetting(partner,{offsetPartnerCode:null,offsetRegisteredAtMs:null,offsetPrimaryCode:null});renderArAll();arRestoreViewPosition(view);
}catch(e){alert(e.message||e)}};

// 상계/연속등장 포함 엑셀 데이터
arExportRowObject=function(r){
  const a=r.action||{},i=arOffsetInfo(r),partnerName=i.partner?.name||arCustomerMaster(i.partnerCode)?.name||i.partnerCode||'',setting=arState.customerSettings.get(norm(r.code))||{};
  return {location:arLocationLabel(r.location),paymentDay:r.paymentDay||'',code:r.code||'',name:[r.name,r.jangkiName].filter(Boolean).join(' / '),carryover:r.carryover==null?'':r.carryover,periodSales:r.periodSales==null?'':r.periodSales,periodReceipts:r.periodReceipts==null?'':r.periodReceipts,baseBalance:r.carriedOnly?'':Math.round(Number(r.baseBalance||0)),offset:i.registered?`${partnerName}${i.valid?(i.mode==='merge'?` / 합산 후 ${arMoney(i.after)}`:` / 상계 ${arMoney(i.applied)}`):` / ${i.reason||'확인필요'}`}`:'',adjustedBalance:arEffectiveBalance(r),lastPayment:r.lastPayment?arShortDateWeekday(r.lastPayment):'',outstanding:r.outstandingLabel||'',streak:`${Math.max(1,Number(r.consecutiveWeeks||1))}주째`,sample:r.sampleMatch?`${arSampleDateLabel(r.sampleMatch)} · ${arMoney(Number(r.sampleMatch.amount||0))}`:'',resolution:arHasManualResolution(r)?arResolutionPlain(r):(r.runDateResolved?'해소':r.runDatePartial?`부분입금 ${arMoney(r.runDatePaid||0)}`:'미해소'),shipStatus:a.shipStatus==='X'?(a.shipAutoCarry?'X · 자동이월':'X'):'O',review:a.reviewStatus==='need'?(a.reviewAutoCarry?'확인필요 · 자동이월':'확인필요'):a.reviewStatus==='done'?`확인완료 · 잔액 ${arMoney(a.reviewedBalance||0)}`:'',uncollectible:arUncollectibleAmount(r.code)>0?`${arMoney(arUncollectibleAmount(r.code))}${setting.uncollectibleReason?` · ${setting.uncollectibleReason}`:''}`:''};
};

// 과거 주차 raw 데이터 읽기
async function arLoadWeekRowsRaw(meta){if(!meta?.weekKey)return [];const snap=await userCol('arWeekChunks').where('weekKey','==',meta.weekKey).get(),version=String(meta.version||'');const docs=snap.docs.map(d=>d.data()).filter(x=>!version||String(x.version||'')===version).sort((a,b)=>Number(a.index||0)-Number(b.index||0));const out=[];for(const d of docs)out.push(...(d.rows||[]));return out;}
async function arLoadWeekActionsRaw(weekKey){const m=new Map();if(!weekKey)return m;const snap=await userCol('arWeekActions').where('weekKey','==',weekKey).get();for(const d of snap.docs){const x=d.data()||{};m.set(norm(x.code),x)}return m;}
async function arPrepareWeeklyContext(runDate,rows){
  // 미완료 상태 이월은 가장 최근 정리기록을 기준으로 한다.
  // 이전 기록이 월요일 주간정리인지 현재기준 정리인지와 관계없이 노란 ★/출고X가 끝나지 않았다면 다음 정리로 넘긴다.
  const allPrior=(arState.weeks||[]).filter(w=>String(w.runDate||'')<String(runDate)).sort((a,b)=>String(b.runDate||'').localeCompare(String(a.runDate||'')));
  const weeklyPrior=allPrior.filter(w=>w.mode!=='current');
  const currentMap=new Map(rows.map(r=>[norm(r.code),r])),carryPatches=[];
  const prev=allPrior[0];
  if(prev){
    const [prevRows,prevActions]=await Promise.all([arLoadWeekRowsRaw(prev),arLoadWeekActionsRaw(prev.weekKey)]),prevRowMap=new Map(prevRows.map(r=>[norm(r.code),r]));
    for(const [code,a] of prevActions){
      const need=a.reviewStatus==='need',block=a.shipStatus==='X';if(!need&&!block)continue;
      let r=currentMap.get(code);
      if(!r&&(need||block)){const pr=prevRowMap.get(code);if(pr){r={...pr,weekKey:runDate,runDate,cutoff:runDate,mode:'weekly',baseBalance:0,carryover:null,periodSales:null,periodReceipts:null,carriedOnly:true,consecutiveWeeks:1,action:{}};rows.push(r);currentMap.set(code,r)}}
      if(!r)continue;
      const patch={};if(need){patch.reviewStatus='need';patch.reviewedBalance=null;patch.reviewReturnToList=false;patch.reviewCompletedAtMs=null;patch.reviewAutoCarry=true;patch.reviewCarryFromWeek=prev.weekKey}if(block){patch.shipStatus='X';patch.shipAutoCarry=true;patch.shipCarryFromWeek=prev.weekKey}carryPatches.push({code,patch});
    }
  }
  // 연속등장 주차는 월요일 주간정리끼리 정확히 7일 간격일 때만 증가한다.
  // 이전 주 결과의 연속횟수 자체를 사용하므로 오래된 주간 결과를 정리해도 'n주째'가 유지된다.
  const counts=new Map(rows.map(r=>[norm(r.code),1]));
  const prevWeekly=weeklyPrior[0];
  if(prevWeekly&&arDateDiffDays(prevWeekly.runDate,runDate)===7){
    const priorRows=await arLoadWeekRowsRaw(prevWeekly);
    for(const old of priorRows){const code=norm(old.code);if(counts.has(code))counts.set(code,Math.max(1,Number(old.consecutiveWeeks||1))+1)}
  }
  for(const r of rows)r.consecutiveWeeks=counts.get(norm(r.code))||1;
  return {rows,carryPatches};
}
async function arApplyCarryPatches(weekKey,patches){if(!patches?.length)return;const current=arState.actions;for(const {code,patch} of patches){const prev=current.get(norm(code))||{},next={...prev};if(patch.reviewStatus==='need'&&!prev.reviewStatus)Object.assign(next,{reviewStatus:'need',reviewedBalance:null,reviewReturnToList:false,reviewCompletedAtMs:null,reviewAutoCarry:true,reviewCarryFromWeek:patch.reviewCarryFromWeek});if(patch.shipStatus==='X'&&!prev.shipStatus)Object.assign(next,{shipStatus:'X',shipAutoCarry:true,shipCarryFromWeek:patch.shipCarryFromWeek});if(JSON.stringify(next)===JSON.stringify(prev))continue;next.weekKey=weekKey;next.code=norm(code);next.updatedAtMs=Date.now();current.set(norm(code),next);await userCol('arWeekActions').doc(safeId(`${weekKey}|${norm(code)}`)).set({...next,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});}refreshArWeekPayments();renderArAll();}

// v4.84: 주간 결과 보관 최적화. 거래이력과 개인별 규칙은 삭제하지 않는다.
// 과거 주차 스냅샷(arWeeks/arWeekChunks)만 정리하고,
// arWeekActions(수기날짜/미완료 체크/메모) 및 arCustomerSettings은 보존한다.
const AR_RETENTION_DOC_V484='arRetentionV484';
function arRetainedWeeksV484(weeks){
  const weekly=(weeks||[]).filter(x=>x?.weekKey&&x.mode!=='current').sort((a,b)=>String(b.runDate||'').localeCompare(String(a.runDate||''))).slice(0,2);
  const current=(weeks||[]).filter(x=>x?.weekKey&&x.mode==='current').sort((a,b)=>String(b.runDate||'').localeCompare(String(a.runDate||''))).slice(0,1);
  const keep=new Set([...weekly,...current].map(x=>String(x.weekKey)));
  if(arState.activeWeek)keep.add(String(arState.activeWeek));
  return {keep,remove:(weeks||[]).filter(x=>x?.weekKey&&!keep.has(String(x.weekKey)))};
}
async function arPruneSnapshotsV484(){
  if(!user)return 0;
  await loadArWeeksIndex();
  const plan=arRetainedWeeksV484(arState.weeks);
  let count=0;
  for(const w of plan.remove){
    // 오래된 결과의 임시/주차 메타만 정리. 수기 체크·날짜와 고객 규칙은 보존.
    const snap=await userCol('arWeekChunks').where('weekKey','==',w.weekKey).get();
    const refs=[...snap.docs.map(d=>d.ref),userCol('arWeeks').doc(safeId(w.weekKey))];
    for(let i=0;i<refs.length;i+=350){const batch=db.batch();for(const ref of refs.slice(i,i+350))batch.delete(ref);await batch.commit()}
    count++;
  }
  if(count)await loadArWeeksIndex();
  return count;
}
async function arPruneIfEnabledV484(){
  if(!user)return 0;
  const snap=await userCol('settings').doc(AR_RETENTION_DOC_V484).get();
  if(!snap.exists||snap.data()?.enabled!==true)return 0;
  return arPruneSnapshotsV484();
}
window.arCompactWeeksV484=async function(){
  if(!user){alert('로그인이 필요합니다.');return}
  await loadArWeeksIndex();
  const plan=arRetainedWeeksV484(arState.weeks);
  const details=`현재 저장된 정리 결과 ${arState.weeks.length}건 / 삭제할 예전 결과 ${plan.remove.length}건`;
  if(!confirm(`지난 정리결과를 경량화할까요?\n\n${details}\n\n최근 주간정리 2건과 현재기준 1건만 남기고 지난 결과표는 삭제합니다.\n판매·입금 거래이력, 신상마켓·600원 미만 규칙, 거래처별 설정과 수기 체크/날짜 기록은 삭제하지 않습니다.\n\n앞으로 새 정리 후에도 이 보관 개수가 자동 적용됩니다.`))return;
  arSetLoading(true,'지난 미수 정리결과 경량화 중…');
  try{
    const removed=await arPruneSnapshotsV484();
    await userCol('settings').doc(AR_RETENTION_DOC_V484).set({enabled:true,keepWeekly:2,keepCurrent:1,updatedAtMs:Date.now(),updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
    if($('arRunStatus'))$('arRunStatus').textContent=`✓ 오래된 정리결과 ${removed}건 정리 완료 · 거래이력·규칙·수기날짜는 보존 · 이후 자동 경량화 적용`;
  }catch(e){alert('경량화 실패: '+(e.message||e))}finally{arSetLoading(false)}
};

// 음수 잔액도 저장하고, 전주 미완료 별표/출고X를 자동이월하며 연속등장을 계산
runArMonday=async function(){
  if(!user)throw new Error('로그인이 필요합니다.');if(!arSelectedFiles.balance)throw new Error('미수잔액 파일을 선택해 주세요.');const runDate=arIsoToYmd($('arRunDate').value);if(!runDate)throw new Error('정리 기준일을 선택해 주세요.');arSetLoading(true,'미수자료 분석 중…');
  try{
    if(arSelectedFiles.sales.length||arSelectedFiles.payments.length){$('arRunStatus').textContent='판매·입금 최신자료를 먼저 Firebase 거래이력에 동기화하는 중…';await syncArHistoryFromSelected(arSelectedFiles.sales,arSelectedFiles.payments)}
    if(!arState.sales.length)throw new Error('판매 거래이력이 없습니다. 첫 실행은 1/1~현재 판매자료를 넣어 주세요.');if(!arState.payments.length)throw new Error('입금 거래이력이 없습니다. 마지막 입금일 분석을 위해 첫 실행은 1/1~현재 입금자료를 넣어 주세요.');
    const parsed=parseArBalanceFile(await readWb(arSelectedFiles.balance)),runObj=arDateObj(runDate),mode=(runObj&&runObj.getDay()===1)?'weekly':'current',cutoff=mode==='weekly'?arPrevSunday(runDate):runDate,targets=parsed.rows;let rows=targets.map(b=>arClassifyRow(b,runDate,cutoff,mode)),carryPatches=[];
    if(mode==='weekly'){const ctx=await arPrepareWeeklyContext(runDate,rows);rows=ctx.rows;carryPatches=ctx.carryPatches}else for(const r of rows)r.consecutiveWeeks=1;
    await saveArWeekBase(runDate,cutoff,rows,parsed.periodText,mode);if(mode==='weekly'&&carryPatches.length)await arApplyCarryPatches(runDate,carryPatches);
    // 첫 경량화에 동의한 계정만 오래된 주차 결과를 자동 정리한다.
    try{await arPruneIfEnabledV484()}catch(err){console.warn('미수 주간결과 경량화 지연(원본 보존)',err)}
    const modeLabel=mode==='weekly'?'월요일 주간정리':'현재기준 정리',neg=rows.filter(x=>Number(x.baseBalance||0)<0).length;
    await safeLogActivity('미수관리',mode==='weekly'?'월요일 미수 자동정리':'현재기준 미수 자동정리',`${arYmdToIso(runDate)} · ${rows.length.toLocaleString()}곳 · ${arMoney(rows.reduce((s,x)=>s+Number(x.baseBalance||0),0))}`,`남평화 ${rows.filter(x=>x.location==='nampyeonghwa').length}곳 · 일반/창고 ${rows.filter(x=>x.location==='warehouse').length}곳 · 입금요일 지정 ${rows.filter(x=>arHasScheduledPaymentDay(x.paymentDay)).length}곳 · 마이너스 ${neg}곳`,`arweek:${runDate}`);
    $('arRunStatus').innerHTML=`✓ ${arYmdToIso(runDate)} ${modeLabel} 완료 · ${rows.length.toLocaleString()}곳 · 0원/소액/마이너스 별도목록 유지 · 마이너스 ${neg.toLocaleString()}곳${mode==='weekly'&&carryPatches.length?` · 전주 미완료 상태 ${carryPatches.length.toLocaleString()}건 자동이월`:''}`;
  }finally{arSetLoading(false)}
};

// SAMPLE 상세/필터/너비 조절 등 재렌더링도 현재 스크롤 위치 유지
window.arToggleSampleDetail=function(code){if(!arState.sampleExpanded)arState.sampleExpanded={};const p=arCaptureViewPosition();arState.sampleExpanded[code]=!arState.sampleExpanded[code];renderArResultTable();arRestoreViewPosition(p)};
const _arDropColumn377=window.arDropColumn;window.arDropColumn=function(ev,targetKey){const p=arCaptureViewPosition();_arDropColumn377(ev,targetKey);arRestoreViewPosition(p)};



/* ===== v3.82 미수 표 보기설정 / 프리셋 / 박스별 검색 / 열이름 버튼 ===== */
const AR_HIDDEN_COLUMNS_KEY='autoecount-ay-ar-hidden-columns-v1';
let arTablePresets={preset1:null,preset2:null};
let arUncollectibleSearch='';

function arLoadHiddenColumns(){
  if(Array.isArray(arState.hiddenColumns))return arState.hiddenColumns;
  let xs=[];try{xs=JSON.parse(localStorage.getItem(AR_HIDDEN_COLUMNS_KEY)||'[]')}catch(e){}
  arState.hiddenColumns=(Array.isArray(xs)?xs:[]).filter(k=>AR_DEFAULT_COLUMN_ORDER.includes(k));
  return arState.hiddenColumns;
}
function arHiddenColumns(){return arLoadHiddenColumns()}
function arVisibleColumnOrder(){const hidden=new Set(arHiddenColumns());return arColumnOrder().filter(k=>!hidden.has(k))}
