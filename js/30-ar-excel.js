/* js/30-ar-excel.js — 미수관리 엑셀 출력(박스별 서식)
   구 index.html 인라인 스크립트 L13309~L14009 (실행 순서 유지용 파일) */
function arResolutionCause(r){
  const p=Math.max(0,Number(r?.runDatePaid||0)),ret=Math.max(0,Number(r?.runDateReturned||0));
  return p>0&&ret>0?'입금+반품':p>0?'입금':ret>0?'반품':'';
}
refreshArWeekPayments=function(){
  const latest=arLatestHistoryDate()||'99999999';
  for(const r of arState.weekRows||[]){
    const target=Math.max(0,Number(r.baseBalance||0));
    const prog=arResolutionProgress(r.code,r.cutoff,target,latest);
    r.runDatePaid=prog.paymentTotal;
    r.runDateReturned=prog.returnTotal;
    r.runDateRelief=prog.total;
    r.runDateResolved=target>0&&prog.total>=target;
    r.runDatePartial=!r.runDateResolved&&prog.total>0&&target>0;
    r.paymentCompletedDate=prog.completedDate||''; // 구버전 호환
    r.resolutionCompletedDate=prog.completedDate||'';
    r.resolutionCause=prog.cause||'';
    r.lastPayment=arLastPayment(r.code,latest)||r.lastPaymentAtCutoff||'';
    if(!r.lastPaymentAtCutoff)r.lastPaymentAtCutoff=arLastPayment(r.code,r.cutoff);
    r.action=arState.actions.get(norm(r.code))||{};
    r.weekPaid=prog.paymentTotal;
    r.weekReturned=prog.returnTotal;
    r.remaining=Math.max(0,target-prog.total);

    // v4.51: 과거 저장 주차도 잔액 기준으로 미수시작일 자동 재계산.
    // 수기수정값은 arDisplayOutstanding()에서 action.manualOutstanding이 우선하므로 보존된다.
    if(!r.carriedOnly&&target>0){
      const est=arEstimateOutstandingStart(r.code,target,r.cutoff||r.runDate||latest,{excludeCutoffPositive:r.mode==='weekly'});
      r.outstandingLabel=est.label;
      r.outstandingExact=est.exact;
      r.outstandingDate=est.date;
      r.outstandingDiff=est.diff;
    }else if(target<=0){
      r.outstandingLabel='';
      r.outstandingExact=true;
      r.outstandingDate='';
      r.outstandingDiff=0;
    }

    r.paidCandidate=arIsResolved(r);
  }
};
arResolutionPlain=function(r){
  const a=r?.action||{};
  if(typeof a.manualResolved==='boolean')return a.manualResolved?'해소(수동)':'미해소(수동)';
  const cause=arResolutionCause(r);
  if(r?.runDateResolved)return `해소${cause?`(${cause})`:''}`;
  if(r?.runDatePartial)return `부분해소${cause?`(${cause})`:''}`;
  return '미해소';
};
arResolutionCell=function(r){
  const a=r.action||{},manual=typeof a.manualResolved==='boolean',resolved=arIsResolved(r),partial=arIsPartial(r);
  const paid=Math.max(0,Number(r.runDatePaid||0)),returned=Math.max(0,Number(r.runDateReturned||0)),cause=arResolutionCause(r);
  const d=!manual&&(r.resolutionCompletedDate||r.paymentCompletedDate)?arShortDate(r.resolutionCompletedDate||r.paymentCompletedDate):'';
  const label=resolved?'해소':partial?'부분해소':'미해소';
  let autoMeta='';
  if(!manual){
    const bits=[];
    if(cause)bits.push(cause);
    if(partial||resolved){if(paid>0)bits.push(`입금 ${arMoney(paid)}`);if(returned>0)bits.push(`반품 ${arMoney(returned)}`);}
    if(d&&resolved)bits.push(`${d} 완료`);
    if(bits.length)autoMeta=`<span class="small">· ${esc(bits.join(' · '))}</span>`;
  }
  const extra=manual?'<span class="arManualBadge">수동</span><button class="arTinyAction" type="button" onclick="event.stopPropagation();arClearManualResolution(\''+escAttr(r.code)+'\')">자동</button>':autoMeta;
  return `<span class="arInlineCell"><label class="arResolutionCheck"><input type="checkbox" ${resolved?'checked ':''}onchange="arSetManualResolution('${escAttr(r.code)}',this.checked)">${label}</label>${extra}</span>`;
};
const _arExportRowObject397=arExportRowObject;
arExportRowObject=function(r){
  const o=_arExportRowObject397(r),manual=arHasManualResolution(r),cause=arResolutionCause(r),paid=Math.max(0,Number(r.runDatePaid||0)),returned=Math.max(0,Number(r.runDateReturned||0));
  if(manual)o.resolution=arResolutionPlain(r);
  else if(r.runDateResolved)o.resolution=`해소${cause?` · ${cause}`:''}${paid>0?` · 입금 ${arMoney(paid)}`:''}${returned>0?` · 반품 ${arMoney(returned)}`:''}`;
  else if(r.runDatePartial)o.resolution=`부분해소${cause?` · ${cause}`:''}${paid>0?` · 입금 ${arMoney(paid)}`:''}${returned>0?` · 반품 ${arMoney(returned)}`:''}`;
  else o.resolution='미해소';
  return o;
};


/* ===== v3.99 미수관리: 거래처별 메모 + 후속 입금/반품 금액 표시 ===== */
// 자동정리 이후 동기화된 입금은 기존 잔액파일의 입금액에 더하고,
// 입금/반품으로 줄어든 금액은 현재 표시용 미수잔액에 즉시 반영한다.
function arDisplayReceipts(r){
  const base=Number(r?.periodReceipts||0),extra=Math.max(0,Number(r?.runDatePaid||0));
  return Math.round(base+extra);
}
function arDisplayCurrentBalance(r){
  if(r?.carriedOnly)return Number(r?.baseBalance||0);
  const base=Number(r?.baseBalance||0),paid=Math.max(0,Number(r?.runDatePaid||0)),returned=Math.max(0,Number(r?.runDateReturned||0));
  return Math.round(base-paid-returned);
}
function arRowMemo(r){return String((r?.action||{}).rowMemo||'')}

// 메모 열은 모든 박스에서 공통으로 사용하며 필터/정렬/숨김/프리셋/엑셀에도 포함한다.
if(!AR_COLUMNS.some(x=>x.key==='memo')){
  const memoDef={key:'memo',label:'메모',filter:'text'};
  const idx=AR_COLUMNS.findIndex(x=>x.key==='resolution');
  if(idx>=0)AR_COLUMNS.splice(idx+1,0,memoDef);else AR_COLUMNS.push(memoDef);
}
if(!AR_DEFAULT_COLUMN_ORDER.includes('memo')){
  const idx=AR_DEFAULT_COLUMN_ORDER.indexOf('resolution');
  if(idx>=0)AR_DEFAULT_COLUMN_ORDER.splice(idx+1,0,'memo');else AR_DEFAULT_COLUMN_ORDER.push('memo');
}
AR_DEFAULT_WIDTHS.memo=190;
if(Array.isArray(arState.columnOrder)&&arState.columnOrder.length&&!arState.columnOrder.includes('memo')){
  const idx=arState.columnOrder.indexOf('resolution');
  if(idx>=0)arState.columnOrder.splice(idx+1,0,'memo');else arState.columnOrder.push('memo');
  arSaveColumnOrder();
}

window.arBeginMemoEdit=function(ev,code){
  ev?.preventDefault?.();ev?.stopPropagation?.();
  const host=ev?.currentTarget;if(!host||host.dataset.editing==='1')return;
  const r=arWeekRowByCode(code);if(!r)return;
  host.dataset.editing='1';const before=host.innerHTML,view=arCaptureViewPosition();
  const input=document.createElement('input');input.type='text';input.className='arInlineEditInput';input.value=arRowMemo(r);input.placeholder='거래처 메모 입력';input.autocomplete='off';
  host.innerHTML='';host.appendChild(input);input.focus();input.select();
  let finished=false,cancelled=false;
  const cancel=()=>{if(finished)return;finished=true;cancelled=true;host.innerHTML=before;delete host.dataset.editing;arRestoreViewPosition(view)};
  const commit=async()=>{if(finished)return;finished=true;try{await saveArAction(code,{rowMemo:input.value.trim(),rowMemoAtMs:Date.now()})}catch(e){host.innerHTML=before;delete host.dataset.editing;arRestoreViewPosition(view);alert(e.message||e)}};
  input.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Enter'){e.preventDefault();input.blur()}else if(e.key==='Escape'){e.preventDefault();cancel()}});
  input.addEventListener('mousedown',e=>e.stopPropagation());input.addEventListener('dblclick',e=>e.stopPropagation());
  input.addEventListener('blur',()=>{if(!cancelled)commit()},{once:true});
};

const _arPlainValue399=arPlainValue;
arPlainValue=function(r,key){
  if(key==='periodReceipts')return String(arDisplayReceipts(r));
  if(key==='baseBalance')return String(arDisplayCurrentBalance(r));
  if(key==='memo')return arRowMemo(r);
  return _arPlainValue399(r,key);
};

const _arCellHtml399=arCellHtml;
arCellHtml=function(r,key,boxKey){
  if(key==='periodReceipts'){
    if(r.periodReceipts==null&&!(Number(r.runDatePaid||0)>0))return '-';
    const total=arDisplayReceipts(r),extra=Math.max(0,Number(r.runDatePaid||0));
    const title=extra>0?`잔액파일 입금액 ${arMoney(Number(r.periodReceipts||0))} + 정리 후 추가입금 ${arMoney(extra)}`:'잔액파일 입금액';
    return `<span title="${escAttr(title)}"><b>${esc(arMoney(total))}</b></span>`;
  }
  if(key==='baseBalance'){
    if(r.carriedOnly)return _arCellHtml399(r,key,boxKey);
    const cur=arDisplayCurrentBalance(r),base=Math.round(Number(r.baseBalance||0)),paid=Math.max(0,Number(r.runDatePaid||0)),ret=Math.max(0,Number(r.runDateReturned||0));
    const bits=[];if(paid>0)bits.push(`추가입금 ${arMoney(paid)}`);if(ret>0)bits.push(`반품 ${arMoney(ret)}`);
    const adj=Math.round(Number(r.historyBalanceAdjustment||0)),fileBase=Math.round(Number((r.fileBaseBalance ?? r.baseBalance ?? 0)));
    const reconText=adj!==0?`잔액파일 최종잔액 ${arMoney(fileBase)} + 기준파일 이후 정상매출 ${arMoney(adj)} = 반영전 미수 ${arMoney(base)}`:`잔액파일 최종잔액 ${arMoney(fileBase)} = 반영전 미수 ${arMoney(base)}`;
    const title=bits.length?`${reconText} - ${bits.join(' - ')}`:reconText;
    const meta=[];if(adj!==0)meta.push(`이후 정상매출 +${arMoney(adj)}`);if(bits.length)meta.push(`반영전 ${arMoney(base)}`);
    return `<span class="arInlineCell" title="${escAttr(title)}"><b>${esc(arMoney(cur))}</b>${meta.length?`<span class="small">· ${esc(meta.join(' · '))}</span>`:''}</span>`;
  }
  if(key==='memo'){
    const memo=arRowMemo(r);
    return `<span class="arEditableValue" style="display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%" title="${escAttr(memo?memo+' · 더블클릭해서 수정':'더블클릭해서 메모 입력')}" ondblclick="arBeginMemoEdit(event,'${escAttr(r.code)}')">${esc(memo||'-')}</span>`;
  }
  return _arCellHtml399(r,key,boxKey);
};

const _arExportRowObject399=arExportRowObject;
arExportRowObject=function(r){
  const o=_arExportRowObject399(r);
  o.periodReceipts=arDisplayReceipts(r);
  o.baseBalance=arDisplayCurrentBalance(r);
  o.memo=arRowMemo(r);
  // v4.52: 미수 엑셀에서는 이카운트 거래처명과 장끼거래처명을 별도 열로 내보낸다.
  o.ecountName=r.name||'';
  o.jangkiName=r.jangkiName||'';
  return o;
};

// 상단 합계도 화면에 보이는 현재 미수잔액 기준으로 맞춘다.
renderArSummary=function(){
  const groups=arGroupRows(),rows=['warehouse','warehouseSample','scheduled','nampyeonghwa','nampyeonghwaSample','shinsang','low','review'].flatMap(k=>groups[k]);
  const resolved=rows.filter(r=>arIsResolved(r)).length;
  if($('arSumCount'))$('arSumCount').textContent=`${rows.length.toLocaleString()}곳`;
  if($('arSumBalance'))$('arSumBalance').textContent=arMoney(rows.reduce((s,x)=>s+Math.max(0,arDisplayCurrentBalance(x)),0));
  if($('arSumResolved'))$('arSumResolved').textContent=`${resolved.toLocaleString()}곳`;
};

// 박스 헤더 금액도 현재 미수잔액 합계로 표시한다.
arBoxHtml=function(def,rows){
  const total=rows.reduce((s,r)=>s+Math.max(0,arDisplayCurrentBalance(r)),0),open=arBoxIsOpen(def.key),filtered=arRowsForBox(def.key),q=arState.boxSearches?.[def.key]||'';
  if(!arState.boxSearchDrafts)arState.boxSearchDrafts={};
  const draft=Object.prototype.hasOwnProperty.call(arState.boxSearchDrafts,def.key)?arState.boxSearchDrafts[def.key]:q;
  return `<details data-ar-box="${escAttr(def.key)}" class="arResultBox ${def.cls||''}" ${open?'open':''} ontoggle="arRememberBoxOpen('${escAttr(def.key)}',this.open)"><summary><span>${esc(def.title)}</span><span class="arBoxMeta">${rows.length.toLocaleString()}곳 · ${arMoney(total)}${filtered.length!==rows.length?` · 조회 ${filtered.length}곳`:''}</span><span class="arBoxActions"><button class="btn light" type="button" onclick="event.preventDefault();event.stopPropagation();arExportBoxExcel('${escAttr(def.key)}')">이 박스 엑셀</button></span></summary><div class="arBoxHint">${esc(def.hint||'')}</div><div class="arBoxSearchWrap"><label>거래처 검색</label><input class="arBoxSearchInput" data-box-key="${escAttr(def.key)}" type="search" value="${escAttr(draft)}" placeholder="거래처코드 · 거래처명 · 장끼거래처명" oninput="arSetBoxSearchDraft('${escAttr(def.key)}',this.value)" onkeydown="if(event.key==='Enter'){event.preventDefault();arCommitBoxSearch('${escAttr(def.key)}',this)}"><button type="button" class="arBoxSearchBtn" onclick="arCommitBoxSearch('${escAttr(def.key)}',this.previousElementSibling)">검색</button><button type="button" class="arBoxSearchBtn arBoxSearchClear" onclick="arClearBoxSearch('${escAttr(def.key)}')">초기화</button><span class="arBoxSearchCount">${filtered.length.toLocaleString()}곳</span></div><div class="arResultBody">${arRowsTable(rows,def.key)}</div></details>`;
};

/* ===== v4.02 미수관리: 월요일 기준미수 주간이력 보정 ===== */
// 월요일 정리에서는 잔액파일의 이월잔액을 시작점으로 두고,
// 직전 일요일까지 동기화된 실제 판매·반품·입금을 다시 합산해 기준미수를 보정한다.
// 따라서 잔액파일을 뽑은 뒤 입력/수정된 일요일 매출도 누락되지 않는다.
// 잔액파일 원래 금액은 fileBaseBalance에 보존하고 화면 툴팁으로 보정금액을 확인할 수 있다.

/* ===== v4.01 미수관리: 미수해소 거래처는 각 박스 맨 아래 ===== */
// 기존 필터/검색/사용자 정렬 결과의 순서는 그대로 유지하되,
// 해소된 거래처만 항상 해당 박스의 아래쪽으로 이동한다.
// 같은 해소 상태끼리는 기존 순서를 보존한다(현대 브라우저의 stable sort 사용).
const _arRowsForBox400=arRowsForBox;
arRowsForBox=function(boxKey){
  const rows=_arRowsForBox400(boxKey);
  if(!Array.isArray(rows)||rows.length<2)return rows;
  return rows.slice().sort((a,b)=>{
    const ar=arIsResolved(a)?1:0,br=arIsResolved(b)?1:0;
    return ar-br;
  });
};


/* ===== v4.03 미수관리: SAMPLE 잔액만 박스 수동분류 ===== */
// 자동판정과 별개로, 사용자가 해당 주차에서 직접 "SAMPLE 잔액만"으로 분류할 수 있다.
// 수동분류값은 arWeekActions에 저장되어 새로고침/재접속 후에도 유지되며,
// "자동분류로"를 누르면 수동값만 해제하고 기존 자동분류 로직으로 돌아간다.
function arManualSampleOnly(r){return (r?.action||{}).manualSampleOnly===true}
window.arSetManualSampleOnly=async function(code,on){
  try{
    code=norm(code);if(!code)return;
    const view=typeof arCaptureViewPosition==='function'?arCaptureViewPosition():null;
    await saveArAction(code,{manualSampleOnly:on?true:null,manualSampleOnlyAtMs:on?Date.now():null});
    if(view&&typeof arRestoreViewPosition==='function')arRestoreViewPosition(view);
  }catch(e){alert(e.message||e)}
};

// 기존 자동 그룹분류를 먼저 수행한 뒤, 수동 SAMPLE 분류 거래처만
// 창고/남평화의 SAMPLE 전용 박스로 옮긴다.
// 별표 확인필요/못받음 제외/소액·마이너스 전용박스 등 우선 관리대상은 기존 분류를 유지한다.
const _arGroupRows403=arGroupRows;
arGroupRows=function(){
  const groups=_arGroupRows403();
  const movable=['warehouse','nampyeonghwa','scheduled'];
  for(const key of movable){
    const keep=[];
    for(const r of (groups[key]||[])){
      if(arManualSampleOnly(r)){
        const dest=r.location==='nampyeonghwa'?'nampyeonghwaSample':'warehouseSample';
        (groups[dest]||(groups[dest]=[])).push(r);
      }else keep.push(r);
    }
    groups[key]=keep;
  }
  for(const key of ['warehouseSample','nampyeonghwaSample']){
    if(Array.isArray(groups[key]))groups[key].sort((a,b)=>Math.abs(Number(arEffectiveBalance(b)))-Math.abs(Number(arEffectiveBalance(a)))||String(a.name||'').localeCompare(String(b.name||''),'ko'));
  }
  return groups;
};

// SAMPLE 셀 안에서 바로 박스 이동/자동분류 복귀를 할 수 있게 한다.
const _arCellHtml403=arCellHtml;
arCellHtml=function(r,key,boxKey){
  const base=_arCellHtml403(r,key,boxKey);
  if(key!=='sample')return base;
  const manual=arManualSampleOnly(r);
  const normalBox=['warehouse','nampyeonghwa','scheduled'].includes(boxKey);
  const sampleBox=['warehouseSample','nampyeonghwaSample'].includes(boxKey);
  if(!manual&&!normalBox)return base;
  if(manual&&sampleBox){
    return `<span class="arSampleManualWrap">${base}<button class="arTinyAction arSampleClassBtn" type="button" title="수동 SAMPLE 분류를 해제하고 자동분류로 돌아갑니다." onclick="event.stopPropagation();arSetManualSampleOnly('${escAttr(r.code)}',false)">자동분류로</button><span class="arManualBadge">수동분류</span></span>`;
  }
  if(normalBox){
    return `<span class="arSampleManualWrap">${base}<button class="arTinyAction arSampleClassBtn" type="button" title="이 거래처를 해당 담당구분의 SAMPLE 잔액만 박스로 이동합니다." onclick="event.stopPropagation();arSetManualSampleOnly('${escAttr(r.code)}',true)">SAMPLE박스로</button>${manual?'<span class="arManualBadge">수동분류</span>':''}</span>`;
  }
  return base;
};


/* ===== v4.38 세부매출 SAMPLE·택배비·화물비 장끼 모아보기 ===== */
/* ===== v4.38 S/P·SP 매출 입력여부 선택 =====
   - S/P·SP 장끼는 선택 전 판매입력에 보류
   - '매출 입력' 선택 시 실제 판매입력 엑셀에 포함
   - '입력 제외' 선택 시 판매입력에서 제외
   - 선택 결과는 작업별 Firebase에 저장되며 다시 열어도 유지
   - 이전 버전의 단순 '확인완료' 기록은 결정으로 간주하지 않고 다시 선택
*/
/* ===== v4.38 적요 정규화: 적요 어디에 있든 '샘플' → 'SAMPLE' 전체 치환 ===== */
/* ===== v4.21 S/P·SP 매출 포함 + 확인요망 검수 ===== */
/* ===== v4.21 미수관리: 잔액파일 최종잔액을 기준점으로 이후 거래만 반영 =====
   - 일요일 잔액파일의 최종 잔액을 그대로 기준으로 사용
   - 일요일 정상매출(+)부터 이후 양수 판매를 추가
   - 일요일 반품/입금은 잔액파일에 이미 반영된 것으로 보고 재반영하지 않음
   - 월요일 이후 입금과 반품은 현재 미수에서 차감
   - 과거처럼 이월잔액에서 전주 판매/입금을 다시 재구성하지 않음
*/
/* ===== v4.46 품목 미매칭: 이번 작업만 매칭 + 영구매칭 선택 분리 ===== */
/* ===== v4.45 월매출: 확인취소 + 원본 거래처 합쳐비교/취소 + v4.44 다중거래처 표시 유지 ===== */
/* ===== v4.44 월매출: 관련금액 합산 유지 + 2개 이상 이카운트 거래처 합산 전부 표시 + 발행사업자 자동판단 안 함 ===== */
/* ===== v4.38 월매출 일치확인 결과파일 자동 다운로드 + 재다운로드 안내 ===== */
/* ===== v4.38 현금영수증 발급확인 승인번호 입력 + 판매적요 반영 ===== */
/* ===== v4.38 현금영수증 발급목록 날짜 펼침상태 유지 ===== */
/* ===== v4.19 일반- 적요 승인번호 반영 + 처리열 제거(작업버튼 상태열 이동) ===== */
/* ===== v4.18 작업일자 고정정렬 + 일반- 현금영수증 발급목록 날짜별 접기 ===== */
/* ===== v4.15 잘못된 작업 즉시삭제 + 원본/참고자료 재다운로드 + 현금영수증 금액 교차검증 ===== */
/* ===== v4.04 미수관리: 박스별 엑셀 운영양식 ===== */
// 사용자가 정리한 샘플 엑셀 형식에 맞춰, 박스별 엑셀은 화면의 모든 관리열을 그대로 쏟지 않고
// 실제 전달/확인에 필요한 핵심 열만 깔끔하게 정리해 저장한다.
function arCompactExportKeys(boxKey,rows){
  // v4.87: 기본 운영양식 열은 그대로 두고, 사용자가 수기로 입력한 값이 있는 열은 빠지지 않게 함께 내보낸다.
  //   - 입금요일: 입금요일 지정 박스 외에도 '요일답장필요' 등 수기값이 있으면 포함
  //   - SAMPLE / 별표(확인필요·확인완료): 수기 수정·확인값이 있는 박스에서 포함
  //   - 미수해소(수동 체크) / 상계처리(거래처 설정): 수기 오버라이드가 있는 박스에서 포함
  const list=Array.isArray(rows)?rows:[];
  const keys=['shipStatus','memo'];
  if(boxKey==='scheduled'||list.some(r=>String(r?.paymentDay||'').trim()))keys.push('paymentDay');
  keys.push('ecountName','jangkiName','carryover','periodSales','periodReceipts','baseBalance','lastPayment','outstanding');
  if(boxKey==='warehouseSample'||boxKey==='nampyeonghwaSample'||list.some(r=>typeof arHasManualField==='function'&&arHasManualField(r,'sample')))keys.push('sample');
  if(boxKey==='review'||list.some(r=>!!(r?.action||{}).reviewStatus))keys.push('review');
  if(list.some(r=>typeof (r?.action||{}).manualResolved==='boolean'))keys.push('resolution');
  if(list.some(r=>typeof arOffsetPartnerCode==='function'&&!!arOffsetPartnerCode(r.code)))keys.push('offset');
  if(list.some(r=>typeof arSmallCarryEnabled==='function'&&arSmallCarryEnabled(r.code)))keys.push('smallCarry');
  if(list.some(r=>typeof arUncollectibleAmount==='function'&&arUncollectibleAmount(r.code)>0))keys.push('uncollectible');
  return keys;
}
function arCompactExportTitle(def){
  if(def?.key==='warehouse')return '*창고거래처*';
  if(def?.key==='nampyeonghwa')return '*매장 거래처*';
  if(def?.key==='scheduled')return '입금요일 지정거래처';
  return def?.title||'미수정리';
}
function arCompactColWidth(key){
  return ({shipStatus:9,memo:28,paymentDay:9,ecountName:28,jangkiName:28,carryover:11,periodSales:11,periodReceipts:11,baseBalance:12,lastPayment:13,outstanding:13,sample:22,review:22,resolution:20,offset:26,smallCarry:22,uncollectible:14})[key]||14;
}
function arCompactCellValue(r,key){
  const o=arExportRowObject(r);
  return o[key]??'';
}
function arCompactExportLabel(key){
  if(key==='ecountName')return '이카운트 거래처명';
  if(key==='jangkiName')return '장끼거래처명';
  return arColumnDef(key)?.label||key;
}
function arCompactSheetFromRows(rows,def){
  const keys=arCompactExportKeys(def?.key||'',rows),headers=keys.map(arCompactExportLabel),title=arCompactExportTitle(def);
  const data=rows.map(r=>keys.map(k=>arCompactCellValue(r,k)));
  const aoa=[[title,...Array(Math.max(0,headers.length-1)).fill('')],headers,...data];
  const ws=XLSX.utils.aoa_to_sheet(aoa);
  // v4.87: 마지막입금일·미수시작일에 수기값('· 수기 12/28~' 등)이 함께 적히면 열 너비를 글자 길이에 맞춰 늘린다.
  const wideKeys=new Set(['lastPayment','outstanding']);
  const displayLen=v=>[...String(v??'')].reduce((s,ch)=>s+(ch.charCodeAt(0)>0x2e80?2:1),0);
  ws['!cols']=keys.map((k,i)=>{
    let w=arCompactColWidth(k);
    if(wideKeys.has(k)){
      const maxLen=data.reduce((m,row)=>Math.max(m,displayLen(row[i])),0);
      w=Math.max(w,Math.min(36,maxLen+2));
    }
    return {wch:w};
  });
  ws['!rows']=[{hpt:27},{hpt:23}];
  const endCol=XLSX.utils.encode_col(Math.max(0,headers.length-1));
  ws['!autofilter']={ref:`A2:${endCol}${Math.max(2,aoa.length)}`};
  ws['!freeze']={xSplit:0,ySplit:2,topLeftCell:'A3',activePane:'bottomLeft',state:'frozen'};
  // 제목
  if(ws['A1'])ws['A1'].s={font:{bold:true,sz:13},alignment:{vertical:'center'}};
  // 헤더
  for(let c=0;c<headers.length;c++){
    const addr=XLSX.utils.encode_cell({r:1,c});if(!ws[addr])continue;
    ws[addr].s={font:{bold:true},fill:{patternType:'solid',fgColor:{rgb:'FFEFEFEF'}},alignment:{horizontal:'center',vertical:'center'},border:{top:{style:'thin',color:{rgb:'FFD9D9D9'}},bottom:{style:'thin',color:{rgb:'FFD9D9D9'}},left:{style:'thin',color:{rgb:'FFD9D9D9'}},right:{style:'thin',color:{rgb:'FFD9D9D9'}}}};
  }
  const moneyKeys=new Set(['carryover','periodSales','periodReceipts','baseBalance']);
  rows.forEach((r,i)=>{
    const rr=i+2,blocked=(r.action?.shipStatus==='X'),resolved=arIsResolved(r);
    for(let c=0;c<keys.length;c++){
      const addr=XLSX.utils.encode_cell({r:rr,c}),cell=ws[addr];if(!cell)continue;
      const key=keys[c],style={...(cell.s||{}),alignment:{vertical:'center',horizontal:moneyKeys.has(key)?'right':(key==='shipStatus'||key==='paymentDay'?'center':'left')}};
      if(moneyKeys.has(key))cell.z='#,##0;[Red]-#,##0';
      if(blocked)style.font={...(style.font||{}),color:{rgb:'FFFF0000'}};
      if(resolved&&!blocked)style.fill={patternType:'solid',fgColor:{rgb:'FFEAF6FF'}};
      cell.s=style;
    }
  });
  return ws;
}
/* ===== v4.67 미수관리: 이 박스 엑셀 서식 고정 전용 =====
   기존 XLSX 가져오기/다른 엑셀 출력 코드는 유지한다.
   SheetJS Community의 스타일 쓰기 제한을 보완하기 위해 생성된 한 시트 XLSX의
   Open XML 서식과 행 높이만 JSZip으로 안전하게 교체한다.
*/
function arBoxStyleSheetXmlV467(){
  const c='<alignment horizontal="center" vertical="center"/>';
  const xf=(font,fill,border,numFmt=0)=>`<xf numFmtId="${numFmt}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"${numFmt?' applyNumberFormat="1"':''}>${c}</xf>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0;[Red]-#,##0"/></numFmts>
<fonts count="3">
  <font><sz val="10"/><name val="맑은 고딕"/><family val="2"/></font>
  <font><b/><sz val="10"/><name val="맑은 고딕"/><family val="2"/></font>
  <font><color rgb="FFFF0000"/><sz val="10"/><name val="맑은 고딕"/><family val="2"/></font>
</fonts>
<fills count="4">
  <fill><patternFill patternType="none"/></fill>
  <fill><patternFill patternType="gray125"/></fill>
  <fill><patternFill patternType="solid"><fgColor rgb="FFEFEFEF"/><bgColor indexed="64"/></patternFill></fill>
  <fill><patternFill patternType="solid"><fgColor rgb="FFEAF6FF"/><bgColor indexed="64"/></patternFill></fill>
</fills>
<borders count="2">
  <border><left/><right/><top/><bottom/><diagonal/></border>
  <border><left style="thin"><color rgb="FFD9D9D9"/></left><right style="thin"><color rgb="FFD9D9D9"/></right><top style="thin"><color rgb="FFD9D9D9"/></top><bottom style="thin"><color rgb="FFD9D9D9"/></bottom><diagonal/></border>
</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="8">
  ${xf(0,0,0)}
  ${xf(1,0,0)}
  ${xf(1,2,1)}
  ${xf(0,0,0,164)}
  ${xf(2,0,0)}
  ${xf(2,0,0,164)}
  ${xf(0,3,0)}
  ${xf(0,3,0,164)}
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
}
function arBoxCenterSheetXmlV467(xml,rows,keys){
  const moneyKeys=new Set(['carryover','periodSales','periodReceipts','baseBalance']);
  const keyIsMoney=keys.map(k=>moneyKeys.has(k));
  // Shifted 2 rows: title at 1, header at 2, data at 3 onwards.
  const styleByRow=rows.map(r=>({blocked:r.action?.shipStatus==='X',resolved:arIsResolved(r)}));
  let out=xml.replace(/<autoFilter\b[^>]*\/>/g,'').replace(/<autoFilter\b[^>]*>[\s\S]*?<\/autoFilter>/g,'');
  out=out.replace(/<row\b([^>]*?)(\/?)>/g,(whole,attrs,slash)=>{
    const clean=attrs.replace(/\sht="[^"]*"/g,'').replace(/\scustomHeight="[^"]*"/g,'');
    return `<row${clean} ht="18" customHeight="1"${slash}>`;
  });
  out=out.replace(/<c\b([^>]*?)(\/?)>/g,(whole,attrs,slash)=>{
    const m=/\br="([A-Z]+)(\d+)"/.exec(attrs);
    if(!m)return whole;
    const rowNum=Number(m[2]);
    let col=0;for(const letter of m[1])col=col*26+letter.charCodeAt(0)-64;col--;
    const money=!!keyIsMoney[col];
    let st=0;
    if(rowNum===1)st=1;
    else if(rowNum===2)st=2;
    else{
      const state=styleByRow[rowNum-3]||{};
      st=state.blocked?(money?5:4):(state.resolved?(money?7:6):(money?3:0));
    }
    return `<c${attrs.replace(/\ss="[^"]*"/g,'')} s="${st}"${slash}>`;
  });
  // Use 18pt also for any blank rows, without changing the existing column widths or freeze panes.
  if(/<sheetFormatPr\b/.test(out)){
    out=out.replace(/<sheetFormatPr\b([^>]*?)(\/?)>/,(whole,attrs,slash)=>{
      const clean=attrs.replace(/\sdefaultRowHeight="[^"]*"/g,'').replace(/\scustomHeight="[^"]*"/g,'');
      return `<sheetFormatPr${clean} defaultRowHeight="18" customHeight="1"${slash}>`;
    });
  }else{
    out=out.replace(/<(cols|sheetData)\b/,(m)=>'<sheetFormatPr defaultRowHeight="18" customHeight="1"/>'+m);
  }
  return out;
}
async function arWriteBoxExcelV467(workbook,filename,rows,boxKey){
  if(!window.JSZip)throw new Error('엑셀 서식 처리 모듈을 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.');
  const raw=XLSX.write(workbook,{bookType:'xlsx',type:'array',cellStyles:true});
  const zip=await JSZip.loadAsync(raw);
  const sheet=zip.file('xl/worksheets/sheet1.xml');
  if(!sheet||!zip.file('xl/styles.xml'))throw new Error('엑셀 내부 서식 파일이 없어 내보낼 수 없습니다.');
  const xml=await sheet.async('string'),keys=arCompactExportKeys(boxKey,rows);
  zip.file('xl/worksheets/sheet1.xml',arBoxCenterSheetXmlV467(xml,rows,keys));
  zip.file('xl/styles.xml',arBoxStyleSheetXmlV467());
  const blob=await zip.generateAsync({type:'blob',compression:'DEFLATE'});
  const url=URL.createObjectURL(blob),link=document.createElement('a');
  link.href=url;link.download=filename;document.body.appendChild(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),20000);
}
window.arExportBoxExcel=async function(boxKey){try{
  const def=AR_BOX_DEFS.find(x=>x.key===boxKey);if(!def)throw new Error('저장할 박스를 찾지 못했습니다.');
  const rows=arFilteredBoxRows(boxKey),wb=XLSX.utils.book_new(),date=arState.activeWeek||arIsoToYmd($('arRunDate')?.value)||'미수정리';
  XLSX.utils.book_append_sheet(wb,arCompactSheetFromRows(rows,def),def.title.slice(0,31));
  await arWriteBoxExcelV467(wb,`미수정리_${def.title.replace(/[\\/:*?\[\]]/g,'_')}_${date}.xlsx`,rows,boxKey);
}catch(e){alert(e.message||e)}};
exportArAllExcel=function(){
  if(!(arState.weekRows||[]).length){alert('저장할 미수 자동정리 결과가 없습니다.');return}
  const wb=XLSX.utils.book_new(),date=arState.activeWeek||arIsoToYmd($('arRunDate')?.value)||'미수정리';
  for(const def of AR_BOX_DEFS){const rows=arFilteredBoxRows(def.key);XLSX.utils.book_append_sheet(wb,arCompactSheetFromRows(rows,def),def.title.slice(0,31));}
  XLSX.writeFile(wb,`미수정리_전체_${date}.xlsx`,{cellStyles:true});
};


/* ===== v4.83: 미수관리 '전체 결과 엑셀' 다운로드 무반응 보완 =====
   - 화면의 각 박스와 동일한 거래처 대상/열을 하나의 통합 XLSX로 출력한다.
   - 진행상황, 예외/실패 메시지, 중복실행 방지, 명시적인 Blob 다운로드 제공.
   - Firebase 데이터, 미수 계산규칙, 개별 박스 엑셀은 변경하지 않는다.
*/
let arAllExportBusyV483=false;
function arExportAllStatusV483(message,isError=false){
  const el=$('arExportAllStatus');if(!el)return;
  el.textContent=message||'';
  el.style.color=isError?'#B42318':'';
}
function arAllSafeSheetNameV483(title,used){
  const clean=String(title||'미수결과').replace(/[\\\/:*?\[\]]/g,'_').replace(/^'+|'+$/g,'').trim()||'미수결과';
  let name=clean.slice(0,31),index=2;
  while(used.has(name.toLowerCase())){
    const suffix=`_${index++}`;
    name=clean.slice(0,31-suffix.length)+suffix;
  }
  used.add(name.toLowerCase());return name;
}
function arYieldExportV483(){return new Promise(resolve=>setTimeout(resolve,0));}
exportArAllExcel=async function(){
  if(arAllExportBusyV483)return;
  const btn=$('arExportAllBtn'),oldText=btn?.textContent||'전체 결과 엑셀';
  arAllExportBusyV483=true;
  if(btn){btn.disabled=true;btn.textContent='엑셀 생성 중…';}
  try{
    if(!(arState.weekRows||[]).length)throw new Error('저장할 미수 자동정리 결과가 없습니다. 먼저 정리한 주차를 불러와 주세요.');
    if(typeof XLSX==='undefined'||!XLSX?.utils)throw new Error('엑셀 모듈을 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.');
    const wb=XLSX.utils.book_new();
    const used=new Set();
    const total=AR_BOX_DEFS.length;
    let totalRows=0;
    const date=arState.activeWeek||arIsoToYmd($('arRunDate')?.value)||'미수정리';
    arExportAllStatusV483(`전체 결과 준비 중… 0/${total}`);
    await arYieldExportV483();
    for(let i=0;i<total;i++){
      const def=AR_BOX_DEFS[i];
      arExportAllStatusV483(`전체 결과 시트 생성 중… ${i+1}/${total} · ${def.title}`);
      await arYieldExportV483();
      const rows=arFilteredBoxRows(def.key);
      const sheet=arCompactSheetFromRows(rows,def);
      XLSX.utils.book_append_sheet(wb,sheet,arAllSafeSheetNameV483(def.title,used));
      totalRows+=rows.length;
    }
    arExportAllStatusV483(`엑셀 파일 생성 중… ${total}개 시트 · ${totalRows.toLocaleString()}행`);
    await arYieldExportV483();
    // writeFile의 자동 다운로드 실패가 조용히 무시될 수 있어 명시적으로 Blob을 만든다.
    const binary=XLSX.write(wb,{bookType:'xlsx',type:'array',cellStyles:true});
    if(!binary||!binary.byteLength)throw new Error('엑셀 파일의 내용이 비어 있습니다.');
    const blob=new Blob([binary],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
    const url=URL.createObjectURL(blob),link=document.createElement('a');
    try{
      link.href=url;
      link.download=`미수정리_전체_${date}.xlsx`;
      link.style.display='none';
      document.body.appendChild(link);
      link.click();
    }finally{
      link.remove();
      setTimeout(()=>URL.revokeObjectURL(url),60000);
    }
    arExportAllStatusV483(`✓ 파일 생성 완료 · ${total}개 시트 · ${totalRows.toLocaleString()}행 · 다운로드 목록을 확인해 주세요.`);
  }catch(e){
    console.error('미수관리 전체 결과 엑셀 내보내기 실패',e);
    const reason=e?.message||String(e);
    arExportAllStatusV483(`엑셀 다운로드 실패: ${reason}`,true);
    alert(`전체 결과 엑셀 다운로드 실패\n${reason}`);
  }finally{
    arAllExportBusyV483=false;
    if(btn){btn.disabled=false;btn.textContent=oldText;}
  }
};

/* ===== v4.53: 입금요일 직접수정 + 미수표 부분갱신 + 탭별 지연로딩 =====
   주의: 기존 미수 자동정리/잔액 계산식은 변경하지 않는다.
   - 입금요일은 거래처 지속설정으로 저장하고 현재 표에서도 즉시 박스 이동
   - 미수표 한 칸 수정 시 전체 표를 다시 만들지 않고 필요한 셀/박스만 갱신
   - 로그인 시 AR/세금계산서/작업기록 대용량 자료는 해당 탭을 열 때 처음 불러옴
*/

function arCanonicalPaymentDayV453(value){
  const t=norm(value||'');
  if(!t)return '';
  if(/요일답장필요/.test(t))return '요일답장필요';
  if(/당일/.test(t))return '당일';
  if(/월/.test(t))return '월요일';
  if(/화/.test(t))return '화요일';
  if(/수/.test(t))return '수요일';
  if(/목/.test(t))return '목요일';
  if(/금/.test(t))return '금요일';
  if(/토/.test(t))return '토요일';
  if(/일/.test(t))return '일요일';
  return t;
}
function arPaymentDaySelectHtmlV453(r){
  const cur=arCanonicalPaymentDayV453(r?.paymentDay||'');
  const base=['','당일','월요일','화요일','수요일','목요일','금요일','토요일','일요일','요일답장필요'];
  const opts=cur&&!base.includes(cur)?['',cur,...base.slice(1)]:base;
  const labels={'':'미지정','요일답장필요':'요일 확인필요'};
  return `<select class="arPaymentDaySelect" title="입금요일을 수정하면 거래처 설정에 저장되고 해당 박스로 바로 이동합니다." onchange="arEditPaymentDay('${escAttr(r.code)}',this.value)">${opts.map(v=>`<option value="${escAttr(v)}"${v===cur?' selected':''}>${esc(labels[v]||v)}</option>`).join('')}</select>`;
}
const _arCellHtml453=arCellHtml;
arCellHtml=function(r,key,boxKey){
  if(key==='paymentDay')return arPaymentDaySelectHtmlV453(r);
  return _arCellHtml453(r,key,boxKey);
};

// 저장된 거래처 입금요일 설정은 잔액파일 표시값보다 '사용자 수정값'으로 우선 표시한다.
// 계산식은 바꾸지 않고, 화면/분류용 paymentDay만 덮어쓴다.
const _refreshArWeekPayments453=refreshArWeekPayments;
refreshArWeekPayments=function(){
  _refreshArWeekPayments453();
  for(const r of (arState.weekRows||[])){
    const setting=arState.customerSettings.get(norm(r.code))||{};
    if(Object.prototype.hasOwnProperty.call(setting,'paymentDay')){
      r.paymentDay=arCanonicalPaymentDayV453(setting.paymentDay);
    }
  }
};

function arGroupKeyForCodeV453(code,groups=null){
  code=norm(code);groups=groups||arGroupRows();
  for(const def of AR_BOX_DEFS){
    if((groups[def.key]||[]).some(r=>norm(r.code)===code))return def.key;
  }
  return '';
}
function arReplaceOneBoxV453(boxKey,groups){
  if(!boxKey)return false;
  const def=AR_BOX_DEFS.find(x=>x.key===boxKey);
  const old=document.querySelector(`details[data-ar-box="${boxKey}"]`);
  if(!def||!old)return false;
  const holder=document.createElement('div');
  holder.innerHTML=arBoxHtml(def,(groups||arGroupRows())[boxKey]||[]);
  const fresh=holder.firstElementChild;
  if(!fresh)return false;
  old.replaceWith(fresh);
  return true;
}
function arRefreshBoxesV453(keys,view=null){
  const unique=[...new Set((keys||[]).filter(Boolean))];
  if(!unique.length)return;
  const groups=arGroupRows();
  let ok=true;
  for(const key of unique)if(!arReplaceOneBoxV453(key,groups))ok=false;
  if(!ok)renderArResultTable();
  renderArSummary();
  if(typeof arUpdateHiddenColumnsButton==='function')arUpdateHiddenColumnsButton();
  if(view)arRestoreViewPosition(view);
}
function arVisibleRowsByCodeV453(code){
  code=norm(code);
  return [...document.querySelectorAll('tr[data-ar-code]')].filter(tr=>norm(tr.dataset.arCode)===code);
}
function arPatchRowCellsV453(code,keys){
  const r=arWeekRowByCode(code);if(!r)return false;
  const trs=arVisibleRowsByCodeV453(code);if(!trs.length)return false;
  for(const tr of trs){
    const boxKey=tr.closest('details[data-ar-box]')?.dataset?.arBox||'';
    for(const key of keys||[]){
      const td=[...tr.querySelectorAll('td[data-ar-col]')].find(x=>x.dataset.arCol===key);
      if(td)td.innerHTML=arCellHtml(r,key,boxKey);
    }
    tr.classList.toggle('arShipBlocked',r.action?.shipStatus==='X');
    tr.classList.toggle('arPaymentResolved',arIsResolved(r));
  }
  return true;
}

// 입금요일 수정: 금액/미수 계산을 다시 돌리지 않고 paymentDay만 바꾼 뒤
// 출발/도착 박스만 다시 그린다.
window.arEditPaymentDay=async function(code,value){
  try{
    code=norm(code);if(!code)return;
    const view=arCaptureViewPosition();
    const beforeGroups=arGroupRows(),beforeBox=arGroupKeyForCodeV453(code,beforeGroups);
    const v=arCanonicalPaymentDayV453(value);
    const r=arWeekRowByCode(code);
    if(r)r.paymentDay=v;
    await saveArCustomerSetting(code,{paymentDay:v,paymentDayUpdatedAtMs:Date.now()});
    const afterGroups=arGroupRows(),afterBox=arGroupKeyForCodeV453(code,afterGroups);
    if(beforeBox||afterBox)arRefreshBoxesV453([beforeBox,afterBox],view);
    else{renderArResultTable();renderArSummary();arRestoreViewPosition(view)}
  }catch(e){alert(e.message||e)}
};

// v4.51의 백그라운드 저장은 유지하되, v4.53에서는 전체 renderArAll()을 없앤다.
// 메모/마지막입금일/미수시작일/SAMPLE/OX는 해당 셀만,
// 분류가 바뀌는 액션만 출발/도착 박스만 다시 그린다.
saveArAction=async function(code,patch){
  if(!user||!arState.activeWeek)return;
  code=norm(code);
  const view=arCaptureViewPosition();
  const prev=arState.actions.get(code)||{};

  if(Object.prototype.hasOwnProperty.call(patch,'shipStatus')&&!Object.prototype.hasOwnProperty.call(patch,'shipAutoCarry')){
    patch={...patch,shipAutoCarry:false,shipCarryFromWeek:null};
  }
  if(Object.prototype.hasOwnProperty.call(patch,'reviewStatus')&&!Object.prototype.hasOwnProperty.call(patch,'reviewAutoCarry')){
    patch={...patch,reviewAutoCarry:false,reviewCarryFromWeek:null};
  }

  const routingFields=['reviewStatus','reviewedBalance','reviewReturnToList','manualSampleOnly'];
  const reorderFields=['manualResolved'];
  const needsRouting=routingFields.some(k=>Object.prototype.hasOwnProperty.call(patch,k));
  const needsReorder=reorderFields.some(k=>Object.prototype.hasOwnProperty.call(patch,k));
  const beforeGroups=(needsRouting||needsReorder)?arGroupRows():null;
  const beforeBox=beforeGroups?arGroupKeyForCodeV453(code,beforeGroups):'';

  const localPatch={...patch};
  const next={...prev,...localPatch,weekKey:arState.activeWeek,code,updatedAtMs:Date.now()};
  arState.actions.set(code,next);
  const row=arWeekRowByCode(code);if(row)row.action=next;

  if(needsRouting){
    const afterGroups=arGroupRows(),afterBox=arGroupKeyForCodeV453(code,afterGroups);
    arRefreshBoxesV453([beforeBox,afterBox],view);
  }else if(needsReorder){
    arRefreshBoxesV453([beforeBox],view);
  }else{
    const cellKeys=[];
    if(Object.prototype.hasOwnProperty.call(localPatch,'rowMemo'))cellKeys.push('memo');
    if(Object.prototype.hasOwnProperty.call(localPatch,'manualLastPayment'))cellKeys.push('lastPayment');
    if(Object.prototype.hasOwnProperty.call(localPatch,'manualOutstanding'))cellKeys.push('outstanding');
    if(Object.prototype.hasOwnProperty.call(localPatch,'manualSample'))cellKeys.push('sample');
    if(Object.prototype.hasOwnProperty.call(localPatch,'shipStatus'))cellKeys.push('shipStatus');
    if(cellKeys.length){
      if(!arPatchRowCellsV453(code,cellKeys)){
        const g=arGroupRows(),box=arGroupKeyForCodeV453(code,g);
        arRefreshBoxesV453([box],view);
      }
    }else{
      const g=arGroupRows(),box=arGroupKeyForCodeV453(code,g);
      arRefreshBoxesV453([box],view);
    }
  }

  if(needsRouting||needsReorder)renderArSummary();
  arQueueActionWrite(code,{...localPatch,updatedAtMs:next.updatedAtMs});
  return next;
};

/* ----- 초기 로그인 로딩 최적화 ----- */
const v453TabLoadState={
  sales:false,tax:false,expense:false,ar:false,rules:false,activity:false,
  promises:{},shinsangPromise:null
};

