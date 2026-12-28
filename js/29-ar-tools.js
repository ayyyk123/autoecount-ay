/* js/29-ar-tools.js — 미수관리 도구(숨긴 열 · 검색 · 소액이월 · 수기수정)
   구 index.html 인라인 스크립트 L12761~L13308 (실행 순서 유지용 파일) */
function arSaveHiddenColumns(){try{localStorage.setItem(AR_HIDDEN_COLUMNS_KEY,JSON.stringify(arState.hiddenColumns||[]))}catch(e){}}
function arClearInvisibleColumnFilters(key){
  for(const f of Object.values(arState.boxFilters||{}))if(f&&Object.prototype.hasOwnProperty.call(f,key))delete f[key];
  for(const [boxKey,sort] of Object.entries(arState.boxSorts||{}))if(sort?.key===key)delete arState.boxSorts[boxKey];
}
window.arHideColumn=function(key){
  if(!AR_DEFAULT_COLUMN_ORDER.includes(key))return;
  const visible=arVisibleColumnOrder();if(visible.length<=1){alert('최소 1개 항목은 표시해야 합니다.');return}
  if(!arHiddenColumns().includes(key))arState.hiddenColumns.push(key);
  arClearInvisibleColumnFilters(key);arSaveHiddenColumns();arCloseColumnMenu();renderArResultTable();
}
window.arShowColumn=function(key){
  arState.hiddenColumns=arHiddenColumns().filter(k=>k!==key);arSaveHiddenColumns();renderArResultTable();
}
window.arShowAllColumns=function(){arState.hiddenColumns=[];arSaveHiddenColumns();renderArResultTable();arCloseHiddenColumnsMenu()}
function arUpdateHiddenColumnsButton(){const el=$('arHiddenColumnsCount');if(el)el.textContent=String(arHiddenColumns().length)}
window.arCloseHiddenColumnsMenu=function(){document.querySelectorAll('.arHiddenPopup').forEach(x=>x.remove())}
window.arOpenHiddenColumnsMenu=function(ev){
  ev?.preventDefault?.();ev?.stopPropagation?.();arCloseHiddenColumnsMenu();arCloseColumnMenu();
  const hidden=arHiddenColumns(),btn=ev?.currentTarget||$('arHiddenColumnsBtn'),rect=btn?.getBoundingClientRect?.()||{right:300,bottom:100,top:70};
  const pop=document.createElement('div');pop.className='arHiddenPopup';pop.addEventListener('mousedown',e=>e.stopPropagation());
  const title=document.createElement('div');title.className='arHiddenPopupTitle';title.innerHTML=`<span>숨긴 항목</span><span>${hidden.length}개</span>`;pop.appendChild(title);
  const list=document.createElement('div');list.className='arHiddenPopupList';
  if(!hidden.length)list.innerHTML='<div class="jobEmpty" style="padding:12px">숨긴 항목이 없습니다.</div>';
  else for(const key of arColumnOrder().filter(k=>hidden.includes(k))){const d=arColumnDef(key);const row=document.createElement('label');row.className='arHiddenPopupRow';const cb=document.createElement('input');cb.type='checkbox';cb.checked=true;cb.dataset.key=key;const sp=document.createElement('span');sp.textContent=d?.label||key;row.append(cb,sp);list.appendChild(row)}
  pop.appendChild(list);
  const actions=document.createElement('div');actions.className='arHiddenPopupActions';const close=document.createElement('button');close.type='button';close.textContent='닫기';close.onclick=arCloseHiddenColumnsMenu;actions.appendChild(close);
  if(hidden.length){const restore=document.createElement('button');restore.type='button';restore.className='primary';restore.textContent='체크한 항목 다시 보이기';restore.onclick=()=>{const keys=[...list.querySelectorAll('input:checked')].map(x=>x.dataset.key);arState.hiddenColumns=arHiddenColumns().filter(k=>!keys.includes(k));arSaveHiddenColumns();arCloseHiddenColumnsMenu();renderArResultTable()};const all=document.createElement('button');all.type='button';all.textContent='전체 복원';all.onclick=arShowAllColumns;actions.prepend(all,restore)}
  pop.appendChild(actions);document.body.appendChild(pop);
  const pw=280,ph=Math.min(420,pop.offsetHeight||420);let left=Math.min(window.innerWidth-pw-8,Math.max(8,rect.right-pw)),top=rect.bottom+4;if(top+ph>window.innerHeight-8)top=Math.max(8,rect.top-ph-4);pop.style.left=left+'px';pop.style.top=top+'px';
}
if(!window.__arHiddenMenuOutsideBound){window.__arHiddenMenuOutsideBound=true;document.addEventListener('mousedown',e=>{if(!e.target.closest?.('.arHiddenPopup')&&!e.target.closest?.('#arHiddenColumnsBtn'))arCloseHiddenColumnsMenu()})}

// 보이는 항목만 화면/엑셀에 사용
arTableWidth=function(){return arVisibleColumnOrder().reduce((s,k)=>s+arColumnWidth(k),0)};
arHeaderHtml=function(boxKey){
  const filter=arBoxFilterObj(boxKey),sort=arBoxSortObj(boxKey);
  return arVisibleColumnOrder().map(key=>{const d=arColumnDef(key);if(!d)return '';const active=Array.isArray(filter[key]),mark=sort.key===key?(sort.dir==='asc'?'▲':'▼'):'',w=arColumnWidth(key);return `<th data-ar-col="${escAttr(key)}" style="width:${w}px;min-width:${w}px;max-width:${w}px" ondragover="event.preventDefault()" ondrop="arDropColumn(event,'${escAttr(key)}')"><div class="arThTop"><span class="arDragHandle" draggable="true" ondragstart="arDragColumnStart(event,'${escAttr(key)}')" title="드래그해서 열 순서 변경">⋮⋮</span><button type="button" class="arHeaderLabelBtn${active?' active':''}" draggable="false" title="${escAttr(d.label)} · 클릭해서 필터/정렬/숨기기" onclick="arOpenColumnMenu(event,'${escAttr(boxKey)}','${escAttr(key)}')"><span class="arHeaderLabelText">${esc(d.label)}</span>${mark?`<span class="arSortMark">${mark}</span>`:''}</button><span class="arColResizer" draggable="false" title="드래그해서 열 너비 조절" onmousedown="arStartResize(event,'${escAttr(key)}')"></span></div></th>`}).join('');
};
arRowsTable=function(rows,boxKey){
  const filtered=arRowsForBox(boxKey);if(!filtered.length)return '<div class="jobEmpty">현재 필터/검색에 해당하는 거래처가 없습니다.</div>';const order=arVisibleColumnOrder(),tw=arTableWidth(),cols=order.map(key=>`<col data-ar-col="${escAttr(key)}" style="width:${arColumnWidth(key)}px">`).join('');
  const head=`<table class="arDataTable" style="width:${tw}px;min-width:${tw}px"><colgroup>${cols}</colgroup><thead><tr>${arHeaderHtml(boxKey)}</tr></thead><tbody>`;
  const body=filtered.map(r=>{const blocked=r.action?.shipStatus==='X',resolved=arIsResolved(r),rowCls=[blocked?'arShipBlocked':'',resolved?'arPaymentResolved':''].filter(Boolean).join(' ');return `<tr data-ar-code="${escAttr(r.code)}" class="${rowCls}">${order.map(key=>`<td data-ar-col="${escAttr(key)}">${arCellHtml(r,key,boxKey)}</td>`).join('')}</tr>`}).join('');return head+body+'</tbody></table>';
};

// 필터 메뉴에 '이 열 숨기기' 추가
arOpenColumnMenu=function(ev,boxKey,key){
  ev.preventDefault();ev.stopPropagation();arCloseColumnMenu();arCloseHiddenColumnsMenu();const def=arColumnDef(key);if(!def)return;const values=arDistinctFilterValues(boxKey,key),current=arBoxFilterObj(boxKey)[key],selected=new Set(Array.isArray(current)?current:values),sort=arBoxSortObj(boxKey),rect=ev.currentTarget.getBoundingClientRect();
  const pop=document.createElement('div');pop.className='arFilterPopup';pop.addEventListener('mousedown',e=>e.stopPropagation());
  const title=document.createElement('div');title.className='arFilterPopupTitle';title.textContent=def.label;pop.appendChild(title);
  const sortRow=document.createElement('div');sortRow.className='arFilterSortRow';let tempDir=sort.key===key?sort.dir:'';[['','정렬없음'],['asc','오름차순'],['desc','내림차순']].forEach(([d,t])=>{const b=document.createElement('button');b.type='button';b.className='arFilterSortBtn'+(tempDir===d?' active':'');b.textContent=t;b.onclick=()=>{tempDir=d;sortRow.querySelectorAll('button').forEach(x=>x.classList.remove('active'));b.classList.add('active')};sortRow.appendChild(b)});pop.appendChild(sortRow);
  const search=document.createElement('input');search.className='arFilterSearch';search.placeholder='목록 검색';pop.appendChild(search);
  const quick=document.createElement('div');quick.className='arFilterQuick';const allBtn=document.createElement('button'),noneBtn=document.createElement('button');allBtn.type=noneBtn.type='button';allBtn.textContent='전체 선택';noneBtn.textContent='전체 해제';quick.append(allBtn,noneBtn);pop.appendChild(quick);
  const list=document.createElement('div');list.className='arFilterList';const checks=[];for(const value of values){const lab=document.createElement('label');lab.className='arFilterCheck';lab.dataset.search=arFilterOptionLabel(key,value).toLowerCase();const cb=document.createElement('input');cb.type='checkbox';cb.checked=selected.has(value);cb.dataset.value=value;const sp=document.createElement('span');sp.textContent=arFilterOptionLabel(key,value);lab.append(cb,sp);list.appendChild(lab);checks.push(cb)}pop.appendChild(list);
  const setVisible=(checked)=>{list.querySelectorAll('.arFilterCheck').forEach(l=>{if(l.style.display!=='none')l.querySelector('input').checked=checked})};allBtn.onclick=()=>setVisible(true);noneBtn.onclick=()=>setVisible(false);search.oninput=()=>{const q=search.value.trim().toLowerCase();list.querySelectorAll('.arFilterCheck').forEach(l=>l.style.display=!q||l.dataset.search.includes(q)?'flex':'none')};
  const actions=document.createElement('div');actions.className='arFilterActions';const hide=document.createElement('button'),cancel=document.createElement('button'),apply=document.createElement('button');hide.type=cancel.type=apply.type='button';hide.textContent='이 열 숨기기';hide.className='arColumnHideBtn';hide.onclick=()=>arHideColumn(key);cancel.textContent='취소';apply.textContent='적용';apply.className='apply';cancel.onclick=arCloseColumnMenu;apply.onclick=()=>{const picked=checks.filter(x=>x.checked).map(x=>x.dataset.value);if(picked.length===values.length)delete arBoxFilterObj(boxKey)[key];else arBoxFilterObj(boxKey)[key]=picked;if(tempDir)arSetBoxSort(boxKey,key,tempDir);else if(sort.key===key)arSetBoxSort(boxKey,'','');arCloseColumnMenu();renderArResultTable()};actions.append(hide,cancel,apply);pop.appendChild(actions);
  document.body.appendChild(pop);const pw=270,ph=Math.min(390,pop.offsetHeight||390);let left=Math.min(window.innerWidth-pw-8,Math.max(8,rect.right-pw)),top=rect.bottom+4;if(top+ph>window.innerHeight-8)top=Math.max(8,rect.top-ph-4);pop.style.left=left+'px';pop.style.top=top+'px';search.focus();
};

// 박스별 거래처 검색: 코드/거래처명/장끼거래처명
const _arRowsForBox380=arRowsForBox;
arRowsForBox=function(boxKey){
  let rows=_arRowsForBox380(boxKey);const q=norm(arState.boxSearches?.[boxKey]||'').toLowerCase();if(!q)return rows;
  return rows.filter(r=>[r.code,r.name,r.jangkiName].map(x=>norm(x).toLowerCase()).some(x=>x.includes(q)));
};
// 박스별 검색은 입력할 때마다 표 전체를 다시 그리지 않는다.
// 검색 버튼 또는 Enter를 눌렀을 때만 적용해 한글 입력/삭제 중 멈춤을 방지한다.
window.arSetBoxSearchDraft=function(boxKey,value){
  if(!arState.boxSearchDrafts)arState.boxSearchDrafts={};
  arState.boxSearchDrafts[boxKey]=value;
};
window.arCommitBoxSearch=function(boxKey,input){
  if(!arState.boxSearches)arState.boxSearches={};
  if(!arState.boxSearchDrafts)arState.boxSearchDrafts={};
  const value=input?input.value:(arState.boxSearchDrafts[boxKey]??arState.boxSearches[boxKey]??'');
  arState.boxSearchDrafts[boxKey]=value;
  arState.boxSearches[boxKey]=value;
  const view=arCaptureViewPosition();
  renderArResultTable();
  arRestoreViewPosition(view);
};
window.arClearBoxSearch=function(boxKey){
  if(!arState.boxSearches)arState.boxSearches={};
  if(!arState.boxSearchDrafts)arState.boxSearchDrafts={};
  arState.boxSearchDrafts[boxKey]='';
  arState.boxSearches[boxKey]='';
  const view=arCaptureViewPosition();
  renderArResultTable();
  arRestoreViewPosition(view);
};
const _arBoxHtml380=arBoxHtml;
arBoxHtml=function(def,rows){
  const total=rows.reduce((s,r)=>s+Number(arEffectiveBalance(r)||0),0),open=arBoxIsOpen(def.key),filtered=arRowsForBox(def.key),q=arState.boxSearches?.[def.key]||'';
  if(!arState.boxSearchDrafts)arState.boxSearchDrafts={};
  const draft=Object.prototype.hasOwnProperty.call(arState.boxSearchDrafts,def.key)?arState.boxSearchDrafts[def.key]:q;
  return `<details data-ar-box="${escAttr(def.key)}" class="arResultBox ${def.cls||''}" ${open?'open':''} ontoggle="arRememberBoxOpen('${escAttr(def.key)}',this.open)"><summary><span>${esc(def.title)}</span><span class="arBoxMeta">${rows.length.toLocaleString()}곳 · ${arMoney(total)}${filtered.length!==rows.length?` · 조회 ${filtered.length}곳`:''}</span><span class="arBoxActions"><button class="btn light" type="button" onclick="event.preventDefault();event.stopPropagation();arExportBoxExcel('${escAttr(def.key)}')">이 박스 엑셀</button></span></summary><div class="arBoxHint">${esc(def.hint||'')}</div><div class="arBoxSearchWrap"><label>거래처 검색</label><input class="arBoxSearchInput" data-box-key="${escAttr(def.key)}" type="search" value="${escAttr(draft)}" placeholder="거래처코드 · 거래처명 · 장끼거래처명" oninput="arSetBoxSearchDraft('${escAttr(def.key)}',this.value)" onkeydown="if(event.key==='Enter'){event.preventDefault();arCommitBoxSearch('${escAttr(def.key)}',this)}"><button type="button" class="arBoxSearchBtn" onclick="arCommitBoxSearch('${escAttr(def.key)}',this.previousElementSibling)">검색</button><button type="button" class="arBoxSearchBtn arBoxSearchClear" onclick="arClearBoxSearch('${escAttr(def.key)}')">초기화</button><span class="arBoxSearchCount">${filtered.length.toLocaleString()}곳</span></div><div class="arResultBody">${arRowsTable(rows,def.key)}</div></details>`;
};

// 못 받는 금액 관리 박스에도 거래처 검색
const _arUncollectibleManagerHtml380=arUncollectibleManagerHtml;
arUncollectibleManagerHtml=function(){
  const entries=[...arState.customerSettings.entries()].map(([code,x])=>({code,amount:Number(x?.uncollectibleAmount||0),reason:norm(x?.uncollectibleReason||''),name:arWeekRowByCode(code)?.name||arCustomerMaster(code)?.name||''})).filter(x=>Number.isFinite(x.amount)&&x.amount>0).sort((a,b)=>a.name.localeCompare(b.name,'ko'));
  const q=norm(arUncollectibleSearch).toLowerCase(),shown=q?entries.filter(x=>[x.code,x.name,x.reason].map(v=>norm(v).toLowerCase()).some(v=>v.includes(q))):entries,open=arBoxIsOpen('uncollectibleManager');
  const body=shown.length?`<table class="arManagerTable"><thead><tr><th>거래처코드</th><th>거래처명</th><th>못 받는 확정금액</th><th>사유</th><th>현재 상계후잔액</th><th>현재 제외상태</th><th>관리</th></tr></thead><tbody>${shown.map(x=>{const r=arWeekRowByCode(x.code),cur=r?arEffectiveBalance(r):null,match=r&&Math.round(cur)===Math.round(x.amount);return `<tr><td><b>${esc(x.code)}</b></td><td>${esc(x.name||'')}</td><td>${arMoney(x.amount)}</td><td class="arManagerReason">${esc(x.reason||'-')}</td><td>${cur==null?'-':arMoney(cur)}</td><td>${match?'<span class="arUncollectibleTag arUncollectibleMatch">금액 일치 · 자동정리 제외</span>':'금액 불일치'}</td><td><button class="arTinyAction danger" onclick="arClearUncollectible('${escAttr(x.code)}')">등록삭제</button></td></tr>`}).join('')}</tbody></table>`:'<div class="jobEmpty">'+(q?'검색 결과가 없습니다.':'등록된 못 받는 확정금액이 없습니다. 각 거래처 행의 ‘못받음 등록’에서 금액과 사유를 등록할 수 있습니다.')+'</div>';
  return `<details data-ar-box="uncollectibleManager" class="arResultBox arBoxManager" ${open?'open':''} ontoggle="arRememberBoxOpen('uncollectibleManager',this.open)"><summary><span>못 받는 금액 확정 관리</span><span class="arBoxMeta">${entries.length.toLocaleString()}곳${shown.length!==entries.length?` · 조회 ${shown.length}곳`:''}</span></summary><div class="arBoxHint">거래처별 확정금액과 현재 <b>상계 후/확인 후 남은 잔액</b>이 정확히 같을 때만 자동정리 결과에서 제외합니다. 등록삭제하면 현재 잔액이 남아 있는 거래처는 즉시 원래 해당 박스로 돌아갑니다.</div><div class="arBoxSearchWrap"><label>거래처 검색</label><input id="arUncollectibleSearch" class="arBoxSearchInput" type="search" value="${escAttr(arUncollectibleSearchDraft)}" placeholder="거래처코드 · 거래처명 · 사유" oninput="arSetUncollectibleSearchDraft(this.value)" onkeydown="if(event.key==='Enter'){event.preventDefault();arCommitUncollectibleSearch(this)}"><button type="button" class="arBoxSearchBtn" onclick="arCommitUncollectibleSearch(document.getElementById('arUncollectibleSearch'))">검색</button><button type="button" class="arBoxSearchBtn arBoxSearchClear" onclick="arClearUncollectibleSearch()">초기화</button><span class="arBoxSearchCount">${shown.length.toLocaleString()}곳</span></div><div class="arResultBody">${body}</div></details>`;
};
let arUncollectibleSearchDraft=arUncollectibleSearch;
window.arSetUncollectibleSearchDraft=function(value){arUncollectibleSearchDraft=value};
window.arCommitUncollectibleSearch=function(input){
  arUncollectibleSearch=input?input.value:arUncollectibleSearchDraft;
  arUncollectibleSearchDraft=arUncollectibleSearch;
  const view=arCaptureViewPosition();
  renderArResultTable();
  arRestoreViewPosition(view);
};
window.arClearUncollectibleSearch=function(){
  arUncollectibleSearch='';arUncollectibleSearchDraft='';
  const view=arCaptureViewPosition();
  renderArResultTable();
  arRestoreViewPosition(view);
};

// 화면에서 숨긴 열은 엑셀에서도 제외. 박스 검색도 기존 arRowsForBox를 통해 그대로 반영.
arSheetFromRows=function(rows){
  const order=arVisibleColumnOrder(),headers=order.map(k=>arColumnDef(k)?.label||k),data=rows.map(r=>{const o=arExportRowObject(r);return order.map(k=>o[k]??'')});const aoa=[headers,...data],ws=XLSX.utils.aoa_to_sheet(aoa);
  ws['!autofilter']={ref:`A1:${XLSX.utils.encode_col(Math.max(0,headers.length-1))}${Math.max(1,aoa.length)}`};ws['!freeze']={xSplit:0,ySplit:1,topLeftCell:'A2',activePane:'bottomLeft',state:'frozen'};ws['!cols']=order.map(k=>({wch:Math.max(8,Math.round(arColumnWidth(k)/7))}));
  rows.forEach((r,i)=>{if(r.action?.shipStatus!=='X')return;for(let c=0;c<headers.length;c++){const addr=XLSX.utils.encode_cell({r:i+1,c});if(ws[addr])ws[addr].s={...(ws[addr].s||{}),font:{...((ws[addr].s||{}).font||{}),color:{rgb:'FFFF0000'}}};}});return ws;
};

function arCurrentTableLayout(){return {order:[...arColumnOrder()],hidden:[...arHiddenColumns()],widths:{...(arState.columnWidths||arLoadColumnWidths())}}}
function arNormalizeTableLayout(x){
  if(!x||typeof x!=='object')return null;const srcOrder=Array.isArray(x.order)?x.order:[],order=srcOrder.filter(k=>AR_DEFAULT_COLUMN_ORDER.includes(k));for(const k of AR_DEFAULT_COLUMN_ORDER)if(!order.includes(k))order.push(k);const hidden=(Array.isArray(x.hidden)?x.hidden:[]).filter(k=>AR_DEFAULT_COLUMN_ORDER.includes(k));const widths={};for(const k of AR_DEFAULT_COLUMN_ORDER){const n=Number(x.widths?.[k]);if(Number.isFinite(n)&&n>=60&&n<=500)widths[k]=Math.round(n)}return {order,hidden,widths};
}
async function arLoadTablePresets(){
  if(!user)return;try{const snap=await arCol('settings').doc('arTablePresets').get();const d=snap.exists?(snap.data()||{}):{};arTablePresets.preset1=arNormalizeTableLayout(d.preset1);arTablePresets.preset2=arNormalizeTableLayout(d.preset2)}catch(e){console.warn('미수 표 프리셋 불러오기 실패',e)}
}
window.arSaveTablePreset=async function(slot){try{
  if(!user)throw new Error('로그인이 필요합니다.');const label=slot==='preset2'?'설정2':'설정1';if(!confirm(`${label}에 현재 열 순서 · 숨긴 항목 · 열 너비를 저장할까요?\n같은 계정으로 다른 PC에서도 불러올 수 있습니다.`))return;
  const layout=arCurrentTableLayout(),payload={...layout,savedAtMs:Date.now()};arTablePresets[slot]=layout;await arCol('settings').doc('arTablePresets').set({[slot]:payload,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});alert(`${label} 저장 완료`);
}catch(e){alert(e.message||e)}};
window.arApplyTablePreset=async function(slot){try{
  const label=slot==='preset2'?'설정2':'설정1';if(!arTablePresets[slot]&&user)await arLoadTablePresets();const layout=arNormalizeTableLayout(arTablePresets[slot]);if(!layout)throw new Error(`${label}에 저장된 표 설정이 없습니다.`);
  const view=arCaptureViewPosition();arState.columnOrder=[...layout.order];arState.hiddenColumns=[...layout.hidden];arState.columnWidths={...layout.widths};arSaveColumnOrder();arSaveHiddenColumns();arSaveColumnWidths();renderArResultTable();arRestoreViewPosition(view);
}catch(e){alert(e.message||e)}};

// 로그인 후 프리셋을 계정에서 읽어 다른 PC에서도 즉시 적용 가능하게 준비
const _loadArData380=loadArData;
loadArData=async function(){if(user)await arLoadTablePresets();return _loadArData380()};

// 렌더 후 숨긴 항목 숫자 갱신
const _renderArResultTable380=renderArResultTable;
renderArResultTable=function(){_renderArResultTable380();arUpdateHiddenColumnsButton()};


// v3.85: 못 받는 금액 확정 관리에서 거래처를 수기로 직접 등록
function arManualUncollectibleFormHtml(){
  return `<div class="arManualUncollectible">
    <div class="arField"><label>거래처코드</label><input id="arManualUncollectibleCode" type="text" placeholder="거래처코드" onblur="arManualUncollectibleCodeChanged(this.value)"></div>
    <div class="arField"><label>거래처명</label><input id="arManualUncollectibleName" type="text" placeholder="거래처명"></div>
    <div class="arField"><label>못 받는 확정금액</label><input id="arManualUncollectibleAmount" type="text" inputmode="numeric" placeholder="금액"></div>
    <div class="arField arManualReason"><label>사유</label><input id="arManualUncollectibleReason" type="text" placeholder="예: 폐업, 연락두절"></div>
    <button class="btn primary" type="button" onclick="arManualRegisterUncollectible()">수기 등록</button>
  </div>`;
}
window.arManualUncollectibleCodeChanged=function(code){
  code=norm(code);if(!code)return;const r=arWeekRowByCode(code),m=arCustomerMaster(code),setting=arState.customerSettings.get(code)||{},name=r?.name||m?.name||setting.uncollectibleName||'';const el=$('arManualUncollectibleName');if(el&&!norm(el.value)&&name)el.value=name;
};
window.arManualRegisterUncollectible=async function(){try{
  const code=norm($('arManualUncollectibleCode')?.value||''),name=norm($('arManualUncollectibleName')?.value||''),reason=norm($('arManualUncollectibleReason')?.value||''),raw=String($('arManualUncollectibleAmount')?.value||'').replace(/,/g,'').trim(),amount=Number(raw);
  if(!code)throw new Error('거래처코드를 입력해 주세요.');
  if(!Number.isFinite(amount)||amount<=0)throw new Error('못 받는 확정금액을 1원 이상 입력해 주세요.');
  const prev=arState.customerSettings.get(code)||{};
  if(Number(prev.uncollectibleAmount||0)>0&&!confirm('이미 못 받는 금액이 등록된 거래처입니다. 수기 입력값으로 수정할까요?'))return;
  const view=arCaptureViewPosition();
  await saveArCustomerSetting(code,{uncollectibleAmount:Math.round(amount),uncollectibleReason:reason,uncollectibleName:name||prev.uncollectibleName||null,uncollectibleRegisteredAtMs:Date.now()});
  renderArAll();arRestoreViewPosition(view);
}catch(e){alert(e.message||e)}};

// 수기등록 거래처명도 관리목록에서 유지
arUncollectibleManagerHtml=function(){
  const entries=[...arState.customerSettings.entries()].map(([code,x])=>({code,amount:Number(x?.uncollectibleAmount||0),reason:norm(x?.uncollectibleReason||''),name:arWeekRowByCode(code)?.name||arCustomerMaster(code)?.name||norm(x?.uncollectibleName||'')})).filter(x=>Number.isFinite(x.amount)&&x.amount>0).sort((a,b)=>(a.name||a.code).localeCompare((b.name||b.code),'ko'));
  const q=norm(arUncollectibleSearch).toLowerCase(),shown=q?entries.filter(x=>[x.code,x.name,x.reason].map(v=>norm(v).toLowerCase()).some(v=>v.includes(q))):entries,open=arBoxIsOpen('uncollectibleManager');
  const body=shown.length?`<table class="arManagerTable"><thead><tr><th>거래처코드</th><th>거래처명</th><th>못 받는 확정금액</th><th>사유</th><th>현재 상계후잔액</th><th>현재 제외상태</th><th>관리</th></tr></thead><tbody>${shown.map(x=>{const r=arWeekRowByCode(x.code),cur=r?arEffectiveBalance(r):null,match=r&&Math.round(cur)===Math.round(x.amount);return `<tr><td><b>${esc(x.code)}</b></td><td>${esc(x.name||'')}</td><td>${arMoney(x.amount)}</td><td class="arManagerReason">${esc(x.reason||'-')}</td><td>${cur==null?'-':arMoney(cur)}</td><td>${match?'<span class="arUncollectibleTag arUncollectibleMatch">금액 일치 · 자동정리 제외</span>':'금액 불일치'}</td><td><button class="arTinyAction danger" onclick="arClearUncollectible('${escAttr(x.code)}')">등록삭제</button></td></tr>`}).join('')}</tbody></table>`:'<div class="jobEmpty">'+(q?'검색 결과가 없습니다.':'등록된 못 받는 확정금액이 없습니다.')+'</div>';
  return `<details data-ar-box="uncollectibleManager" class="arResultBox arBoxManager" ${open?'open':''} ontoggle="arRememberBoxOpen('uncollectibleManager',this.open)"><summary><span>못 받는 금액 확정 관리</span><span class="arBoxMeta">${entries.length.toLocaleString()}곳${shown.length!==entries.length?` · 조회 ${shown.length}곳`:''}</span></summary><div class="arBoxHint">자동정리 행의 ‘못받음 등록’뿐 아니라 아래에서 거래처를 직접 수기로 등록할 수 있습니다. 거래처별 확정금액과 현재 <b>상계 후/확인 후 남은 잔액</b>이 정확히 같을 때만 자동정리 결과에서 제외합니다.</div>${arManualUncollectibleFormHtml()}<div class="arBoxSearchWrap"><label>거래처 검색</label><input id="arUncollectibleSearch" class="arBoxSearchInput" type="search" value="${escAttr(arUncollectibleSearchDraft)}" placeholder="거래처코드 · 거래처명 · 사유" oninput="arSetUncollectibleSearchDraft(this.value)" onkeydown="if(event.key==='Enter'){event.preventDefault();arCommitUncollectibleSearch(this)}"><button type="button" class="arBoxSearchBtn" onclick="arCommitUncollectibleSearch(document.getElementById('arUncollectibleSearch'))">검색</button><button type="button" class="arBoxSearchBtn arBoxSearchClear" onclick="arClearUncollectibleSearch()">초기화</button><span class="arBoxSearchCount">${shown.length.toLocaleString()}곳</span></div><div class="arResultBody">${body}</div></details>`;
};



/* ===== v3.90 현금대납/잔돈 거래처: 1,000원 미만 양수 잔액 자동제외 ===== */
const AR_SMALL_CARRY_THRESHOLD=1000;
if(!AR_COLUMNS.some(x=>x.key==='smallCarry')){
  AR_COLUMNS.push({key:'smallCarry',label:'1천미만 이월',filter:'smallCarry',action:true});
  AR_DEFAULT_COLUMN_ORDER.push('smallCarry');
  AR_DEFAULT_WIDTHS.smallCarry=150;
}
function arSmallCarrySetting(code){return arState.customerSettings.get(norm(code))||{}}
function arSmallCarryEnabled(code){return !!arSmallCarrySetting(code).smallCarryEnabled}
function arSmallCarryBalance(r){return Math.round(Number(arEffectiveBalance(r)||0))}
function arSmallCarryHasPriorityAction(r){
  const a=r.action||{};
  if(a.reviewStatus==='need'||a.reviewStatus==='done')return true;
  if(a.shipStatus==='X')return true;
  if(arOffsetPartnerCode(r.code))return true;
  return false;
}
function arSmallCarryShouldHide(r){
  if(!arSmallCarryEnabled(r.code))return false;
  const bal=arSmallCarryBalance(r);
  // 사용자가 앞서 요청한 0원/마이너스 보존 규칙은 그대로 유지한다.
  // 현금대납 잔돈 자동제외는 양수 1~999원에만 적용한다.
  return bal>0&&bal<AR_SMALL_CARRY_THRESHOLD&&!arSmallCarryHasPriorityAction(r);
}
function arSmallCarryStatusText(r){
  const bal=arSmallCarryBalance(r);
  if(!arSmallCarryEnabled(r.code))return '미등록';
  if(arSmallCarryHasPriorityAction(r))return '등록됨 · 확인/출고X/상계 우선';
  if(bal>0&&bal<AR_SMALL_CARRY_THRESHOLD)return '등록됨 · 이번주 자동제외';
  if(bal>=AR_SMALL_CARRY_THRESHOLD)return '등록됨 · 1,000원 이상 표시';
  return '등록됨 · 0원/마이너스는 표시';
}
function arSmallCarryCell(r){
  const on=arSmallCarryEnabled(r.code),bal=arSmallCarryBalance(r);
  if(on){
    const state=(bal>0&&bal<AR_SMALL_CARRY_THRESHOLD&&!arSmallCarryHasPriorityAction(r))?'1~999원 자동제외':'등록됨';
    return `<span class="arInlineCell"><span class="arUncollectibleTag" title="현금대납/잔돈 거래처 · 양수 1~999원일 때만 자동정리에서 제외">${esc(state)}</span><button class="arTinyAction danger" type="button" onclick="arClearSmallCarry('${escAttr(r.code)}')">해제</button></span>`;
  }
  return `<button class="arTinyAction" type="button" onclick="arRegisterSmallCarry('${escAttr(r.code)}')">1천미만 제외 등록</button>`;
}
window.arRegisterSmallCarry=async function(code){try{
  code=norm(code);if(!code)return;
  if(!confirm('이 거래처를 ‘1,000원 미만 이월 허용’ 거래처로 등록할까요?\n\n앞으로 양수 미수잔액이 1~999원일 때는 자동정리 결과에서 제외합니다.\n0원·마이너스 잔액은 상계 확인을 위해 기존 소액/마이너스 박스에 계속 표시합니다.'))return;
  const view=arCaptureViewPosition();
  await saveArCustomerSetting(code,{smallCarryEnabled:true,smallCarryThreshold:AR_SMALL_CARRY_THRESHOLD,smallCarryRegisteredAtMs:Date.now()});
  renderArAll();arRestoreViewPosition(view);
}catch(e){alert(e.message||e)}};
window.arClearSmallCarry=async function(code){try{
  code=norm(code);if(!code)return;
  if(!confirm('이 거래처의 ‘1,000원 미만 이월 허용’ 등록을 해제할까요?\n현재 잔액 조건에 맞는 자동정리 박스로 즉시 다시 표시됩니다.'))return;
  const view=arCaptureViewPosition();
  await saveArCustomerSetting(code,{smallCarryEnabled:false,smallCarryThreshold:null,smallCarryRegisteredAtMs:null});
  renderArAll();arRestoreViewPosition(view);
}catch(e){alert(e.message||e)}};

const _arPlainValue390=arPlainValue;
arPlainValue=function(r,key){
  if(key==='smallCarry')return arSmallCarryStatusText(r);
  return _arPlainValue390(r,key);
};
const _arCellHtml390=arCellHtml;
arCellHtml=function(r,key,boxKey){
  if(key==='smallCarry')return arSmallCarryCell(r);
  return _arCellHtml390(r,key,boxKey);
};
const _arExportRowObject390=arExportRowObject;
arExportRowObject=function(r){
  const o=_arExportRowObject390(r);o.smallCarry=arSmallCarryStatusText(r);return o;
};

// 1,000원 미만 이월 허용 거래처는 주간 raw 기록에는 남겨 이력은 보존하되,
// 양수 1~999원일 때만 화면/엑셀 자동정리 대상에서 빼고 관리목록에서 확인한다.
arGroupRows=function(){
  const groups={warehouse:[],warehouseSample:[],scheduled:[],nampyeonghwa:[],nampyeonghwaSample:[],shinsang:[],low:[],review:[],excludedUncollectible:[],excludedSmallCarry:[]};
  for(const r of arState.weekRows||[]){
    r.action=arState.actions.get(norm(r.code))||r.action||{};
    if(r.carriedOnly&&r.action?.reviewStatus==='need'){groups.review.push(r);continue;}
    if(arUncollectibleMatches(r)){groups.excludedUncollectible.push(r);continue;}
    if(arReviewRouteToBox(r)){groups.review.push(r);continue;}
    if(arSmallCarryShouldHide(r)){groups.excludedSmallCarry.push(r);continue;}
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
};
renderArSummary=function(){
  const groups=arGroupRows(),rows=['warehouse','warehouseSample','scheduled','nampyeonghwa','nampyeonghwaSample','shinsang','low','review'].flatMap(k=>groups[k]);
  const resolved=rows.filter(r=>arIsResolved(r)).length;
  if($('arSumCount'))$('arSumCount').textContent=`${rows.length.toLocaleString()}곳`;
  if($('arSumBalance'))$('arSumBalance').textContent=arMoney(rows.reduce((s,x)=>s+Math.max(0,Number(arEffectiveBalance(x)||0)),0));
  if($('arSumResolved'))$('arSumResolved').textContent=`${resolved.toLocaleString()}곳`;
};

let arSmallCarrySearch='',arSmallCarrySearchDraft='';
window.arSetSmallCarrySearchDraft=function(value){arSmallCarrySearchDraft=value};
window.arCommitSmallCarrySearch=function(input){arSmallCarrySearch=input?input.value:arSmallCarrySearchDraft;arSmallCarrySearchDraft=arSmallCarrySearch;const view=arCaptureViewPosition();renderArResultTable();arRestoreViewPosition(view)};
window.arClearSmallCarrySearch=function(){arSmallCarrySearch='';arSmallCarrySearchDraft='';const view=arCaptureViewPosition();renderArResultTable();arRestoreViewPosition(view)};
function arSmallCarryManagerHtml(){
  const entries=[...arState.customerSettings.entries()].map(([code,x])=>({code,enabled:!!x?.smallCarryEnabled,name:arWeekRowByCode(code)?.name||arCustomerMaster(code)?.name||'',jangkiName:arWeekRowByCode(code)?.jangkiName||''})).filter(x=>x.enabled).sort((a,b)=>(a.name||a.code).localeCompare((b.name||b.code),'ko'));
  const q=norm(arSmallCarrySearch).toLowerCase(),shown=q?entries.filter(x=>[x.code,x.name,x.jangkiName].map(v=>norm(v).toLowerCase()).some(v=>v.includes(q))):entries,open=arBoxIsOpen('smallCarryManager');
  const body=shown.length?`<table class="arManagerTable"><thead><tr><th>거래처코드</th><th>거래처명</th><th>현재 잔액</th><th>적용상태</th><th>관리</th></tr></thead><tbody>${shown.map(x=>{const r=arWeekRowByCode(x.code),bal=r?arSmallCarryBalance(r):null,state=r?arSmallCarryStatusText(r):'현재 정리기록 미등장';return `<tr><td><b>${esc(x.code)}</b></td><td>${esc(x.name||'')}${x.jangkiName?`<br><span class="small">(${esc(x.jangkiName)})</span>`:''}</td><td>${bal==null?'-':arMoney(bal)}</td><td>${esc(state)}</td><td><button class="arTinyAction danger" type="button" onclick="arClearSmallCarry('${escAttr(x.code)}')">등록해제</button></td></tr>`}).join('')}</tbody></table>`:`<div class="jobEmpty">${q?'검색 결과가 없습니다.':'등록된 1,000원 미만 이월 허용 거래처가 없습니다. 자동정리 행의 ‘1천미만 이월’ 항목에서 한 번만 등록하면 됩니다.'}</div>`;
  return `<details data-ar-box="smallCarryManager" class="arResultBox arBoxManager" ${open?'open':''} ontoggle="arRememberBoxOpen('smallCarryManager',this.open)"><summary><span>1,000원 미만 이월 허용 거래처 관리</span><span class="arBoxMeta">${entries.length.toLocaleString()}곳${shown.length!==entries.length?` · 조회 ${shown.length}곳`:''}</span></summary><div class="arBoxHint">현금대납처럼 500원·900원 등의 잔돈이 다음 판매 때 합쳐져 입금되는 거래처용입니다. <b>양수 잔액 1~999원일 때만</b> 자동정리 결과에서 제외하고, 1,000원 이상이면 다시 정상 자동정리에 표시합니다. 0원·마이너스는 상계 확인을 위해 기존 소액/마이너스 박스에 유지합니다.</div><div class="arBoxSearchWrap"><label>거래처 검색</label><input class="arBoxSearchInput" type="search" value="${escAttr(arSmallCarrySearchDraft)}" placeholder="거래처코드 · 거래처명" oninput="arSetSmallCarrySearchDraft(this.value)" onkeydown="if(event.key==='Enter'){event.preventDefault();arCommitSmallCarrySearch(this)}"><button type="button" class="arBoxSearchBtn" onclick="arCommitSmallCarrySearch(this.previousElementSibling)">검색</button><button type="button" class="arBoxSearchBtn arBoxSearchClear" onclick="arClearSmallCarrySearch()">초기화</button><span class="arBoxSearchCount">${shown.length.toLocaleString()}곳</span></div><div class="arResultBody">${body}</div></details>`;
}
renderArResultTable=function(){
  const box=$('arResultTable');if(!box)return;
  if(!(arState.weekRows||[]).length){box.innerHTML='<div class="jobEmpty">미수 자동정리를 실행하면 결과가 표시됩니다.</div>'+arUncollectibleManagerHtml()+arSmallCarryManagerHtml();arUpdateHiddenColumnsButton();return;}
  const groups=arGroupRows();
  box.innerHTML=AR_BOX_DEFS.map(d=>arBoxHtml(d,groups[d.key]||[])).join('')+arUncollectibleManagerHtml()+arSmallCarryManagerHtml();
  arUpdateHiddenColumnsButton();
};


/* ===== v3.91 미수관리: 마지막입금일 / 미수시작일 / SAMPLE 수동 수정 ===== */
function arManualFieldValue(r,field){
  const a=r?.action||{};
  if(field==='lastPayment')return norm(a.manualLastPayment||'');
  if(field==='outstanding')return a.manualOutstanding==null?'':String(a.manualOutstanding);
  if(field==='sample')return a.manualSample==null?'':String(a.manualSample);
  return '';
}
function arHasManualField(r,field){
  const a=r?.action||{};
  if(field==='lastPayment')return !!norm(a.manualLastPayment||'');
  if(field==='outstanding')return a.manualOutstanding!=null&&String(a.manualOutstanding)!=='';
  if(field==='sample')return a.manualSample!=null&&String(a.manualSample)!=='';
  return false;
}
function arDisplayLastPaymentYmd(r){
  const manual=ymd(r?.action?.manualLastPayment||''),automatic=ymd(r?.lastPayment||'');
  // 자동원본의 양수 입금이 더 최신이면 자동값을 우선한다. 저장된 수기값은 보존.
  return automatic&&(!manual||automatic>=manual)?automatic:manual;
}
function arDisplayOutstanding(r){return arHasManualField(r,'outstanding')?String(r.action.manualOutstanding):String(r.outstandingLabel||'')}
function arDisplaySampleText(r){
  if(arHasManualField(r,'sample'))return String(r.action.manualSample);
  return r.sampleMatch?`${arSampleDateLabel(r.sampleMatch)} · ${arMoney(Number(r.sampleMatch.amount||0))}`:'';
}
function arEditCurrentValue(r,field){
  if(field==='lastPayment'){const y=arDisplayLastPaymentYmd(r);return y?arShortDate(y):''}
  if(field==='outstanding')return arDisplayOutstanding(r);
  if(field==='sample')return arDisplaySampleText(r);
  return '';
}
function arParseFlexibleDateV454(raw){
  let t=String(raw||'').trim();
  if(!t)return '';
  const base=ymd(arState.activeWeek||'')||ymd(new Date())||'';
  const fallbackYear=base?base.slice(0,4):String(new Date().getFullYear());

  t=t.replace(/\s+/g,'').replace(/[.]/g,'/').replace(/-/g,'/');
  let y='',m='',d='';

  let mm=t.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if(mm){y=mm[1];m=mm[2];d=mm[3]}
  else{
    mm=t.match(/^(\d{1,2})\/(\d{1,2})$/);
    if(mm){y=fallbackYear;m=mm[1];d=mm[2]}
    else if(/^\d{8}$/.test(t)){y=t.slice(0,4);m=t.slice(4,6);d=t.slice(6,8)}
    else if(/^\d{3,4}$/.test(t)){
      y=fallbackYear;
      if(t.length===3){m=t.slice(0,1);d=t.slice(1)}
      else{m=t.slice(0,2);d=t.slice(2)}
    }else return null;
  }

  const yy=Number(y),mo=Number(m),dd=Number(d);
  if(!Number.isInteger(yy)||!Number.isInteger(mo)||!Number.isInteger(dd)||mo<1||mo>12||dd<1||dd>31)return null;
  const dt=new Date(yy,mo-1,dd);
  if(dt.getFullYear()!==yy||dt.getMonth()!==mo-1||dt.getDate()!==dd)return null;
  return `${String(yy).padStart(4,'0')}${String(mo).padStart(2,'0')}${String(dd).padStart(2,'0')}`;
}
window.arBeginFieldEdit=function(ev,code,field){
  ev?.preventDefault?.();ev?.stopPropagation?.();
  const host=ev?.currentTarget;if(!host||host.dataset.editing==='1')return;
  const r=arWeekRowByCode(code);if(!r)return;
  host.dataset.editing='1';
  const before=host.innerHTML,view=arCaptureViewPosition();
  const input=document.createElement('input');input.className='arInlineEditInput';input.type='text';input.value=arEditCurrentValue(r,field);input.autocomplete='off';
  if(field==='lastPayment'){input.placeholder='예: 10/13';input.inputMode='numeric'}
  if(field==='outstanding')input.placeholder='예: 9/6~';
  if(field==='sample')input.placeholder='예: 9/6 · 50,000원';
  host.innerHTML='';host.appendChild(input);input.focus();if(input.type==='text')input.select();
  let finished=false,cancelled=false;
  const cancel=()=>{if(finished)return;finished=true;cancelled=true;host.innerHTML=before;delete host.dataset.editing;arRestoreViewPosition(view)};
  const commit=async()=>{if(finished)return;finished=true;const raw=input.value;let patch={};
    if(field==='lastPayment'){
      const parsed=arParseFlexibleDateV454(raw);
      if(parsed===null){finished=false;alert('날짜를 10/13 또는 2026/10/13 형식으로 입력해 주세요.');input.focus();input.select();return}
      patch={manualLastPayment:parsed||null,manualLastPaymentAtMs:parsed?Date.now():null};
    }
    else if(field==='outstanding')patch={manualOutstanding:raw.trim()||null,manualOutstandingAtMs:raw.trim()?Date.now():null};
    else if(field==='sample')patch={manualSample:raw.trim()||null,manualSampleAtMs:raw.trim()?Date.now():null};
    try{await saveArAction(code,patch);if(field==='outstanding'&&raw.trim())arRememberOutstandingMemo(code,raw.trim(),arState.activeWeek)}catch(e){host.innerHTML=before;delete host.dataset.editing;alert(e.message||e)}
  };
  input.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Enter'){e.preventDefault();input.blur()}else if(e.key==='Escape'){e.preventDefault();cancel()}});
  input.addEventListener('mousedown',e=>e.stopPropagation());input.addEventListener('dblclick',e=>e.stopPropagation());
  input.addEventListener('blur',()=>{if(!cancelled)commit()},{once:true});
};

let arSampleClickTimer=null;
window.arSampleSingleClick=function(ev,code){
  ev?.preventDefault?.();ev?.stopPropagation?.();
  if(ev?.detail>1)return;
  if(arSampleClickTimer)clearTimeout(arSampleClickTimer);
  arSampleClickTimer=setTimeout(()=>{arSampleClickTimer=null;arToggleSampleDetail(code)},300);
};
window.arSampleDoubleClick=function(ev,code){
  if(arSampleClickTimer){clearTimeout(arSampleClickTimer);arSampleClickTimer=null;}
  arBeginFieldEdit(ev,code,'sample');
};

// 기존 SAMPLE 단일클릭 상세보기는 유지하고, 더블클릭 때만 값 수정
arSampleCell=function(r){
  const text=arDisplaySampleText(r),x=r.sampleMatch,open=!!arState.sampleExpanded?.[r.code],details=arSampleDetailsForRow(r);let detail='';
  if(open){detail=`<div class="arSampleDetail">${details.length?details.map(d=>{const n=Number(d.amount||0),cls=n<0?'neg':'pos',kind=n<0?'반품':'판매';return `<div class="arSampleDetailRow"><span>${esc(arShortDate(d.date)||d.date)}${d.seq?` · No.${esc(d.seq)}`:''} · ${kind}</span><b class="${cls}">${n>0?'+':''}${esc(arMoney(n))}</b></div>`}).join(''):'<div>상세 SAMPLE 거래를 찾지 못했습니다.</div>'}</div>`}
  const general=x&&Number(x.generalAmount||0)>0?` <span class="small">· 일반미수 ${esc(arMoney(x.generalAmount))} 포함</span>`:'';
  return `<span><span class="arSampleToggle arSampleEditableBtn${arHasManualField(r,'sample')?' manual':''}" role="button" tabindex="0" title="한 번 클릭: SAMPLE 상세 · 더블클릭: 값 수정" onclick="arSampleSingleClick(event,'${escAttr(r.code)}')" ondblclick="arSampleDoubleClick(event,'${escAttr(r.code)}')">${esc(text||'-')} ${open?'▲':'▼'}</span>${general}${detail}</span>`;
};

const _arPlainValue391=arPlainValue;
arPlainValue=function(r,key){
  if(key==='lastPayment')return arDisplayLastPaymentYmd(r);
  if(key==='outstanding')return arDisplayOutstanding(r);
  if(key==='sample')return arDisplaySampleText(r)||'없음';
  return _arPlainValue391(r,key);
};
const _arCellHtml391=arCellHtml;
arCellHtml=function(r,key,boxKey){
  if(key==='lastPayment'){
    const y=arDisplayLastPaymentYmd(r),txt=y?arShortDateWeekday(y):'-';
    const manual=ymd(r?.action?.manualLastPayment||''),automatic=ymd(r?.lastPayment||''),different=!!(manual&&automatic&&manual!==automatic),autoNewer=!!(different&&automatic>manual);
    const source=autoNewer?'자동갱신':manual&&manual>=automatic?'수기':'자동';
    const hint=`${source} · 원본입금 ${automatic?arShortDate(automatic):'없음'} · 기존 수기 ${manual?arShortDate(manual):'없음'} · 더블클릭하여 수정`;
    return `<span class="arEditableValue${manual&&!autoNewer?' manual':''}" title="${escAttr(hint)}" ondblclick="arBeginFieldEdit(event,'${escAttr(r.code)}','lastPayment')">${esc(txt)}</span>${different?`<span class="arManualBadge" title="${escAttr(hint)}">${autoNewer?'자동갱신':'수기·불일치'}</span>`:''}`;
  }
  if(key==='outstanding'){
    const txt=arDisplayOutstanding(r)||'-';
    const manual=String(r?.action?.manualOutstanding||'').trim(),automatic=String(r?.outstandingLabel||'').trim();
    // v4.87: 12/28 과 12/28~ 는 의미가 다른 값이므로 ~를 지우지 않고 비교한다.
    const clean=v=>String(v||'').trim().replace(/～/g,'~').replace(/\s+/g,'');
    const different=!!(manual&&automatic&&clean(manual)!==clean(automatic));
    const hint=`미수시작일 · 자동 추정: ${automatic||'없음'} · 수기기록: ${manual||'없음'} · 잔액파일 기준으로 재계산`;
    return `<span class="arEditableValue${manual?' manual':''}" title="${escAttr(hint)}" ondblclick="arBeginFieldEdit(event,'${escAttr(r.code)}','outstanding')">${esc(txt)}</span>${different?`<span class="arManualBadge" title="${escAttr(hint)}">자동 ${esc(automatic)}</span>`:''}`;
  }
  if(key==='sample')return arSampleCell(r);
  return _arCellHtml391(r,key,boxKey);
};
const _arExportRowObject391=arExportRowObject;
arExportRowObject=function(r){
  const o=_arExportRowObject391(r),y=arDisplayLastPaymentYmd(r);
  o.lastPayment=y?arShortDateWeekday(y):'';o.outstanding=arDisplayOutstanding(r)||'';o.sample=arDisplaySampleText(r)||'';return o;
};


/* ===== v3.93 미수시작일: 이전 주 수기입력값 선택 ===== */
arState.outstandingMemoHistory=new Map();
let arOutstandingHistoryPopup=null;
function arRememberOutstandingMemo(code,value,weekKey,atMs=Date.now()){
  code=norm(code);value=norm(value);weekKey=norm(weekKey);if(!code||!value)return;
  if(!(arState.outstandingMemoHistory instanceof Map))arState.outstandingMemoHistory=new Map();
  const arr=arState.outstandingMemoHistory.get(code)||[];
  const next=[{value,weekKey,atMs:Number(atMs||0)},...arr.filter(x=>!(norm(x.value)===value&&norm(x.weekKey)===weekKey))]
    .sort((a,b)=>String(b.weekKey||'').localeCompare(String(a.weekKey||''))||Number(b.atMs||0)-Number(a.atMs||0));
  arState.outstandingMemoHistory.set(code,next);
}
async function arLoadOutstandingMemoHistory(){
  arState.outstandingMemoHistory=new Map();if(!user)return;
  let snap;
  try{snap=await arCol('arWeekActions').where('manualOutstandingAtMs','>',0).get()}
  catch(e){console.warn('미수시작일 수기값 전용조회 실패 · 전체 actions에서 보완',e);snap=await arCol('arWeekActions').get()}
  for(const d of snap.docs){const x=d.data()||{},value=norm(x.manualOutstanding||'');if(!value)continue;arRememberOutstandingMemo(norm(x.code||''),value,norm(x.weekKey||''),Number(x.manualOutstandingAtMs||x.updatedAtMs||0))}
}
function arOutstandingHistoryOptions(code){
  const active=String(arState.activeWeek||'');const arr=(arState.outstandingMemoHistory instanceof Map?arState.outstandingMemoHistory.get(norm(code)):null)||[],seen=new Set(),out=[];
  for(const x of arr){if(active&&String(x.weekKey||'')>=active)continue;const v=norm(x.value);if(!v||seen.has(v))continue;seen.add(v);out.push(x)}
  return out;
}
function arCloseOutstandingHistory(){if(arOutstandingHistoryPopup){arOutstandingHistoryPopup.remove();arOutstandingHistoryPopup=null}document.querySelectorAll('.arOutstandingHistoryBtn.active').forEach(x=>x.classList.remove('active'))}
window.arOpenOutstandingHistory=function(ev,code){
  ev?.preventDefault?.();ev?.stopPropagation?.();const btn=ev?.currentTarget,opts=arOutstandingHistoryOptions(code);arCloseOutstandingHistory();if(!opts.length)return;
  btn?.classList.add('active');const pop=document.createElement('div');pop.className='arOutstandingHistoryPopup';arOutstandingHistoryPopup=pop;
  const r=arWeekRowByCode(code),auto=String(r?.outstandingLabel||'');
  pop.innerHTML=`<div class="arOutstandingHistoryTitle">이전 수기입력</div>${opts.map(x=>`<button type="button" class="arOutstandingHistoryItem" data-value="${escAttr(x.value)}"><b>${esc(x.value)}</b><small>${x.weekKey?esc(arShortDate(x.weekKey))+' 정리':''}</small></button>`).join('')}${auto?`<div class="arOutstandingHistoryAuto"><button type="button" class="arOutstandingHistoryItem" data-auto="1"><b>자동값으로 복귀</b><small>${esc(auto)}</small></button></div>`:''}`;
  document.body.appendChild(pop);const rect=btn.getBoundingClientRect(),pw=pop.offsetWidth||220,ph=pop.offsetHeight||160;let left=Math.min(rect.left,window.innerWidth-pw-8),top=rect.bottom+4;if(top+ph>window.innerHeight-8)top=Math.max(8,rect.top-ph-4);pop.style.left=Math.max(8,left)+'px';pop.style.top=top+'px';
  pop.querySelectorAll('[data-value]').forEach(el=>el.addEventListener('click',async e=>{e.preventDefault();e.stopPropagation();const value=el.getAttribute('data-value')||'';arCloseOutstandingHistory();try{await saveArAction(code,{manualOutstanding:value,manualOutstandingAtMs:Date.now()});arRememberOutstandingMemo(code,value,arState.activeWeek)}catch(err){alert(err.message||err)}}));
  const autoBtn=pop.querySelector('[data-auto]');if(autoBtn)autoBtn.addEventListener('click',async e=>{e.preventDefault();e.stopPropagation();arCloseOutstandingHistory();try{await saveArAction(code,{manualOutstanding:null,manualOutstandingAtMs:null})}catch(err){alert(err.message||err)}});
  setTimeout(()=>document.addEventListener('mousedown',arOutstandingHistoryOutside,{once:true}),0);
};
function arOutstandingHistoryOutside(e){if(arOutstandingHistoryPopup&&arOutstandingHistoryPopup.contains(e.target)){setTimeout(()=>document.addEventListener('mousedown',arOutstandingHistoryOutside,{once:true}),0);return}arCloseOutstandingHistory()}

const _arCellHtml393=arCellHtml;
arCellHtml=function(r,key,boxKey){
  if(key==='outstanding'){
    const txt=arDisplayOutstanding(r)||'-',opts=arOutstandingHistoryOptions(r.code),arrow=opts.length?`<button type="button" class="arOutstandingHistoryBtn" title="이전 수기입력 ${opts.length}개" onclick="arOpenOutstandingHistory(event,'${escAttr(r.code)}')">▼</button>`:'';
    return `<span class="arOutstandingWrap"><span class="arEditableValue${arHasManualField(r,'outstanding')?' manual':''}" title="더블클릭해서 미수시작일 수정 · 빈값 저장 시 자동값 복귀" ondblclick="arBeginFieldEdit(event,'${escAttr(r.code)}','outstanding')">${esc(txt)}</span>${arrow}</span>`;
  }
  return _arCellHtml393(r,key,boxKey);
};


/* ===== v3.92 못 받는 금액 확정 관리: 기존 등록 사유 바로 수정 ===== */
window.arBeginUncollectibleReasonEdit=function(ev,code,host){
  ev?.preventDefault?.();ev?.stopPropagation?.();
  host=host||ev?.currentTarget;if(!host||host.dataset.editing==='1')return;
  code=norm(code);const setting=arState.customerSettings.get(code)||{};
  host.dataset.editing='1';const before=host.innerHTML,view=arCaptureViewPosition();
  const input=document.createElement('input');input.type='text';input.className='arManagerReasonInput';input.value=norm(setting.uncollectibleReason||'');input.placeholder='사유 입력';input.autocomplete='off';
  host.innerHTML='';host.appendChild(input);input.focus();input.select();
  let finished=false,cancelled=false;
  const cancel=()=>{if(finished)return;finished=true;cancelled=true;host.innerHTML=before;delete host.dataset.editing;arRestoreViewPosition(view)};
  const commit=async()=>{if(finished)return;finished=true;const reason=norm(input.value);
    try{await saveArCustomerSetting(code,{uncollectibleReason:reason});renderArAll();arRestoreViewPosition(view)}
    catch(e){host.innerHTML=before;delete host.dataset.editing;arRestoreViewPosition(view);alert(e.message||e)}
  };
  input.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Enter'){e.preventDefault();input.blur()}else if(e.key==='Escape'){e.preventDefault();cancel()}});
  input.addEventListener('mousedown',e=>e.stopPropagation());input.addEventListener('dblclick',e=>e.stopPropagation());
  input.addEventListener('blur',()=>{if(!cancelled)commit()},{once:true});
};
window.arEditUncollectibleReasonFromButton=function(ev,code,btn){
  ev?.preventDefault?.();ev?.stopPropagation?.();const cell=btn?.closest('tr')?.querySelector('.arManagerReasonEditable');if(cell)arBeginUncollectibleReasonEdit(ev,code,cell);
};

// 최종 못받음 관리 렌더: 사유 셀 더블클릭 + 사유 수정 버튼
arUncollectibleManagerHtml=function(){
  const entries=[...arState.customerSettings.entries()].map(([code,x])=>({code,amount:Number(x?.uncollectibleAmount||0),reason:norm(x?.uncollectibleReason||''),name:arWeekRowByCode(code)?.name||arCustomerMaster(code)?.name||norm(x?.uncollectibleName||'')})).filter(x=>Number.isFinite(x.amount)&&x.amount>0).sort((a,b)=>(a.name||a.code).localeCompare((b.name||b.code),'ko'));
  const q=norm(arUncollectibleSearch).toLowerCase(),shown=q?entries.filter(x=>[x.code,x.name,x.reason].map(v=>norm(v).toLowerCase()).some(v=>v.includes(q))):entries,open=arBoxIsOpen('uncollectibleManager');
  const body=shown.length?`<table class="arManagerTable"><thead><tr><th>거래처코드</th><th>거래처명</th><th>못 받는 확정금액</th><th>사유</th><th>현재 상계후잔액</th><th>현재 제외상태</th><th>관리</th></tr></thead><tbody>${shown.map(x=>{const r=arWeekRowByCode(x.code),cur=r?arEffectiveBalance(r):null,match=r&&Math.round(cur)===Math.round(x.amount);return `<tr><td><b>${esc(x.code)}</b></td><td>${esc(x.name||'')}</td><td>${arMoney(x.amount)}</td><td class="arManagerReason arManagerReasonEditable" title="더블클릭해서 사유 수정" ondblclick="arBeginUncollectibleReasonEdit(event,'${escAttr(x.code)}',this)">${esc(x.reason||'-')}</td><td>${cur==null?'-':arMoney(cur)}</td><td>${match?'<span class="arUncollectibleTag arUncollectibleMatch">금액 일치 · 자동정리 제외</span>':'금액 불일치'}</td><td><span class="arInlineCell"><button class="arTinyAction" type="button" onclick="arEditUncollectibleReasonFromButton(event,'${escAttr(x.code)}',this)">사유 수정</button><button class="arTinyAction danger" type="button" onclick="arClearUncollectible('${escAttr(x.code)}')">등록삭제</button></span></td></tr>`}).join('')}</tbody></table>`:'<div class="jobEmpty">'+(q?'검색 결과가 없습니다.':'등록된 못 받는 확정금액이 없습니다.')+'</div>';
  return `<details data-ar-box="uncollectibleManager" class="arResultBox arBoxManager" ${open?'open':''} ontoggle="arRememberBoxOpen('uncollectibleManager',this.open)"><summary><span>못 받는 금액 확정 관리</span><span class="arBoxMeta">${entries.length.toLocaleString()}곳${shown.length!==entries.length?` · 조회 ${shown.length}곳`:''}</span></summary><div class="arBoxHint">자동정리 행의 ‘못받음 등록’뿐 아니라 아래에서 거래처를 직접 수기로 등록할 수 있습니다. 이미 등록된 거래처의 <b>사유 칸을 더블클릭</b>하거나 ‘사유 수정’을 누르면 사유를 바로 수정할 수 있습니다.</div>${arManualUncollectibleFormHtml()}<div class="arBoxSearchWrap"><label>거래처 검색</label><input id="arUncollectibleSearch" class="arBoxSearchInput" type="search" value="${escAttr(arUncollectibleSearchDraft)}" placeholder="거래처코드 · 거래처명 · 사유" oninput="arSetUncollectibleSearchDraft(this.value)" onkeydown="if(event.key==='Enter'){event.preventDefault();arCommitUncollectibleSearch(this)}"><button type="button" class="arBoxSearchBtn" onclick="arCommitUncollectibleSearch(document.getElementById('arUncollectibleSearch'))">검색</button><button type="button" class="arBoxSearchBtn arBoxSearchClear" onclick="arClearUncollectibleSearch()">초기화</button><span class="arBoxSearchCount">${shown.length.toLocaleString()}곳</span></div><div class="arResultBody">${body}</div></details>`;
};


/* ===== v3.98 미수해소: 정리 기준일 이후 입금 + 반품 자동판정 ===== */
function arResolutionProgress(code,cutoff,target,through='99999999'){
  code=norm(code);target=Math.max(0,Math.round(Number(target||0)));
  const events=[];
  for(const x of arState.payments||[]){
    if(norm(x.code)!==code||!x.date||x.date<=cutoff||x.date>through)continue;
    const amount=Math.max(0,Math.round(Number(x.amount||0)));if(!amount)continue;
    events.push({date:x.date,key:String(x.key||''),kind:'payment',amount});
  }
  for(const x of arState.sales||[]){
    if(norm(x.code)!==code||!x.date||x.date<=cutoff||x.date>through)continue;
    const raw=Math.round(Number(x.amount||0));if(raw>=0)continue;
    events.push({date:x.date,key:String(x.key||''),kind:'return',amount:Math.abs(raw)});
  }
  events.sort((a,b)=>a.date.localeCompare(b.date)||String(a.key).localeCompare(String(b.key))||a.kind.localeCompare(b.kind));
  let paymentTotal=0,returnTotal=0,total=0,completedDate='';
  for(const e of events){
    if(e.kind==='payment')paymentTotal+=e.amount;else returnTotal+=e.amount;
    total+=e.amount;
    if(!completedDate&&target>0&&total>=target)completedDate=e.date;
  }
  const cause=paymentTotal>0&&returnTotal>0?'입금+반품':paymentTotal>0?'입금':returnTotal>0?'반품':'';
  return {paymentTotal:Math.round(paymentTotal),returnTotal:Math.round(returnTotal),total:Math.round(total),completedDate,cause,events};
}
