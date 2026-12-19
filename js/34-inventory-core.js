/* js/34-inventory-core.js — 재고관리 탭 핵심: 상태·키 규칙·설정·저장소 어댑터(Firestore/로컬 미리보기)
   기존 컬렉션(jobs, vatRules, itemAliases, customerAliases, shinsangDepositAliases, settings 등)과
   기존 계산·인증 로직은 일절 건드리지 않고, 재고관리 전용 inventory* 컬렉션만 사용한다.
   로그인 전(오프라인 미리보기)에는 localStorage에만 저장해 바로 눌러볼 수 있다. */

/* users/{uid}/ 아래에 새로 만드는 재고관리 전용 컬렉션 */
const INV_COL = {
  items: 'inventoryItems',
  base: 'inventoryBase',
  packingLists: 'inventoryPackingLists',
  orders: 'inventoryOrders',
  counts: 'inventoryCounts',
  historySales: 'inventoryHistorySales',
  matchRules: 'inventoryMatchRules',
  settings: 'inventorySettings',
  sales: 'inventorySales', /* 매출변환에서 불러온 현재 판매 스냅샷(재고 차감용) */
  salesAdjustments: 'inventorySalesAdjustments' /* 매출 수동 보정 오버레이(원본 매출변환은 절대 덮어쓰지 않음) */
};
const INV_SETTINGS_DOC = 'main';
const INV_LOCAL_KEY = 'autoecount-ay-inventory-local-v1';
const INV_SUB_TAB_KEY = 'autoecount-ay-inventory-sub-tab-v1';
const INV_SUB_TABS = [
  {id:'current', label:'현재고', sub:'KPI · 재고표'},
  {id:'base', label:'기초재고 · 매칭규칙', sub:'기준일 · 엑셀 · 예외 매칭'},
  {id:'packing', label:'패킹리스트(+)', sub:'R&K 입고 · PKL 대조'},
  {id:'count', label:'실재고조사', sub:'실사 차이 · 조정'},
  {id:'order', label:'발주 · 생산중', sub:'추천 · 발주서 · 쏠림'},
  {id:'analysis', label:'과거판매 · 분석', sub:'시즌 비교 · 거래처 증감'}
];
const INV_DEFAULT_SEASONS = {
  winter: {label:'겨울', months:[11,12,1,2]},
  spring: {label:'봄', months:[3,4,5]},
  summer: {label:'여름', months:[6,7,8]},
  autumn: {label:'가을', months:[9,10]}
};
const INV_SEASON_KEYS = ['winter','spring','summer','autumn'];
const INV_DEFAULT_SETTINGS = {
  baseDate: '',          /* 기초재고 기준일 YYYY-MM-DD */
  leadDays: 120,         /* 베트남 생산 리드타임(일) — 기본 4개월 */
  safetyPct: 10,         /* 안전 여유분 % */
  concentrationPct: 30,  /* 거래처 쏠림 경고 임계값 % */
  avgMonths: 3,          /* 최근 월평균 판매 기간(개월) */
  seasons: INV_DEFAULT_SEASONS
};

let invState = {
  loaded: false,
  loading: null,
  storageMode: 'local',   /* 'local' | 'cloud' */
  /* 대표님 계정 공유 때 화면 권한을 나눌 자리(계산 로직은 권한과 무관하게 그대로 재사용) */
  viewer: {role:'owner',canViewVendorAnalysis:true},
  uid: null,
  cloudError: '',
  settings: invDefaultSettings(),
  items: new Map(),       /* key -> item master */
  base: new Map(),        /* key -> {key, qty, updatedAtMs} */
  packingLists: [],       /* 확정된 패킹리스트 문서 */
  orders: [],             /* 발주서 문서 */
  counts: [],             /* 확정된 실사 문서 */
  matchRules: [],         /* 예외 매칭 규칙 */
  historyMetas: [],       /* 과거 시즌 판매 업로드 메타 */
  historyRowsByUpload: new Map(), /* uploadId -> 집계 행 배열 */
  historyRows: [],        /* 모든 과거 판매 행(현재고에는 절대 미혼합) */
  historyRowsLoaded: false,
  historyRowsLoading: null,
  salesBatches: [],       /* 현재 판매 배치 메타 */
  salesRowsByBatch: new Map(),    /* batchId -> 판매 행 배열 */
  salesRows: [],          /* 모든 현재 판매 행 */
  salesRowsLoaded: false,
  salesRowsLoading: null,
  salesAdjustments: [],   /* 매출 보정 레코드: {id,date,action,targetKey,channel,customer,before,after,memo,createdAtMs} */
  ui: {
    subTab: 'current',
    search: '',
    filter: 'all',
    rowLimit: 400,
    /* 현재고 보기 모드 · 기간 필터 · 세분화 필터 */
    viewMode: 'size',          /* 'size' | 'style' | 'inbound' | 'sales' */
    periodPreset: 'all',       /* 'all' | 'afterBase' | 'thisMonth' | '30d' | '7d' | 'custom' */
    periodStart: '',           /* YYYY-MM-DD */
    periodEnd: '',             /* YYYY-MM-DD */
    filterStyle: '',
    filterColor: '',
    filterSize: '',
    filterSeason: 'all',
    /* 다중선택 필터(체크박스 팝오버) — 빈 배열 = 전체 */
    filterStyles: [],
    filterColors: [],
    filterSizes: [],
    filterStatuses: [],
    filterSeasons: [],
    filterPopover: '',          /* 열려 있는 필터 팝오버 키: style|color|size|status|season|'' */
    filterPopoverQuery: '',
    styleOpen: {},
    /* 날짜별 매출 패널 · 보정 UI 상태 */
    salesPanelDate: '',        /* 재고관리 판매 내역에서 날짜 클릭 시 YYYYMMDD */
    salesAdjEditKey: '',       /* 수정 중인 행의 origKey */
    salesAdjAddOpen: false,    /* + 매출 수동 추가 폼 열림 */
    salesAdjAddDate: '',
    salesAdjAddLoc: '',
    salesAdjHistoryOpen: false,/* [수정 기록] 펼침 */
    salesAdjStatus: '',
    packingPreview: null,
    packingParseError: '',
    packingStatus: '',
    packingBusy: false,
    basePreview: null,
    baseStatus: '',
    ruleStatus: '',
    salesSyncStatus: '',
    salesSyncBusy: false,
    countDraft: null,     /* Map key -> {key, style, color, size, book, actual} */
    countDate: '',
    countStatus: '',
    countHistoryOpen: false,
    orderStatus: '',
    settingsStatus: '',
    orderDraftLines: [{style:'',color:'',size:'',qty:''},{style:'',color:'',size:'',qty:''}],
    orderFormNo: '',
    orderFormSupplier: 'R&K',
    orderFormDate: '',
    orderFormMemo: '',
    analysisSource: 'all',
    analysisAStart: '',
    analysisAEnd: '',
    analysisBStart: '',
    analysisBEnd: '',
    analysisRowKey: '',
    analysisStatus: '',
    historyStatus: '',
    historyBusy: false,
    itemSeasonStatus: '',
    openItemSettings: false
  }
};

function invDefaultSettings(){
  return {
    baseDate: INV_DEFAULT_SETTINGS.baseDate,
    leadDays: INV_DEFAULT_SETTINGS.leadDays,
    safetyPct: INV_DEFAULT_SETTINGS.safetyPct,
    concentrationPct: INV_DEFAULT_SETTINGS.concentrationPct,
    avgMonths: INV_DEFAULT_SETTINGS.avgMonths,
    seasons: JSON.parse(JSON.stringify(INV_DEFAULT_SEASONS)),
    updatedAtMs: 0
  };
}
function invMergeSettings(raw){
  const base=invDefaultSettings();
  if(!raw||typeof raw!=='object')return base;
  const out={...base};
  if(typeof raw.baseDate==='string')out.baseDate=raw.baseDate;
  const ld=Number(raw.leadDays); if(Number.isFinite(ld)&&ld>0)out.leadDays=Math.round(ld);
  const sp=Number(raw.safetyPct); if(Number.isFinite(sp)&&sp>=0)out.safetyPct=sp;
  const cp=Number(raw.concentrationPct); if(Number.isFinite(cp)&&cp>=0)out.concentrationPct=cp;
  const am=Number(raw.avgMonths); if(Number.isFinite(am)&&am>0)out.avgMonths=Math.round(am);
  if(raw.seasons&&typeof raw.seasons==='object'){
    for(const k of INV_SEASON_KEYS){
      const s=raw.seasons[k];
      if(!s)continue;
      const months=Array.isArray(s.months)?s.months.map(Number).filter(m=>Number.isInteger(m)&&m>=1&&m<=12):[];
      if(months.length)out.seasons[k]={label:norm(s.label)||INV_DEFAULT_SEASONS[k].label,months:[...new Set(months)]};
    }
  }
  out.updatedAtMs=Number(raw.updatedAtMs||0);
  return out;
}

/* ── 공통 유틸 ── */
function invPad2(n){return String(n).padStart(2,'0')}
function invEsc(v){
  if(typeof esc==='function')return esc(v);
  return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function invEscAttr(v){return invEsc(v)}
function invFmtNum(v){const n=Number(v||0);return Number.isFinite(n)?n.toLocaleString('ko-KR'):'0'}
function invFmtSigned(v){const n=Number(v||0);return (n>0?'+':'')+invFmtNum(n)}
function invFmtPct(v,digits=1){const n=Number(v||0);if(!Number.isFinite(n))return '0%';return `${n.toFixed(digits).replace(/\.0+$/,'')}%`}
function invTodayYmd(asOf){
  if(asOf&&/^\d{8}$/.test(String(asOf)))return String(asOf);
  const d=asOf instanceof Date?asOf:new Date();
  return `${d.getFullYear()}${invPad2(d.getMonth()+1)}${invPad2(d.getDate())}`;
}
function invYmdToDash(v){const s=String(v||'').replace(/\D/g,'');return /^\d{8}$/.test(s)?`${s.slice(0,4)}-${s.slice(4,6)}-${s.slice(6,8)}`:''}
function invDashToYmd(v){
  const s=norm(v); if(!s)return '';
  if(/^\d{8}$/.test(s))return s;
  const m=s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/); if(m)return `${m[1]}${invPad2(m[2])}${invPad2(m[3])}`;
  return '';
}
function invYmdToUtc(ymd){const s=String(ymd||'');if(!/^\d{8}$/.test(s))return NaN;return Date.UTC(Number(s.slice(0,4)),Number(s.slice(4,6))-1,Number(s.slice(6,8)));}
function invDaysDiff(aYmd,bYmd){const a=invYmdToUtc(aYmd),b=invYmdToUtc(bYmd);if(!Number.isFinite(a)||!Number.isFinite(b))return null;return Math.round((b-a)/86400000);}
function invAddDaysYmd(ymd,days){const t=invYmdToUtc(ymd);if(!Number.isFinite(t))return '';const d=new Date(t+Number(days||0)*86400000);return `${d.getUTCFullYear()}${invPad2(d.getUTCMonth()+1)}${invPad2(d.getUTCDate())}`;}
function invYmdToYm(ymd){const s=invDashToYmd(ymd);return s?`${s.slice(0,4)}-${s.slice(4,6)}`:'';}
function invYmOfMonth(y,m){return `${y}-${invPad2(m)}`}
function invShiftYm(ym,delta){
  const m=/^(\d{4})-(\d{2})$/.exec(String(ym||'')); if(!m)return '';
  const d=new Date(Date.UTC(Number(m[1]),Number(m[2])-1+Number(delta||0),1));
  return `${d.getUTCFullYear()}-${invPad2(d.getUTCMonth()+1)}`;
}
function invExcelSerialToYmd(v){
  const n=Number(v); if(!Number.isFinite(n)||n<1)return '';
  if(typeof XLSX!=='undefined'&&XLSX.SSF&&typeof XLSX.SSF.parse_date_code==='function'){
    const p=XLSX.SSF.parse_date_code(n);
    if(p&&p.y)return `${p.y}${invPad2(p.m)}${invPad2(p.d)}`;
  }
  const d=new Date(Date.UTC(1899,11,30)+n*86400000);
  return `${d.getUTCFullYear()}${invPad2(d.getUTCMonth()+1)}${invPad2(d.getUTCDate())}`;
}
function invParseDateCell(v,dayFirst){
  if(v==null||v==='')return '';
  if(v instanceof Date&&!Number.isNaN(v.getTime()))return `${v.getFullYear()}${invPad2(v.getMonth()+1)}${invPad2(v.getDate())}`;
  if(typeof v==='number'){
    if(v>20000&&v<80000)return invExcelSerialToYmd(v);
    const s=String(Math.trunc(v)); if(/^\d{8}$/.test(s))return s; return '';
  }
  const s=norm(v); if(!s)return '';
  let m=s.match(/^(\d{4})[-./\s]?(\d{1,2})[-./\s]?(\d{1,2})/);
  if(m)return `${m[1]}${invPad2(m[2])}${invPad2(m[3])}`;
  m=s.match(/^(\d{1,2})[-./](\d{1,2})[-./](\d{4})/);
  if(m){
    const a=Number(m[1]),b=Number(m[2]);
    if(a>12)return `${m[3]}${invPad2(b)}${invPad2(a)}`;
    if(b>12)return `${m[3]}${invPad2(a)}${invPad2(b)}`;
    if(dayFirst)return `${m[3]}${invPad2(b)}${invPad2(a)}`;
    return `${m[3]}${invPad2(a)}${invPad2(b)}`;
  }
  return '';
}

/* ── SKU 키: 품목코드 | 컬러 | 사이즈 ── */
function invNormText(v){return norm(v).toUpperCase().replace(/\s+/g,' ')}
function invNormStyle(v){return norm(v).toUpperCase().replace(/\s+/g,'')}
function invNormColor(v){return norm(v).toUpperCase().replace(/\s+/g,' ')}
function invNormSize(v){
  let s=norm(v).toUpperCase().replace(/\s+/g,'');
  if(/^\d+(\.0+)?$/.test(s))return String(Math.round(Number(s)));
  if(/^\d+\.5$/.test(s))return s;
  return s;
}
function invSkuKey(style,color,size){return `${invNormStyle(style)}|${invNormColor(color)}|${invNormSize(size)}`;}
function invParseKey(key){
  const parts=String(key||'').split('|');
  return {style:parts[0]||'',color:parts[1]||'',size:parts.slice(2).join('|')||''};
}
function invKeyLabel(key){const p=invParseKey(key);return [p.style,p.color,p.size].filter(Boolean).join(' | ')||key;}
function invSizeOrder(v){
  const s=invNormSize(v);
  const letters={XXXS:10,XXS:20,XS:30,S:40,M:50,L:60,XL:70,XXL:80,XXXL:90,'2XL':80,'3XL':90,'4XL':100,FREE:200,F:210};
  if(Object.prototype.hasOwnProperty.call(letters,s))return letters[s];
  const n=Number(s); if(Number.isFinite(n))return 300+n;
  return 500;
}
function invCompareSku(a,b){
  const pa=invParseKey(a),pb=invParseKey(b);
  const byStyle=String(pa.style).localeCompare(String(pb.style),'ko',{numeric:true});
  if(byStyle)return byStyle;
  const byColor=String(pa.color).localeCompare(String(pb.color),'ko',{numeric:true});
  if(byColor)return byColor;
  return invSizeOrder(pa.size)-invSizeOrder(pb.size)||String(pa.size).localeCompare(String(pb.size),'ko',{numeric:true});
}
function invDeepClone(v){return v==null?v:JSON.parse(JSON.stringify(v));}

/* ── 저장소 모드 ── */
/* 전역 user 대신 실제 Firebase 인증 객체를 우선 사용한다(재고관리 인증 반응이 앱 인증 반응보다 먼저 와도 동작하도록). */
function invAuthUser(){
  try{
    if(typeof firebase!=='undefined'&&firebase.auth&&typeof firebase.auth==='function'&&Array.isArray(firebase.apps)&&firebase.apps.length){
      return firebase.auth().currentUser||null;
    }
  }catch(e){}
  return (typeof user!=='undefined'&&user)?user:null;
}
function invIsCloud(){return invState.storageMode==='cloud'&&!!invState.uid&&!!(typeof db!=='undefined'&&db);}
function invCloudCol(name){
  /* 대표님 계정이면 소유자(아영님) UID 경로의 inventory* 컬렉션을 함께 사용한다. 소유자는 기존과 동일. */
  const active=invAuthUser();
  const uid=(typeof companyDataUidFor==='function'?companyDataUidFor(active):null)||invState.uid||((active||{}).uid||null);
  if(!uid)throw new Error('로그인이 필요합니다.');
  return db.collection('users').doc(uid).collection(name);
}
function invNowIso(){return new Date().toISOString();}

/* ── 로컬(미리보기) 저장 ── */
function invLocalEmpty(){return {version:1,settings:invDefaultSettings(),items:[],base:[],packingLists:[],orders:[],counts:[],matchRules:[],historySales:[],salesBatches:[],salesAdjustments:[]};}
function invReadLocalRaw(){
  try{
    const raw=localStorage.getItem(INV_LOCAL_KEY);
    if(!raw)return invLocalEmpty();
    const obj=JSON.parse(raw);
    return obj&&typeof obj==='object'?obj:invLocalEmpty();
  }catch(e){console.warn('재고관리 로컬 자료를 읽지 못했습니다',e);return invLocalEmpty();}
}
function invLocalSnapshot(){
  return {
    version:1,
    savedAtMs:Date.now(),
    settings:invDeepClone(invState.settings),
    items:[...invState.items.values()].map(invDeepClone),
    base:[...invState.base.values()].map(invDeepClone),
    packingLists:invDeepClone(invState.packingLists),
    orders:invDeepClone(invState.orders),
    counts:invDeepClone(invState.counts),
    matchRules:invDeepClone(invState.matchRules),
    historySales:invState.historyMetas.map(m=>({meta:invDeepClone(m),rows:invDeepClone(invState.historyRowsByUpload.get(m.id)||[])})),
    salesBatches:invState.salesBatches.map(m=>({meta:invDeepClone(m),rows:invDeepClone(invState.salesRowsByBatch.get(m.id)||[])})),
    salesAdjustments:invDeepClone(invState.salesAdjustments||[])
  };
}
function invWriteLocalSnapshot(){
  if(invState.storageMode!=='local')return;
  try{localStorage.setItem(INV_LOCAL_KEY,JSON.stringify(invLocalSnapshot()));}
  catch(e){
    console.warn('재고관리 로컬 저장 실패',e);
    invSetBanner('로컬 미리보기 저장 공간이 부족합니다. 로그인하면 Firebase에 나눠 저장됩니다. ('+(e.message||e)+')','bad');
  }
}
function invLoadLocalState(){
  const raw=invReadLocalRaw();
  invState.settings=invMergeSettings(raw.settings);
  invState.items=new Map((raw.items||[]).filter(x=>x&&x.key).map(x=>[x.key,x]));
  invState.base=new Map((raw.base||[]).filter(x=>x&&x.key).map(x=>[x.key,{key:x.key,qty:Number(x.qty||0),updatedAtMs:Number(x.updatedAtMs||0)}]));
  invState.packingLists=Array.isArray(raw.packingLists)?raw.packingLists:[];
  invState.orders=Array.isArray(raw.orders)?raw.orders:[];
  invState.counts=Array.isArray(raw.counts)?raw.counts:[];
  invState.matchRules=Array.isArray(raw.matchRules)?raw.matchRules:[];
  invState.historyMetas=[];invState.historyRowsByUpload=new Map();invState.historyRows=[];
  for(const h of raw.historySales||[]){
    if(!h||!h.meta)continue;
    invState.historyMetas.push(h.meta);
    invState.historyRowsByUpload.set(h.meta.id,Array.isArray(h.rows)?h.rows:[]);
  }
  invState.salesBatches=[];invState.salesRowsByBatch=new Map();invState.salesRows=[];
  for(const s of raw.salesBatches||[]){
    if(!s||!s.meta)continue;
    invState.salesBatches.push(s.meta);
    invState.salesRowsByBatch.set(s.meta.id,Array.isArray(s.rows)?s.rows:[]);
  }
  invState.salesAdjustments=Array.isArray(raw.salesAdjustments)?invDeepClone(raw.salesAdjustments):[];
  invRebuildHistoryFlat();invRebuildSalesFlat();
  invState.historyRowsLoaded=true;invState.salesRowsLoaded=true;
}

/* ── Firebase(Firestore) 저장 ── */
async function invCloudGetAll(colName){
  const snap=await invCloudCol(colName).get();
  return snap.docs.map(d=>({id:d.id,...d.data()}));
}
async function invCloudPut(colName,docs,opts={}){
  const list=(docs||[]).filter(Boolean);
  if(!list.length)return;
  const col=invCloudCol(colName);
  for(let i=0;i<list.length;i+=400){
    const batch=db.batch();
    for(const raw of list.slice(i,i+400)){
      const d=invDeepClone(raw);
      const id=d.id||d.key;
      /* id를 문서 안에도 남겨 읽을 때 원래 id(주문번호·인보이스 id)가 유지되게 한다 */
      if(!d.id)d.id=id;
      batch.set(col.doc(safeId(id)),d,opts.merge===false?{}:{merge:true});
    }
    await batch.commit();
  }
}
async function invCloudDelete(colName,ids){
  const list=(ids||[]).filter(Boolean);
  if(!list.length)return;
  const col=invCloudCol(colName);
  for(let i=0;i<list.length;i+=400){
    const batch=db.batch();
    for(const id of list.slice(i,i+400))batch.delete(col.doc(safeId(id)));
    await batch.commit();
  }
}
async function invCloudDeleteSubDocs(parentColName,parentId,subName){
  const parent=invCloudCol(parentColName).doc(safeId(parentId));
  const snap=await parent.collection(subName).get();
  const ids=snap.docs.map(d=>d.id);
  for(let i=0;i<ids.length;i+=400){
    const batch=db.batch();
    for(const id of ids.slice(i,i+400))batch.delete(parent.collection(subName).doc(id));
    await batch.commit();
  }
}
async function invCloudWriteChunks(parentColName,parentId,rows,chunkSize=400){
  const parent=invCloudCol(parentColName).doc(safeId(parentId));
  const col=parent.collection('chunks');
  const list=rows||[];
  const count=Math.max(1,Math.ceil(list.length/chunkSize));
  for(let i=0;i<list.length;i+=chunkSize){
    const idx=Math.floor(i/chunkSize);
    await col.doc(`chunk_${String(idx).padStart(5,'0')}`).set({index:idx,rows:list.slice(i,i+chunkSize)});
  }
  return list.length?count:0;
}
async function invCloudReadChunks(parentColName,parentId){
  const parent=invCloudCol(parentColName).doc(safeId(parentId));
  const snap=await parent.collection('chunks').orderBy('index').get();
  const out=[];
  for(const d of snap.docs){const data=d.data()||{};if(Array.isArray(data.rows))out.push(...data.rows);}
  return out;
}

async function invLoadCloudState(){
  const [settingsDocs,itemDocs,baseDocs,plDocs,orderDocs,countDocs,ruleDocs,histDocs,salesDocs,adjDocs]=await Promise.all([
    invCloudGetAll(INV_COL.settings).catch(e=>{console.warn('inventorySettings 조회 실패',e);return[]}),
    invCloudGetAll(INV_COL.items),
    invCloudGetAll(INV_COL.base),
    invCloudGetAll(INV_COL.packingLists),
    invCloudGetAll(INV_COL.orders),
    invCloudGetAll(INV_COL.counts),
    invCloudGetAll(INV_COL.matchRules),
    invCloudGetAll(INV_COL.historySales),
    invCloudGetAll(INV_COL.sales),
    invCloudGetAll(INV_COL.salesAdjustments).catch(e=>{console.warn('inventorySalesAdjustments 조회 실패',e);return[];})
  ]);
  const sd=settingsDocs.find(d=>d.id===INV_SETTINGS_DOC)||settingsDocs[0]||null;
  invState.settings=invMergeSettings(sd||{});
  invState.items=new Map(itemDocs.filter(x=>x&&x.key).map(x=>[x.key,x]));
  invState.base=new Map(baseDocs.filter(x=>x&&x.key).map(x=>[x.key,{key:x.key,qty:Number(x.qty||0),updatedAtMs:Number(x.updatedAtMs||0)}]));
  invState.packingLists=plDocs.sort((a,b)=>Number(b.confirmedAtMs||0)-Number(a.confirmedAtMs||0));
  invState.orders=orderDocs.sort((a,b)=>Number(b.createdAtMs||0)-Number(a.createdAtMs||0));
  invState.counts=countDocs.sort((a,b)=>Number(b.confirmedAtMs||0)-Number(a.confirmedAtMs||0));
  invState.matchRules=ruleDocs.sort((a,b)=>Number(b.createdAtMs||0)-Number(a.createdAtMs||0));
  invState.historyMetas=histDocs.sort((a,b)=>Number(b.uploadedAtMs||0)-Number(a.uploadedAtMs||0));
  invState.salesBatches=salesDocs.sort((a,b)=>Number(b.importedAtMs||0)-Number(a.importedAtMs||0));
  invState.salesAdjustments=(adjDocs||[]).filter(x=>x&&x.id).sort((a,b)=>Number(a.createdAtMs||0)-Number(b.createdAtMs||0)||String(a.id||'').localeCompare(String(b.id||'')));
  invState.historyRowsByUpload=new Map();invState.historyRows=[];
  invState.salesRowsByBatch=new Map();invState.salesRows=[];
  invState.historyRowsLoaded=false;invState.salesRowsLoaded=false;
}
function invRebuildHistoryFlat(){
  const flat=[];
  for(const m of invState.historyMetas){
    const rows=invState.historyRowsByUpload.get(m.id)||[];
    for(const r of rows)flat.push(r);
  }
  invState.historyRows=flat;
}
function invRebuildSalesFlat(){
  const flat=[];
  for(const m of invState.salesBatches){
    const rows=invState.salesRowsByBatch.get(m.id)||[];
    for(const r of rows)flat.push(r);
  }
  invState.salesRows=flat;
}
async function invLoadSalesRows(){
  if(invState.storageMode==='local'){invState.salesRowsLoaded=true;return;}
  if(invState.salesRowsLoaded)return;
  if(invState.salesRowsLoading)return invState.salesRowsLoading;
  const task=(async()=>{
    try{
      for(const m of invState.salesBatches){
        if(invState.salesRowsByBatch.has(m.id))continue;
        const rows=await invCloudReadChunks(INV_COL.sales,m.id);
        invState.salesRowsByBatch.set(m.id,rows);
      }
      invRebuildSalesFlat();
      invState.salesRowsLoaded=true;
    }catch(e){console.warn('재고관리 판매 자료 불러오기 실패',e);invState.cloudError='판매 자료 불러오기 실패: '+(e.message||e);}
  })();
  invState.salesRowsLoading=task;
  try{await task;}finally{if(invState.salesRowsLoading===task)invState.salesRowsLoading=null;}
  return task;
}
async function invLoadHistoryRows(){
  if(invState.storageMode==='local'){invState.historyRowsLoaded=true;return;}
  if(invState.historyRowsLoaded)return;
  if(invState.historyRowsLoading)return invState.historyRowsLoading;
  const task=(async()=>{
    try{
      for(const m of invState.historyMetas){
        if(invState.historyRowsByUpload.has(m.id))continue;
        const rows=await invCloudReadChunks(INV_COL.historySales,m.id);
        invState.historyRowsByUpload.set(m.id,rows);
      }
      invRebuildHistoryFlat();
      invState.historyRowsLoaded=true;
    }catch(e){console.warn('재고관리 과거판매 불러오기 실패',e);invState.cloudError='과거판매 불러오기 실패: '+(e.message||e);}
  })();
  invState.historyRowsLoading=task;
  try{await task;}finally{if(invState.historyRowsLoading===task)invState.historyRowsLoading=null;}
  return task;
}

/* ── 통합 로드 ── */
async function invLoadAll(force=false,authUser){
  if(invState.loading){
    if(!force)return invState.loading;
    const prev=invState.loading;
    try{await prev;}catch(e){}
    if(invState.loading&&invState.loading!==prev)return invState.loading;
    if(invState.loaded&&!force)return;
  }
  if(invState.loaded&&!force)return;
  const task=(async()=>{
    invState.cloudError='';
    const activeUser=(authUser!==undefined)?authUser:invAuthUser();
    const useCloud=!!activeUser&&!!(typeof db!=='undefined'&&db);
    invState.storageMode=useCloud?'cloud':'local';
    invState.uid=useCloud&&activeUser?activeUser.uid:null;
    try{
      if(useCloud){await invLoadCloudState();await invLoadSalesRows();}
      else{invLoadLocalState();}
      invState.loaded=true;
    }catch(e){
      console.warn('재고관리 자료 불러오기 실패',e);
      invState.cloudError='재고관리 자료 불러오기 실패: '+(e.message||e);
      if(!useCloud)invLoadLocalState();
      invState.loaded=true;
    }
    if(invState.storageMode==='cloud'&&!invState.historyRowsLoaded){invLoadHistoryRows().then(()=>{if(invIsInventoryTabActive())invRenderActivePanel();});}
  })();
  invState.loading=task;
  try{await task;}finally{if(invState.loading===task)invState.loading=null;}
  return task;
}
function invIsInventoryTabActive(){return typeof activeWorkTab!=='undefined'&&activeWorkTab==='inventory';}
function invOnTabOpen(){
  invBindDropZone();
  if(!invState.loaded){invLoadAll().then(()=>invRenderInventoryTab());}
  else invRenderInventoryTab();
  if(invState.storageMode==='cloud'&&!invState.historyRowsLoaded){
    invLoadHistoryRows().then(()=>{if(invIsInventoryTabActive())invRenderActivePanel();});
  }
}
function invHandleAuth(u){
  const activeUser=(u!==undefined)?u:invAuthUser();
  const useCloud=!!activeUser&&!!(typeof db!=='undefined'&&db);
  const nextUid=useCloud?activeUser.uid:null;
  if(useCloud&&invState.uid===nextUid&&invState.loaded&&invState.storageMode==='cloud')return;
  if(!useCloud&&invState.storageMode==='local'&&invState.loaded&&!invState.uid)return;
  invState.loaded=false;
  invState.salesRowsLoaded=false;invState.historyRowsLoaded=false;
  invState.salesRowsLoading=null;invState.historyRowsLoading=null;
  invLoadAll(true,activeUser).then(()=>invRenderInventoryTab());
}

/* ── 쓰기: 각 저장은 현재 모드(local/cloud)에 맞춰 저장한다 ── */
async function invSaveSettings(){
  invState.settings.updatedAtMs=Date.now();
  if(invIsCloud()){
    const data=invDeepClone(invState.settings);delete data.updatedAtMs;
    await invCloudCol(INV_COL.settings).doc(INV_SETTINGS_DOC).set({...data,updatedAtMs:invState.settings.updatedAtMs},{merge:true});
  }else invWriteLocalSnapshot();
}
async function invPersistItems(items){
  const list=(items||[]).filter(x=>x&&x.key).map(x=>({...invDeepClone(x),updatedAtMs:Number(x.updatedAtMs||Date.now())}));
  if(!list.length)return;
  if(invIsCloud())await invCloudPut(INV_COL.items,list);
  else invWriteLocalSnapshot();
}
async function invPersistBaseEntries(entries,removedKeys=[]){
  const list=(entries||[]).filter(x=>x&&x.key).map(x=>({id:x.key,key:x.key,qty:Number(x.qty||0),updatedAtMs:Date.now()}));
  if(invIsCloud()){
    if(list.length)await invCloudPut(INV_COL.base,list);
    if(removedKeys.length)await invCloudDelete(INV_COL.base,removedKeys);
  }else invWriteLocalSnapshot();
}
async function invPersistPackingListDoc(doc){
  const copy=invDeepClone(doc);
  if(invIsCloud())await invCloudPut(INV_COL.packingLists,[copy],{merge:false});
  else invWriteLocalSnapshot();
}
async function invDeletePackingListDoc(id){
  if(invIsCloud())await invCloudDelete(INV_COL.packingLists,[id]);
  else invWriteLocalSnapshot();
}
async function invPersistOrders(orders){
  const list=(orders||[]).filter(Boolean).map(o=>({...invDeepClone(o),updatedAtMs:Date.now()}));
  if(!list.length)return;
  if(invIsCloud())await invCloudPut(INV_COL.orders,list);
  else invWriteLocalSnapshot();
}
async function invDeleteOrderDoc(id){
  if(invIsCloud())await invCloudDelete(INV_COL.orders,[id]);
  else invWriteLocalSnapshot();
}
async function invPersistCountDoc(doc){
  const copy=invDeepClone(doc);
  if(invIsCloud())await invCloudPut(INV_COL.counts,[copy],{merge:false});
  else invWriteLocalSnapshot();
}
async function invDeleteCountDoc(id){
  if(invIsCloud())await invCloudDelete(INV_COL.counts,[id]);
  else invWriteLocalSnapshot();
}
async function invPersistMatchRule(rule){
  const copy=invDeepClone(rule);
  if(invIsCloud())await invCloudPut(INV_COL.matchRules,[copy],{merge:false});
  else invWriteLocalSnapshot();
}
async function invDeleteMatchRule(id){
  if(invIsCloud())await invCloudDelete(INV_COL.matchRules,[id]);
  else invWriteLocalSnapshot();
}
async function invSaveHistoryUpload(meta,rows){
  const copyMeta={...invDeepClone(meta),chunkCount:Math.max(1,Math.ceil((rows||[]).length/400))};
  if(invIsCloud()){
    const parent=invCloudCol(INV_COL.historySales).doc(safeId(copyMeta.id));
    await invCloudDeleteSubDocs(INV_COL.historySales,copyMeta.id,'chunks');
    const cnt=await invCloudWriteChunks(INV_COL.historySales,copyMeta.id,rows||[]);
    copyMeta.chunkCount=cnt;
    await parent.set(copyMeta,{merge:false});
  }else invWriteLocalSnapshot();
}
async function invDeleteHistoryUpload(id){
  if(invIsCloud()){
    await invCloudDeleteSubDocs(INV_COL.historySales,id,'chunks');
    await invCloudDelete(INV_COL.historySales,[id]);
  }else invWriteLocalSnapshot();
  invState.historyMetas=invState.historyMetas.filter(x=>x.id!==id);
  invState.historyRowsByUpload.delete(id);invRebuildHistoryFlat();
}
async function invSaveSalesBatch(meta,rows){
  const copyMeta={...invDeepClone(meta),chunkCount:Math.max(1,Math.ceil((rows||[]).length/400))};
  if(invIsCloud()){
    const parent=invCloudCol(INV_COL.sales).doc(safeId(copyMeta.id));
    await invCloudDeleteSubDocs(INV_COL.sales,copyMeta.id,'chunks');
    const cnt=await invCloudWriteChunks(INV_COL.sales,copyMeta.id,rows||[]);
    copyMeta.chunkCount=cnt;
    await parent.set(copyMeta,{merge:false});
  }else invWriteLocalSnapshot();
}
async function invDeleteSalesBatch(id){
  if(invIsCloud()){
    await invCloudDeleteSubDocs(INV_COL.sales,id,'chunks');
    await invCloudDelete(INV_COL.sales,[id]);
  }else invWriteLocalSnapshot();
  invState.salesBatches=invState.salesBatches.filter(x=>x.id!==id);
  invState.salesRowsByBatch.delete(id);invRebuildSalesFlat();
}
/* 매출 보정 오버레이 저장 — 원본 매출(jobs·inventorySales)은 건드리지 않고 보정 레코드만 따로 쌓는다 */
async function invPersistSalesAdjustment(adj){
  const copy=invDeepClone(adj);
  if(invIsCloud())await invCloudPut(INV_COL.salesAdjustments,[copy],{merge:false});
  else invWriteLocalSnapshot();
}
async function invDeleteSalesAdjustment(id){
  invState.salesAdjustments=(invState.salesAdjustments||[]).filter(x=>x&&x.id!==id);
  if(invIsCloud())await invCloudDelete(INV_COL.salesAdjustments,[id]);
  else invWriteLocalSnapshot();
}

/* ── 품목 마스터 도우미 ── */
function invMakeItem(style,color,size,patch={}){
  const key=invSkuKey(style,color,size);
  const p=invParseKey(key);
  const old=invState.items.get(key)||{};
  return {
    key,style:p.style,color:p.color,size:p.size,
    name:old.name||'',supplier:old.supplier||'R&K',
    seasonType:old.seasonType||'auto',season:old.season||'',
    leadDays:old.leadDays==null?null:old.leadDays,
    safetyPct:old.safetyPct==null?null:old.safetyPct,
    safetyQty:Number(old.safetyQty||0),
    note:old.note||'',
    ...patch,
    updatedAtMs:Date.now()
  };
}
function invEnsureItem(style,color,size,patch={}){
  const key=invSkuKey(style,color,size);
  const cur=invState.items.get(key);
  if(cur){if(Object.keys(patch).length){const merged={...cur,...patch,key};invState.items.set(key,merged);return merged;}return cur;}
  const item=invMakeItem(style,color,size,patch);
  invState.items.set(key,item);
  return item;
}
async function invEnsureItemsForLines(lines,extraPatch={}){
  const changed=[];
  for(const ln of lines||[]){
    if(!ln||!ln.style||!ln.size)continue;
    const key=invSkuKey(ln.style,ln.color,ln.size);
    if(!invState.items.has(key)){
      const item=invMakeItem(ln.style,ln.color,ln.size,extraPatch);
      invState.items.set(key,item);changed.push(item);
    }
  }
  if(changed.length)await invPersistItems(changed);
  return changed;
}

/* ── 공통 상태 배너 ── */
function invSetBanner(text,kind='info'){
  const el=document.getElementById('invStatusBanner');
  if(!el)return;
  if(!text){el.classList.add('hidden');el.textContent='';el.className='inv-status hidden';return;}
  el.className='inv-status '+(kind||'info');
  el.textContent=text;
  el.classList.remove('hidden');
}
function invClearBanner(){invSetBanner('');}

/* ── 목록 선택 도우미 ── */
function invCatalogStyles(){
  const styles=new Set();
  const addKey=key=>{const p=invParseKey(key);if(p.style)styles.add(p.style);};
  for(const k of invState.items.keys())addKey(k);
  for(const k of invState.base.keys())addKey(k);
  for(const pl of invState.packingLists)for(const l of pl.lines||[])addKey(invSkuKey(l.style,l.color,l.size));
  for(const o of invState.orders)for(const l of o.lines||[])addKey(invSkuKey(l.style,l.color,l.size));
  return [...styles].sort();
}
function invCatalogColorsForStyle(style){
  const s=invNormStyle(style),colors=new Set(),sizes=new Set();
  const add=(st,co,sz)=>{if(invNormStyle(st)!==s)return;if(co)colors.add(invNormColor(co));if(sz)sizes.add(invNormSize(sz));};
  for(const k of invState.items.keys()){const p=invParseKey(k);add(p.style,p.color,p.size);}
  for(const k of invState.base.keys()){const p=invParseKey(k);add(p.style,p.color,p.size);}
  for(const pl of invState.packingLists)for(const l of pl.lines||[])add(l.style,l.color,l.size);
  for(const o of invState.orders)for(const l of o.lines||[])add(l.style,l.color,l.size);
  return {colors:[...colors].sort(),sizes:[...sizes].sort((a,b)=>invSizeOrder(a)-invSizeOrder(b))};
}

/* 대표님 계정 공유 대비: 계산 결과·렌더는 그대로 쓰고, 화면에서 보여 줄 항목만 viewer 권한으로 고를 수 있다. */
function invCanView(feature,viewer){
  const v=viewer||(typeof invState!=='undefined'?invState.viewer:null)||{};
  if(feature==='vendorAnalysis')return v.canViewVendorAnalysis!==false;
  return true;
}
