/* js/26-menu-tabs.js — 메뉴 패널 · 작업 탭 시스템(탭 전환/접기/순서)
   구 index.html 인라인 스크립트 L10920~L11709 (실행 순서 유지용 파일) */
function menuPanelWorkTab(panel){return (panel&&panel.dataset&&panel.dataset.workTab)||'sales'}
function menuPanelSalesSub(panel){return (panel&&panel.dataset&&panel.dataset.salesSubTab)||'daily'}
function isMenuPanelVisibleInTab(panel,tab,sub){
  if(menuPanelWorkTab(panel)!==tab)return false;
  if(tab!=='sales')return true;
  const s=sub||activeSalesSubTab;
  return s==='all'||menuPanelSalesSub(panel)===s;
}
function syncSalesSubTabButtons(){
  document.querySelectorAll('[data-sub-tab]').forEach(btn=>{
    btn.classList.toggle('active',btn.dataset.subTab===activeSalesSubTab);
  });
}
function applySalesSubTab(sub,save=true){
  activeSalesSubTab=SALES_SUB_TABS.includes(sub)?sub:'daily';
  if(save){try{localStorage.setItem(SALES_SUB_TAB_KEY,activeSalesSubTab)}catch(e){}}
  applySalesTabVisibility();
  /* 재고관리 보정(매출 수동 추가) 적요 → 판매 적요(r[16])·현금영수증 원 적요 연결을 다시 적용·표시 */
  try{if(typeof invAdjRefreshSalesSummaryLink==='function')invAdjRefreshSalesSummaryLink();}catch(e){}
}
function applySalesTabVisibility(){
  const onSales=activeWorkTab==='sales';
  const showDaily=onSales&&activeSalesSubTab!=='receipt';
  const bar=$('salesSubTabs');
  if(bar){
    bar.classList.toggle('workTabHidden',!onSales);
    syncSalesSubTabButtons();
  }
  const base=$('baseDataGroup');
  if(base)base.classList.toggle('workTabHidden',!showDaily);
  const slip=$('purchaseSlipCheckSection');
  if(slip)slip.classList.toggle('workTabHidden',!showDaily);
  if(menuBoard){
    for(const p of menuBoard.querySelectorAll(':scope > .menuPanel')){
      p.classList.toggle('workTabHidden',!isMenuPanelVisibleInTab(p,activeWorkTab,activeSalesSubTab));
    }
  }
}
function openPanelTab(panel){
  if(!panel)return;
  const tab=menuPanelWorkTab(panel);
  if(tab!==activeWorkTab)applyWorkTab(tab,true);
  if(tab==='sales'){
    const sub=menuPanelSalesSub(panel);
    if(activeSalesSubTab!=='all'&&activeSalesSubTab!==sub)applySalesSubTab(sub,true);
  }
}

function applyWorkTab(tab,save=true){
  /* 대표님 계정은 미수관리(ar) · 재고관리(inventory) 탭만 허용 — 직접 호출해도 다른 탭은 열리지 않는다 */
  if(typeof companyTabAllowed==='function'&&!companyTabAllowed(tab))tab=typeof companyDefaultTab==='function'?companyDefaultTab():'inventory';
  tab=WORK_TABS.includes(tab)?tab:'sales';
  activeWorkTab=tab;
  document.querySelectorAll('[data-work-tab]').forEach(btn=>{
    btn.classList.toggle('active',btn.dataset.workTab===tab);
  });

  const toolbar=$('menuToolbar');
  if(toolbar)toolbar.classList.toggle('workTabHidden',tab!=='sales');
  const arArea=$('arWorkArea');
  if(arArea)arArea.classList.toggle('workTabHidden',tab!=='ar');
  const rulesArea=$('rulesWorkArea');
  if(rulesArea)rulesArea.classList.toggle('workTabHidden',tab!=='rules');
  const activityArea=$('activityWorkArea');
  if(activityArea)activityArea.classList.toggle('workTabHidden',tab!=='activity');
  const inventoryArea=$('inventoryWorkArea');
  if(inventoryArea)inventoryArea.classList.toggle('workTabHidden',tab!=='inventory');
  if(tab==='inventory'&&typeof invOnTabOpen==='function')invOnTabOpen();
  applySalesTabVisibility();
  if(tab==='tax'&&typeof scheduleTaxNoteAutoResize==='function')scheduleTaxNoteAutoResize();
  if(tab==='activity')renderActivityHistory();
  if(tab==='rules'){
    try{renderRulesDashboard()}
    catch(e){
      console.error('규칙관리 화면 렌더링 오류',e);
      const st=$('rulesCustomerStatus');
      if(st){st.className='ruleStatus bad';st.textContent='규칙 목록을 불러오는 중 오류가 발생했습니다: '+(e.message||e)}
    }
  }

  if(save){
    try{localStorage.setItem(WORK_TAB_KEY,tab)}catch(e){}
  }
}
function setupWorkTabs(){
  // v3.47: 탭 클릭은 각 버튼의 inline onclick으로도 직접 연결해 초기화 중 다른 모듈 오류가 있어도 탭 전환이 막히지 않게 한다.
  let saved='sales',savedSub='daily';
  try{
    const v=localStorage.getItem(WORK_TAB_KEY);
    if(WORK_TABS.includes(v))saved=v;
    const s=localStorage.getItem(SALES_SUB_TAB_KEY);
    if(SALES_SUB_TABS.includes(s))savedSub=s;
  }catch(e){}
  activeSalesSubTab=savedSub;
  applyWorkTab(saved,false);
}
function setFirebaseSyncStatus(text,type=''){
  const el=$('firebaseSyncStatus');if(!el)return;
  el.textContent=text||'';
  el.classList.toggle('loading',type==='loading');
  el.classList.toggle('ok',type==='ok');
  el.classList.toggle('error',type==='error');
}
function taxMonthDisplay(month){
  const m=/^(\d{4})-(\d{2})$/.exec(String(month||''));
  return m?`${Number(m[2])}월`:(month||'선택월');
}
function setTaxMonthLoading(loading,month=''){
  const box=document.querySelector('#taxInvoiceCheckSection .taxCheckMainBox'),
        banner=$('taxMonthLoadingBanner'),
        text=$('taxMonthLoadingText');
  box?.classList.toggle('taxMonthLoading',!!loading);
  banner?.classList.toggle('hidden',!loading);
  if(text&&loading)text.textContent=`${taxMonthDisplay(month)} Firebase 자료 불러오는 중… 기존 화면을 유지합니다.`;
}
function getLocalMenuPrefs(){
  try{
    const v=JSON.parse(localStorage.getItem(MENU_PREF_KEY)||'null');
    return v&&typeof v==='object'?v:null;
  }catch(e){return null}
}
function sanitizeCollapsedPrefs(pref){
  /* 기본 접힘: 앱을 새로 열 때는 저장돼 있던 열림/접힘 기록과 상관없이 모든 접기 영역을 접힘으로 시작한다.
     메뉴 순서(order/reviewOrder)만 유지한다. 값이 없는 항목은 applyMenuPrefs·applyInnerBoxPrefs에서 접힘(true)으로 처리된다. */
  if(!pref||typeof pref!=='object')return pref;
  return {...pref,collapsed:{},reviewCollapsed:{},innerCollapsed:{}};
}
function resetMenuCollapsePrefsOnStart(){
  const pref=getLocalMenuPrefs();
  if(!pref)return;
  try{localStorage.setItem(MENU_PREF_KEY,JSON.stringify(sanitizeCollapsedPrefs(pref)));}catch(e){}
}

function collectMenuPrefs(){
  if(!menuBoard)return {order:[...MENU_DEFAULT_ORDER],collapsed:{},reviewOrder:[...REVIEW_DEFAULT_ORDER],reviewCollapsed:{},innerCollapsed:{}};
  const order=[...menuBoard.querySelectorAll(':scope > .menuPanel')].map(p=>p.dataset.menuId);
  const collapsed={};
  for(const p of menuBoard.querySelectorAll(':scope > .menuPanel')){
    collapsed[p.dataset.menuId]=p.classList.contains('isCollapsed');
  }
  for(const card of document.querySelectorAll('#topFixedGrid > .card[data-fixed-id]')){
    collapsed[card.dataset.fixedId]=card.classList.contains('fixedCollapsed');
  }
  const baseGroup=$('baseDataGroup');
  if(baseGroup)collapsed.baseDataGroup=baseGroup.classList.contains('isCollapsed');

  const reviewOrder=reviewBoard?[...reviewBoard.querySelectorAll(':scope > .reviewItemPanel')].map(p=>p.dataset.reviewId):[...REVIEW_DEFAULT_ORDER];
  const reviewCollapsed={};
  if(reviewBoard){
    for(const p of reviewBoard.querySelectorAll(':scope > .reviewItemPanel')){
      reviewCollapsed[p.dataset.reviewId]=p.classList.contains('isCollapsed');
    }
  }

  const innerCollapsed={};
  for(const box of document.querySelectorAll('.moduleBox[data-inner-box-id]')){
    innerCollapsed[box.dataset.innerBoxId]=box.classList.contains('innerBoxCollapsed');
  }
  return {order,collapsed,reviewOrder,reviewCollapsed,innerCollapsed};
}

function applyMenuPrefs(pref){
  if(!menuBoard||!pref)return;

  const order=Array.isArray(pref.order)?pref.order:[];
  const panels=new Map([...menuBoard.querySelectorAll(':scope > .menuPanel')].map(p=>[p.dataset.menuId,p]));
  for(const id of order){
    const p=panels.get(id);
    if(p){menuBoard.appendChild(p);panels.delete(id);}
  }
  for(const id of MENU_DEFAULT_ORDER){
    const p=panels.get(id);
    if(p){menuBoard.appendChild(p);panels.delete(id);}
  }
  for(const p of panels.values())menuBoard.appendChild(p);

  const c=pref.collapsed&&typeof pref.collapsed==='object'?pref.collapsed:{};
  for(const p of menuBoard.querySelectorAll(':scope > .menuPanel')){
    const collapsed=Object.prototype.hasOwnProperty.call(c,p.dataset.menuId)?!!c[p.dataset.menuId]:true;
    setMenuCollapsed(p,collapsed,false);
  }
  for(const card of document.querySelectorAll('#topFixedGrid > .card[data-fixed-id]')){
    const collapsed=Object.prototype.hasOwnProperty.call(c,card.dataset.fixedId)?!!c[card.dataset.fixedId]:true;
    card.classList.toggle('fixedCollapsed',collapsed);
  }
  const baseGroup=$('baseDataGroup');
  if(baseGroup){
    const collapsed=Object.prototype.hasOwnProperty.call(c,'baseDataGroup')?!!c.baseDataGroup:true;
    baseGroup.classList.toggle('isCollapsed',collapsed);
    const caret=baseGroup.querySelector('.baseDataGroupCaret');
    if(caret)caret.textContent=collapsed?'▸':'▾';
  }

  if(reviewBoard){
    const rOrder=Array.isArray(pref.reviewOrder)?pref.reviewOrder:[];
    const items=new Map([...reviewBoard.querySelectorAll(':scope > .reviewItemPanel')].map(p=>[p.dataset.reviewId,p]));
    for(const id of rOrder){
      const p=items.get(id);
      if(p){reviewBoard.appendChild(p);items.delete(id);}
    }
    for(const id of REVIEW_DEFAULT_ORDER){
      const p=items.get(id);
      if(p){reviewBoard.appendChild(p);items.delete(id);}
    }
    for(const p of items.values())reviewBoard.appendChild(p);

    const rc=pref.reviewCollapsed&&typeof pref.reviewCollapsed==='object'?pref.reviewCollapsed:{};
    for(const p of reviewBoard.querySelectorAll(':scope > .reviewItemPanel')){
      const collapsed=Object.prototype.hasOwnProperty.call(rc,p.dataset.reviewId)?!!rc[p.dataset.reviewId]:true;
      setReviewCollapsed(p,collapsed,false);
    }
  }

  applyInnerBoxPrefs(pref);
}

async function writeMenuPrefsRemote(pref){
  if(!user||!db)return;
  try{
    await userCol('settings').doc('ui').set({
      menuOrder:pref.order,
      menuCollapsed:pref.collapsed,
      reviewOrder:pref.reviewOrder||REVIEW_DEFAULT_ORDER,
      reviewCollapsed:pref.reviewCollapsed||{},
      innerCollapsed:pref.innerCollapsed||{},
      updatedAt:firebase.firestore.FieldValue.serverTimestamp()
    },{merge:true});
  }catch(e){
    console.warn('메뉴 설정 Firebase 저장 실패',e);
  }
}

let menuPrefsTouchedSinceLoad=false;
function scheduleMenuPrefsSave(){
  menuPrefsTouchedSinceLoad=true;
  const pref=collectMenuPrefs();
  try{localStorage.setItem(MENU_PREF_KEY,JSON.stringify(pref));}catch(e){}
  clearTimeout(menuSaveTimer);
  menuSaveTimer=setTimeout(()=>writeMenuPrefsRemote(pref),350);
}

async function loadRemoteMenuPrefs(){
  if(!user||!db||!menuBoard)return;
  try{
    const snap=await userCol('settings').doc('ui').get();
    if(snap.exists){
      const d=snap.data()||{};
      const basePref={
        order:Array.isArray(d.menuOrder)?d.menuOrder:MENU_DEFAULT_ORDER,
        collapsed:d.menuCollapsed&&typeof d.menuCollapsed==='object'?d.menuCollapsed:{},
        reviewOrder:Array.isArray(d.reviewOrder)?d.reviewOrder:REVIEW_DEFAULT_ORDER,
        reviewCollapsed:d.reviewCollapsed&&typeof d.reviewCollapsed==='object'?d.reviewCollapsed:{},
        innerCollapsed:d.innerCollapsed&&typeof d.innerCollapsed==='object'?d.innerCollapsed:{}
      };
      /* 기본 접힘: 이번에 앱을 연 뒤 사용자가 직접 펼친 기록이 있으면 그 상태를 유지하고,
         없으면 원격에 저장된 옛 열림 기록을 무시하고 모두 접힘으로 시작한다. */
      const localNow=getLocalMenuPrefs();
      const pref=(menuPrefsTouchedSinceLoad&&localNow)
        ? {...basePref,collapsed:localNow.collapsed||{},reviewCollapsed:localNow.reviewCollapsed||{},innerCollapsed:localNow.innerCollapsed||{}}
        : sanitizeCollapsedPrefs(basePref);
      applyMenuPrefs(pref);
      try{localStorage.setItem(MENU_PREF_KEY,JSON.stringify(pref));}catch(e){}
    }else{
      scheduleMenuPrefsSave();
    }
  }catch(e){
    console.warn('메뉴 설정 Firebase 불러오기 실패',e);
  }
}

function setMenuCollapsed(panel,collapsed,save=true){
  if(!panel)return;
  panel.classList.toggle('isCollapsed',collapsed);
  const caret=panel.querySelector(':scope > .menuHeader .menuCaret');
  if(caret)caret.textContent=collapsed?'▸':'▾';
  if(!collapsed&&typeof scheduleTaxNoteAutoResize==='function')scheduleTaxNoteAutoResize();
  if(save)scheduleMenuPrefsSave();
}

function toggleMenuPanel(panel){
  setMenuCollapsed(panel,!panel.classList.contains('isCollapsed'),true);
}

function moveMenuPanel(panel,dir){
  if(!panel||!menuBoard)return;
  const visible=[...menuBoard.querySelectorAll(':scope > .menuPanel:not(.workTabHidden):not(.source-hidden)')];
  const i=visible.indexOf(panel);
  if(i<0)return;
  const j=i+dir;
  if(j<0||j>=visible.length)return;
  if(dir<0)menuBoard.insertBefore(panel,visible[j]);
  else menuBoard.insertBefore(visible[j],panel);
  scheduleMenuPrefsSave();
}

function syncMenuSourceVisibility(panel,source){
  const sync=()=>panel.classList.toggle('source-hidden',source.classList.contains('hidden'));
  sync();
  new MutationObserver(sync).observe(source,{attributes:true,attributeFilter:['class']});
}

function makeMenuPanel(id,title,source){
  if(!source)return null;

  const panel=document.createElement('div');
  panel.className='menuPanel';
  panel.dataset.menuId=id;
  panel.dataset.workTab=MENU_PANEL_WORK_TAB[id]||'sales';
  panel.dataset.salesSubTab=MENU_PANEL_SALES_SUB[id]||'daily';

  const header=document.createElement('div');
  header.className='menuHeader';
  header.draggable=true;
  header.title='클릭: 접기/펴기 · 드래그: 메뉴 순서 변경';

  const drag=document.createElement('span');
  drag.className='menuDrag';
  drag.textContent='⋮⋮';
  drag.title='드래그해서 순서 변경';

  const titleEl=document.createElement('div');
  titleEl.className='menuTitle';
  titleEl.textContent=title;

  const controls=document.createElement('div');
  controls.className='menuControls';

  const up=document.createElement('button');
  up.type='button'; up.className='menuMoveBtn'; up.textContent='▲'; up.title='위로 이동';
  up.addEventListener('click',e=>{e.stopPropagation();moveMenuPanel(panel,-1)});

  const down=document.createElement('button');
  down.type='button'; down.className='menuMoveBtn'; down.textContent='▼'; down.title='아래로 이동';
  down.addEventListener('click',e=>{e.stopPropagation();moveMenuPanel(panel,1)});

  const caret=document.createElement('span');
  caret.className='menuCaret'; caret.textContent='▾';

  controls.append(up,down);
  header.append(drag,titleEl,controls,caret);

  const body=document.createElement('div');
  body.className='menuBody';

  // 기존 제목은 새 메뉴 헤더와 중복되므로 숨김
  for(const ch of [...source.children]){
    if(ch.tagName==='H2'||ch.tagName==='H3'){
      ch.classList.add('menuOriginalTitle');
      break;
    }
  }

  // 기존 세부매출 details 접기는 메뉴 접기로 통일
  if(id==='settlement'){
    const det=source.querySelector('details.detailToggle');
    if(det)det.open=true;
  }

  body.appendChild(source);
  panel.append(header,body);

  header.addEventListener('click',e=>{
    if(e.target.closest('.menuMoveBtn'))return;
    toggleMenuPanel(panel);
  });

  header.addEventListener('dragstart',e=>{
    panel.classList.add('menuDragging');
    e.dataTransfer.effectAllowed='move';
    e.dataTransfer.setData('text/plain',id);
  });
  header.addEventListener('dragend',()=>panel.classList.remove('menuDragging'));

  panel.addEventListener('dragover',e=>{
    e.preventDefault();
    e.dataTransfer.dropEffect='move';
  });
  panel.addEventListener('drop',e=>{
    e.preventDefault();
    const fromId=e.dataTransfer.getData('text/plain');
    const from=menuBoard.querySelector(`.menuPanel[data-menu-id="${CSS.escape(fromId)}"]`);
    if(!from||from===panel)return;
    const rect=panel.getBoundingClientRect();
    const after=e.clientY>rect.top+rect.height/2;
    if(after)menuBoard.insertBefore(from,panel.nextSibling);
    else menuBoard.insertBefore(from,panel);
    from.classList.remove('menuDragging');
    scheduleMenuPrefsSave();
  });

  syncMenuSourceVisibility(panel,source);
  return panel;
}





function setReviewCollapsed(panel,collapsed,save=true){
  if(!panel)return;
  panel.classList.toggle('isCollapsed',collapsed);
  const caret=panel.querySelector(':scope > .reviewItemHeader .reviewItemCaret');
  if(caret)caret.textContent=collapsed?'▸':'▾';
  if(save)scheduleMenuPrefsSave();
}
function moveReviewPanel(panel,dir){
  if(!panel||!reviewBoard)return;
  const items=[...reviewBoard.querySelectorAll(':scope > .reviewItemPanel')];
  const i=items.indexOf(panel),j=i+dir;
  if(i<0||j<0||j>=items.length)return;
  if(dir<0)reviewBoard.insertBefore(panel,items[j]);
  else reviewBoard.insertBefore(items[j],panel);
  scheduleMenuPrefsSave();
}
function syncReviewVisibility(panel,source){
  const sync=()=>{
    panel.classList.toggle('source-hidden',source.classList.contains('hidden'));
    updateReviewGroupVisibility();
  };
  sync();
  new MutationObserver(sync).observe(source,{attributes:true,attributeFilter:['class']});
}
function updateReviewGroupVisibility(){
  const source=$('reviewGroupSource'),empty=$('reviewGroupEmpty');
  if(!source||!reviewBoard)return;
  const visible=[...reviewBoard.querySelectorAll(':scope > .reviewItemPanel')].filter(p=>!p.classList.contains('source-hidden'));
  if(empty)empty.classList.toggle('hidden',visible.length>0);
  source.classList.toggle('hidden',visible.length===0);
}
function makeReviewPanel(id,title,source){
  if(!source||!reviewBoard)return null;
  const panel=document.createElement('div');
  panel.className='reviewItemPanel';
  panel.dataset.reviewId=id;

  const header=document.createElement('div');
  header.className='reviewItemHeader';
  header.draggable=true;

  const drag=document.createElement('span');
  drag.className='reviewItemDrag';
  drag.textContent='⋮⋮';
  drag.title='드래그해서 검수항목 순서 변경';

  const titleEl=document.createElement('div');
  titleEl.className='reviewItemTitle';
  titleEl.textContent=title;

  const controls=document.createElement('div');
  controls.className='reviewItemControls';
  const up=document.createElement('button');
  up.type='button';up.className='reviewItemMoveBtn';up.textContent='▲';up.title='위로 이동';
  up.addEventListener('click',e=>{e.stopPropagation();moveReviewPanel(panel,-1)});
  const down=document.createElement('button');
  down.type='button';down.className='reviewItemMoveBtn';down.textContent='▼';down.title='아래로 이동';
  down.addEventListener('click',e=>{e.stopPropagation();moveReviewPanel(panel,1)});
  controls.append(up,down);

  const caret=document.createElement('span');
  caret.className='reviewItemCaret';
  caret.textContent='▸';

  header.append(drag,titleEl,controls,caret);
  const body=document.createElement('div');
  body.className='reviewItemBody';

  for(const ch of [...source.children]){
    if(ch.tagName==='H2'||ch.tagName==='H3'){ch.classList.add('menuOriginalTitle');break;}
  }
  body.appendChild(source);
  panel.append(header,body);
  reviewBoard.appendChild(panel);
  setReviewCollapsed(panel,true,false);

  header.addEventListener('click',e=>{
    if(e.target.closest('.reviewItemMoveBtn,.explainBtn'))return;
    setReviewCollapsed(panel,!panel.classList.contains('isCollapsed'),true);
  });
  header.addEventListener('dragstart',e=>{
    panel.classList.add('reviewDragging');
    e.dataTransfer.effectAllowed='move';
    e.dataTransfer.setData('text/plain','review:'+id);
  });
  header.addEventListener('dragend',()=>panel.classList.remove('reviewDragging'));
  panel.addEventListener('dragover',e=>{e.preventDefault();e.dataTransfer.dropEffect='move'});
  panel.addEventListener('drop',e=>{
    e.preventDefault();
    const data=e.dataTransfer.getData('text/plain');
    if(!data.startsWith('review:'))return;
    const fromId=data.slice(7);
    const from=reviewBoard.querySelector(`.reviewItemPanel[data-review-id="${CSS.escape(fromId)}"]`);
    if(!from||from===panel)return;
    const rect=panel.getBoundingClientRect(),after=e.clientY>rect.top+rect.height/2;
    if(after)reviewBoard.insertBefore(from,panel.nextSibling);
    else reviewBoard.insertBefore(from,panel);
    from.classList.remove('reviewDragging');
    scheduleMenuPrefsSave();
  });
  syncReviewVisibility(panel,source);
  return panel;
}
function expandReviewItem(id){
  const outer=menuBoard?.querySelector(':scope > .menuPanel[data-menu-id="reviewGroup"]');
  if(outer)setMenuCollapsed(outer,false,false);
  const item=reviewBoard?.querySelector(`.reviewItemPanel[data-review-id="${CSS.escape(id)}"]`);
  if(item){
    item.classList.remove('source-hidden');
    setReviewCollapsed(item,false,false);
  }
  return item||outer||null;
}

function setupExplanationToggles(){
  const sources=[
    ...document.querySelectorAll('.hint'),
    ...document.querySelectorAll('.jobListNote'),
    ...document.querySelectorAll('.explainSource')
  ];

  let seq=0;
  for(const el of sources){
    if(el.dataset.explainReady==='1')continue;
    el.dataset.explainReady='1';
    el.classList.add('explainText');

    const id=el.id||('explainText_'+(++seq));
    el.id=id;

    let target=null;
    const reviewPanel=el.closest('.reviewItemPanel');
    if(reviewPanel){
      target=reviewPanel.querySelector(':scope > .reviewItemHeader');
    }
    if(!target){
      const panel=el.closest('.menuPanel');
      if(panel)target=panel.querySelector(':scope > .menuHeader');
    }
    if(!target){
      const card=el.closest('#topFixedGrid > .card');
      if(card)target=card.querySelector(':scope > h2');
    }
    if(!target){
      const det=el.closest('details');
      if(det)target=det.querySelector(':scope > summary');
    }
    if(!target){
      const sec=el.closest('.section');
      if(sec)target=sec.querySelector(':scope > h3');
    }
    if(!target){
      target=el.parentElement;
    }
    if(!target)continue;

    const btn=document.createElement('button');
    btn.type='button';
    btn.className='explainBtn';
    btn.textContent='ⓘ';
    btn.title='설명 보기';
    btn.setAttribute('aria-controls',id);
    btn.setAttribute('aria-expanded','false');
    btn.draggable=false;

    btn.addEventListener('pointerdown',e=>e.stopPropagation());
    btn.addEventListener('click',e=>{
      e.preventDefault();
      e.stopPropagation();
      const open=!el.classList.contains('isOpen');
      el.classList.toggle('isOpen',open);
      btn.classList.toggle('isOpen',open);
      btn.setAttribute('aria-expanded',open?'true':'false');
      btn.title=open?'설명 접기':'설명 보기';
    });

    if(target.classList?.contains('menuHeader')){
      const controls=target.querySelector('.menuControls');
      if(controls)target.insertBefore(btn,controls);
      else target.appendChild(btn);
    }else if(target.classList?.contains('reviewItemHeader')){
      const controls=target.querySelector('.reviewItemControls');
      if(controls)target.insertBefore(btn,controls);
      else target.appendChild(btn);
    }else{
      target.appendChild(btn);
    }
  }

  const footer=document.querySelector('.footer');
  if(footer && footer.dataset.explainReady!=='1'){
    footer.dataset.explainReady='1';
    footer.classList.add('explainText');
    const wrap=document.createElement('div');
    wrap.className='footerExplainWrap';
    const btn=document.createElement('button');
    btn.type='button';
    btn.className='explainBtn';
    btn.textContent='ⓘ';
    btn.title='Firebase 저장 안내 보기';
    btn.setAttribute('aria-expanded','false');
    footer.parentNode.insertBefore(wrap,footer);
    wrap.appendChild(btn);
    wrap.appendChild(footer);
    btn.addEventListener('click',e=>{
      e.preventDefault();
      const open=!footer.classList.contains('isOpen');
      footer.classList.toggle('isOpen',open);
      btn.classList.toggle('isOpen',open);
      btn.setAttribute('aria-expanded',open?'true':'false');
      btn.title=open?'Firebase 저장 안내 접기':'Firebase 저장 안내 보기';
    });
  }
}

function setupBaseDataGroup(){
  const group=$('baseDataGroup'),header=$('baseDataGroupHeader');
  if(!group||!header||group.dataset.ready==='1')return;
  group.dataset.ready='1';
  header.title='클릭해서 매출변환 기초자료 전체 접기/펴기';
  header.addEventListener('click',()=>{
    const collapsed=!group.classList.contains('isCollapsed');
    group.classList.toggle('isCollapsed',collapsed);
    const caret=group.querySelector('.baseDataGroupCaret');
    if(caret)caret.textContent=collapsed?'▸':'▾';
    scheduleMenuPrefsSave();
  });
  const pref=getLocalMenuPrefs();
  const collapsed=(pref?.collapsed&&Object.prototype.hasOwnProperty.call(pref.collapsed,'baseDataGroup'))?!!pref.collapsed.baseDataGroup:true;
  group.classList.toggle('isCollapsed',collapsed);
  const caret=group.querySelector('.baseDataGroupCaret');
  if(caret)caret.textContent=collapsed?'▸':'▾';
}

function setupFixedTopCards(){
  const grid=$('topFixedGrid');
  if(!grid)return;
  const defs=[
    [$('jangkiDrop')?.closest('.card'),'jangki'],
    [$('customerDrop')?.closest('.card'),'customer'],
    [$('itemDrop')?.closest('.card'),'item']
  ];
  for(const [card,id] of defs){
    if(!card||card.dataset.fixedReady==='1')continue;
    card.dataset.fixedReady='1';
    card.dataset.fixedId=id;
    const title=card.querySelector(':scope > h2');
    if(!title)continue;
    title.title='클릭해서 접기/펴기';
    title.addEventListener('click',e=>{
      if(e.target.closest('button,input,select,a'))return;
      card.classList.toggle('fixedCollapsed');
      scheduleMenuPrefsSave();
    });
  }
  const pref=getLocalMenuPrefs();
  for(const card of grid.querySelectorAll(':scope > .card[data-fixed-id]')){
    const collapsed=(pref?.collapsed&&Object.prototype.hasOwnProperty.call(pref.collapsed,card.dataset.fixedId))?!!pref.collapsed[card.dataset.fixedId]:true;
    card.classList.toggle('fixedCollapsed',collapsed);
  }
}


function innerBoxStableId(box,index){
  const menuId=box.closest('.menuPanel')?.dataset.menuId||'root';
  const ownIds=[...box.querySelectorAll('[id]')].filter(el=>el.closest('.moduleBox')===box);
  const ref=ownIds[0]?.id||`box${index}`;
  return `${menuId}:${ref}`;
}
function setInnerBoxCollapsed(box,collapsed,save=true){
  if(!box)return;
  box.classList.toggle('innerBoxCollapsed',collapsed);
  const caret=box.querySelector('.innerBoxToggleCaret');
  if(caret)caret.textContent=collapsed?'▸':'▾';
  if(!collapsed&&typeof scheduleTaxNoteAutoResize==='function')scheduleTaxNoteAutoResize();
  if(save)scheduleMenuPrefsSave();
}
function applyInnerBoxPrefs(pref){
  const c=pref?.innerCollapsed&&typeof pref.innerCollapsed==='object'?pref.innerCollapsed:{};
  for(const box of document.querySelectorAll('.moduleBox[data-inner-box-id]')){
    const id=box.dataset.innerBoxId;
    const collapsed=Object.prototype.hasOwnProperty.call(c,id)?!!c[id]:true;
    setInnerBoxCollapsed(box,collapsed,false);
  }
}
function setupInnerBoxCollapse(){
  const boxes=[...document.querySelectorAll('.moduleBox')];
  boxes.forEach((box,index)=>{
    if(box.dataset.innerBoxReady==='1')return;

    let title=box.querySelector(':scope > h4');
    let host=null;
    if(title){
      host=title;
      title.classList.add('innerBoxToggleTitle');
    }else{
      const toolbar=box.querySelector(':scope > .moduleToolbar');
      const h=toolbar?.querySelector(':scope > h4');
      if(h){
        title=h;
        host=toolbar;
        toolbar.classList.add('innerBoxToggleHost');
        h.classList.add('innerBoxToggleTitle');
      }
    }
    if(!title||!host)return;

    box.dataset.innerBoxReady='1';
    if(!box.dataset.innerBoxId)box.dataset.innerBoxId=innerBoxStableId(box,index);
    box.classList.add('innerCollapsible');

    const caret=document.createElement('span');
    caret.className='innerBoxToggleCaret';
    caret.textContent='▾';
    title.appendChild(caret);
    title.title='클릭해서 접기/펴기';

    title.addEventListener('click',e=>{
      if(e.target.closest('button,input,select,a,label'))return;
      setInnerBoxCollapsed(box,!box.classList.contains('innerBoxCollapsed'),true);
    });
  });

  applyInnerBoxPrefs(getLocalMenuPrefs()||{});
  if(typeof scheduleTaxNoteAutoResize==='function')scheduleTaxNoteAutoResize();
}

function setupMenuSystem(){
  const wrap=document.querySelector('.wrap');
  const head=wrap?.querySelector('.head');
  if(!wrap||!head||document.getElementById('menuBoard'))return;

  const jobsSource=$('jobListSource');
  const receiptSource=$('receiptSection');
  const vatPendingSource=$('vatSection');
  const vatAutoSource=$('vatAutoSection');
  const issueSource=$('issueSection');
  const reviewGroupSource=$('reviewGroupSource');
  const generalLedgerSource=$('generalReceiptLedgerSection');
  const cashCloseSource=$('cashCloseSection');
  const amountCompareSource=$('amountCompareSection');
  const taxInvoiceCheckSource=$('taxInvoiceCheckSection');
  const purchaseSlipCheckSource=$('purchaseSlipCheckSection');
  const shinsangCompareSource=$('shinsangCompareSection');

  const resultsSource=document.createElement('div');
  resultsSource.id='resultsMenuSource';
  resultsSource.className='menuInnerSource';
  const status=$('statusBox'),stats=$('stats');
  if(status)resultsSource.appendChild(status);
  if(stats)resultsSource.appendChild(stats);

  menuBoard=document.createElement('div');
  menuBoard.id='menuBoard';

  const toolbar=document.createElement('div');
  toolbar.id='menuToolbar';
  toolbar.className='menuToolbar';
  toolbar.innerHTML='<div class="small explainSource">작업 메뉴는 제목줄 클릭으로 접기/펴기, 드래그 또는 ▲▼로 순서를 바꿀 수 있습니다. 검수 항목은 검수 박스 안에서 별도로 순서를 바꿀 수 있습니다.</div>';

  const reset=document.createElement('button');
  reset.type='button';
  reset.className='menuResetBtn';
  reset.textContent='메뉴 배치 초기화';
  reset.onclick=async()=>{
    if(!confirm('메뉴 순서와 접힘 상태를 기본값(모두 접힘)으로 되돌릴까요?'))return;
    const collapsed={baseDataGroup:true,jangki:true,customer:true,item:true};
    for(const id of MENU_DEFAULT_ORDER)collapsed[id]=true;
    const reviewCollapsed={};
    for(const id of REVIEW_DEFAULT_ORDER)reviewCollapsed[id]=true;
    const pref={order:[...MENU_DEFAULT_ORDER],collapsed,reviewOrder:[...REVIEW_DEFAULT_ORDER],reviewCollapsed,innerCollapsed:{}};
    applyMenuPrefs(pref);
    try{localStorage.setItem(MENU_PREF_KEY,JSON.stringify(pref));}catch(e){}
    await writeMenuPrefsRemote(pref);
  };
  toolbar.appendChild(reset);

  const baseGroup=$('baseDataGroup');
  if(baseGroup)baseGroup.insertAdjacentElement('afterend',toolbar);
  else head.insertAdjacentElement('afterend',toolbar);
  toolbar.insertAdjacentElement('afterend',menuBoard);

  reviewBoard=$('reviewBoard');
  if(reviewBoard){
    reviewBoard.innerHTML='';
    makeReviewPanel('vatPending','VAT 검수 필요 장끼',vatPendingSource);
    makeReviewPanel('issues','매칭 / 파일 검수',issueSource);
    updateReviewGroupVisibility();
  }

  const defs=[
    ['jobs','매출변환 작업 목록',jobsSource],
    ['reviewGroup','검수 항목',reviewGroupSource],
    ['receipt','현금영수증 일괄발급 대상',receiptSource],
    ['generalLedger','일반- 거래처 현금영수증 원장',generalLedgerSource],
    ['cashClose','매장 현금 월마감 · 사입비 정산',cashCloseSource],
    ['amountCompare','거래처 금액 비교',amountCompareSource],
    ['purchaseSlip','사입비 엑셀 · 판매금액 대조',purchaseSlipCheckSource],
    ['taxInvoiceCheck','세금계산서 발행 전 점검',taxInvoiceCheckSource],
    ['shinsangCompare','신상마켓 입금 · 매출 비교',shinsangCompareSource],
    ['vatAuto','VAT 자동적용 장끼',vatAutoSource],
    ['results','변환 결과 요약',resultsSource]
  ];

  for(const [id,title,source] of defs){
    const p=makeMenuPanel(id,title,source);
    if(p)menuBoard.appendChild(p);
  }

  const local=getLocalMenuPrefs();
  const defaultCollapsed={baseDataGroup:true,jangki:true,customer:true,item:true};
  for(const id of MENU_DEFAULT_ORDER)defaultCollapsed[id]=true;
  const defaultReviewCollapsed={};
  for(const id of REVIEW_DEFAULT_ORDER)defaultReviewCollapsed[id]=true;
  applyMenuPrefs(local||{
    order:[...MENU_DEFAULT_ORDER],
    collapsed:defaultCollapsed,
    reviewOrder:[...REVIEW_DEFAULT_ORDER],
    reviewCollapsed:defaultReviewCollapsed
  });
  applyWorkTab(activeWorkTab,false);
}


