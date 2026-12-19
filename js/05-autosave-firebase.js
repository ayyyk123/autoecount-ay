/* js/05-autosave-firebase.js — 자동저장 시각 추적 + Firebase 초기화
   구 index.html 인라인 스크립트 L1474~L1615 (실행 순서 유지용 파일) */
const AUTO_SAVE_STATUS_LOCAL_KEY='autoecount-ay-last-auto-save-v1';
const AUTO_SAVE_STATUS_DOC='latestAutoSave';
let autoSaveTrackingSuspended=false;
let autoSaveMarkerTimer=null;
let autoSaveMarkerMs=0;
let firestoreAutoSaveHooksInstalled=false;
let originalFirestoreDocSet=null;
let originalFirestoreDocDelete=null;
let originalFirestoreBatchCommit=null;
let originalFirestoreCollectionAdd=null;
function autoSaveMomentText(ms){
  const n=Number(ms||0);if(!n)return'';
  const d=new Date(n),days=['일','월','화','수','목','금','토'];
  return `${d.getMonth()+1}/${d.getDate()}(${days[d.getDay()]}) ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}
function renderAutoSaveMoment(ms){
  const el=$('autosaveStatus');if(!el)return;
  const n=Number(ms||0);
  if(!n){el.className='autosaveStatus';el.textContent='자동저장 준비됨 · 아직 저장기록 없음';return;}
  el.className='autosaveStatus saved';
  el.textContent=`✓ 최근 자동저장 ${autoSaveMomentText(n)}`;
  el.title=`Firebase에 마지막으로 저장이 완료된 시각: ${new Date(n).toLocaleString('ko-KR')}`;
}
function setAutoSaveWriting(){
  if(autoSaveTrackingSuspended)return;
  const el=$('autosaveStatus');if(!el)return;
  el.className='autosaveStatus saving';el.textContent='자동저장 중…';
}
function setAutoSaveWriteError(){
  if(autoSaveTrackingSuspended)return;
  const el=$('autosaveStatus');if(!el)return;
  let last=0;try{last=Number(localStorage.getItem(AUTO_SAVE_STATUS_LOCAL_KEY)||0)}catch(e){}
  el.className='autosaveStatus error';
  el.textContent=last?`자동저장 실패 · 마지막 성공 ${autoSaveMomentText(last)}`:'자동저장 실패';
}
function scheduleAutoSaveMarker(ms){
  if(!user||!originalFirestoreDocSet)return;
  autoSaveMarkerMs=Math.max(Number(autoSaveMarkerMs||0),Number(ms||0));
  if(autoSaveMarkerTimer)clearTimeout(autoSaveMarkerTimer);
  autoSaveMarkerTimer=setTimeout(async()=>{
    const stamp=Number(autoSaveMarkerMs||Date.now());
    autoSaveMarkerTimer=null;
    if(!user||!originalFirestoreDocSet)return;
    try{
      const ref=db.collection('users').doc(user.uid).collection('settings').doc(AUTO_SAVE_STATUS_DOC);
      await originalFirestoreDocSet.call(ref,{savedAtMs:stamp,savedAt:firebase.firestore.FieldValue.serverTimestamp(),appVersion:'v4.60'},{merge:true});
    }catch(e){console.warn('최근 자동저장 시각 기록 실패',e)}
  },1200);
}
function noteAutoSaveSuccess(ms=Date.now(),persistCloud=true){
  if(autoSaveTrackingSuspended)return;
  const n=Number(ms||Date.now());
  try{localStorage.setItem(AUTO_SAVE_STATUS_LOCAL_KEY,String(n))}catch(e){}
  renderAutoSaveMoment(n);
  if(persistCloud)scheduleAutoSaveMarker(n);
}
async function loadAutoSaveMoment(){
  if(!user){const el=$('autosaveStatus');if(el){el.className='autosaveStatus';el.textContent='로그인 후 자동저장 시각을 확인합니다.'}return;}
  let best=0;
  try{best=Number(localStorage.getItem(AUTO_SAVE_STATUS_LOCAL_KEY)||0)}catch(e){}
  try{
    const snap=await userCol('settings').doc(AUTO_SAVE_STATUS_DOC).get();
    if(snap.exists)best=Math.max(best,Number((snap.data()||{}).savedAtMs||0));
  }catch(e){console.warn('최근 자동저장 시각 불러오기 실패',e)}
  renderAutoSaveMoment(best);
}
function installFirestoreAutoSaveHooks(){
  if(firestoreAutoSaveHooksInstalled)return;
  try{
    const DR=firebase.firestore.DocumentReference&&firebase.firestore.DocumentReference.prototype;
    const WB=firebase.firestore.WriteBatch&&firebase.firestore.WriteBatch.prototype;
    const CR=firebase.firestore.CollectionReference&&firebase.firestore.CollectionReference.prototype;
    if(DR&&typeof DR.set==='function'){
      originalFirestoreDocSet=DR.set;
      DR.set=async function(...args){
        const isMarker=String(this.path||'').endsWith(`/settings/${AUTO_SAVE_STATUS_DOC}`);
        const track=!autoSaveTrackingSuspended&&!isMarker;
        if(track)setAutoSaveWriting();
        try{const out=await originalFirestoreDocSet.apply(this,args);if(track)noteAutoSaveSuccess();return out}
        catch(e){if(track)setAutoSaveWriteError();throw e}
      };
    }
    if(DR&&typeof DR.delete==='function'){
      originalFirestoreDocDelete=DR.delete;
      DR.delete=async function(...args){
        const isMarker=String(this.path||'').endsWith(`/settings/${AUTO_SAVE_STATUS_DOC}`);
        const track=!autoSaveTrackingSuspended&&!isMarker;
        if(track)setAutoSaveWriting();
        try{const out=await originalFirestoreDocDelete.apply(this,args);if(track)noteAutoSaveSuccess();return out}
        catch(e){if(track)setAutoSaveWriteError();throw e}
      };
    }
    if(WB&&typeof WB.commit==='function'){
      originalFirestoreBatchCommit=WB.commit;
      WB.commit=async function(...args){
        const track=!autoSaveTrackingSuspended;
        if(track)setAutoSaveWriting();
        try{const out=await originalFirestoreBatchCommit.apply(this,args);if(track)noteAutoSaveSuccess();return out}
        catch(e){if(track)setAutoSaveWriteError();throw e}
      };
    }
    if(CR&&typeof CR.add==='function'){
      originalFirestoreCollectionAdd=CR.add;
      CR.add=async function(...args){
        const track=!autoSaveTrackingSuspended;
        if(track)setAutoSaveWriting();
        try{const out=await originalFirestoreCollectionAdd.apply(this,args);if(track)noteAutoSaveSuccess();return out}
        catch(e){if(track)setAutoSaveWriteError();throw e}
      };
    }
    firestoreAutoSaveHooksInstalled=!!(originalFirestoreDocSet||originalFirestoreBatchCommit||originalFirestoreCollectionAdd);
  }catch(e){console.warn('자동저장 시각 추적 초기화 실패',e)}
}
function initFirebase(){
  try{
    if(!window.FIREBASE_CONFIG || !window.FIREBASE_CONFIG.apiKey || String(window.FIREBASE_CONFIG.apiKey).includes('PASTE_')) throw new Error('firebase-config.js에 Firebase 설정값을 입력해 주세요.');
    app=firebase.initializeApp(window.FIREBASE_CONFIG); auth=firebase.auth(); db=firebase.firestore();
    installFirestoreAutoSaveHooks();
    auth.onAuthStateChanged(async u=>{
      user=u||null;
      appRole=null;
      updateAuthUI();
      if(user){
        setFirebaseSyncStatus('Firebase 데이터 불러오는 중…','loading');
        autoSaveTrackingSuspended=true;
        try{
          const role=(typeof resolveCompanyRole==='function')?await resolveCompanyRole(user):'default';
          if(!user||user.uid!==u.uid)return;
          appRole=role;
          if(typeof applyCompanyRoleUI==='function')applyCompanyRoleUI();
          if(role==='boss'){
            /* Firestore companyConfig/access 로만 대표님 판별이 된 경우: 재고관리가 소유자 경로로 다시 읽도록 한다 */
            if(typeof companyAccessBossListMatch==='function'&&!companyAccessBossListMatch(user,window.COMPANY_BOSS_EMAILS,window.COMPANY_BOSS_UIDS)){
              try{if(typeof invState!=='undefined'){invState.loaded=false;invState.uid=null;if(typeof invHandleAuth==='function')invHandleAuth(user);}}catch(e){}
            }
            await loadBossCloudData();
          }else{
            await loadCloudData();
          }
        }catch(e){
          cloud.ready=false;
          updateAuthUI();
          setFirebaseSyncStatus('Firebase 데이터 불러오기 실패 · 새로고침 또는 네트워크 확인','error');
          showError(e);
        }finally{
          autoSaveTrackingSuspended=appRole==='boss'; /* 대표님은 자동저장 시각 표시·기록 대상이 아님 */
        }
        if(appRole!=='boss')await loadAutoSaveMoment();
      }else{
        appRole=null;
        if(typeof applyCompanyRoleUI==='function')applyCompanyRoleUI();
        resetCloud();
        await loadAutoSaveMoment();
      }
    });
  }catch(e){$('authStatus').textContent='Firebase 연결 오류: '+e.message; $('loginBtn').disabled=true; $('signupBtn').disabled=true; $('statusBox').innerHTML='<p class="warn"><b>Firebase 연결 오류:</b> '+esc(e.message)+'</p>';}
}
