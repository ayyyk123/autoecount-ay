/* js/06-auth-activity.js — 로그인 상태 UI · 활동기록
   구 index.html 인라인 스크립트 L1616~L1698 (실행 순서 유지용 파일) */
function updateAuthUI(){
  const on=!!user;
  $('compactLoginBar')?.classList.toggle('isLoggedIn',on);
  $('loginBtn').classList.toggle('hidden',on);
  $('signupBtn').classList.toggle('hidden',on);
  $('logoutBtn').classList.toggle('hidden',!on);
  $('email').disabled=on; $('password').disabled=on;
  $('importItemBtn').disabled=!on||selectedFiles.item.length===0;
  if($('importCustomerBtn'))$('importCustomerBtn').disabled=!on||selectedFiles.customer.length===0;
  $('processBtn').disabled=!on||!cloud.ready;
  if($('saveLatestDataBtn'))$('saveLatestDataBtn').disabled=!on;
  if($('downloadBackupDataBtn'))$('downloadBackupDataBtn').disabled=!on;
  if($('downloadSelectedBackupDataBtn'))$('downloadSelectedBackupDataBtn').disabled=!on;
  if($('diagnoseArHistoryBtn'))$('diagnoseArHistoryBtn').disabled=!on;
  if($('selectAllBackupCategoriesBtn'))$('selectAllBackupCategoriesBtn').disabled=!on;
  if($('restoreLatestSnapshotBtn'))$('restoreLatestSnapshotBtn').disabled=!on;
  if($('restoreBackupDataFile'))$('restoreBackupDataFile').disabled=!on;
  $('authStatus').textContent=on?('로그인됨: '+user.email):'로그인이 필요합니다.';
}
function resetCloud(){recentSalesJangkiNames=new Set();activityLogs=[];renderActivityHistory();cloud={ready:false,customers:[],customerMasterMeta:null,items:[],aliases:new Map(),customerAliases:new Map(),customerAuditDecisions:new Map(),customerPending:null,runtimeCustomers:[],vatRules:new Map(),customerMaps:{jangki:new Map(),ecount:new Map()},itemMap:new Map(),itemByCode:new Map(),itemNameToCodes:new Map()}; monthlyCompareHistory=[];shinsangDepositAliases=new Map();shinsangCompareHistory=[];shinsangCompareState={sales:[],deposits:[],rows:[],filter:'mismatch',search:'',meta:{},reviews:{}};shinsangHistoryOpenMonths=new Set();renderRulesDashboard();renderMonthlySalesCompareHistory();renderShinsangCompareHistory();renderShinsangCompare(); updateMasterStats(); updateAuthUI(); setDataSafetyStatus('로그인 후 백업 기능을 사용할 수 있습니다.'); setFirebaseSyncStatus('로그인 후 Firebase 데이터를 불러옵니다.'); if($('autosaveStatus')){$('autosaveStatus').className='autosaveStatus';$('autosaveStatus').textContent='로그인 후 자동저장 시각을 확인합니다.';}}
function userCol(name){if(!user)throw new Error('로그인이 필요합니다.'); return db.collection('users').doc(user.uid).collection(name)}

/* ── 대표님(공유) 계정 역할 분리 — 설정은 js/config/company-access.js ──
   appRole: null(로그인 전) | 'owner'(아영님) | 'boss'(대표님) | 'default'(그 밖의 계정, 기존 동작 그대로).
   소유자·일반 계정은 companyDataUidFor() === user.uid 라서 기존 경로·동작이 100% 그대로다. */
let appRole=null;
function isBossRole(){return appRole==='boss';}
function companyAccessNormList(list){return (Array.isArray(list)?list:[]).map(x=>String(x==null?'':x).trim().toLowerCase()).filter(Boolean);}
function companyAccessOwnerMatch(u){
  if(!u)return false;
  const ownerUid=String(window.COMPANY_OWNER_UID||'').trim(),ownerEmail=String(window.COMPANY_OWNER_EMAIL||'').trim().toLowerCase();
  const uid=String(u.uid||'').trim(),email=String(u.email||'').trim().toLowerCase();
  return (!!ownerUid&&uid===ownerUid)||(!!ownerEmail&&email===ownerEmail);
}
function companyAccessBossListMatch(u,emails,uids){
  if(!u||companyAccessOwnerMatch(u))return false;
  const uid=String(u.uid||'').trim(),email=String(u.email||'').trim().toLowerCase();
  return (!!email&&companyAccessNormList(emails).includes(email))||(!!uid&&companyAccessNormList(uids).includes(uid));
}
function companyAccessIsBossUser(u){
  const target=u||((typeof user!=='undefined'&&user)?user:null);
  if(!target)return appRole==='boss';
  if(companyAccessOwnerMatch(target))return false;
  if(companyAccessBossListMatch(target,window.COMPANY_BOSS_EMAILS,window.COMPANY_BOSS_UIDS))return true;
  return appRole==='boss';
}
/* 데이터를 읽고 쓸 users/{uid} 경로. 대표님이면 소유자(아영님) UID, 나머지는 자기 UID. */
function companyDataUidFor(u){
  const target=u||((typeof user!=='undefined'&&user)?user:null);
  if(companyAccessIsBossUser(target))return window.COMPANY_OWNER_UID||null;
  return target&&target.uid?target.uid:null;
}
function companyDataUid(){return companyDataUidFor(typeof user!=='undefined'?user:null);}
/* 로그인한 계정의 역할 판별: 소유자 → 대표님(설정 목록 또는 Firestore companyConfig/access) → 그 밖은 기존 동작. */
async function resolveCompanyRole(u){
  if(!u)return null;
  if(companyAccessOwnerMatch(u))return 'owner';
  if(companyAccessBossListMatch(u,window.COMPANY_BOSS_EMAILS,window.COMPANY_BOSS_UIDS))return 'boss';
  try{
    if(typeof db!=='undefined'&&db){
      const snap=await db.collection('companyConfig').doc('access').get();
      if(snap&&snap.exists){const d=snap.data()||{};if(companyAccessBossListMatch(u,d.bossEmails,d.bossUids))return 'boss';}
    }
  }catch(e){console.warn('companyConfig/access 확인 실패(무시)',e);}
  return 'default';
}
function companyBossTabs(){const list=Array.isArray(window.COMPANY_BOSS_TABS)?window.COMPANY_BOSS_TABS.filter(Boolean):[];return list.length?list:['ar','inventory'];}
function companyTabAllowed(tab){return appRole!=='boss'||companyBossTabs().includes(tab);}
function companyDefaultTab(){const t=String(window.COMPANY_BOSS_DEFAULT_TAB||''),tabs=companyBossTabs();return tabs.includes(t)?t:(tabs.includes('inventory')?'inventory':tabs[0]);}
/* 미수관리(AR) 전용 컬렉션 경로. 소유자에게는 userCol(name)과 완전히 같은 경로다. */
function arCol(name){
  const target=(typeof user!=='undefined'&&user)?user:null;
  const uid=companyDataUidFor(target);
  if(!target||!uid)throw new Error('로그인이 필요합니다.');
  return db.collection('users').doc(uid).collection(name);
}
/* 대표님 모드 화면: 미수관리·재고관리 탭만 보이고, 전체 백업/복원·자동저장 표시는 숨긴다. */
function applyCompanyRoleUI(){
  const boss=appRole==='boss';
  try{if(typeof document!=='undefined'&&document.body)document.body.classList.toggle('companyBossMode',boss);}catch(e){}
  if(typeof document==='undefined')return;
  document.querySelectorAll('#workTabs [data-work-tab]').forEach(btn=>{
    const allowed=!boss||companyBossTabs().includes(btn.dataset.workTab);
    btn.classList.toggle('hidden',boss&&!allowed);
    if(boss&&!allowed)btn.setAttribute('aria-hidden','true');else btn.removeAttribute('aria-hidden');
  });
  const actions=document.querySelector('.dataSafetyActions');
  if(actions)actions.classList.toggle('hidden',boss);
  ['dataSafetyStatus','backupPerformance','autosaveStatus'].forEach(id=>{const el=document.getElementById(id);if(el)el.classList.toggle('hidden',boss);});
  let note=document.getElementById('companyRoleNote');
  if(boss){
    if(!note){note=document.createElement('span');note.id='companyRoleNote';note.className='small companyRoleNote';const st=document.getElementById('authStatus');if(st)st.insertAdjacentElement('afterend',note);}
    note.textContent=' · 대표님 모드 (미수관리 · 재고관리)';
  }else if(note){note.remove();}
}
/* 대표님 화면에 필요한 거래처 기준정보(이름·남평화 구분)만 소유자 경로에서 읽기 전용으로 불러온다. */
async function loadBossCustomerMaster(){
  const ownerUid=String(window.COMPANY_OWNER_UID||'');
  if(!ownerUid||!db)return {meta:null,entries:[]};
  const base=db.collection('users').doc(ownerUid);
  const metaSnap=await base.collection('settings').doc('customerMaster').get();
  if(!metaSnap.exists)return {meta:null,entries:[]};
  const meta=metaSnap.data()||{};
  const version=String(meta.version||'');
  if(!version)return {meta,entries:[]};
  const snap=await base.collection('customerMasterChunks').where('version','==',version).get();
  const docs=(snap.docs||[]).map(d=>d.data()||{}).filter(d=>String(d.version||'')===version).sort((a,b)=>Number(a.index||0)-Number(b.index||0));
  const entries=[];
  for(const d of docs)if(Array.isArray(d.rows))entries.push(...d.rows);
  return {meta,entries};
}
/* 대표님 로그인 시 공통 로더(매출변환·세금계산서·규칙 등 개인 자료) 대신 이것만 실행한다. */
async function loadBossCloudData(){
  resetCloud();
  try{
    const cm=await loadBossCustomerMaster();
    cloud.customers=cm.entries||[];
    cloud.customerMasterMeta=cm.meta||null;
    if(typeof rebuildCustomerMapsFromEntries==='function')rebuildCustomerMapsFromEntries(cloud.customers);
    if(typeof renderCustomerChoices==='function')renderCustomerChoices();
  }catch(e){
    console.warn('대표님 화면 거래처 기준정보를 불러오지 못했습니다(미수관리 거래처명 표시만 생략됩니다)',e);
    cloud.customers=[];cloud.customerMasterMeta=null;
  }
  cloud.ready=true;
  updateAuthUI();
  applyCompanyRoleUI();
  const now=new Date(),pad=n=>String(n).padStart(2,'0');
  setFirebaseSyncStatus(`✓ 대표님 계정 · 미수관리·재고관리 자료 준비 완료 ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`,'ok');
  if($('statusBox'))$('statusBox').innerHTML='<p class="ok">✓ 대표님 계정으로 로그인했습니다. <b>미수관리</b> · <b>재고관리</b> 탭을 사용할 수 있습니다.</p>';
  applyWorkTab(companyDefaultTab(),true);
}
function activityLocalYmd(ms=Date.now()){const d=new Date(Number(ms)||Date.now());return `${d.getFullYear()}${pad2(d.getMonth()+1)}${pad2(d.getDate())}`}
function activityTimeText(ms){const d=new Date(Number(ms)||Date.now());return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`}
function activityTimestampMs(v){try{if(v&&typeof v.toMillis==='function')return v.toMillis();if(v&&Number.isFinite(Number(v.seconds)))return Number(v.seconds)*1000+Math.floor(Number(v.nanoseconds||0)/1e6)}catch(e){}return 0}
async function safeLogActivity(category,action,summary,detail='',refKey=''){
  if(!user)return;
  if(typeof isBossRole==='function'&&(isBossRole()||companyAccessIsBossUser(user)))return; /* 대표님 작업은 아영님 작업기록(activityLogs)에 쓰지 않는다 */
  try{
    const now=Date.now(),id='ACT_'+now+'_'+Math.random().toString(36).slice(2,8),data={category:category||'기타',action:action||'',summary:summary||'',detail:detail||'',refKey:refKey||'',activityDate:activityLocalYmd(now),createdAtMs:now,createdAt:firebase.firestore.FieldValue.serverTimestamp()};
    await userCol('activityLogs').doc(id).set(data);
    activityLogs.unshift({id,...data});
    renderActivityHistory();
  }catch(e){console.warn('작업기록 저장 실패',e)}
}
async function loadActivityLogs(){
  if(!user){activityLogs=[];renderActivityHistory();return}
  try{const snap=await userCol('activityLogs').get();activityLogs=snap.docs.map(d=>({id:d.id,...d.data()}));renderActivityHistory()}catch(e){console.warn('작업기록 불러오기 실패',e)}
}
function derivedActivityRows(){
  const out=[],explicitRefs=new Set((activityLogs||[]).map(x=>x.refKey).filter(Boolean));
  const add=x=>{if(!x||!Number(x.createdAtMs))return;if(x.refKey&&explicitRefs.has(x.refKey))return;out.push(x)};
  // 매출변환 작업: 현재 Firebase에 남아 있는 작업별 최근 작업시점
  for(const j of (typeof jobCache!=='undefined'?jobCache:[])||[]){const ms=Number(j.updatedAtMs||j.createdAtMs||0);if(!ms)continue;const name=j.name||j.id||'매출변환 작업';const m=j.metrics||{},counts=j.counts||{};const detail=[Number(counts.salesRows||0)?`판매행 ${Number(counts.salesRows).toLocaleString()}건`:'',Number(counts.cashRows||0)?`현금행 ${Number(counts.cashRows).toLocaleString()}건`:'',Number(j.cashReceiptCount||0)?`현금영수증 ${Number(j.cashReceiptCount).toLocaleString()}건`:''].filter(Boolean).join(' · ');add({category:'매출변환',action:'작업 저장/수정',summary:name,detail,createdAtMs:ms,activityDate:activityLocalYmd(ms),refKey:`job:${j.id}:${ms}`,derived:true})}
  // 이월잔액 입력 변경이력
  for(const o of generalOpenings||[])for(const h of o.history||[]){const ms=Number(h.changedAtMs||0);if(!ms)continue;const ref=`opening:${o.id}:${ms}`;add({category:'이월잔액',action:'이월잔액 저장',summary:`${o.cust||''} · ${Number(h.amount||0).toLocaleString()}원`,detail:`기준일 ${ymdToInput(h.basisDate||'')}`,createdAtMs:ms,activityDate:activityLocalYmd(ms),refKey:ref,derived:true})}
  // 거래처별 발급정보 현재 저장시점
  for(const x of generalCustomerSettings||[]){const ms=Number(x.updatedAtMs||0);if(!ms)continue;const detail=x.issueMethod==='mobile'?`휴대폰 ${x.phone||''}`:'자진발급 010-000-1234';add({category:'현금영수증',action:'거래처 발급정보 저장',summary:x.cust||'',detail,createdAtMs:ms,activityDate:activityLocalYmd(ms),refKey:`receipt-profile:${x.id}:${ms}`,derived:true})}
  // 발급대상 생성은 같은 생성시점 묶음으로 요약
  const batches=new Map();
  for(const a of generalActions||[]){
    const ms=Number(a.createdAtMs||0);if(!ms)continue;
    if(a.type==='legacyIssue'){add({category:'현금영수증',action:'과거 승인건 등록',summary:`${a.cust||''} · ${Number(a.amount||0).toLocaleString()}원`,detail:`발급일 ${ymdToInput(a.issueDate||'')} · 승인 ${a.approvalNo||''}`,createdAtMs:ms,activityDate:activityLocalYmd(ms),refKey:`legacy:${a.id}:${ms}`,derived:true});continue}
    if(a.manual&&a.type==='issue'){add({category:'현금영수증',action:'추가매출·발급완료',summary:`${a.cust||''} · ${Number(a.amount||0).toLocaleString()}원`,detail:`판매일 ${ymdToInput(a.saleDate||'')} · 발급일 ${ymdToInput(a.issueDate||'')} · 승인 ${a.approvalNo||''}`,createdAtMs:ms,activityDate:activityLocalYmd(ms),refKey:`manual-issue:${a.id}:${ms}`,derived:true});continue}
    const key=`${Math.floor(ms/5000)}|${a.cutoffDate||''}`;if(!batches.has(key))batches.set(key,{ms,cutoff:a.cutoffDate||'',issue:0,cancel:0,offset:0,saleOffset:0});const g=batches.get(key);if(a.type==='issue')g.issue++;else if(a.type==='cancel')g.cancel++;else if(a.type==='offset')g.offset++;else if(a.type==='saleOffset')g.saleOffset++;
    const upd=activityTimestampMs(a.updatedAt);if(upd&&upd>ms+1500&&a.status==='issued')add({category:'현금영수증',action:'발급완료',summary:`${a.cust||''} · ${Number(a.amount||0).toLocaleString()}원`,detail:`발급일 ${ymdToInput(a.issueDate||'')} · 승인 ${a.approvalNo||''}`,createdAtMs:upd,activityDate:activityLocalYmd(upd),refKey:`issue-complete:${a.id}:${upd}`,derived:true});
    if(upd&&upd>ms+1500&&a.status==='issue_requested')add({category:'현금영수증',action:'발급요청 완료',summary:`${a.cust||''} · ${Number(a.amount||0).toLocaleString()}원`,detail:`요청일 ${ymdToInput(a.requestDate||'')} · 결과 확인 대기`,createdAtMs:upd,activityDate:activityLocalYmd(upd),refKey:`issue-request:${a.id}:${upd}`,derived:true});
    if(upd&&upd>ms+1500&&a.status==='cancel_requested')add({category:'현금영수증',action:'취소요청 완료',summary:`${a.cust||''} · ${Number(a.amount||0).toLocaleString()}원`,detail:`요청일 ${ymdToInput(a.requestDate||'')} · 결과 확인 대기`,createdAtMs:upd,activityDate:activityLocalYmd(upd),refKey:`cancel-request:${a.id}:${upd}`,derived:true});
    if(upd&&upd>ms+1500&&a.status==='cancelled')add({category:'현금영수증',action:'취소완료',summary:`${a.cust||''} · ${Number(a.amount||0).toLocaleString()}원`,detail:`취소일 ${ymdToInput(a.cancelDate||'')}${a.cancelApprovalNo?` · 취소승인 ${a.cancelApprovalNo}`:''}`,createdAtMs:upd,activityDate:activityLocalYmd(upd),refKey:`cancel-complete:${a.id}:${upd}`,derived:true});
  }
  for(const [key,g] of batches){const bits=[];if(g.issue)bits.push(`발급 ${g.issue}건`);if(g.cancel)bits.push(`취소확인 ${g.cancel}건`);if(g.offset)bits.push(`이월상계 ${g.offset}건`);if(g.saleOffset)bits.push(`판매·반품상계 ${g.saleOffset}쌍`);add({category:'현금영수증',action:'발급대상 계산',summary:bits.join(' · ')||'처리대상 없음',detail:g.cutoff?`정산 기준일 ${ymdToInput(g.cutoff)}`:'',createdAtMs:g.ms,activityDate:activityLocalYmd(g.ms),refKey:`settlement-batch:${key}`,derived:true})}
  return out;
}
function allActivityRows(){
  const explicit=(activityLogs||[]).map(x=>({...x,createdAtMs:Number(x.createdAtMs||activityTimestampMs(x.createdAt)||0),activityDate:x.activityDate||activityLocalYmd(Number(x.createdAtMs||activityTimestampMs(x.createdAt)||Date.now()))}));
  return [...explicit,...derivedActivityRows()].filter(x=>Number(x.createdAtMs)).sort((a,b)=>Number(b.createdAtMs)-Number(a.createdAtMs));
}
function activityDateLabel(ymdStr){const s=String(ymdStr||'');if(!/^\d{8}$/.test(s))return s;const d=new Date(Number(s.slice(0,4)),Number(s.slice(4,6))-1,Number(s.slice(6,8))),w=['일','월','화','수','목','금','토'][d.getDay()];return `${s.slice(0,4)}-${s.slice(4,6)}-${s.slice(6,8)} (${w})`}
function renderActivityHistory(){
  const list=$('activityHistoryList'),sum=$('activitySummary');if(!list||!sum)return;
  let rows=allActivityRows();const start=dateInputToYmd($('activityStartDate')?.value||''),end=dateInputToYmd($('activityEndDate')?.value||''),cat=$('activityCategoryFilter')?.value||'all',q=norm($('activitySearch')?.value).toLowerCase();
  rows=rows.filter(x=>(!start||String(x.activityDate)>=start)&&(!end||String(x.activityDate)<=end)&&(cat==='all'||x.category===cat)&&(!q||`${x.category} ${x.action} ${x.summary} ${x.detail}`.toLowerCase().includes(q)));
  const dayMap=new Map();for(const x of rows){const d=x.activityDate||activityLocalYmd(x.createdAtMs);if(!dayMap.has(d))dayMap.set(d,[]);dayMap.get(d).push(x)}
  const cats=new Set(rows.map(x=>x.category));sum.innerHTML=`<div><small>표시 작업</small><b>${rows.length.toLocaleString()}건</b></div><div><small>작업 일수</small><b>${dayMap.size.toLocaleString()}일</b></div><div><small>작업 구분</small><b>${cats.size.toLocaleString()}종</b></div>`;
  if(!rows.length){list.innerHTML='<div class="activityEmpty">조건에 맞는 작업기록이 없습니다.</div>';return}
  const days=[...dayMap.keys()].sort().reverse();
  list.innerHTML=days.map((d,di)=>{const xs=dayMap.get(d)||[];return `<details class="activityDay" ${di<3?'open':''}><summary>${esc(activityDateLabel(d))} · ${xs.length.toLocaleString()}건</summary><table><thead><tr><th>시간</th><th>구분</th><th>작업</th><th>내용</th><th>상세</th></tr></thead><tbody>${xs.map(x=>`<tr><td class="activityTime">${esc(activityTimeText(x.createdAtMs))}</td><td class="activityCategory"><span class="statusPill">${esc(x.category||'기타')}</span></td><td><b>${esc(x.action||'')}</b></td><td>${esc(x.summary||'')}</td><td class="activityDetail">${esc(x.detail||'')}${x.derived?'<br><span class="small">저장자료에서 복원</span>':''}</td></tr>`).join('')}</tbody></table></details>`}).join('');
}
function setupActivityHistoryUI(){
  $('activityRefreshBtn')?.addEventListener('click',()=>loadActivityLogs());
  ['activityStartDate','activityEndDate','activityCategoryFilter','activitySearch'].forEach(id=>$(id)?.addEventListener(id==='activitySearch'?'input':'change',renderActivityHistory));
  $('activityClearFilterBtn')?.addEventListener('click',()=>{if($('activityStartDate'))$('activityStartDate').value='';if($('activityEndDate'))$('activityEndDate').value='';if($('activityCategoryFilter'))$('activityCategoryFilter').value='all';if($('activitySearch'))$('activitySearch').value='';renderActivityHistory()});
  renderActivityHistory();
}

