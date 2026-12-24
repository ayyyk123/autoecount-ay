/* js/37-inventory-ui-core.js — 재고관리 화면 공통 + 현재고 · 기초재고/매칭규칙/판매연동 · 실재고조사 */
let invSetupDone=false;
let invAuthBound=false;
/* Firebase 초기화(initFirebase) 뒤에만 인증 관찰자를 등록한다. 초기화 전에 부르면 잡아채지 않고 false를 반환한다. */
function invBindAuthObserver(){
  if(invAuthBound)return true;
  try{
    if(!(window.firebase&&firebase.auth&&typeof firebase.auth==='function'&&Array.isArray(firebase.apps)&&firebase.apps.length))return false;
    firebase.auth().onAuthStateChanged(u=>{try{invHandleAuth(u);}catch(e){console.warn('재고관리 인증 반응 오류',e);}});
    invAuthBound=true;
    return true;
  }catch(e){console.warn('재고관리 인증 관찰 연결 실패',e);return false;}
}
function invSafeText(v){return invEsc(v==null?'':v);}
function invBadge(text,kind){return `<span class="inv-badge ${kind||''}">${invEsc(text)}</span>`;}
function invKpiCard(label,value,sub,kind){
  return `<div class="inv-kpi ${kind||''}"><small>${invEsc(label)}</small><b>${invEsc(value)}</b>${sub?`<span>${invEsc(sub)}</span>`:''}</div>`;
}
function invNowDash(){return invYmdToDash(invTodayYmd());}

/* ── 초기화 · 탭 · 패널 전환 ── */
function setupInventoryUI(){
  if(invSetupDone)return;
  invSetupDone=true;
  try{
    const saved=localStorage.getItem(INV_SUB_TAB_KEY);
    if(INV_SUB_TABS.some(t=>t.id===saved))invState.ui.subTab=saved;
  }catch(e){}
  if(!invState.ui.countDate)invState.ui.countDate=invNowDash();
  if(!invState.ui.orderFormDate)invState.ui.orderFormDate=invNowDash();
  /* 인증 상태 변화를 관찰만 한다(기존 인증 로직은 unchanged) */
  invBindAuthObserver();
  invBindFilterPopoverOutside();
  invHandleAuth(typeof invAuthUser==='function'?invAuthUser():((typeof user!=='undefined'&&user)?user:null));
}
function invRenderInventoryTab(){
  invRenderSubTabs();
  invRenderStorageBadge();
  invRenderActivePanel();
}
function invRenderSubTabs(){
  const host=document.getElementById('invSubTabs');
  if(!host)return;
  host.querySelectorAll('[data-inv-sub]').forEach(btn=>{
    btn.classList.toggle('active',btn.dataset.invSub===invState.ui.subTab);
  });
  INV_SUB_TABS.forEach(t=>{
    const panel=document.getElementById('invPanel'+t.id.charAt(0).toUpperCase()+t.id.slice(1));
    if(panel)panel.classList.toggle('workTabHidden',t.id!==invState.ui.subTab);
  });
}
function invSwitchSubTab(sub){
  if(!INV_SUB_TABS.some(t=>t.id===sub))sub='current';
  invState.ui.subTab=sub;
  try{localStorage.setItem(INV_SUB_TAB_KEY,sub);}catch(e){}
  invRenderSubTabs();
  invRenderActivePanel();
  const area=document.getElementById('inventoryWorkArea');
  if(area&&typeof area.scrollIntoView==='function'){try{area.scrollIntoView({behavior:'smooth',block:'start'});}catch(e){}}
}
function invRenderActivePanel(){
  invRenderStorageBadge();
  const sub=invState.ui.subTab;
  try{
    if(sub==='current')invRenderCurrentPanel();
    else if(sub==='base')invRenderBasePanel();
    else if(sub==='packing')invRenderPackingPanel();
    else if(sub==='count')invRenderCountPanel();
    else if(sub==='order')invRenderOrderPanel();
    else if(sub==='analysis')invRenderAnalysisPanel();
  }catch(e){
    console.error('재고관리 화면 렌더링 오류',e);
    invSetBanner('재고관리 화면을 그리다 오류가 났습니다: '+(e.message||e),'bad');
  }
}
function invRenderStorageBadge(){
  const el=document.getElementById('invStorageBadge');
  if(el){
    if(invState.storageMode==='cloud'){
      el.textContent='Firebase 저장'+(invState.uid?' · 로그인됨':'');
      el.className='inv-badge ok';
      el.title='재고관리 전용 inventory* 컬렉션에 저장합니다.';
    }else{
      el.textContent='로컬 미리보기 저장';
      el.className='inv-badge warn';
      el.title='로그인 전에는 이 브라우저(localStorage)에만 저장됩니다. 로그인하면 users/{uid}/inventory* 컬렉션에 저장됩니다.';
    }
  }
  const sync=document.getElementById('invLastSync');
  if(sync){
    const err=invState.cloudError;
    sync.textContent=err?('⚠ '+err):(invState.loaded?'최신 상태':'불러오는 중…');
    sync.className='inv-muted'+(err?' inv-neg':'');
  }
}
function invOnBaseDataChanged(){invRenderActivePanel();}

/* ── 현재고 화면 ── */
const INV_CURRENT_VIEWS=[['size','사이즈별 현재고'],['style','품목코드별 합계'],['inbound','입고 내역(+)'],['sales','판매 내역(−)']];
const INV_STATUS_OPTIONS=[['all','전체'],['inbound','입고 있음'],['sales','판매 있음'],['warehouse','창고 판매'],['store','매장 판매'],['order','발주 필요/임박'],['concentration','쏠림 경고'],['production','생산중 있음'],['soldout','품절/마이너스']];
const INV_SEASON_OPTIONS=[['all','전체'],['allseason','사계절'],['winter','겨울'],['spring','봄'],['summer','여름'],['autumn','가을']];
const INV_PERIOD_PRESETS=[['all','전체'],['afterBase','기준일 이후'],['thisMonth','이번 달'],['30d','최근 30일'],['7d','최근 7일']];
function invCurrentViewLabel(mode){const f=INV_CURRENT_VIEWS.find(x=>x[0]===(mode||'size'));return f?f[1]:INV_CURRENT_VIEWS[0][1];}
function invYmdFromMsLocal(ms){
  const n=Number(ms);if(!n||!Number.isFinite(n))return '';
  const d=new Date(n);if(Number.isNaN(d.getTime()))return '';
  return `${d.getFullYear()}${invPad2(d.getMonth()+1)}${invPad2(d.getDate())}`;
}
function invCurrentPeriodRange(){
  const ui=invState.ui||{};
  const startYmd=invDashToYmd(ui.periodStart||'');
  const endYmd=invDashToYmd(ui.periodEnd||'');
  return {startYmd,endYmd,startDash:invYmdToDash(startYmd),endDash:invYmdToDash(endYmd),active:!!(startYmd||endYmd),preset:ui.periodPreset||'all'};
}
function invCurrentPeriodRangeFor(preset){
  const today=invTodayYmd();
  if(preset==='afterBase'){const b=invDashToYmd(invState.settings.baseDate)||today;return {start:invYmdToDash(b),end:invYmdToDash(today)};}
  if(preset==='thisMonth')return {start:`${today.slice(0,4)}-${today.slice(4,6)}-01`,end:invYmdToDash(today)};
  if(preset==='30d')return {start:invYmdToDash(invAddDaysYmd(today,-29)),end:invYmdToDash(today)};
  if(preset==='7d')return {start:invYmdToDash(invAddDaysYmd(today,-6)),end:invYmdToDash(today)};
  return {start:'',end:''};
}
function invPeriodPresetLabel(preset){
  const f=INV_PERIOD_PRESETS.find(x=>x[0]===preset);
  if(f)return f[1];
  return preset==='custom'?'직접 설정':'전체';
}
function invDateInCurrentPeriod(ymd,pr){
  const r=pr||invCurrentPeriodRange();
  if(!r.active)return true;
  const d=invDashToYmd(ymd||'');
  if(!d)return false;
  if(r.startYmd&&d<r.startYmd)return false;
  if(r.endYmd&&d>r.endYmd)return false;
  return true;
}
function invPeriodInvalidRange(pr){return !!(pr&&pr.startYmd&&pr.endYmd&&pr.startYmd>pr.endYmd);}
function invRowMatchesStatus(r,status){
  if(!status||status==='all')return true;
  const rec=r.rec||{};
  if(status==='inbound')return Number(r.inbound||0)!==0;
  if(status==='sales')return Number(r.sales||0)!==0;
  if(status==='warehouse')return Number(r.salesWarehouse||0)!==0;
  if(status==='store')return Number(r.salesStore||0)!==0;
  if(status==='order')return rec.type==='allseason'?!!rec.orderNow:(rec.urgency==='due'||rec.urgency==='soon');
  if(status==='concentration')return !!rec.warnConcentration;
  if(status==='production')return Number(r.inProduction||0)>0;
  if(status==='soldout')return Number(r.current||0)<0||(Number(r.current||0)===0&&!!(r.base||r.inbound||r.sales||r.adjust||r.inProduction));
  /* 예전 필터 값 호환 */
  if(status==='negative')return Number(r.current||0)<0;
  if(status==='zero')return Number(r.current||0)===0;
  if(status==='seasonal')return rec.type==='seasonal';
  if(status==='allseason')return rec.type==='allseason';
  if(status==='activity')return !!(r.base||r.inbound||r.sales||r.adjust||r.inProduction);
  return true;
}
function invRowMatchesSeason(r,season){
  if(!season||season==='all')return true;
  const rec=r.rec||{};
  if(season==='allseason')return rec.type==='allseason';
  if(INV_SEASON_KEYS.includes(season))return rec.type==='seasonal'&&rec.seasonKey===season;
  return true;
}
function invFilterArr(field){
  const v=invState.ui[field];
  return Array.isArray(v)?v.filter(x=>x!=null&&x!==''):[];
}
function invRowMatchesCommonFilters(r){
  const ui=invState.ui;
  const styles=invFilterArr('filterStyles');
  if(styles.length&&!styles.includes(r.style))return false;
  const colors=invFilterArr('filterColors');
  if(colors.length&&!colors.includes(r.color))return false;
  const sizes=invFilterArr('filterSizes');
  if(sizes.length&&!sizes.includes(r.size))return false;
  const statuses=invFilterArr('filterStatuses');
  if(statuses.length&&!statuses.some(st=>invRowMatchesStatus(r,st)))return false;
  const seasons=invFilterArr('filterSeasons');
  if(seasons.length&&!seasons.some(se=>invRowMatchesSeason(r,se)))return false;
  const tokens=invNormText(ui.search||'').split(' ').filter(Boolean);
  if(tokens.length){
    const hay=invNormText(`${r.style} ${r.color} ${r.size} ${(r.item&&r.item.name)||''} ${invKeyLabel(r.key)}`);
    if(!tokens.every(t=>hay.includes(t)))return false;
  }
  return true;
}
function invGetFilteredRows(computed){
  return computed.rows.filter(r=>invRowMatchesCommonFilters(r)).sort((a,b)=>invCompareSku(a.key,b.key));
}
function invRecordMatchesCommonFilters(rec,extraHay){
  const ui=invState.ui;
  const styles=invFilterArr('filterStyles');
  if(styles.length&&!styles.includes(rec.style))return false;
  const colors=invFilterArr('filterColors');
  if(colors.length&&!colors.includes(rec.color))return false;
  const sizes=invFilterArr('filterSizes');
  if(sizes.length&&!sizes.includes(rec.size))return false;
  const statuses=invFilterArr('filterStatuses');
  if(statuses.length){
    if(!rec.row||!statuses.some(st=>invRowMatchesStatus(rec.row,st)))return false;
  }
  const seasons=invFilterArr('filterSeasons');
  if(seasons.length){
    if(!rec.row||!seasons.some(se=>invRowMatchesSeason(rec.row,se)))return false;
  }
  const tokens=invNormText(ui.search||'').split(' ').filter(Boolean);
  if(tokens.length){
    const hay=invNormText(`${rec.style} ${rec.color} ${rec.size} ${extraHay||''}`);
    if(!tokens.every(t=>hay.includes(t)))return false;
  }
  return true;
}
/* 패킹리스트 입고 행(기간·필터 적용 전 원본 목록) */
function invGetInboundRecords(computed){
  const rowByKey=new Map(((computed&&computed.rows)||[]).map(r=>[r.key,r]));
  const out=[];
  for(const pl of invState.packingLists||[]){
    const sailYmd=invDashToYmd(pl.sailingDate);
    const invYmd=invDashToYmd(pl.invoiceDate);
    const dateYmd=sailYmd||invYmd||invYmdFromMsLocal(pl.confirmedAtMs);
    for(const l of pl.lines||[]){
      const key=l.key||invSkuKey(l.style,l.color,l.size);
      const p=invParseKey(key);
      const style=l.style?invNormStyle(l.style):p.style;
      const color=l.color?invNormColor(l.color):p.color;
      const size=l.size?invNormSize(l.size):p.size;
      const qty=Number(l.qty||0);
      if(!qty)continue;
      out.push({dateYmd,dateDash:invYmdToDash(dateYmd),invoiceNo:norm(pl.invoiceNo)||norm(pl.id||''),invoiceDate:invYmdToDash(invYmd),sailingDate:invYmdToDash(sailYmd),style,color,size,qty,key,packingId:pl.id||'',row:rowByKey.get(key)||null});
    }
  }
  return out;
}
function invGetFilteredInbound(computed){
  const pr=invCurrentPeriodRange();
  return invGetInboundRecords(computed).filter(x=>invDateInCurrentPeriod(x.dateYmd,pr)&&invRecordMatchesCommonFilters(x,`${x.invoiceNo} ${x.invoiceDate||''} ${x.sailingDate||''} ${(x.row&&x.row.item&&x.row.item.name)||''}`))
    .sort((a,b)=>String(b.dateYmd||'').localeCompare(String(a.dateYmd||''))||String(a.invoiceNo).localeCompare(String(b.invoiceNo),'ko',{numeric:true})||invCompareSku(a.key,b.key));
}
/* 현재 판매 행(기준일 이후 차감된 판매만) */
function invGetSalesRecords(computed){
  const rowByKey=new Map(((computed&&computed.rows)||[]).map(r=>[r.key,r]));
  const out=[];
  for(const s of (computed&&computed.matchedSales)||[]){
    if(s.deducted===false)continue;
    const key=s.key||invSkuKey(s.style,s.color,s.size);
    const qty=Number(s.qty||0);
    if(!qty)continue;
    out.push({dateYmd:invDashToYmd(s.d),dateDash:invYmdToDash(invDashToYmd(s.d)),loc:s.loc==='store'?'store':'warehouse',cust:norm(s.cust)||'(거래처 미상)',style:s.style,color:s.color,size:s.size,qty,key,rawName:norm(s.rawName),via:s.via||'',amt:Number(s.amt||0),origKey:s.origKey||'',adjusted:!!s.adjusted,row:rowByKey.get(key)||null});
  }
  return out;
}
function invGetFilteredSales(computed){
  const pr=invCurrentPeriodRange();
  return invGetSalesRecords(computed).filter(x=>invDateInCurrentPeriod(x.dateYmd,pr)&&invRecordMatchesCommonFilters(x,`${x.cust||''} ${x.rawName||''} ${(x.row&&x.row.item&&x.row.item.name)||''}`))
    .sort((a,b)=>String(b.dateYmd||'').localeCompare(String(a.dateYmd||''))||invCompareSku(a.key,b.key)||String(a.cust).localeCompare(String(b.cust),'ko')||String(a.loc).localeCompare(String(b.loc)));
}
function invCurrentFilterOptions(computed){
  const styles=new Set(),colors=new Set(),sizes=new Set();
  for(const r of computed.rows||[]){if(r.style)styles.add(r.style);if(r.color)colors.add(r.color);if(r.size)sizes.add(r.size);}
  return {
    styles:[...styles].sort((a,b)=>String(a).localeCompare(String(b),'ko',{numeric:true})),
    colors:[...colors].sort((a,b)=>String(a).localeCompare(String(b),'ko',{numeric:true})),
    sizes:[...sizes].sort((a,b)=>invSizeOrder(a)-invSizeOrder(b)||String(a).localeCompare(String(b),'ko',{numeric:true}))
  };
}
function invOptionsAllHtml(values,selected,allLabel){
  let html=`<option value="" ${!selected?'selected':''}>${invEsc(allLabel||'전체')}</option>`;
  for(const v of values)html+=`<option value="${invEscAttr(v)}" ${selected===v?'selected':''}>${invEsc(v)}</option>`;
  return html;
}
function invOptionsPairHtml(pairs,selected){
  return pairs.map(([v,l])=>`<option value="${invEscAttr(v)}" ${selected===v?'selected':''}>${invEsc(l)}</option>`).join('');
}
/* ── 다중선택 필터(체크박스 팝오버): 품목코드 · 컬러 · 사이즈 · 상태 · 시즌 ── */
const INV_FILTER_FIELD={style:'filterStyles',color:'filterColors',size:'filterSizes',status:'filterStatuses',season:'filterSeasons'};
function invMsKeyCap(key){return String(key||'').charAt(0).toUpperCase()+String(key||'').slice(1);}
function invMsOptions(key,computed){
  if(key==='status')return INV_STATUS_OPTIONS.filter(x=>x[0]!=='all');
  if(key==='season')return INV_SEASON_OPTIONS.filter(x=>x[0]!=='all');
  const opts=invCurrentFilterOptions(computed);
  const list=key==='style'?opts.styles:(key==='color'?opts.colors:opts.sizes);
  return list.map(v=>[v,v]);
}
function invMsPlaceholder(key){
  return key==='style'?'전체 품목코드':(key==='color'?'전체 컬러':(key==='size'?'전체 사이즈':'전체'));
}
function invMsLabel(key,computed){
  const sel=invFilterArr(INV_FILTER_FIELD[key]);
  if(!sel.length)return invMsPlaceholder(key);
  const opts=invMsOptions(key,computed);
  const labelOf=v=>{const f=opts.find(o=>o[0]===v);return f?f[1]:v;};
  const first=labelOf(sel[0]);
  return sel.length===1?first:`${first} 외 ${sel.length-1}개`;
}
function invMsHtml(key,computed){
  const sel=invFilterArr(INV_FILTER_FIELD[key]);
  const opts=invMsOptions(key,computed);
  const cap=invMsKeyCap(key);
  const btnId='invMsBtn'+cap, popId='invMsPop'+cap;
  const items=opts.map(([v,l])=>{
    const checked=sel.includes(v);
    return `<label class="inv-ms-opt" data-inv-ms-text="${invEscAttr(invNormText(l))}"><input type="checkbox" value="${invEscAttr(v)}" ${checked?'checked':''} onchange="invOnMsCheck('${key}',this.value,this.checked)"><span>${invEsc(l)}</span></label>`;
  }).join('');
  return `<div class="inv-ms" data-inv-ms="${key}">
    <button type="button" class="inv-ms-btn ${sel.length?'has-value':''}" id="${btnId}" aria-haspopup="listbox" aria-expanded="false" onclick="invToggleFilterPopover('${key}',event)">
      <span class="inv-ms-label" id="${btnId}Label">${invEsc(invMsLabel(key,computed))}</span><span class="inv-ms-caret">▾</span>
    </button>
    <div class="inv-ms-pop" id="${popId}" role="listbox" aria-multiselectable="true" onclick="event.stopPropagation()">
      <input type="text" class="inv-ms-search" id="${popId}Search" placeholder="목록 검색" value="" oninput="invOnMsSearch('${key}',this.value)">
      <div class="inv-ms-actions">
        <button type="button" class="inv-ms-mini" onclick="invMsSelectAll('${key}',true)">전체 선택</button>
        <button type="button" class="inv-ms-mini" onclick="invMsSelectAll('${key}',false)">전체 해제</button>
        <span class="inv-muted inv-small" id="${popId}Count">${opts.length}개 중 ${sel.length}개 선택</span>
      </div>
      <div class="inv-ms-list" id="${popId}List">${items||'<div class="inv-muted inv-small inc-ms-empty">항목 없음</div>'}</div>
      <div class="inv-ms-foot"><button type="button" class="btn light inv-btn-sm" onclick="invCloseFilterPopover()">닫기</button></div>
    </div>
  </div>`;
}
let invFilterPopoverBound=false;
function invBindFilterPopoverOutside(){
  if(invFilterPopoverBound)return;
  invFilterPopoverBound=true;
  document.addEventListener('click',e=>{
    try{
      if(!invState.ui.filterPopover)return;
      if(e.target&&e.target.closest&&e.target.closest('.inv-ms'))return;
      invCloseFilterPopover();
    }catch(err){}
  });
  document.addEventListener('keydown',e=>{if(e.key==='Escape')invCloseFilterPopover();});
  window.addEventListener('resize',()=>{if(invState.ui.filterPopover)invCloseFilterPopover();});
}
function invToggleFilterPopover(key,ev){
  if(ev&&ev.stopPropagation)ev.stopPropagation();
  const next=(invState.ui.filterPopover||'')===key?'':key;
  invState.ui.filterPopover=next;
  invState.ui.filterPopoverQuery='';
  document.querySelectorAll('.inv-ms-pop').forEach(p=>p.classList.toggle('open',p.id==='invMsPop'+invMsKeyCap(next)));
  document.querySelectorAll('.inv-ms-btn').forEach(b=>b.setAttribute('aria-expanded',b.id==='invMsBtn'+invMsKeyCap(next)?'true':'false'));
  if(next){
    const pop=document.getElementById('invMsPop'+invMsKeyCap(next));
    const btn=document.getElementById('invMsBtn'+invMsKeyCap(next));
    if(pop&&btn){
      const s=pop.querySelector('.inv-ms-search');if(s)s.value='';
      pop.querySelectorAll('.inv-ms-opt').forEach(el=>{el.style.display='';});
      pop.style.left='0px';
      const br=btn.getBoundingClientRect();
      const pr=pop.getBoundingClientRect();
      const vw=window.innerWidth||document.documentElement.clientWidth||0;
      if(vw&&pr.width){
        const want=Math.min(Math.max(8,br.left),Math.max(8,vw-8-pr.width));
        pop.style.left=(want-br.left)+'px';
      }
    }
  }
}
function invCloseFilterPopover(){
  if(!invState.ui.filterPopover)return;
  invState.ui.filterPopover='';
  invState.ui.filterPopoverQuery='';
  document.querySelectorAll('.inv-ms-pop').forEach(p=>p.classList.remove('open'));
  document.querySelectorAll('.inv-ms-btn').forEach(b=>b.setAttribute('aria-expanded','false'));
}
function invMsLabelFromDom(key){
  const cap=invMsKeyCap(key);
  const sel=invFilterArr(INV_FILTER_FIELD[key]);
  if(!sel.length)return invMsPlaceholder(key);
  const pop=document.getElementById('invMsPop'+cap);
  let first=sel[0];
  if(pop){
    const checked=pop.querySelector('.inv-ms-opt input[type="checkbox"]:checked');
    if(checked){const sp=checked.closest('label')?.querySelector('span');if(sp)first=sp.textContent.trim();}
  }
  return sel.length===1?first:`${first} 외 ${sel.length-1}개`;
}
function invMsUpdateDom(key){
  const cap=invMsKeyCap(key);
  const btn=document.getElementById('invMsBtn'+cap);
  if(btn){
    const lbl=btn.querySelector('.inv-ms-label');if(lbl)lbl.textContent=invMsLabelFromDom(key);
    btn.classList.toggle('has-value',invFilterArr(INV_FILTER_FIELD[key]).length>0);
  }
  const pop=document.getElementById('invMsPop'+cap);
  if(pop){
    const boxes=pop.querySelectorAll('.inv-ms-opt input[type="checkbox"]');
    const countEl=document.getElementById('invMsPop'+cap+'Count');
    if(countEl)countEl.textContent=`${boxes.length}개 중 ${invFilterArr(INV_FILTER_FIELD[key]).length}개 선택`;
  }
}
function invOnMsCheck(key,value,checked){
  const field=INV_FILTER_FIELD[key];if(!field)return;
  const cur=new Set(invFilterArr(field));
  if(checked)cur.add(value);else cur.delete(value);
  invState.ui[field]=[...cur];
  invState.ui.rowLimit=400;
  invMsUpdateDom(key);
  invRenderCurrentTable();
}
function invMsSelectAll(key,on){
  const field=INV_FILTER_FIELD[key];const cap=invMsKeyCap(key);
  if(!field)return;
  const pop=document.getElementById('invMsPop'+cap);if(!pop)return;
  const boxes=[...pop.querySelectorAll('.inv-ms-opt input[type="checkbox"]')];
  boxes.forEach(b=>{b.checked=!!on;});
  invState.ui[field]=on?boxes.map(b=>b.value):[];
  invState.ui.rowLimit=400;
  invMsUpdateDom(key);
  invRenderCurrentTable();
}
function invOnMsSearch(key,q){
  invState.ui.filterPopoverQuery=q||'';
  const pop=document.getElementById('invMsPop'+invMsKeyCap(key));if(!pop)return;
  const needle=invNormText(q||'');
  pop.querySelectorAll('.inv-ms-opt').forEach(el=>{
    const t=el.dataset.invMsText||'';
    el.style.display=(!needle||t.includes(needle))?'':'none';
  });
}
function invSkuBadgesHtml(r){
  const rec=r.rec||{};
  const badges=[];
  if(r.current<0)badges.push(invBadge('재고 음수','bad'));
  else if(r.current===0&&(r.base||r.inbound||r.sales||r.adjust||r.inProduction))badges.push(invBadge('품절','muted'));
  if(rec.type==='seasonal'){
    if(rec.urgency==='due')badges.push(invBadge(`${rec.seasonLabel} 발주 시기 지남`,'bad'));
    else if(rec.urgency==='soon')badges.push(invBadge(`${rec.seasonLabel} 발주 임박 D-${rec.dday}`,'bad'));
    else badges.push(invBadge(`${rec.seasonLabel} 발주 ${rec.orderYmd?invYmdToDash(rec.orderYmd):''}`,'muted'));
  }else if(rec.type==='allseason'&&rec.orderNow){
    badges.push(invBadge('지금 발주 필요','bad'));
  }
  if(rec.warnConcentration)badges.push(invBadge(`쏠림 ${invFmtPct(rec.sharePct,0)} · ${rec.topVendor}`,'warn'));
  if(r.inProduction>0)badges.push(invBadge(`생산중 ${invFmtNum(r.inProduction)}`,'info'));
  return badges.join(' ')||'<span class="inv-muted">—</span>';
}
function invSkuCellsHtml(r,includeStyle){
  let cells='';
  if(includeStyle)cells+=`<td><b>${invEsc(r.style)}</b></td>`;
  cells+=`<td>${invEsc(r.color)}</td><td>${invEsc(r.size)}</td>
    <td class="inv-num">${invFmtNum(r.base)}</td>
    <td class="inv-num inv-pos">${r.inbound?invFmtNum(r.inbound):''}</td>
    <td class="inv-num inv-neg">${r.sales?invFmtNum(r.sales):''}</td>
    <td class="inv-num">${r.salesWarehouse?invFmtNum(r.salesWarehouse):''}</td>
    <td class="inv-num">${r.salesStore?invFmtNum(r.salesStore):''}</td>
    <td class="inv-num ${r.adjust<0?'inv-neg':(r.adjust>0?'inv-pos':'')}">${r.adjust?invFmtSigned(r.adjust):''}</td>
    <td class="inv-num">${r.inProduction?invFmtNum(r.inProduction):''}</td>
    <td class="inv-num inv-current-cell"><b>${invFmtNum(r.current)}</b></td>
    <td class="inv-status-cell">${invSkuBadgesHtml(r)}</td>`;
  return cells;
}
function invBuildStyleGroups(rows){
  const map=new Map();
  for(const r of rows){
    const style=r.style||'';
    if(!map.has(style))map.set(style,{style,rows:[],colors:new Set(),sizes:new Set(),base:0,inbound:0,sales:0,salesWarehouse:0,salesStore:0,adjust:0,inProduction:0,current:0});
    const g=map.get(style);
    g.rows.push(r);
    if(r.color)g.colors.add(r.color);
    if(r.size)g.sizes.add(r.size);
    g.base+=r.base;g.inbound+=r.inbound;g.sales+=r.sales;g.salesWarehouse+=r.salesWarehouse;g.salesStore+=r.salesStore;g.adjust+=r.adjust;g.inProduction+=r.inProduction;g.current+=r.current;
  }
  return [...map.values()].sort((a,b)=>String(a.style).localeCompare(String(b.style),'ko',{numeric:true}));
}
function invRenderCurrentPanel(){
  const host=document.getElementById('invPanelCurrent');
  if(!host)return;
  invState.ui.filterPopover='';
  invState.ui.filterPopoverQuery='';
  const computed=invGetComputed();
  const {stock,rec}=computed;
  const t=stock.totals;
  const baseDate=invDashToYmd(computed.settings.baseDate);
  const salesSummary=(stock.matchedSales||[]).filter(x=>x.deducted!==false);
  const sW=salesSummary.filter(x=>x.loc==='warehouse').reduce((s,x)=>s+x.qty,0);
  const sS=salesSummary.filter(x=>x.loc==='store').reduce((s,x)=>s+x.qty,0);
  const ui=invState.ui;
  const mode=ui.viewMode||'size';
  const opts=invCurrentFilterOptions(computed);
  const pr=invCurrentPeriodRange();
  let html='';
  html+=`<div class="inv-kpi-grid">
    ${invKpiCard('기초재고 기준일',baseDate?invYmdToDash(baseDate):'미설정',baseDate?'이 날짜(당일 포함) 이후 판매만 차감':'기초재고 · 매칭규칙에서 설정',baseDate?'':'warn')}
    ${invKpiCard('SKU 수',invFmtNum(t.skuCount),`음수 ${invFmtNum(t.negativeCount)} · 품절 ${invFmtNum(t.zeroCount)}`)}
    ${invKpiCard('현재고 합계',invFmtNum(t.current)+'장','창고+매장 합산',t.negativeCount?'warn':'')}
    ${invKpiCard('기초',invFmtNum(t.base),'기초재고 합계')}
    ${invKpiCard('입고(+)',invFmtNum(t.inbound),`패킹리스트 ${invFmtNum((invState.packingLists||[]).length)}건`,'ok')}
    ${invKpiCard('판매(−)',invFmtNum(t.sales),`창고 ${invFmtNum(sW)} · 매장 ${invFmtNum(sS)}`,'bad')}
    ${invKpiCard('실사조정',invFmtSigned(t.adjust),`실사 ${invFmtNum((invState.counts||[]).length)}건`)}
    ${invKpiCard('생산 중',invFmtNum(t.inProduction),`발주서 ${invFmtNum((invState.orders||[]).filter(o=>o.status!=='cancelled'&&o.status!=='received').length)}건`)}
    ${invKpiCard('발주 필요/임박',invFmtNum(rec.counts.orderNow)+' / '+invFmtNum(rec.counts.seasonalDue),`사계절 지금 발주 ${rec.counts.orderNow} · 계절 임박 ${rec.counts.seasonalDue}`,(rec.counts.orderNow+rec.counts.seasonalDue)?'bad':'')}
    ${invKpiCard('거래처 쏠림 경고',invFmtNum(rec.counts.concentrationWarnings),`임계값 ${invFmtPct(computed.settings.concentrationPct,0)} 이상`,rec.counts.concentrationWarnings?'warn':'')}
  </div>`;
  html+=`<div class="inv-card inv-current-controls">
    <div class="inv-mode-bar">
      <div class="inv-seg" role="tablist" aria-label="현재고 보기 모드">
        ${INV_CURRENT_VIEWS.map(([v,l])=>`<button type="button" class="inv-seg-btn ${mode===v?'active':''}" data-inv-view="${v}" role="tab" aria-selected="${mode===v}" onclick="invSetCurrentView('${v}')">${invEsc(l)}</button>`).join('')}
      </div>
      <div class="inv-mode-actions">
        <button type="button" class="btn light inv-btn-sm inv-export-btn" id="invCurrentExportBtn" onclick="invExportCurrentStock()">${invEsc(invCurrentViewLabel(mode))} 엑셀 저장</button>
        <button type="button" class="btn light inv-btn-sm" onclick="invSwitchSubTab('packing')">패킹리스트(+)</button>
        <button type="button" class="btn light inv-btn-sm" onclick="invSwitchSubTab('base')">기초·매칭</button>
      </div>
    </div>
    <div class="inv-filter-row inv-filter-period-row">
      <div class="inv-filter-field inv-filter-preset">
        <small>기간 빠른 선택</small>
        <div class="inv-period-btns">
          ${INV_PERIOD_PRESETS.map(([v,l])=>`<button type="button" class="inv-period-btn ${pr.preset===v?'active':''}" data-inv-period="${v}" onclick="invSetPeriodPreset('${v}')">${invEsc(l)}</button>`).join('')}
        </div>
      </div>
      <label class="inv-filter-field inv-filter-date"><small>시작일</small><input type="date" id="invPeriodStart" value="${invEscAttr(ui.periodStart||'')}" onchange="invOnPeriodInput('start',this.value)"></label>
      <label class="inv-filter-field inv-filter-date"><small>종료일</small><input type="date" id="invPeriodEnd" value="${invEscAttr(ui.periodEnd||'')}" onchange="invOnPeriodInput('end',this.value)"></label>
      <span class="inv-chip inv-period-chip">${pr.active?`${invEsc(pr.startDash||'처음')} ~ ${invEsc(pr.endDash||'오늘')}`:'전체 기간'}</span>
    </div>
    <div class="inv-filter-row inv-filter-detail-row">
      <div class="inv-filter-field inv-filter-ms"><small>품목코드</small>${invMsHtml('style',computed)}</div>
      <div class="inv-filter-field inv-filter-ms"><small>컬러</small>${invMsHtml('color',computed)}</div>
      <div class="inv-filter-field inv-filter-ms"><small>사이즈</small>${invMsHtml('size',computed)}</div>
      <div class="inv-filter-field inv-filter-ms"><small>상태</small>${invMsHtml('status',computed)}</div>
      <div class="inv-filter-field inv-filter-ms"><small>시즌</small>${invMsHtml('season',computed)}</div>
      <label class="inv-filter-field inv-filter-keyword"><small>키워드 검색</small><input id="invCurrentSearch" class="inv-search" type="text" placeholder="품목코드 · 컬러 · 사이즈 · 인보이스 · 거래처" value="${invEscAttr(ui.search)}" oninput="invOnCurrentSearch(this.value)"></label>
      <button type="button" class="btn light inv-btn-sm inv-filter-reset" id="invFilterReset" onclick="invResetCurrentFilters()">필터 초기화</button>
    </div>
    <div class="inv-filter-note inv-hint inv-small"><b>ⓘ 기간 필터는 입고·판매 조회용</b>이며, <b>현재고 잔액은 항상 누적 기준</b>(기초 + 누적 입고 − 누적 판매 + 실사조정)입니다. 기간을 바꿔도 현재고 숫자는 변하지 않습니다.</div>
    <div class="inv-muted inv-small">기준일 이후 판매 반영 <b>${invFmtNum(stock.filteredSalesCount)}행</b> (창고 ${invFmtNum(sW)}장 · 매장 ${invFmtNum(sS)}장) · 기준일 이전 제외 ${invFmtNum(stock.skippedBeforeBase)}행 · 매칭 안 됨 ${invFmtNum((stock.unmatched||[]).length)}종${(stock.unmatched||[]).length?` — <a href="javascript:void(0)" onclick="invSwitchSubTab('base')">매칭규칙에서 연결</a>`:''}</div>
    <div class="inv-hint inv-small">재고 수량은 <b>창고+매장 합산</b>, 판매량은 <b>창고 / 매장을 따로</b> 집계합니다. 현재고 = 기초 + 입고(+) − 판매(−) + 실사조정. 과거 시즌 판매 데이터는 이 계산에 전혀 섞이지 않습니다.</div>
  </div>
  <div id="invCurrentTableHost"></div>`;
  host.innerHTML=html;
  invRenderCurrentTable();
}
function invCurrentPeriodSummaryHtml(computed,o){
  const pr=o.pr||invCurrentPeriodRange();
  const mode=o.mode;
  const periodText=pr.active?`${pr.startDash||'처음'} ~ ${pr.endDash||'오늘'}`:'전체 기간';
  const presetLabel=invPeriodPresetLabel(pr.preset);
  let html='<div id="invPeriodSummary" class="inv-period-summary">';
  html+=`<span class="inv-chip">조회 기간</span><b>${invEsc(periodText)}</b><span class="inv-muted inv-small">(${pr.active?invEsc(presetLabel):'누적 전체'})</span>`;
  if(invPeriodInvalidRange(pr))html+='<span class="inv-badge bad">시작일이 종료일보다 늦습니다</span>';
  if(mode==='size'||mode==='style'){
    const keyset=new Set((o.rows||[]).map(r=>r.key));
    const inb=invGetInboundRecords(computed).filter(x=>invDateInCurrentPeriod(x.dateYmd,pr)&&keyset.has(x.key));
    const sal=invGetSalesRecords(computed).filter(x=>invDateInCurrentPeriod(x.dateYmd,pr)&&keyset.has(x.key));
    const inQty=inb.reduce((s,x)=>s+x.qty,0);
    const salQty=sal.reduce((s,x)=>s+x.qty,0);
    const w=sal.filter(x=>x.loc==='warehouse').reduce((s,x)=>s+x.qty,0);
    const st=sal.filter(x=>x.loc==='store').reduce((s,x)=>s+x.qty,0);
    html+=`<span>입고(+) <b class="inv-pos">${invFmtNum(inQty)}장</b> <span class="inv-muted inv-small">(${invFmtNum(new Set(inb.map(x=>x.invoiceNo)).size)}인보이스 · ${invFmtNum(inb.length)}행)</span></span>`;
    const salAmt=sal.reduce((s,x)=>s+Number(x.amt||0),0);
    html+=`<span>판매(−) <b class="inv-neg">${invFmtNum(salQty)}장</b> <span class="inv-muted inv-small">(창고 ${invFmtNum(w)} · 매장 ${invFmtNum(st)} · ${invFmtNum(sal.length)}행${salAmt?` · ${invFmtNum(salAmt)}원`:''})</span></span>`;
    html+=`<span class="inv-muted inv-small">표시 중 현재고 합계(누적) ${invFmtNum((o.rows||[]).reduce((s,r)=>s+r.current,0))}장</span>`;
  }else if(mode==='inbound'){
    const inb=o.inboundRows||[];
    const qty=inb.reduce((s,x)=>s+x.qty,0);
    const invoices=new Set(inb.map(x=>x.invoiceNo));
    html+=`<span>입고(+) <b class="inv-pos">${invFmtNum(qty)}장</b> <span class="inv-muted inv-small">(${invFmtNum(invoices.size)}인보이스 · ${invFmtNum(inb.length)}행)</span></span>`;
  }else{
    const sal=o.salesRows||[];
    const qty=sal.reduce((s,x)=>s+x.qty,0);
    const w=sal.filter(x=>x.loc==='warehouse').reduce((s,x)=>s+x.qty,0);
    const st=sal.filter(x=>x.loc==='store').reduce((s,x)=>s+x.qty,0);
    const amt=sal.reduce((s,x)=>s+Number(x.amt||0),0);
    html+=`<span>판매(−) <b class="inv-neg">${invFmtNum(qty)}장</b> <span class="inv-muted inv-small">(창고 ${invFmtNum(w)} · 매장 ${invFmtNum(st)} · ${invFmtNum(sal.length)}행${amt?` · ${invFmtNum(amt)}원`:''})</span></span>`;
  }
  html+='</div>';
  return html;
}
function invCurrentEmptyHtml(mode){
  const pr=invCurrentPeriodRange();
  if(invPeriodInvalidRange(pr))return `<div class="inv-empty">기간 설정을 확인해 주세요 — 시작일(${invEsc(pr.startDash)})이 종료일(${invEsc(pr.endDash)})보다 늦습니다.</div>`;
  const msg=mode==='inbound'?'선택한 기간·조건에 입고 내역이 없습니다.':(mode==='sales'?'선택한 기간·조건에 판매 내역이 없습니다.':'조건에 맞는 재고 품목이 없습니다.');
  const extra=mode==='size'||mode==='style'?' <b>기초재고 · 매칭규칙</b>에서 기초재고를 넣거나 <b>패킹리스트(+)</b>에서 입고를 올려 보세요.':'';
  const hasFilter=pr.active||invState.ui.search||invFilterArr('filterStyles').length||invFilterArr('filterColors').length||invFilterArr('filterSizes').length||invFilterArr('filterStatuses').length||invFilterArr('filterSeasons').length;
  const reset=hasFilter?' <b>필터 초기화</b>를 눌러 보세요.':'';
  return `<div class="inv-empty">${msg}${extra}${reset}</div>`;
}
function invSizeTableHtml(rows,limit){
  if(!rows.length)return invCurrentEmptyHtml('size');
  const shown=rows.slice(0,limit);
  let html=`<div class="inv-table-wrap inv-stock-wrap"><table class="inv-table inv-stock-table"><thead><tr>
    <th>품목코드</th><th>컬러</th><th>사이즈</th>
    <th class="inv-num">기초</th><th class="inv-num">입고(+)</th><th class="inv-num">판매(−)</th>
    <th class="inv-num">창고 판매</th><th class="inv-num">매장 판매</th>
    <th class="inv-num">실사조정</th><th class="inv-num">생산중</th><th class="inv-num">현재고</th><th>상태 · 발주</th>
  </tr></thead><tbody>`;
  for(const r of shown)html+=`<tr class="${r.current<0?'inv-row-bad':''}" data-key="${invEscAttr(r.key)}">${invSkuCellsHtml(r,true)}</tr>`;
  html+=`</tbody></table></div>`;
  if(rows.length>limit)html+=`<div class="inv-more"><span class="inv-muted">${invFmtNum(shown.length)} / ${invFmtNum(rows.length)}개 표시</span> <button type="button" class="btn light inv-btn-sm" onclick="invCurrentShowMore()">더 보기 (+200)</button></div>`;
  html+=`<div class="inv-muted inv-small inv-table-note">총 ${invFmtNum(rows.length)}개 SKU 표시 중 · 현재고 합계(누적) ${invFmtNum(rows.reduce((s,r)=>s+r.current,0))}장 · 표의 입고(+)·판매(−)·현재고는 항상 누적 기준입니다.</div>`;
  return html;
}
function invStyleTableHtml(rows,limit){
  if(!rows.length)return invCurrentEmptyHtml('style');
  const groups=invBuildStyleGroups(rows);
  const open=invState.ui.styleOpen||{};
  const shown=groups.slice(0,limit);
  let html=`<div class="inv-table-wrap inv-stock-wrap"><table class="inv-table inv-stock-table inv-style-table"><thead><tr>
    <th>품목코드</th><th class="inv-num">컬러 수</th><th class="inv-num">사이즈 수</th>
    <th class="inv-num">기초</th><th class="inv-num">입고(+)</th><th class="inv-num">판매(−)</th>
    <th class="inv-num">창고 판매</th><th class="inv-num">매장 판매</th>
    <th class="inv-num">실사조정</th><th class="inv-num">생산중</th><th class="inv-num">현재고</th>
  </tr></thead><tbody>`;
  for(const g of shown){
    const isOpen=!!open[g.style];
    html+=`<tr class="inv-click-row inv-style-row ${isOpen?'inv-row-selected':''} ${g.current<0?'inv-row-bad':''}" data-inv-style="${invEscAttr(g.style)}" onclick="invToggleStyleGroup(this.dataset.invStyle)" title="클릭하면 하위 사이즈 목록 ${isOpen?'접기':'펼치기'}">
      <td><span class="inv-caret">${isOpen?'▾':'▸'}</span><b>${invEsc(g.style)}</b> <span class="inv-muted inv-small">${invFmtNum(g.rows.length)} SKU</span></td>
      <td class="inv-num">${invFmtNum(g.colors.size)}</td>
      <td class="inv-num">${invFmtNum(g.sizes.size)}</td>
      <td class="inv-num">${invFmtNum(g.base)}</td>
      <td class="inv-num inv-pos">${g.inbound?invFmtNum(g.inbound):''}</td>
      <td class="inv-num inv-neg">${g.sales?invFmtNum(g.sales):''}</td>
      <td class="inv-num">${g.salesWarehouse?invFmtNum(g.salesWarehouse):''}</td>
      <td class="inv-num">${g.salesStore?invFmtNum(g.salesStore):''}</td>
      <td class="inv-num ${g.adjust<0?'inv-neg':(g.adjust>0?'inv-pos':'')}">${g.adjust?invFmtSigned(g.adjust):''}</td>
      <td class="inv-num">${g.inProduction?invFmtNum(g.inProduction):''}</td>
      <td class="inv-num inv-current-cell"><b>${invFmtNum(g.current)}</b></td>
    </tr>`;
    if(isOpen){
      html+=`<tr class="inv-style-child"><td colspan="11"><div class="inv-style-child-box">
        <div class="inv-muted inv-small inv-style-child-title">${invEsc(g.style)} 하위 사이즈 ${invFmtNum(g.rows.length)}개 · 표의 숫자는 항상 누적 기준</div>
        <div class="inv-table-wrap"><table class="inv-table inv-small-table"><thead><tr>
          <th>컬러</th><th>사이즈</th><th class="inv-num">기초</th><th class="inv-num">입고(+)</th><th class="inv-num">판매(−)</th>
          <th class="inv-num">창고 판매</th><th class="inv-num">매장 판매</th><th class="inv-num">실사조정</th><th class="inv-num">생산중</th><th class="inv-num">현재고</th><th>상태 · 발주</th>
        </tr></thead><tbody>
          ${g.rows.map(r=>`<tr class="${r.current<0?'inv-row-bad':''}" data-key="${invEscAttr(r.key)}">${invSkuCellsHtml(r,false)}</tr>`).join('')}
        </tbody></table></div></div></td></tr>`;
    }
  }
  const tot={base:0,inbound:0,sales:0,salesWarehouse:0,salesStore:0,adjust:0,inProduction:0,current:0};
  for(const g of groups)for(const k of Object.keys(tot))tot[k]+=g[k];
  html+=`</tbody><tfoot><tr><td>합계 · ${invFmtNum(groups.length)}개 품목코드</td><td class="inv-num inv-muted">—</td><td class="inv-num inv-muted">—</td>
    <td class="inv-num">${invFmtNum(tot.base)}</td><td class="inv-num inv-pos">${invFmtNum(tot.inbound)}</td><td class="inv-num inv-neg">${invFmtNum(tot.sales)}</td>
    <td class="inv-num">${invFmtNum(tot.salesWarehouse)}</td><td class="inv-num">${invFmtNum(tot.salesStore)}</td>
    <td class="inv-num">${invFmtSigned(tot.adjust)}</td><td class="inv-num">${invFmtNum(tot.inProduction)}</td>
    <td class="inv-num inv-current-cell"><b>${invFmtNum(tot.current)}</b></td></tr></tfoot></table></div>`;
  if(groups.length>limit)html+=`<div class="inv-more"><span class="inv-muted">${invFmtNum(shown.length)} / ${invFmtNum(groups.length)}개 품목코드 표시</span> <button type="button" class="btn light inv-btn-sm" onclick="invCurrentShowMore()">더 보기 (+200)</button></div>`;
  html+=`<div class="inv-muted inv-small inv-table-note">총 ${invFmtNum(groups.length)}개 품목코드 · ${invFmtNum(rows.length)}개 SKU 표시 중 · 품목코드 행을 누르면 하위 사이즈 목록을 ${'펼치거나 접을 수'} 있어요. 표의 입고(+)·판매(−)·현재고는 항상 누적 기준입니다.</div>`;
  return html;
}
function invInboundTableHtml(rows,limit){
  if(!rows.length)return invCurrentEmptyHtml('inbound');
  const shown=rows.slice(0,limit);
  const qty=rows.reduce((s,x)=>s+x.qty,0);
  let html=`<div class="inv-table-wrap inv-stock-wrap"><table class="inv-table inv-inbound-table"><thead><tr>
    <th>입고/선적일</th><th>인보이스</th><th>품목코드</th><th>컬러</th><th>사이즈</th><th class="inv-num">수량</th>
  </tr></thead><tbody>`;
  for(const x of shown){
    const sub=[];
    if(x.invoiceDate&&x.invoiceDate!==x.dateDash)sub.push(`인보이스일 ${invEsc(x.invoiceDate)}`);
    if(x.sailingDate&&x.sailingDate!==x.dateDash)sub.push(`선적일 ${invEsc(x.sailingDate)}`);
    html+=`<tr>
      <td>${x.dateDash?`<b>${invEsc(x.dateDash)}</b>`:'<span class="inv-muted">날짜 없음</span>'}${sub.length?`<div class="inv-muted inv-small">${sub.join(' · ')}</div>`:''}</td>
      <td><b>${invEsc(x.invoiceNo||'—')}</b></td>
      <td><b>${invEsc(x.style)}</b></td><td>${invEsc(x.color)}</td><td>${invEsc(x.size)}</td>
      <td class="inv-num inv-pos"><b>${invFmtNum(x.qty)}</b></td>
    </tr>`;
  }
  html+=`</tbody><tfoot><tr><td colspan="5">합계 · ${invFmtNum(rows.length)}행 · 인보이스 ${invFmtNum(new Set(rows.map(x=>x.invoiceNo)).size)}건</td><td class="inv-num inv-pos"><b>${invFmtNum(qty)}</b></td></tr></tfoot></table></div>`;
  if(rows.length>limit)html+=`<div class="inv-more"><span class="inv-muted">${invFmtNum(shown.length)} / ${invFmtNum(rows.length)}행 표시</span> <button type="button" class="btn light inv-btn-sm" onclick="invCurrentShowMore()">더 보기 (+200)</button></div>`;
  html+=`<div class="inv-muted inv-small inv-table-note">패킹리스트 입고 행 ${invFmtNum(rows.length)}개 · 합계 ${invFmtNum(qty)}장 · <b>입고/선적일</b>은 선적일(없으면 인보이스일) 기준으로 기간을 적용합니다.</div>`;
  return html;
}
function invSalesTableHtml(rows,limit){
  const computed=invGetComputed();
  const unmatched=computed.stock.unmatched||[];
  let html='';
  if(rows.length){
    const shown=rows.slice(0,limit);
    const qty=rows.reduce((s,x)=>s+x.qty,0);
    const w=rows.filter(x=>x.loc==='warehouse').reduce((s,x)=>s+x.qty,0);
    const st=rows.filter(x=>x.loc==='store').reduce((s,x)=>s+x.qty,0);
    const amt=rows.reduce((s,x)=>s+Number(x.amt||0),0);
    html+=`<div class="inv-table-wrap inv-stock-wrap"><table class="inv-table inv-sales-table"><thead><tr>
      <th>판매일</th><th>구분(창고/매장)</th><th>거래처</th><th>품목코드</th><th>컬러</th><th>사이즈</th><th class="inv-num">수량</th>
    </tr></thead><tbody>`;
    for(const x of shown){
      const raw=(x.rawName&&invNormText(x.rawName)!==invNormText(x.style))?`<div class="inv-muted inv-small">판매 품목명: ${invEsc(x.rawName)}</div>`:'';
      const adjBadge=x.adjusted?' <span class="inv-badge warn">보정됨</span>':'';
      html+=`<tr${x.adjusted?' class="inv-row-warn"':''}>
        <td><button type="button" class="inv-date-link" onclick="invToggleSalesDatePanel('${invEscAttr(x.dateYmd)}')" title="날짜를 누르면 거래처별 매출 수정·추가·삭제 패널이 열립니다"><b>${invEsc(x.dateDash||'—')}</b></button>${adjBadge}</td>
        <td>${x.loc==='store'?'<span class="inv-badge warn">매장</span>':'<span class="inv-badge info">창고</span>'}</td>
        <td>${invEsc(x.cust||'(거래처 미상)')}</td>
        <td><b>${invEsc(x.style)}</b>${raw}</td>
        <td>${invEsc(x.color)}</td><td>${invEsc(x.size)}</td>
        <td class="inv-num inv-neg"><b>${x.qty<0?invFmtSigned(x.qty):invFmtNum(x.qty)}</b></td>
      </tr>`;
    }
    html+=`</tbody><tfoot><tr><td colspan="6">합계 · ${invFmtNum(rows.length)}행 · 창고 ${invFmtNum(w)}장 · 매장 ${invFmtNum(st)}장${amt?` · 금액 ${invFmtNum(amt)}원`:''}</td><td class="inv-num inv-neg"><b>${invFmtNum(qty)}</b></td></tr></tfoot></table></div>`;
    if(rows.length>limit)html+=`<div class="inv-more"><span class="inv-muted">${invFmtNum(shown.length)} / ${invFmtNum(rows.length)}행 표시</span> <button type="button" class="btn light inv-btn-sm" onclick="invCurrentShowMore()">더 보기 (+200)</button></div>`;
    html+=`<div class="inv-muted inv-small inv-table-note">현재고 차감에 반영된 판매만 표시합니다(기초재고 기준일 이후). 기준일 이전 제외 ${invFmtNum(computed.stock.skippedBeforeBase)}행 · 판매일을 누르면 그 날짜의 거래처별 매출을 수정·추가·삭제할 수 있습니다.</div>`;
  }else{
    html+=invCurrentEmptyHtml('sales');
  }
  if(unmatched.length){
    const uq=unmatched.reduce((s,u)=>s+Number(u.qty||0),0);
    html+=`<div class="inv-alert warn inv-small">매칭 안 된 판매 품목 ${invFmtNum(unmatched.length)}종(${invFmtNum(uq)}장)은 품목코드가 없어 이 내역에 표시되지 않습니다. <a href="javascript:void(0)" onclick="invSwitchSubTab('base')">기초 · 매칭규칙에서 연결</a></div>`;
  }
  return html;
}
function invRenderCurrentTable(){
  const host=document.getElementById('invCurrentTableHost');
  if(!host)return;
  const computed=invGetComputed();
  const mode=invState.ui.viewMode||'size';
  const pr=invCurrentPeriodRange();
  const limit=Math.max(50,Number(invState.ui.rowLimit||400));
  let html='';
  if(mode==='style'){
    const rows=invGetFilteredRows(computed);
    html+=invCurrentPeriodSummaryHtml(computed,{mode,pr,rows});
    html+=invStyleTableHtml(rows,limit);
  }else if(mode==='inbound'){
    const rows=invGetFilteredInbound(computed);
    html+=invCurrentPeriodSummaryHtml(computed,{mode,pr,inboundRows:rows});
    html+=invInboundTableHtml(rows,limit);
  }else if(mode==='sales'){
    const rows=invGetFilteredSales(computed);
    html+=invCurrentPeriodSummaryHtml(computed,{mode,pr,salesRows:rows});
    if(invState.ui.salesPanelDate&&typeof invSalesDatePanelHtml==='function')html+=invSalesDatePanelHtml(invState.ui.salesPanelDate,'','invSalesDateMount',true);
    html+=invSalesTableHtml(rows,limit);
  }else{
    const rows=invGetFilteredRows(computed);
    html+=invCurrentPeriodSummaryHtml(computed,{mode:'size',pr,rows});
    html+=invSizeTableHtml(rows,limit);
  }
  host.innerHTML=html;
}
let invSearchTimer=null;
function invOnCurrentSearch(v){
  invState.ui.search=v||'';
  invState.ui.rowLimit=400;
  if(invSearchTimer)clearTimeout(invSearchTimer);
  invSearchTimer=setTimeout(()=>{invSearchTimer=null;invRenderCurrentTable();},120);
}
function invOnCurrentFilter(v){
  invState.ui.filterStatuses=(v&&v!=='all')?[v]:[];
  invState.ui.rowLimit=400;
  invRenderCurrentTable();
}
function invOnCurrentSelect(field,value){
  if(field==='filterStyle')invState.ui.filterStyles=value?[value]:[];
  else if(field==='filterColor')invState.ui.filterColors=value?[value]:[];
  else if(field==='filterSize')invState.ui.filterSizes=value?[value]:[];
  else if(field==='filterSeason')invState.ui.filterSeasons=(value&&value!=='all')?[value]:[];
  else if(field==='filter')invState.ui.filterStatuses=(value&&value!=='all')?[value]:[];
  invState.ui.rowLimit=400;
  invRenderCurrentTable();
}
function invSetCurrentView(v){
  if(!INV_CURRENT_VIEWS.some(x=>x[0]===v))v='size';
  invState.ui.viewMode=v;
  invState.ui.rowLimit=400;
  invRenderCurrentPanel();
}
function invSetPeriodPreset(preset){
  if(!INV_PERIOD_PRESETS.some(x=>x[0]===preset))preset='all';
  const rng=invCurrentPeriodRangeFor(preset);
  invState.ui.periodPreset=preset;
  invState.ui.periodStart=rng.start;
  invState.ui.periodEnd=rng.end;
  invState.ui.rowLimit=400;
  if(preset==='afterBase'&&!invDashToYmd(invState.settings.baseDate))invSetBanner('기초재고 기준일이 아직 비어 있어 오늘부터로 기간을 잡았습니다. 기초재고 · 매칭규칙에서 기준일을 먼저 설정해 주세요.','info');
  else invClearBanner();
  invRenderCurrentPanel();
}
function invOnPeriodInput(which,value){
  if(which==='start')invState.ui.periodStart=value||'';
  else invState.ui.periodEnd=value||'';
  invState.ui.periodPreset=(invState.ui.periodStart||invState.ui.periodEnd)?'custom':'all';
  invState.ui.rowLimit=400;
  invRenderCurrentPanel();
}
function invResetCurrentFilters(){
  invState.ui.search='';
  invState.ui.filter='all';
  invState.ui.filterStyle='';invState.ui.filterColor='';invState.ui.filterSize='';invState.ui.filterSeason='all';
  invState.ui.filterStyles=[];invState.ui.filterColors=[];invState.ui.filterSizes=[];invState.ui.filterStatuses=[];invState.ui.filterSeasons=[];
  invState.ui.filterPopover='';invState.ui.filterPopoverQuery='';
  invState.ui.periodPreset='all';invState.ui.periodStart='';invState.ui.periodEnd='';
  invState.ui.rowLimit=400;
  invClearBanner();
  invRenderCurrentPanel();
}
function invCurrentShowMore(){
  invState.ui.rowLimit=Number(invState.ui.rowLimit||400)+200;
  invRenderCurrentTable();
}
function invToggleStyleGroup(style){
  if(!style)return;
  const open={...(invState.ui.styleOpen||{})};
  if(open[style])delete open[style];else open[style]=true;
  invState.ui.styleOpen=open;
  invRenderCurrentTable();
}
function invCurrentPeriodFileTag(pr){
  if(!pr||!pr.active)return '전체';
  return `${pr.startYmd||'처음'}-${pr.endYmd||'끝'}`;
}
function invExportCurrentStock(){
  try{
    const computed=invGetComputed();
    const mode=invState.ui.viewMode||'size';
    const pr=invCurrentPeriodRange();
    let aoa,cols,sheetName,fileName;
    if(mode==='inbound'){
      const list=invGetFilteredInbound(computed);
      sheetName='입고 내역';
      aoa=[['입고/선적일','인보이스','품목코드','컬러','사이즈','수량']];
      for(const x of list)aoa.push([x.dateDash||'',x.invoiceNo||'',x.style,x.color,x.size,x.qty]);
      cols=[{wch:13},{wch:14},{wch:12},{wch:14},{wch:7},{wch:9}];
      fileName=`재고관리_입고내역_${invCurrentPeriodFileTag(pr)}_${invTodayYmd()}.xlsx`;
    }else if(mode==='sales'){
      const list=invGetFilteredSales(computed);
      sheetName='판매 내역';
      aoa=[['판매일','구분(창고/매장)','거래처','품목코드','컬러','사이즈','수량']];
      for(const x of list)aoa.push([x.dateDash||'',x.loc==='store'?'매장':'창고',x.cust||'',x.style,x.color,x.size,x.qty]);
      cols=[{wch:13},{wch:13},{wch:18},{wch:12},{wch:14},{wch:7},{wch:9}];
      fileName=`재고관리_판매내역_${invCurrentPeriodFileTag(pr)}_${invTodayYmd()}.xlsx`;
    }else if(mode==='style'){
      const list=invBuildStyleGroups(invGetFilteredRows(computed));
      sheetName='품목코드별 합계';
      aoa=[['품목코드','컬러 수','사이즈 수','기초','입고(+)','판매(-)','창고 판매','매장 판매','실사조정','생산중','현재고']];
      for(const g of list)aoa.push([g.style,g.colors.size,g.sizes.size,g.base,g.inbound,g.sales,g.salesWarehouse,g.salesStore,g.adjust,g.inProduction,g.current]);
      cols=[{wch:14},{wch:8},{wch:8},{wch:8},{wch:9},{wch:9},{wch:9},{wch:9},{wch:9},{wch:8},{wch:9}];
      fileName=`재고관리_품목코드별합계_${invTodayYmd()}.xlsx`;
    }else{
      const list=invGetFilteredRows(computed);
      sheetName='사이즈별 현재고';
      aoa=[['품목코드','컬러','사이즈','기초','입고(+)','판매(-)','창고 판매','매장 판매','실사조정','생산중','현재고','구분','발주 권장일/상태','추천수량(전체)','주요거래처','쏠림%','제외 추천수량']];
      for(const r of list){
        const rec=r.rec||{};
        aoa.push([r.style,r.color,r.size,r.base,r.inbound,r.sales,r.salesWarehouse,r.salesStore,r.adjust,r.inProduction,r.current,
          rec.type==='seasonal'?`계절(${rec.seasonLabel})`:(rec.type==='allseason'?'사계절':''),
          rec.type==='seasonal'?`${rec.orderYmd||''} ${rec.urgency||''}`:(rec.orderNow?'지금 발주 필요':''),
          rec.recommendAll==null?'':rec.recommendAll,rec.topVendor||'',rec.sharePct?Number(rec.sharePct.toFixed(1)):'',rec.recommendExcl==null?'':rec.recommendExcl]);
      }
      cols=[{wch:12},{wch:12},{wch:7},{wch:8},{wch:9},{wch:9},{wch:9},{wch:9},{wch:9},{wch:8},{wch:9},{wch:12},{wch:20},{wch:12},{wch:16},{wch:8},{wch:12}];
      fileName=`재고관리_사이즈별현재고_${invTodayYmd()}.xlsx`;
    }
    const ws=XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols']=cols;
    const wb=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb,ws,sheetName);
    XLSX.writeFile(wb,fileName);
  }catch(e){invSetBanner('현재고 엑셀 저장 실패: '+(e.message||e),'bad');}
}

/* ── 기초재고 · 매칭규칙 · 판매연동 화면 ── */
function invHeaderIndex(row,aliases,containsOk=true){
  const texts=(row||[]).map(c=>invNormText(c).replace(/\s+/g,''));
  for(const a of aliases){const target=invNormText(a).replace(/\s+/g,'');const i=texts.findIndex(t=>t===target);if(i>=0)return i;}
  if(containsOk)for(const a of aliases){const target=invNormText(a).replace(/\s+/g,'');if(target.length<2)continue;const i=texts.findIndex(t=>t.includes(target));if(i>=0)return i;}
  return -1;
}
function invParseBaseWorkbook(wb){
  const out={rows:[],errors:[],sheetName:''};
  if(!wb||!Array.isArray(wb.SheetNames)){out.errors.push('엑셀 시트를 찾지 못했습니다.');return out;}
  for(const sh of wb.SheetNames){
    const aoa=invSheetAoa(wb,sh);
    for(let hi=0;hi<Math.min(aoa.length,30);hi++){
      const row=aoa[hi]||[];
      const styleCol=invHeaderIndex(row,['품목코드','STYLE','스타일','코드','CODE','품목명','품목']);
      const qtyCol=invHeaderIndex(row,['기초수량','기초재고','수량','QTY','기초']);
      const sizeCol=invHeaderIndex(row,['사이즈','SIZE','규격']);
      const colorCol=invHeaderIndex(row,['컬러','COLOR','색상']);
      if(styleCol<0||qtyCol<0||sizeCol<0||qtyCol===styleCol)continue;
      out.sheetName=sh;
      for(let i=hi+1;i<aoa.length;i++){
        const r=aoa[i]||[];
        const style=norm(r[styleCol]),sizeRaw=norm(r[sizeCol]);
        if(!style&&!sizeRaw)continue;
        const color=colorCol>=0?norm(r[colorCol]):'';
        const qty=num(r[qtyCol]);
        if(!style||!sizeRaw){out.errors.push(`${i+1}행: 품목코드/사이즈가 비어 있어 건너뜀 (${style||'?'} / ${sizeRaw||'?'})`);continue;}
        if(!Number.isFinite(qty)){out.errors.push(`${i+1}행: 수량이 숫자가 아님`);continue;}
        out.rows.push({key:invSkuKey(style,color,sizeRaw),style:invNormStyle(style),color:invNormColor(color),size:invNormSize(sizeRaw),qty});
      }
      return out;
    }
  }
  out.errors.push('헤더(품목코드 / 컬러 / 사이즈 / 기초수량)를 찾지 못했습니다.');
  return out;
}
function invOnBaseFileChange(input){
  const f=input&&input.files&&input.files[0];
  if(!f)return;
  invState.ui.baseStatus='기초재고 엑셀 읽는 중…';
  invRenderBasePanel();
  setTimeout(async()=>{
    try{
      const buf=await f.arrayBuffer();
      const wb=XLSX.read(new Uint8Array(buf),{type:'array'});
      const parsed=invParseBaseWorkbook(wb);
      parsed.fileName=f.name;
      invState.ui.basePreview=parsed.rows.length?parsed:null;
      invState.ui.baseStatus=`${f.name}: ${parsed.rows.length}개 행 · 합계 ${invFmtNum(parsed.rows.reduce((s,r)=>s+r.qty,0))}장`+(parsed.errors.length?` · 경고 ${parsed.errors.length}건`:'');
    }catch(e){
      invState.ui.basePreview=null;
      invState.ui.baseStatus='';
      invSetBanner('기초재고 엑셀을 읽지 못했습니다: '+(e.message||e),'bad');
    }
    invRenderBasePanel();
  },30);
}
async function invApplyBasePreview(){
  const pv=invState.ui.basePreview;
  if(!pv||!pv.rows.length)return;
  try{
    const replaceAll=!!(document.getElementById('invBaseReplaceAll')&&document.getElementById('invBaseReplaceAll').checked);
    const rows=pv.rows.slice();
    const changedItems=[];
    if(replaceAll){
      invState.base=new Map();
    }
    const entries=[];
    for(const r of rows){
      if(r.qty===0&&!replaceAll){
        invState.base.delete(r.key);
        entries.push({key:r.key,qty:0});
      }else if(r.qty===0){
        /* 교체 모드에서 0은 없는 것으로 */
      }else{
        const entry={key:r.key,qty:r.qty,updatedAtMs:Date.now()};
        invState.base.set(r.key,entry);
        entries.push(entry);
      }
      if(!invState.items.has(r.key)){
        const item=invMakeItem(r.style,r.color,r.size);
        invState.items.set(r.key,item);changedItems.push(item);
      }
    }
    await invPersistBaseEntries(entries,[]);
    if(changedItems.length)await invPersistItems(changedItems);
    invState.ui.basePreview=null;
    invState.ui.baseStatus=`✓ 기초재고 ${rows.length}개 항목 반영 완료 (합계 ${invFmtNum(rows.reduce((s,r)=>s+r.qty,0))}장)`;
    invClearBanner();
  }catch(e){invSetBanner('기초재고 반영 실패: '+(e.message||e),'bad');}
  invRenderBasePanel();
}
function invDownloadBaseTemplate(){
  const rows=[['품목코드','컬러','사이즈','기초수량'],['B-S1','BLACK','S',0],['AR-2944','CHARCOAL','32',0]];
  const ws=XLSX.utils.aoa_to_sheet(rows);
  ws['!cols']=[{wch:14},{wch:14},{wch:8},{wch:10}];
  const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,ws,'기초재고');
  XLSX.writeFile(wb,'재고관리_기초재고_양식.xlsx');
}
async function invSetBaseDate(v){
  invState.settings.baseDate=norm(v);
  try{await invSaveSettings();invState.ui.baseStatus=`기준일 저장 완료 — ${v||'미설정'}`;invClearBanner();}
  catch(e){invSetBanner('기준일 저장 실패: '+(e.message||e),'bad');}
  invRenderBasePanel();
}
async function invSaveBaseEdits(){
  const inputs=[...document.querySelectorAll('[data-inv-base-key]')];
  if(!inputs.length)return;
  const entries=[];const newItems=[];
  for(const inp of inputs){
    const key=inp.dataset.invBaseKey;
    const qty=num(inp.value);
    const old=invState.base.get(key);
    const oldQty=old?Number(old.qty||0):0;
    if(qty===oldQty&&!(qty===0&&!old))continue;
    if(qty>0){
      const p=invParseKey(key);
      invState.base.set(key,{key,qty,updatedAtMs:Date.now()});
      entries.push({key,qty});
      if(!invState.items.has(key)){const item=invMakeItem(p.style,p.color,p.size);invState.items.set(key,item);newItems.push(item);}
    }else{
      invState.base.delete(key);
      entries.push({key,qty:0});
    }
  }
  if(!entries.length){invState.ui.baseStatus='변경된 기초수량이 없습니다.';invRenderBasePanel();return;}
  try{
    await invPersistBaseEntries(entries,[]);
    if(newItems.length)await invPersistItems(newItems);
    invState.ui.baseStatus=`✓ 기초수량 ${entries.length}건 저장 완료`;
    invClearBanner();
  }catch(e){invSetBanner('기초수량 저장 실패: '+(e.message||e),'bad');}
  invRenderBasePanel();
}
async function invAddBaseRow(){
  const style=norm(document.getElementById('invAddBaseStyle')?.value);
  const color=norm(document.getElementById('invAddBaseColor')?.value);
  const size=norm(document.getElementById('invAddBaseSize')?.value);
  const qty=num(document.getElementById('invAddBaseQty')?.value);
  if(!style||!size){invState.ui.baseStatus='품목코드와 사이즈를 입력해 주세요.';invRenderBasePanel();return;}
  const key=invSkuKey(style,color,size);
  try{
    invState.base.set(key,{key,qty,updatedAtMs:Date.now()});
    const entries=[{key,qty}];
    let itemChanged=false;
    if(!invState.items.has(key)){const item=invMakeItem(style,color,size);invState.items.set(key,item);await invPersistItems([item]);itemChanged=true;}
    await invPersistBaseEntries(entries,[]);
    invState.ui.baseStatus=`✓ ${invKeyLabel(key)} 기초수량 ${invFmtNum(qty)}장 저장 완료`;
    invClearBanner();
  }catch(e){invSetBanner('기초 품목 추가 실패: '+(e.message||e),'bad');}
  invRenderBasePanel();
}
async function invDeleteBaseRow(key){
  if(!key)return;
  try{
    invState.base.delete(key);
    await invPersistBaseEntries([], [key]);
    invState.ui.baseStatus=`${invKeyLabel(key)} 기초재고를 0으로 지웠습니다.`;
  }catch(e){invSetBanner('기초재고 삭제 실패: '+(e.message||e),'bad');}
  invRenderBasePanel();
}
async function invSaveMatchRuleFromForm(){
  const name=norm(document.getElementById('invRuleName')?.value);
  const saleColor=norm(document.getElementById('invRuleSaleColor')?.value);
  const saleSize=norm(document.getElementById('invRuleSaleSize')?.value);
  const style=norm(document.getElementById('invRuleStyle')?.value);
  const color=norm(document.getElementById('invRuleColor')?.value);
  const size=norm(document.getElementById('invRuleSize')?.value);
  if(!name||!style){invState.ui.ruleStatus='판매 품목명과 대상 품목코드는 꼭 입력해 주세요.';invRenderBasePanel();return;}
  await invSaveMatchRuleObject({saleItemName:name,saleColor,saleSize,targetStyle:style,targetColor:color,targetSize:size,note:'직접 등록'});
  const inputs=['invRuleName','invRuleSaleColor','invRuleSaleSize','invRuleStyle','invRuleColor','invRuleSize'];
  for(const id of inputs){const el=document.getElementById(id);if(el)el.value='';}
}
async function invSaveMatchRuleObject(obj){
  try{
    const id='MR_'+simpleHash(`${invNormText(obj.saleItemName)}|${obj.saleColor||''}|${obj.saleSize||''}|${obj.targetStyle}|${obj.targetColor||''}|${obj.targetSize||''}`);
    const rule={id,saleItemName:norm(obj.saleItemName),saleColor:norm(obj.saleColor||'').toUpperCase(),saleSize:norm(obj.saleSize||'').toUpperCase(),targetStyle:invNormStyle(obj.targetStyle),targetColor:invNormColor(obj.targetColor||''),targetSize:invNormSize(obj.targetSize||''),note:obj.note||'',createdAtMs:Date.now()};
    const i=invState.matchRules.findIndex(r=>r.id===id);
    if(i>=0)invState.matchRules[i]=rule;else invState.matchRules.unshift(rule);
    await invPersistMatchRule(rule);
    /* 규칙이 새 품목을 가리키면 품목 마스터에 등록해 둔다 */
    if(rule.targetStyle&&rule.targetColor&&rule.targetSize&&!invState.items.has(invSkuKey(rule.targetStyle,rule.targetColor,rule.targetSize))){
      const item=invMakeItem(rule.targetStyle,rule.targetColor,rule.targetSize);
      invState.items.set(item.key,item);await invPersistItems([item]);
    }
    invState.ui.ruleStatus=`✓ 매칭 규칙 저장 — "${rule.saleItemName}" → ${invKeyLabel(invSkuKey(rule.targetStyle,rule.targetColor||'?',rule.targetSize||'?'))}`;
    invClearBanner();
  }catch(e){invSetBanner('매칭 규칙 저장 실패: '+(e.message||e),'bad');}
  invRenderBasePanel();
}
async function invDeleteMatchRuleById(id){
  const rule=invState.matchRules.find(r=>r.id===id);
  if(!rule)return;
  try{
    invState.matchRules=invState.matchRules.filter(r=>r.id!==id);
    await invDeleteMatchRule(id);
    invState.ui.ruleStatus=`매칭 규칙 삭제 — "${rule.saleItemName}"`;
  }catch(e){invSetBanner('매칭 규칙 삭제 실패: '+(e.message||e),'bad');}
  invRenderBasePanel();
}
function invRenderBasePanel(){
  const host=document.getElementById('invPanelBase');
  if(!host)return;
  const computed=invGetComputed();
  const baseDate=invDashToYmd(invState.settings.baseDate);
  const pv=invState.ui.basePreview;
  const catalogStyles=invCatalogStyles();
  let html='';
  /* 기준일 */
  html+=`<div class="inv-card"><div class="inv-card-head"><h3>기초재고 기준일</h3><span class="inv-chip">기초재고가 시작되는 날</span></div>
    <p class="inv-hint">이 기준일(당일 포함) 이후 날짜의 판매 데이터만 재고에서 차감합니다. 기초재고 수량은 기준일 시점의 창고+매장 합산 실물입니다.</p>
    <div class="inv-toolbar"><label class="inv-field"><small>기준일</small><input type="date" id="invBaseDate" value="${invEscAttr(invYmdToDash(baseDate))}" onchange="invSetBaseDate(this.value)"></label>
    <span class="inv-muted inv-small">${baseDate?`현재 기준: ${invYmdToDash(baseDate)} 이후 판매 차감`:'기준일을 정하면 기준일 이전 판매는 자동 제외됩니다.'}</span></div>
    ${invState.ui.baseStatus?`<div class="inv-inline-status">${invEsc(invState.ui.baseStatus)}</div>`:''}
  </div>`;
  /* 엑셀 업로드 */
  html+=`<div class="inv-card"><div class="inv-card-head"><h3>기초재고 엑셀 일괄 업로드</h3><span class="inv-chip">품목코드 · 컬러 · 사이즈 · 기초수량</span></div>
    <p class="inv-hint">엑셀 첫 시트에서 헤더(품목코드/STYLE, 컬러, 사이즈, 기초수량/수량)를 찾아 읽습니다. 업로드 후 미리보기를 확인하고 반영하세요.</p>
    <div class="inv-toolbar">
      <input id="invBaseFile" type="file" accept=".xlsx,.xls" onchange="invOnBaseFileChange(this)">
      <button type="button" class="btn light inv-btn-sm" onclick="invDownloadBaseTemplate()">기초재고 양식 다운로드</button>
      <label class="inv-check"><input type="checkbox" id="invBaseReplaceAll"> 기존 기초재고 전체 교체</label>
    </div>`;
  if(pv){
    html+=`<div class="inv-subbox"><h4>업로드 미리보기 — ${pv.rows.length}개 항목 · 합계 ${invFmtNum(pv.rows.reduce((s,r)=>s+r.qty,0))}장</h4>
      ${pv.errors.length?`<div class="inv-alert warn">${invEsc(pv.errors.slice(0,10).join(' / '))}${pv.errors.length>10?` 외 ${pv.errors.length-10}건`:''}</div>`:''}
      <div class="inv-table-wrap inv-small-table"><table class="inv-table"><thead><tr><th>품목코드</th><th>컬러</th><th>사이즈</th><th class="inv-num">기초수량</th></tr></thead><tbody>
      ${pv.rows.slice(0,80).map(r=>`<tr><td><b>${invEsc(r.style)}</b></td><td>${invEsc(r.color)}</td><td>${invEsc(r.size)}</td><td class="inv-num">${invFmtNum(r.qty)}</td></tr>`).join('')}
      </tbody></table></div>${pv.rows.length>80?`<div class="inv-muted inv-small">앞 80개만 표시 (전체 ${pv.rows.length}개)</div>`:''}
      <div class="inv-actions"><button type="button" class="btn" onclick="invApplyBasePreview()">기초재고에 반영</button>
      <button type="button" class="btn light" onclick="invState.ui.basePreview=null;invRenderBasePanel()">미리보기 닫기</button></div></div>`;
  }
  html+=`</div>`;
  /* 직접 입력/수정 */
  const baseRows=[...invState.base.values()].slice().sort((a,b)=>invCompareSku(a.key,b.key));
  html+=`<div class="inv-card"><div class="inv-card-head"><h3>기초재고 직접 입력 · 수정</h3><span class="inv-chip">${baseRows.length}개 품목</span></div>
    <div class="inv-table-wrap inv-base-wrap"><table class="inv-table"><thead><tr><th>품목코드</th><th>컬러</th><th>사이즈</th><th class="inv-num">기초수량</th><th>관리</th></tr></thead><tbody>
    ${baseRows.length?baseRows.map(b=>{const p=invParseKey(b.key);return `<tr><td><b>${invEsc(p.style)}</b></td><td>${invEsc(p.color)}</td><td>${invEsc(p.size)}</td><td class="inv-num"><input class="inv-num-input" type="number" min="0" step="1" value="${Number(b.qty||0)}" data-inv-base-key="${invEscAttr(b.key)}"></td><td><button type="button" class="btn danger inv-btn-sm" onclick="this.closest('tr');invDeleteBaseRowByBtn(this)" data-inv-base-del="${invEscAttr(b.key)}">0으로 지우기</button></td></tr>`;}).join(''):`<tr><td colspan="5" class="inv-empty-cell">아직 기초재고가 없습니다. 아래에서 품목을 추가하거나 엑셀로 올려 보세요.</td></tr>`}
    </tbody></table></div>
    <div class="inv-toolbar inv-add-row">
      <input id="invAddBaseStyle" type="text" placeholder="품목코드 (예: B-S1)" list="invStyleList">
      <input id="invAddBaseColor" type="text" placeholder="컬러 (예: BLACK)">
      <input id="invAddBaseSize" type="text" placeholder="사이즈 (예: S / 52)">
      <input id="invAddBaseQty" type="number" min="0" step="1" placeholder="기초수량" style="width:110px">
      <button type="button" class="btn inv-btn-sm" onclick="invAddBaseRow()">기초 품목 추가</button>
      <button type="button" class="btn light inv-btn-sm" onclick="invSaveBaseEdits()">변경된 기초수량 저장</button>
    </div>
    <datalist id="invStyleList">${catalogStyles.map(s=>`<option value="${invEscAttr(s)}"></option>`).join('')}</datalist>
  </div>`;
  /* 매칭 규칙 */
  html+=`<div class="inv-card"><div class="inv-card-head"><h3>품목 매칭 규칙 <span class="inv-chip">예외용</span></h3><span class="inv-chip">${invState.matchRules.length}개</span></div>
    <p class="inv-hint">기본은 <b>동일 품목명 자동 연결</b>입니다. 판매 품목명이 패킹리스트 코드와 다를 때만 여기에 묶어 주세요. (패킹리스트 코드/이름 ↔ 판매 품목명)</p>
    <div class="inv-toolbar inv-rule-form">
      <input id="invRuleName" type="text" placeholder="판매 품목명 (예: 비니블랙)">
      <input id="invRuleSaleColor" type="text" placeholder="판매 컬러(선택)" style="width:120px">
      <input id="invRuleSaleSize" type="text" placeholder="판매 사이즈(선택)" style="width:120px">
      <span class="inv-arrow">→</span>
      <input id="invRuleStyle" type="text" placeholder="대상 품목코드 (예: B-S1)" list="invStyleList">
      <input id="invRuleColor" type="text" placeholder="대상 컬러 (예: BLACK)" style="width:140px">
      <input id="invRuleSize" type="text" placeholder="대상 사이즈(비우면 판매 사이즈)" style="width:190px">
      <button type="button" class="btn inv-btn-sm" onclick="invSaveMatchRuleFromForm()">규칙 저장</button>
    </div>
    ${invState.ui.ruleStatus?`<div class="inv-inline-status">${invEsc(invState.ui.ruleStatus)}</div>`:''}
    <div class="inv-table-wrap inv-small-table"><table class="inv-table"><thead><tr><th>판매 품목명</th><th>판매 컬러</th><th>판매 사이즈</th><th></th><th>대상 품목코드</th><th>대상 컬러</th><th>대상 사이즈</th><th>메모</th><th>관리</th></tr></thead><tbody>
    ${invState.matchRules.length?invState.matchRules.map(r=>`<tr><td><b>${invEsc(r.saleItemName)}</b></td><td>${invEsc(r.saleColor||'')}</td><td>${invEsc(r.saleSize||'')}</td><td>→</td><td><b>${invEsc(r.targetStyle)}</b></td><td>${invEsc(r.targetColor||'')}</td><td>${invEsc(r.targetSize||'')||'(유지)'}</td><td>${invEsc(r.note||'')}</td><td><button type="button" class="btn danger inv-btn-sm" onclick="invDeleteMatchRuleById('${invEscAttr(r.id)}')">삭제</button></td></tr>`).join(''):`<tr><td colspan="9" class="inv-empty-cell">저장된 예외 매칭 규칙이 없습니다. 동일 품목명은 자동으로 연결됩니다.</td></tr>`}
    </tbody></table></div>
  </div>`;
  /* 판매 데이터 연동 */
  const batches=invState.salesBatches||[];
  const unmatched=computed.stock.unmatched||[];
  invState.ui._unmatchedCache=unmatched;
  const salesMatched=(computed.stock.matchedSales||[]).filter(x=>x.deducted!==false);
  const smW=salesMatched.filter(x=>x.loc==='warehouse').reduce((s,x)=>s+x.qty,0);
  const smS=salesMatched.filter(x=>x.loc==='store').reduce((s,x)=>s+x.qty,0);
  html+=`<div class="inv-card"><div class="inv-card-head"><h3>현재 판매 데이터 연동 <span class="inv-plus">(−)</span></h3><span class="inv-chip">기준일 이후만 차감</span></div>
    <p class="inv-hint">기존 <b>매출변환</b>에서 올린 판매 데이터를 불러와 <b>기준일 이후</b> 날짜만 품목·컬러·사이즈별로 재고에서 차감합니다. 판매량은 창고/매장을 따로 집계합니다. 알자나 판매내역 엑셀(또는 이카운트 판매입력 파일)을 직접 올려도 됩니다.</p>
    <div class="inv-toolbar">
      ${!(typeof isBossRole==='function'&&isBossRole())?`<button type="button" class="btn inv-btn-sm" onclick="invSyncSalesFromJobs()" ${invState.ui.salesSyncBusy?'disabled':''}>매출변환 판매 불러오기</button>`:''}
      <label class="btn light inv-btn-sm inv-file-label">판매 엑셀 직접 업로드<input id="invSalesFile" type="file" accept=".xlsx,.xls" multiple onchange="invOnSalesFilesChange(this)"></label>
      <span class="inv-muted inv-small">불러온 판매 ${invFmtNum(salesMatched.length)}행 · 창고 ${invFmtNum(smW)}장 · 매장 ${invFmtNum(smS)}장 · 기준일 이전 제외 ${invFmtNum(computed.stock.skippedBeforeBase)}행</span>
    </div>
    ${invState.ui.salesSyncStatus?`<div class="inv-inline-status ${invState.ui.salesSyncBusy?'busy':''}">${invEsc(invState.ui.salesSyncStatus)}</div>`:''}
    <div class="inv-subbox"><h4>불러온 판매 배치 (${batches.length}건)</h4>
    ${batches.length?`<div class="inv-table-wrap inv-small-table"><table class="inv-table"><thead><tr><th>출처</th><th>파일/작업</th><th>기간</th><th class="inv-num">행</th><th class="inv-num">수량 합</th><th>불러온 시각</th><th>관리</th></tr></thead><tbody>
      ${batches.map(b=>`<tr><td>${invEsc(b.source||'')}</td><td>${invEsc(b.fileName||b.jobName||'')}</td><td>${invEsc(invYmdToDash(b.periodStart)||'—')} ~ ${invEsc(invYmdToDash(b.periodEnd)||'—')}</td><td class="inv-num">${invFmtNum(b.rowCount)}</td><td class="inv-num">${invFmtNum(b.totalQty)}</td><td>${b.importedAtMs?invEsc(new Date(b.importedAtMs).toLocaleString('ko-KR')):'—'}</td><td><button type="button" class="btn danger inv-btn-sm" onclick="invDeleteSalesBatchConfirm('${invEscAttr(b.id)}')">삭제</button></td></tr>`).join('')}
    </tbody></table></div>`:`<div class="inv-empty">아직 불러온 판매 데이터가 없습니다. “매출변환 판매 불러오기”를 누르거나 판매 엑셀을 올려 보세요.</div>`}
    </div>
    <div class="inv-subbox"><h4>매칭 안 된 판매 품목 (${unmatched.length}종)</h4>
    <p class="inv-hint inv-small">판매 품목명이 재고 SKU와 자동으로 이어지지 않은 줄입니다. 아래에서 대상 품목·컬러·사이즈를 지정해 규칙으로 저장하면 바로 재고 차감에 반영됩니다.</p>
    ${unmatched.length?`<div class="inv-table-wrap inv-small-table"><table class="inv-table"><thead><tr><th>판매 품목명</th><th>판매 컬러</th><th>판매 사이즈</th><th class="inv-num">수량</th><th class="inv-num">창고</th><th class="inv-num">매장</th><th>대상 품목코드</th><th>대상 컬러</th><th>대상 사이즈</th><th>관리</th></tr></thead><tbody>
      ${unmatched.map((u,i)=>`<tr><td><b>${invEsc(u.name)}</b></td><td>${invEsc(u.color)}</td><td>${invEsc(u.size)}</td><td class="inv-num">${invFmtNum(u.qty)}</td><td class="inv-num">${invFmtNum(u.qtyWarehouse)}</td><td class="inv-num">${invFmtNum(u.qtyStore)}</td>
        <td><input id="invUnmStyle_${i}" type="text" list="invStyleList" placeholder="예: B-S1"></td>
        <td><input id="invUnmColor_${i}" type="text" placeholder="컬러" value="${invEscAttr(u.color||'')}"></td>
        <td><input id="invUnmSize_${i}" type="text" placeholder="사이즈" value="${invEscAttr(u.size||'')}"></td>
        <td><button type="button" class="btn inv-btn-sm" onclick="invCreateRuleFromUnmatched(${i})">규칙 저장</button></td></tr>`).join('')}
    </tbody></table></div>`:`<div class="inv-empty">매칭 안 된 판매 품목이 없습니다.</div>`}
    </div>
  </div>`;
  host.innerHTML=html;
}
function invDeleteBaseRowByBtn(btn){
  const key=btn&&btn.dataset?btn.dataset.invBaseDel:'';
  if(key)invDeleteBaseRow(key);
}
function invCreateRuleFromUnmatched(idx){
  const u=(invState.ui._unmatchedCache||[])[idx];
  if(!u){return;}
  const style=norm(document.getElementById(`invUnmStyle_${idx}`)?.value);
  const color=norm(document.getElementById(`invUnmColor_${idx}`)?.value);
  const size=norm(document.getElementById(`invUnmSize_${idx}`)?.value);
  if(!style){invState.ui.ruleStatus='대상 품목코드를 입력해 주세요.';invRenderBasePanel();return;}
  invSaveMatchRuleObject({saleItemName:u.name,saleColor:u.color||'',saleSize:u.size||'',targetStyle:style,targetColor:color||u.color||'',targetSize:size||u.size||'',note:'매칭 안 된 판매에서 등록'});
}

/* 현재 판매 데이터(매출변환 · 파일 업로드) 파싱 */
function invIsSalesHeader(row){
  const texts=(row||[]).map(c=>invNormText(c).replace(/\s+/g,''));
  const hasDate=texts.some(t=>t==='일자'||t==='날짜'||t==='판매일'||t==='DATE'||t==='일자(YMD)');
  const hasItem=texts.some(t=>t==='상품명'||t==='품목명'||t==='품목코드'||t==='STYLE'||t==='품목');
  const hasQty=texts.some(t=>t==='수량'||t==='QTY'||t==='QUANTITY');
  return hasDate&&hasItem&&hasQty;
}
function invFindSalesHeaderRow(aoa){
  for(let i=0;i<Math.min(aoa.length,40);i++){
    if(invIsSalesHeader(aoa[i]))return i;
  }
  return -1;
}
function invSalesColsFromHeader(row){
  const texts=(row||[]).map(c=>invNormText(c).replace(/\s+/g,''));
  const find=(aliases,contains=true)=>{
    for(const a of aliases){const t=invNormText(a).replace(/\s+/g,'');const i=texts.findIndex(x=>x===t);if(i>=0)return i;}
    if(contains)for(const a of aliases){const t=invNormText(a).replace(/\s+/g,'');const i=texts.findIndex(x=>x.includes(t));if(i>=0)return i;}
    return -1;
  };
  return {
    date:find(['일자','판매일','날짜','DATE']),
    no:find(['No.','NO','번호','전표번호'],false),
    kind:find(['구분','거래유형'],false),
    name:find(['상품명','품목명','품목코드','STYLE','품목']),
    color:find(['컬러','색상','COLOR']),
    size:find(['치수','규격','사이즈','SIZE']),
    qty:find(['수량','QTY','QUANTITY']),
    amt:find(['금액','매출금액','공급가액','합계','AMOUNT']),
    cust:find(['거래처명','거래처','판매처','받는곳','고객']),
    custCode:find(['거래처코드'],false),
    loc:find(['출하창고','창고/매장','매장/창고'],false),
    giver:find(['주는곳','주는처','출고처'],false)
  };
}
function invSalesRowLoc(row,cols,opts){
  const locText=cols.loc>=0?norm(row[cols.loc]):'';
  if(/매장|store/i.test(locText))return 'store';
  if(/창고|warehouse/i.test(locText))return 'warehouse';
  const giver=cols.giver>=0?norm(row[cols.giver]):'';
  if(giver.includes('아도라진')||giver.includes('매장'))return 'store';
  if(giver.includes('아도라블')||giver.includes('창고'))return 'warehouse';
  const hint=norm(opts&&opts.locHint||'');
  if(hint==='store'||hint==='warehouse')return hint;
  const fname=norm(opts&&opts.fileName||'');
  if(fname.includes('매장'))return 'store';
  if(fname.includes('창고'))return 'warehouse';
  return 'warehouse';
}
function invParseSalesWorkbook(wb,opts={}){
  const out={records:[],errors:[],usedSheets:[]};
  if(!wb||!Array.isArray(wb.SheetNames)){out.errors.push('엑셀 시트를 찾지 못했습니다.');return out;}
  for(const sh of wb.SheetNames){
    const aoa=invSheetAoa(wb,sh);
    if(!aoa.length)continue;
    const hi=invFindSalesHeaderRow(aoa);
    if(hi<0)continue;
    const cols=invSalesColsFromHeader(aoa[hi]);
    if(cols.date<0||cols.name<0||cols.qty<0)continue;
    /* 파일명/시트명 힌트: 시트명에 매장/창고가 있으면 locHint로 */
    const sheetHint=/매장|store/i.test(sh)?'store':(/창고|warehouse/i.test(sh)?'warehouse':'');
    let count=0;
    const exclusions=(opts.exclusions&&Object.keys(opts.exclusions).length)?opts.exclusions:null;
    const productIdxByTicket=new Map();
    for(let i=hi+1;i<aoa.length;i++){
      const row=aoa[i]||[];
      const d=invParseDateCell(row[cols.date]);
      if(!d)continue;
      const name=norm(row[cols.name]);
      if(name==='부가세')continue;
      const kind=cols.kind>=0?norm(row[cols.kind]):'';
      const loc=invSalesRowLoc(row,cols,{fileName:opts.fileName,sheetName:sh,locHint:sheetHint});
      let cust='';
      if(cols.cust>=0)cust=norm(row[cols.cust]);
      if(!cust&&cols.custCode>=0)cust=norm(row[cols.custCode]);
      /* v5.02: '반영제외'(itemOneTimeExclusions) — buildSales 와 같은 occurrenceKey 규칙으로 이 행을 재고 판매(−)에서도 뺀다. */
      const isSaleKind=['판매','반품'].includes(kind);
      if(exclusions&&isSaleKind){
        const tkey=keyTicket(loc,d,cols.no>=0?String(row[cols.no]??''):'',cust);
        const pIdx=productIdxByTicket.get(tkey)||0;
        productIdxByTicket.set(tkey,pIdx+1);
        const occKey=safeId(`itemrow|${tkey}|${pIdx}|${name}`);
        if(exclusions[occKey])continue;
      }
      if(!name)continue;
      const qtyRaw=num(row[cols.qty]);
      if(!qtyRaw)continue;
      let qty=qtyRaw;
      if(/반품|취소|반출/.test(kind))qty=-Math.abs(qty);
      else if(/판매|출고/.test(kind))qty=Math.abs(qty);
      let amt=cols.amt>=0?num(row[cols.amt]):0;
      if(qty<0&&amt>0)amt=-amt;
      const color=cols.color>=0?norm(row[cols.color]):'';
      const size=cols.size>=0?norm(row[cols.size]):'';
      out.records.push({d,loc,name,color,size,qty,cust:norm(cust),amt});
      count++;
    }
    if(count)out.usedSheets.push(`${sh}(${count}행)`);
  }
  if(!out.records.length)out.errors.push('판매 데이터 헤더(일자·상품명/품목명·수량)를 찾지 못했습니다.');
  return out;
}
function invAggregateSalesByKey(records){
  const map=new Map();
  for(const r of records){
    const k=`${r.d}|${r.loc}|${invNormText(r.name)}|${invNormColor(r.color)}|${invNormSize(r.size)}|${invNormText(r.cust)}`;
    if(!map.has(k))map.set(k,{d:r.d,loc:r.loc,name:norm(r.name),color:norm(r.color),size:norm(r.size),qty:0,cust:norm(r.cust),amt:0});
    const row=map.get(k);
    row.qty+=Number(r.qty||0);
    row.amt+=Number(r.amt||0);
  }
  return [...map.values()].filter(x=>x.qty!==0);
}
function invBuildSalesBatchMeta(id,source,fileName,records,extra={}){
  const dates=records.map(r=>r.d).filter(Boolean).sort();
  return {
    id,source,fileName:fileName||'',jobName:extra.jobName||'',jobId:extra.jobId||'',
    importedAtMs:Date.now(),periodStart:dates[0]||'',periodEnd:dates[dates.length-1]||'',
    rowCount:records.length,totalQty:records.reduce((s,r)=>s+Number(r.qty||0),0),
    totalAmount:records.reduce((s,r)=>s+Number(r.amt||0),0),
    ...extra
  };
}
async function invOnSalesFilesChange(input){
  const files=[...(input&&input.files||[])];
  if(!files.length)return;
  invState.ui.salesSyncBusy=true;
  invState.ui.salesSyncStatus=`판매 엑셀 ${files.length}개 읽는 중…`;
  invRenderBasePanel();
  try{
    const added=[];const skipped=[];
    for(const f of files){
      const buf=await f.arrayBuffer();
      const wb=XLSX.read(new Uint8Array(buf),{type:'array'});
      const parsed=invParseSalesWorkbook(wb,{fileName:f.name});
      if(!parsed.records.length){skipped.push(`${f.name}: ${parsed.errors.join(', ')||'판매 행 없음'}`);continue;}
      const records=invAggregateSalesByKey(parsed.records);
      const id='sales_file_'+simpleHash(`${f.name}|${f.size}|${f.lastModified}`);
      const meta=invBuildSalesBatchMeta(id,'manual',f.name,records,{});
      const old=i=>invState.salesBatches.find(x=>x.id===id);
      if(old(id)){
        invState.salesBatches=invState.salesBatches.filter(x=>x.id!==id);
        invState.salesRowsByBatch.delete(id);
      }
      invState.salesBatches.unshift(meta);invState.salesRowsByBatch.set(id,records);
      invRebuildSalesFlat();invState.salesRowsLoaded=true;
      await invSaveSalesBatch(meta,records);
      added.push(`${f.name} ${records.length}행`);
    }
    invState.ui.salesSyncStatus=`✓ 판매 엑셀 반영 — ${added.join(' · ')||'없음'}${skipped.length?` · 건너뜀: ${skipped.join(' / ')}`:''}`;
    invClearBanner();
  }catch(e){
    invState.ui.salesSyncStatus='';
    invSetBanner('판매 엑셀을 읽지 못했습니다: '+(e.message||e),'bad');
  }finally{invState.ui.salesSyncBusy=false;invRenderBasePanel();}
}
async function invSyncSalesFromJobs(){
  if(invState.ui.salesSyncBusy)return;
  invState.ui.salesSyncBusy=true;
  invState.ui.salesSyncStatus='매출변환 판매 데이터 불러오는 중…';
  invRenderBasePanel();
  try{
    const baseDate=invDashToYmd(invState.settings.baseDate);
    const batches=[];
    /* 1) 이 브라우저에 저장된 매출변환 작업(IndexedDB) — 원본 장끼 파일이 있으면 그대로 파싱 */
    let localJobs=[];
    try{if(typeof localGetAllJobs==='function')localJobs=await localGetAllJobs();}catch(e){console.warn('로컬 매출변환 작업 조회 실패',e);}
    for(const job of localJobs){
      if(!job||!job.id)continue;
      const meta=job.state&&job.state.meta||{};
      const summary=(job.state&&job.state.salesSummary)||job.salesSummary||[];
      if(baseDate&&summary.length&&summary.every(s=>invDashToYmd(s.date)&&invDashToYmd(s.date)<baseDate))continue;
      const files=[...(job.files&&job.files.jangki||[])];
      const exclusions=(job.itemOneTimeExclusions||(job.state&&job.state.itemOneTimeExclusions)||{});
      let records=[];
      let sourceLabel='매출변환(로컬 원본)';
      if(files.length){
        for(const f of files){
          try{
            const buf=await f.arrayBuffer();
            const wb=XLSX.read(new Uint8Array(buf),{type:'array'});
            const parsed=invParseSalesWorkbook(wb,{fileName:f.name||'',exclusions});
            records.push(...parsed.records);
          }catch(e){console.warn('매출변환 원본 파일 파싱 실패',f.name,e);}
        }
      }else{
        sourceLabel='매출변환(저장된 판매행)';
        const rows=(job.state&&job.state.salesRows)||[];
        const rowMeta=(job.state&&job.state.salesRowMeta)||[];
        for(let i=0;i<rows.length;i++){
          const r=rows[i]||[];const m=rowMeta[i]||{};
          const d=invParseDateCell(r[0]);
          if(!d)continue;
          const qty=Number(r[11]||0);if(!qty)continue;
          const amtStored=(Number(r[14]||0)+Number(r[15]||0))||(Number(r[12]||0)*qty);
          records.push({d,loc:m.loc==='store'?'store':'warehouse',name:norm(r[8]),color:'',size:norm(r[10]),qty,cust:norm(m.cust||r[2]),amt:amtStored});
        }
      }
      if(!records.length)continue;
      const agg=invAggregateSalesByKey(records);
      const id='sales_localjob_'+simpleHash(String(job.id));
      const bmeta=invBuildSalesBatchMeta(id,sourceLabel,job.name||meta.customerFileName||job.id,agg,{jobId:job.id,jobName:job.name||''});
      batches.push({meta:bmeta,rows:agg});
    }
    /* 2) Firebase에 저장된 매출변환 작업 — 로컬에 없는 작업은 원본 장끼 파일을 내려받아 파싱 (대표님 계정은 매출변환 자료 접근 불가라 건너뜀) */
    if(typeof user!=='undefined'&&user&&typeof getAllCloudJobs==='function'&&!(typeof isBossRole==='function'&&isBossRole())){
      try{
        const cloudJobs=await getAllCloudJobs();
        const localIds=new Set(batches.map(b=>b.meta.jobId).filter(Boolean));
        for(const job of cloudJobs){
          if(!job||!job.id||localIds.has(job.id))continue;
          const summary=job.salesSummary||[];
          if(baseDate&&summary.length&&summary.every(s=>invDashToYmd(s.date)&&invDashToYmd(s.date)<baseDate))continue;
          const refs=(job.fileRefs||[]).filter(r=>r.kind==='jangki');
          if(!refs.length)continue;
          const exclusions=(job.itemOneTimeExclusions||{});
          invState.ui.salesSyncStatus=`Firebase 작업 "${job.name||job.id}" 원본 불러오는 중…`;
          const records=[];
          for(const ref of refs){
            try{
              const f=await downloadJobFile(job.id,ref);
              const buf=await f.arrayBuffer();
              const wb=XLSX.read(new Uint8Array(buf),{type:'array'});
              const parsed=invParseSalesWorkbook(wb,{fileName:ref.name||f.name||'',exclusions});
              records.push(...parsed.records);
            }catch(e){console.warn('Firebase 매출변환 파일 파싱 실패',job.id,ref.name,e);}
          }
          if(!records.length)continue;
          const agg=invAggregateSalesByKey(records);
          const id='sales_cloudjob_'+simpleHash(String(job.id));
          const bmeta=invBuildSalesBatchMeta(id,'매출변환(Firebase 원본)',job.name||job.id,agg,{jobId:job.id,jobName:job.name||''});
          batches.push({meta:bmeta,rows:agg});
        }
      }catch(e){console.warn('Firebase 매출변환 작업 조회 실패',e);}
    }
    /* 저장(같은 작업 id는 교체) */
    for(const b of batches){
      if(invState.salesBatches.some(x=>x.id===b.meta.id)){
        invState.salesBatches=invState.salesBatches.filter(x=>x.id!==b.meta.id);
        invState.salesRowsByBatch.delete(b.meta.id);
      }
      invState.salesBatches.unshift(b.meta);invState.salesRowsByBatch.set(b.meta.id,b.rows);
      invRebuildSalesFlat();invState.salesRowsLoaded=true;
      await invSaveSalesBatch(b.meta,b.rows);
    }
    const totalRows=batches.reduce((s,b)=>s+b.rows.length,0);
    const totalQty=batches.reduce((s,b)=>s+b.meta.totalQty,0);
    invState.ui.salesSyncStatus=batches.length?`✓ 매출변환 판매 불러오기 완료 — 작업 ${batches.length}건 · ${invFmtNum(totalRows)}행 · ${invFmtNum(totalQty)}장`:((typeof isBossRole==='function'&&isBossRole())?'대표님 계정에서는 매출변환 작업 대신 아래 “판매 엑셀 직접 업로드”를 사용해 주세요.':'불러올 매출변환 판매 작업을 찾지 못했습니다. (로그인 전에는 이 PC에 저장된 작업만 보입니다)');
    invClearBanner();
  }catch(e){
    invState.ui.salesSyncStatus='';
    invSetBanner('매출변환 판매 불러오기 실패: '+(e.message||e),'bad');
  }finally{invState.ui.salesSyncBusy=false;invRenderBasePanel();}
}
async function invDeleteSalesBatchConfirm(id){
  const b=invState.salesBatches.find(x=>x.id===id);
  if(!b)return;
  if(typeof confirm==='function'&&!confirm(`판매 배치 "${b.fileName||b.id}"를 삭제할까요?\n이 배치의 판매 수량은 재고 차감에서 빠집니다.`))return;
  try{
    await invDeleteSalesBatch(id);
    invState.ui.salesSyncStatus=`판매 배치 삭제 완료 — ${b.fileName||b.id}`;
  }catch(e){invSetBanner('판매 배치 삭제 실패: '+(e.message||e),'bad');}
  invRenderBasePanel();
}

/* ── 실재고조사 화면 ── */
function invStartCountDraft(){
  const computed=invGetComputed();
  const draft=computed.rows.slice().sort((a,b)=>invCompareSku(a.key,b.key)).map(r=>({key:r.key,style:r.style,color:r.color,size:r.size,book:r.current,actual:''}));
  invState.ui.countDraft=draft;
  if(!invState.ui.countDate)invState.ui.countDate=invNowDash();
  invState.ui.countStatus=`현재 전산재고 ${draft.length}개 SKU를 불러왔습니다. 실재고 수량을 입력하세요.`;
  invRenderCountPanel();
}
function invClearCountDraft(){
  invState.ui.countDraft=null;
  invState.ui.countStatus='';
  invRenderCountPanel();
}
function invOnCountActualInput(idx,val){
  const draft=invState.ui.countDraft;
  if(!draft||!draft[idx])return;
  draft[idx].actual=val;
  const row=draft[idx];
  const cell=document.getElementById(`invCountDiff_${idx}`);
  const statusCell=document.getElementById(`invCountState_${idx}`);
  if(String(val).trim()===''){
    if(cell){cell.textContent='—';cell.className='inv-num';}
    if(statusCell){statusCell.innerHTML='<span class="inv-muted">미입력</span>';}
  }else{
    const diff=num(val)-Number(row.book||0);
    if(cell){cell.textContent=invFmtSigned(diff);cell.className='inv-num '+(diff>0?'inv-pos':(diff<0?'inv-neg':''));}
    if(statusCell){statusCell.innerHTML=diff===0?'<span class="inv-badge ok">일치</span>':(diff>0?'<span class="inv-badge warn">과잉</span>':'<span class="inv-badge bad">부족</span>');}
  }
  invUpdateCountSummary();
}
function invCountDraftStats(){
  const draft=invState.ui.countDraft||[];
  let entered=0,same=0,diffCount=0,totalDiff=0;
  for(const d of draft){
    if(String(d.actual).trim()==='')continue;
    entered++;
    const diff=num(d.actual)-Number(d.book||0);
    if(diff===0)same++;else diffCount++;
    totalDiff+=diff;
  }
  return {entered,same,diffCount,totalDiff,total:draft.length};
}
function invUpdateCountSummary(){
  const el=document.getElementById('invCountSummary');
  if(!el)return;
  const s=invCountDraftStats();
  el.innerHTML=`입력 <b>${invFmtNum(s.entered)}</b> / ${invFmtNum(s.total)} SKU · 일치 <b>${invFmtNum(s.same)}</b> · 과부족 <b>${invFmtNum(s.diffCount)}</b> · 차이 합계 <b class="${s.totalDiff>0?'inv-pos':(s.totalDiff<0?'inv-neg':'')}">${invFmtSigned(s.totalDiff)}</b>`;
}
function invOnCountFileChange(input){
  const f=input&&input.files&&input.files[0];
  if(!f)return;
  setTimeout(async()=>{
    try{
      const buf=await f.arrayBuffer();
      const wb=XLSX.read(new Uint8Array(buf),{type:'array'});
      const parsed=invParseCountWorkbook(wb);
      if(!parsed.rows.length)throw new Error(parsed.errors.join(' / ')||'실사 수량 헤더(품목코드·컬러·사이즈·실재고)를 찾지 못했습니다.');
      if(!invState.ui.countDraft)invStartCountDraft();
      const computed=invGetComputed();
      const bookByKey=new Map(computed.rows.map(r=>[r.key,r.current]));
      let filled=0;
      for(const u of parsed.rows){
        let d=invState.ui.countDraft.find(x=>x.key===u.key);
        if(!d){
          const p=invParseKey(u.key);
          d={key:u.key,style:p.style,color:p.color,size:p.size,book:bookByKey.has(u.key)?bookByKey.get(u.key):0,actual:''};
          invState.ui.countDraft.push(d);
        }
        d.actual=String(u.actualQty);
        filled++;
      }
      invState.ui.countDraft.sort((a,b)=>invCompareSku(a.key,b.key));
      invState.ui.countStatus=`실사 엑셀 ${f.name} — ${filled}개 SKU 실물 수량을 채웠습니다.`;
      invRenderCountPanel();
    }catch(e){
      invState.ui.countStatus='';
      invSetBanner('실사 엑셀을 읽지 못했습니다: '+(e.message||e),'bad');
      invRenderCountPanel();
    }
  },30);
}
function invParseCountWorkbook(wb){
  const out={rows:[],errors:[]};
  if(!wb||!Array.isArray(wb.SheetNames)){out.errors.push('엑셀 시트를 찾지 못했습니다.');return out;}
  for(const sh of wb.SheetNames){
    const aoa=invSheetAoa(wb,sh);
    for(let hi=0;hi<Math.min(aoa.length,30);hi++){
      const row=aoa[hi]||[];
      const styleCol=invHeaderIndex(row,['품목코드','STYLE','스타일','코드','CODE','품목명','품목']);
      const sizeCol=invHeaderIndex(row,['사이즈','SIZE','규격']);
      const actualCol=invHeaderIndex(row,['실재고','실사수량','실물수량','실수량','실재고수량','수량','QTY']);
      const colorCol=invHeaderIndex(row,['컬러','COLOR','색상']);
      if(styleCol<0||sizeCol<0||actualCol<0||actualCol===styleCol)continue;
      for(let i=hi+1;i<aoa.length;i++){
        const r=aoa[i]||[];
        const style=norm(r[styleCol]),size=norm(r[sizeCol]);
        if(!style||!size)continue;
        if(String(r[actualCol]).trim()==='')continue;
        const color=colorCol>=0?norm(r[colorCol]):'';
        out.rows.push({key:invSkuKey(style,color,size),style:invNormStyle(style),color:invNormColor(color),size:invNormSize(size),actualQty:num(r[actualCol])});
      }
      return out;
    }
  }
  out.errors.push('실사 헤더를 찾지 못했습니다.');
  return out;
}
async function invConfirmStocktake(){
  const draft=invState.ui.countDraft||[];
  const stats=invCountDraftStats();
  if(!stats.entered){invState.ui.countStatus='실재고 수량을 하나 이상 입력해 주세요.';invRenderCountPanel();return;}
  const countDate=invDashToYmd(invState.ui.countDate)||invNowDash();
  if(typeof confirm==='function'&&!confirm(`실재고조사를 확정할까요?\n조사일 ${countDate} · 입력 ${stats.entered} SKU · 차이 합계 ${invFmtSigned(stats.totalDiff)}장\n확정하면 현재고를 실재고 기준으로 조정하고 실사 이력을 보존합니다.`))return;
  try{
    const lines=[];let diffCount=0,totalDiff=0;
    for(const d of draft){
      if(String(d.actual).trim()==='')continue;
      const actual=num(d.actual),book=Number(d.book||0),diff=actual-book;
      lines.push({key:d.key,style:d.style,color:d.color,size:d.size,bookQty:book,actualQty:actual,diff,adjustQty:diff});
      if(diff!==0)diffCount++;
      totalDiff+=diff;
    }
    const doc={
      id:'CNT_'+countDate+'_'+simpleHash(JSON.stringify(lines)),
      countDate,status:'confirmed',confirmedAtMs:Date.now(),
      lines,totalDiff,enteredCount:lines.length,diffCount
    };
    invState.counts.unshift(doc);
    await invPersistCountDoc(doc);
    invState.ui.countDraft=null;
    invState.ui.countStatus=`✓ 실사 확정 — ${countDate} · ${lines.length}개 SKU · 과부족 ${diffCount}건 · 차이 합계 ${invFmtSigned(totalDiff)}장을 현재고에 반영했습니다.`;
    invClearBanner();
  }catch(e){invSetBanner('실사 확정 저장 실패: '+(e.message||e),'bad');}
  invRenderCountPanel();
}
async function invDeleteCountHistory(id){
  const c=invState.counts.find(x=>x.id===id);
  if(!c)return;
  if(typeof confirm==='function'&&!confirm(`실사 이력(${invYmdToDash(c.countDate)||c.countDate})을 삭제하고 조정을 취소할까요?\n이 실사로 조정된 수량 ${invFmtSigned(c.totalDiff||0)}장이 현재고에서 되돌아갑니다.`))return;
  try{
    invState.counts=invState.counts.filter(x=>x.id!==id);
    await invDeleteCountDoc(id);
    invState.ui.countStatus=`실사 이력 삭제 — ${invYmdToDash(c.countDate)||c.countDate}`;
  }catch(e){invSetBanner('실사 이력 삭제 실패: '+(e.message||e),'bad');}
  invRenderCountPanel();
}
function invRenderCountPanel(){
  const host=document.getElementById('invPanelCount');
  if(!host)return;
  const draft=invState.ui.countDraft;
  let html='';
  html+=`<div class="inv-card"><div class="inv-card-head"><h3>실재고조사</h3><span class="inv-chip">차이 = 실재고 − 전산재고</span></div>
    <p class="inv-hint">창고·매장에서 센 실물 수량을 표에 직접 입력하거나 엑셀로 올리세요. <b>차이 = 실재고 − 전산재고</b>(+/−)를 바로 보여 주고, 확정하면 실사 이력을 보존한 채 현재고를 실재고 기준으로 조정합니다.</p>
    <div class="inv-toolbar">
      <label class="inv-field"><small>조사일</small><input type="date" id="invCountDate" value="${invEscAttr(invDashToYmd(invState.ui.countDate)||invNowDash())}" onchange="invState.ui.countDate=this.value"></label>
      <button type="button" class="btn inv-btn-sm" onclick="invStartCountDraft()">현재 전산재고 표로 조사 시작</button>
      <label class="btn light inv-btn-sm inv-file-label">실사 엑셀 업로드<input id="invCountFile" type="file" accept=".xlsx,.xls" onchange="invOnCountFileChange(this)"></label>
      ${draft?`<button type="button" class="btn light inv-btn-sm" onclick="invClearCountDraft()">초안 비우기</button>`:''}
    </div>
    ${invState.ui.countStatus?`<div class="inv-inline-status">${invEsc(invState.ui.countStatus)}</div>`:''}
  </div>`;
  if(draft){
    const stats=invCountDraftStats();
    html+=`<div class="inv-card"><div class="inv-card-head"><h3>실사 입력 표</h3><span class="inv-chip">${invFmtNum(draft.length)} SKU</span></div>
      <div id="invCountSummary" class="inv-inline-status">입력 <b>${invFmtNum(stats.entered)}</b> / ${invFmtNum(stats.total)} SKU · 일치 <b>${invFmtNum(stats.same)}</b> · 과부족 <b>${invFmtNum(stats.diffCount)}</b> · 차이 합계 <b class="${stats.totalDiff>0?'inv-pos':(stats.totalDiff<0?'inv-neg':'')}">${invFmtSigned(stats.totalDiff)}</b></div>
      <div class="inv-table-wrap inv-count-wrap"><table class="inv-table"><thead><tr><th>품목코드</th><th>컬러</th><th>사이즈</th><th class="inv-num">전산재고</th><th class="inv-num">실재고</th><th class="inv-num">차이</th><th>상태</th></tr></thead><tbody>
      ${draft.map((d,i)=>{
        const has=String(d.actual).trim()!=='';
        const diff=has?num(d.actual)-Number(d.book||0):0;
        return `<tr><td><b>${invEsc(d.style)}</b></td><td>${invEsc(d.color)}</td><td>${invEsc(d.size)}</td><td class="inv-num">${invFmtNum(d.book)}</td>
          <td class="inv-num"><input class="inv-num-input" type="number" step="1" value="${invEscAttr(d.actual)}" oninput="invOnCountActualInput(${i},this.value)"></td>
          <td class="inv-num ${has?(diff>0?'inv-pos':(diff<0?'inv-neg':'')):''}" id="invCountDiff_${i}">${has?invFmtSigned(diff):'—'}</td>
          <td id="invCountState_${i}">${has?(diff===0?'<span class="inv-badge ok">일치</span>':(diff>0?'<span class="inv-badge warn">과잉</span>':'<span class="inv-badge bad">부족</span>')):'<span class="inv-muted">미입력</span>'}</td></tr>`;
      }).join('')}
      </tbody></table></div>
      <div class="inv-actions"><button type="button" class="btn" onclick="invConfirmStocktake()">실사 확정 — 현재고를 실재고 기준으로 조정</button></div>
    </div>`;
  }
  const counts=invState.counts||[];
  html+=`<div class="inv-card"><div class="inv-card-head"><h3>실사 이력</h3><span class="inv-chip">${counts.length}건</span></div>`;
  if(!counts.length)html+=`<div class="inv-empty">아직 확정된 실사 이력이 없습니다.</div>`;
  else{
    html+=`<div class="inv-table-wrap"><table class="inv-table"><thead><tr><th>조사일</th><th class="inv-num">입력 SKU</th><th class="inv-num">과부족 건</th><th class="inv-num">차이 합계</th><th>확정 시각</th><th>관리</th></tr></thead><tbody>`;
    for(const c of counts){
      html+=`<tr><td><b>${invEsc(invYmdToDash(c.countDate)||c.countDate||'—')}</b></td><td class="inv-num">${invFmtNum(c.enteredCount||(c.lines||[]).length)}</td><td class="inv-num">${invFmtNum(c.diffCount||0)}</td><td class="inv-num ${(c.totalDiff||0)<0?'inv-neg':((c.totalDiff||0)>0?'inv-pos':'')}"><b>${invFmtSigned(c.totalDiff||0)}</b></td><td>${c.confirmedAtMs?invEsc(new Date(c.confirmedAtMs).toLocaleString('ko-KR')):'—'}</td>
        <td><details class="inv-details inv-inline-details"><summary>내역</summary><div class="inv-table-wrap inv-small-table"><table class="inv-table"><thead><tr><th>SKU</th><th class="inv-num">전산</th><th class="inv-num">실재고</th><th class="inv-num">차이</th></tr></thead><tbody>${(c.lines||[]).map(l=>`<tr><td>${invEsc(invKeyLabel(l.key||invSkuKey(l.style,l.color,l.size)))}</td><td class="inv-num">${invFmtNum(l.bookQty)}</td><td class="inv-num">${invFmtNum(l.actualQty)}</td><td class="inv-num ${l.diff<0?'inv-neg':(l.diff>0?'inv-pos':'')}">${invFmtSigned(l.diff)}</td></tr>`).join('')}</tbody></table></div></details></td>
        <td><button type="button" class="btn danger inv-btn-sm" onclick="invDeleteCountHistory('${invEscAttr(c.id)}')">삭제</button></td></tr>`;
    }
    html+=`</tbody></table></div>`;
  }
  html+=`</div>`;
  host.innerHTML=html;
}
