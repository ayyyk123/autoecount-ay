/* js/32-init.js — 앱 초기화(각 화면 setup 호출)
   구 index.html 인라인 스크립트 L14538~L14559 (실행 순서 유지용 파일) */
// 기본 접힘: 앱을 새로 열 때마다 저장된 열림 기록을 무시하고 모든 접기 영역을 접힘으로 시작한다(순서는 유지).
if(typeof resetMenuCollapsePrefsOnStart==='function')resetMenuCollapsePrefsOnStart();
setupArUI();
if($('arAutoDatesV486'))$('arAutoDatesV486').addEventListener('change',ev=>{
  arAutoFirstDatesV486=!!ev.target.checked;
  if((arState.weekRows||[]).length)renderArAll();
  if($('arDateStatusV486'))$('arDateStatusV486').textContent=arAutoFirstDatesV486?'자동계산 날짜 우선 표시 · 수기 기록은 보존':'수기 수정 날짜 우선 표시 · 자동 계산값을 함께 표시';
});
if($('arRecalcDatesV486'))$('arRecalcDatesV486').addEventListener('click',()=>arRecalcSavedDatesV486());
setupShinsangCompareUI();
setupBaseDataGroup();
setupFixedTopCards();
setupMenuSystem();
setupWorkTabs();
setupInventoryUI();
setupRuleManager();
setupActivityHistoryUI();
setupInnerBoxCollapse();
setupExplanationToggles();
setupJobListResize();
setupTaxListResize();
setupCompareFileSelectionStatus();
renderMonthlySalesCompareHistory();
renderJobList();
renderAllDraftFiles(); restoreDraftFiles().finally(()=>{initFirebase(); if(typeof invBindAuthObserver==='function')invBindAuthObserver();});
document.addEventListener('input',e=>{
  const t=e.target;
  if(t&&t.matches&&t.matches('#taxMonthlyChecklist textarea, #taxGlobalChecklist textarea')&&typeof autoResizeTaxNoteTextarea==='function')autoResizeTaxNoteTextarea(t);
});
window.addEventListener('resize',()=>{if(typeof scheduleTaxNoteAutoResize==='function')scheduleTaxNoteAutoResize();});
if(typeof scheduleTaxNoteAutoResize==='function')scheduleTaxNoteAutoResize();
