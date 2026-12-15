/* js/20-tax-check.js — 세금계산서 발행 전 점검(대상 스캔/메모/제외)
   구 index.html 인라인 스크립트 L6896~L7723 (실행 순서 유지용 파일) */
// ===== 세금계산서 발행 전 점검 =====

function isNampyeonghwaCustomer(c){
  const explicit=norm(c?.nampyeonghwa);
  if(explicit && !['N','NO','아니오','X','0'].includes(explicit.toUpperCase()))return true;
  return /남평화/.test([
    c?.group,c?.branch,c?.name,c?.jangkiName,c?.memo,c?.nampyeonghwa
  ].map(norm).join(' '));
}
function nampyeonghwaBadge(c){
  return c?.nampyeonghwaFlag
    ? '<span class="statusPill nampyeonghwa">남평화</span>'
    : '';
}
function isTempCustomerCode(c){return /^1000000|^2000000/.test(norm(c))}
function isTargetTaxGroup(c){const g=norm(c.group);return g==='동대문점'||g==='본점'||g.includes('동대문점')||g.includes('본점')}
function isClosedStatus(c){return /휴업|폐업/.test([c.status,c.name,c.jangkiName,c.memo].map(norm).join(' '))}

function normalizeTaxNote(x,prefix='note',month=''){
  const generatedId=`${prefix}_${Date.now()}_${Math.random().toString(36).slice(2,7)}`;
  if(typeof x==='string'){
    return {id:generatedId,lineageId:generatedId,text:x,done:false,originMonth:month||'',carriedFromMonth:''};
  }
  const id=x?.id||generatedId;
  return {
    id,
    lineageId:x?.lineageId||id,
    text:String(x?.text||'').trim(),
    done:!!x?.done,
    originMonth:x?.originMonth||month||'',
    carriedFromMonth:x?.carriedFromMonth||''
  };
}
function taxNoteMonthLabel(month){
  const m=/^(\d{4})-(\d{2})$/.exec(String(month||''));
  return m?`${Number(m[2])}월`:'';
}
async function carryForwardMonthlyTaxNotes(month,currentNotes){
  const current=(Array.isArray(currentNotes)?currentNotes:[])
    .map(x=>normalizeTaxNote(x,'monthly',month)).filter(x=>x.text);
  const prevMonth=taxShiftMonth(month,-1);
  if(!prevMonth)return {notes:current,added:0};

  const prevSnap=await userCol('taxInvoiceChecks').doc(prevMonth).get();
  if(!prevSnap.exists)return {notes:current,added:0};

  const prevNotes=(Array.isArray(prevSnap.data()?.notes)?prevSnap.data().notes:[])
    .map(x=>normalizeTaxNote(x,'monthly',prevMonth))
    .filter(x=>x.text&&!x.done);

  const existingLineage=new Set(current.map(x=>x.lineageId).filter(Boolean));
  const existingOriginText=new Set(current.map(x=>`${x.originMonth||month}|${norm(x.text)}`));
  let added=0;

  for(const p of prevNotes){
    const origin=p.originMonth||prevMonth;
    const lineage=p.lineageId||p.id;
    const textKey=`${origin}|${norm(p.text)}`;
    if(existingLineage.has(lineage)||existingOriginText.has(textKey))continue;

    current.push({
      id:`monthly_${month}_${Date.now()}_${added}`,
      lineageId:lineage,
      text:p.text,
      done:false,
      originMonth:origin,
      carriedFromMonth:prevMonth
    });
    existingLineage.add(lineage);
    existingOriginText.add(textKey);
    added++;
  }
  return {notes:current,added};
}
async function loadTaxGlobalNotes(){
  if(!user){taxGlobalNotes=[];return}
  const snap=await userCol('settings').doc('taxGlobalNotes').get();
  const rows=snap.exists?(snap.data()?.notes||[]):[];
  taxGlobalNotes=(Array.isArray(rows)?rows:[]).map(x=>normalizeTaxNote(x,'global','')).filter(x=>x.text);
}
async function saveTaxGlobalNotes(){
  if(!user)return;
  await userCol('settings').doc('taxGlobalNotes').set({
    notes:taxGlobalNotes.map(x=>({id:x.id,text:x.text,done:!!x.done})),
    updatedAt:firebase.firestore.FieldValue.serverTimestamp()
  },{merge:true});
}
async function migrateLegacyTaxNotesV326(){
  if(!user)return;
  const flagRef=userCol('settings').doc('taxNotesMigration_v326');
  const flag=await flagRef.get();
  if(flag.exists&&flag.data()?.done){
    await loadTaxGlobalNotes();
    return;
  }

  await loadTaxGlobalNotes();
  const all=await userCol('taxInvoiceChecks').get();
  const merged=[...taxGlobalNotes];
  const byText=new Map(merged.map((x,i)=>[norm(x.text),i]));
  const docsToClear=[];

  for(const d of all.docs){
    const data=d.data()||{},notes=Array.isArray(data.notes)?data.notes:[];
    if(!notes.length)continue;
    for(const raw of notes){
      const n=normalizeTaxNote(raw,'legacy','');
      if(!n.text)continue;
      const k=norm(n.text);
      if(byText.has(k)){
        const idx=byText.get(k);
        merged[idx].done=merged[idx].done||n.done;
      }else{
        byText.set(k,merged.length);
        merged.push({...n,id:`global_${Date.now()}_${merged.length}`});
      }
    }
    docsToClear.push(d.ref);
  }

  taxGlobalNotes=merged;
  await saveTaxGlobalNotes();

  for(let p=0;p<docsToClear.length;p+=350){
    const batch=db.batch();
    docsToClear.slice(p,p+350).forEach(ref=>batch.set(ref,{
      notes:[],
      notesMigratedToGlobalV326:true,
      updatedAt:firebase.firestore.FieldValue.serverTimestamp()
    },{merge:true}));
    await batch.commit();
  }

  await flagRef.set({
    done:true,
    migratedCount:merged.length,
    updatedAt:firebase.firestore.FieldValue.serverTimestamp()
  },{merge:true});
}
async function loadTaxMonth(month){
  if(!user||!month)return;
  const requestId=++taxMonthLoadSeq;
  setTaxMonthLoading(true,month);
  if($('taxScanStatus'))$('taxScanStatus').textContent=`${taxMonthDisplay(month)} 자료 불러오는 중…`;

  try{
    const snap=await userCol('taxInvoiceChecks').doc(month).get();
    if(requestId!==taxMonthLoadSeq)return;

    const nextState=snap.exists
      ?{month,...snap.data()}
      :{month,bizRegs:[],closed:[],notes:[],bizRegStateArchive:{},closedStateArchive:{}};

    // 저장돼 있던 이전 버전의 수기 요청 자동완료 오표기를 바로잡는다.
    const legacyManualFixes=taxRepairLegacyManualAutoRows(nextState.bizRegs||[])
      +taxRepairLegacyManualAutoArchive(nextState.bizRegStateArchive||{});
    const carryResult=await carryForwardMonthlyTaxNotes(month,nextState.notes||[]);
    if(requestId!==taxMonthLoadSeq)return;
    nextState.notes=carryResult.notes;

    nextState.bizRegStateArchive=mergeTaxCheckArchive(nextState.bizRegStateArchive,nextState.bizRegs||[]);
    nextState.closedStateArchive=mergeTaxCheckArchive(nextState.closedStateArchive,nextState.closed||[]);

    const beforeBiz=(nextState.bizRegs||[]).length;
    const beforeClosed=(nextState.closed||[]).length;
    const previousMonth=taxShiftMonth(month,-1);
    let manualBizCarried=0,manualClosedCarried=0;
    if(previousMonth){
      const previousSnap=await userCol('taxInvoiceChecks').doc(previousMonth).get();
      if(requestId!==taxMonthLoadSeq)return;
      if(previousSnap.exists){
        const prev=previousSnap.data()||{};
        const priorFixed=taxRepairLegacyManualAutoRows(prev.bizRegs||[])
          +taxRepairLegacyManualAutoArchive(prev.bizRegStateArchive||{});
        if(priorFixed){
          await userCol('taxInvoiceChecks').doc(previousMonth).set({
            bizRegs:prev.bizRegs||[],
            bizRegStateArchive:prev.bizRegStateArchive||{},
            updatedAt:firebase.firestore.FieldValue.serverTimestamp()
          },{merge:true});
          if(requestId!==taxMonthLoadSeq)return;
        }
        nextState.bizRegs=nextState.bizRegs||[];
        nextState.closed=nextState.closed||[];
        manualBizCarried=taxCarryPendingManualRows(month,prev.bizRegs||[],nextState.bizRegs,nextState.bizManualCarrySuppressed||[]);
        manualClosedCarried=taxCarryPendingManualRows(month,prev.closed||[],nextState.closed,nextState.closedManualCarrySuppressed||[]);
      }
    }
    nextState.bizRegs=(nextState.bizRegs||[]).filter(r=>{
      if(r.excluded)return true;
      return !isBizRegRequestExcluded(r);
    });
    nextState.closed=(nextState.closed||[]).filter(r=>{
      if(r.excluded)return true;
      return !isBizRegRequestExcluded(r);
    });

    if(requestId!==taxMonthLoadSeq)return;
    taxCheckState=nextState;
    taxCheckState.bizRegs=(taxCheckState.bizRegs||[]).map(r=>({...r,normal:!!r.normal}));
    taxCheckState.closed=(taxCheckState.closed||[]).map(r=>({...r,normal:!!r.normal}));

    const removedBiz=beforeBiz-taxCheckState.bizRegs.length;
    const removedClosed=beforeClosed-taxCheckState.closed.length;
    if(removedBiz>0||removedClosed>0||carryResult.added>0||manualBizCarried>0||manualClosedCarried>0||legacyManualFixes>0){
      await saveTaxMonth();
      if(requestId!==taxMonthLoadSeq)return;
    }

    renderTaxCheck();
    const loadedBook=await loadTaxBookMonth(month,requestId);
    if(!loadedBook||requestId!==taxMonthLoadSeq)return;

    const parts=[];
    if(legacyManualFixes>0)parts.push(`직접추가 자동완료 오표기 ${legacyManualFixes}건 정정`);
    if(removedBiz>0)parts.push(`사업자등록증 요청 ${removedBiz}곳 정리`);
    if(removedClosed>0)parts.push(`휴·폐업 확인 ${removedClosed}곳 정리`);
    if(carryResult.added>0)parts.push(`미완료 유의사항 ${carryResult.added}건 이월`);
    if(manualBizCarried+manualClosedCarried>0)parts.push(`직접추가 미수취 ${manualBizCarried+manualClosedCarried}곳 이월`);
    parts.push(`${taxMonthDisplay(month)} Firebase 자료 불러오기 완료`);
    if($('taxScanStatus'))$('taxScanStatus').textContent=parts.join(' · ');
  }catch(e){
    if(requestId===taxMonthLoadSeq&&$('taxScanStatus')){
      $('taxScanStatus').textContent=`${taxMonthDisplay(month)} 자료 불러오기 실패: ${e.message||e}`;
    }
    throw e;
  }finally{
    if(requestId===taxMonthLoadSeq)setTaxMonthLoading(false,month);
  }
}
function exclusionMatchesCustomer(x,c){
  const xc=norm(x?.code),xn=norm(x?.name),xj=norm(x?.jangkiName),
        cc=norm(c?.code),cn=norm(c?.name),cj=norm(c?.jangkiName);
  return !!((xc&&cc&&xc===cc)||(xn&&cn&&xn===cn)||(xj&&cj&&xj===cj)||(xj&&cn&&xj===cn)||(xn&&cj&&xn===cj));
}

function includesTaxSearch(parts,query){
  const q=norm(query).toLowerCase();
  if(!q)return true;
  return parts.map(x=>norm(x).toLowerCase()).some(x=>x.includes(q));
}
function currentTaxSearch(id){
  return $(id)?.value||'';
}
function renderBizRegExclusionList(){
  const box=$('bizRegExcludeList');if(!box)return;
  const q=currentTaxSearch('bizRegExcludeSearch');
  const all=[...bizRegDynamicExclusions.values()].sort((a,b)=>{
    const ma=(a.mode||'permanent')==='conditional'?1:0,mb=(b.mode||'permanent')==='conditional'?1:0;
    return ma-mb||String(a.name||'').localeCompare(String(b.name||''));
  });
  const rows=all.filter(r=>includesTaxSearch([
    r.name,r.code,r.jangkiName,
    (r.mode||'permanent')==='conditional'?'판매내역 있으면 재확인':'항상 제외'
  ],q));

  if($('bizRegExcludeSearchCount'))$('bizRegExcludeSearchCount').textContent=q?`${rows.length}/${all.length}건`:`${all.length}건`;

  if(!rows.length){
    box.innerHTML='<div class="small" style="padding:9px">'+(q?'검색 결과 없음':'직접 저장된 요청제외 거래처 없음')+'</div>';
    return;
  }
  box.innerHTML=`<table><thead><tr><th>거래처</th><th>구분</th><th>코드</th><th>제외방식</th><th>관리</th></tr></thead><tbody>${
    rows.map(r=>`<tr>
      <td>${esc(r.name||r.jangkiName||'')}</td>
      <td>${nampyeonghwaBadge({...r,nampyeonghwaFlag:r.nampyeonghwaFlag||isNampyeonghwaCustomer((cloud.customers||[]).find(c=>exclusionMatchesCustomer(r,c))||r)})}</td>
      <td>${esc(r.code||'')}</td>
      <td><span class="bizExcludeType ${(r.mode||'permanent')==='conditional'?'conditional':'permanent'}">${(r.mode||'permanent')==='conditional'?'판매내역 있으면 재확인':'항상 제외'}</span></td>
      <td><button class="btn light" onclick="removeBizRegExclusion('${escAttr(r.id)}')">제외해제</button></td>
    </tr>`).join('')
  }</tbody></table>`;
}


function findTaxCustomerForManual(raw){
  const q=norm(raw);
  if(!q)throw new Error('거래처코드 또는 거래처명을 입력해 주세요.');
  const matches=(cloud.customers||[]).filter(c=>
    norm(c.code)===q||norm(c.name)===q||norm(c.jangkiName)===q
  );
  if(matches.length>1)throw new Error('여러 거래처가 검색됩니다. 거래처코드를 정확히 입력해 주세요.');
  if(!matches.length)throw new Error('최신 거래처 기준정보에서 해당 거래처를 찾지 못했습니다.');
  return matches[0];
}
async function clearExclusionForManualRequest(c){
  const matched=[...bizRegDynamicExclusions.values()].filter(x=>exclusionMatchesCustomer(x,c));
  for(const x of matched){
    await userCol('bizRegRequestExclusions').doc(x.id).delete().catch(()=>{});
    bizRegDynamicExclusions.delete(x.id);
  }
  renderBizRegExclusionList();
  return matched.length;
}
async function addManualBizRegTarget(){
  if(!taxCheckState.month)throw new Error('점검월을 먼저 선택해 주세요.');
  const c=findTaxCustomerForManual($('manualBizRegInput').value);
  if((taxCheckState.bizRegs||[]).some(r=>exclusionMatchesCustomer(r,c))){
    throw new Error('이미 사업자등록증 요청대상 목록에 있는 거래처입니다.');
  }

  const removedExclusions=await clearExclusionForManualRequest(c);
  taxCheckState.bizManualCarrySuppressed=(taxCheckState.bizManualCarrySuppressed||[]).filter(x=>taxIdentityScore(x,c)===0);
  taxCheckState.bizRegs=taxCheckState.bizRegs||[];
  taxCheckState.bizRegs.push({
    name:c.name,
    code:c.code,
    jangkiName:c.jangkiName||'',
    bizNo:c.bizNo||'',
    identityAliases:mergeTaxIdentityAliases({},c),
    nampyeonghwaFlag:isNampyeonghwaCustomer(c),
    received:false,
    excluded:false,
    normal:false,
    auto:false,
    manual:true,
    manualOriginMonth:taxCheckState.month,
    memo:''
  });
  await saveTaxMonth();
  $('manualBizRegInput').value='';
  renderTaxCheck();
  $('manualBizRegStatus').textContent=`${c.name} 추가완료${removedExclusions?' · 요청제외 해제':''}`;
}

async function addManualClosedBizRegTarget(){
  if(!taxCheckState.month)throw new Error('점검월을 먼저 선택해 주세요.');
  const c=findTaxCustomerForManual($('manualClosedBizRegInput').value);
  if((taxCheckState.closed||[]).some(r=>exclusionMatchesCustomer(r,c))){
    throw new Error('이미 휴업·폐업 확인 목록에 있는 거래처입니다.');
  }

  const removedExclusions=await clearExclusionForManualRequest(c);
  taxCheckState.closedManualCarrySuppressed=(taxCheckState.closedManualCarrySuppressed||[]).filter(x=>taxIdentityScore(x,c)===0);
  const status=$('manualClosedStatus').value||'휴업';
  taxCheckState.closed=taxCheckState.closed||[];
  taxCheckState.closed.push({
    name:c.name,
    code:c.code,
    status,
    nampyeonghwaFlag:isNampyeonghwaCustomer(c),
    received:false,
    excluded:false,
    normal:false,
    manual:true,
    manualOriginMonth:taxCheckState.month,
    memo:''
  });
  await saveTaxMonth();
  $('manualClosedBizRegInput').value='';
  renderTaxCheck();
  $('manualClosedStatusMsg').textContent=`${c.name} ${status} 요청대상 추가완료${removedExclusions?' · 요청제외 해제':''}`;
}

window.deleteManualBizRegTarget=async function(i){
  const r=taxCheckState.bizRegs?.[i];if(!r||!r.manual)return;
  if(!confirm(`${r.name} 직접추가 요청대상을 삭제할까요?`))return;
  taxCheckState.bizManualCarrySuppressed=taxCheckState.bizManualCarrySuppressed||[];
  taxCheckState.bizManualCarrySuppressed.push({code:r.code,name:r.name,jangkiName:r.jangkiName,bizNo:r.bizNo,identityAliases:r.identityAliases});
  taxCheckState.bizRegs.splice(i,1);
  await saveTaxMonth();
  renderTaxCheck();
}
window.deleteManualClosedTarget=async function(i){
  const r=taxCheckState.closed?.[i];if(!r||!r.manual)return;
  if(!confirm(`${r.name} 직접추가 휴·폐업 항목을 삭제할까요?`))return;
  taxCheckState.closedManualCarrySuppressed=taxCheckState.closedManualCarrySuppressed||[];
  taxCheckState.closedManualCarrySuppressed.push({code:r.code,name:r.name,jangkiName:r.jangkiName,bizNo:r.bizNo,identityAliases:r.identityAliases});
  taxCheckState.closed.splice(i,1);
  await saveTaxMonth();
  renderTaxCheck();
}

async function addBizRegExclusion(){
  const raw=norm($('bizRegExcludeInput').value),mode=$('bizRegExcludeMode').value||'permanent';
  if(!raw)throw new Error('거래처코드 또는 거래처명을 입력해 주세요.');
  const matches=(cloud.customers||[]).filter(c=>norm(c.code)===raw||norm(c.name)===raw||norm(c.jangkiName)===raw);
  if(matches.length>1)throw new Error('여러 거래처가 검색됩니다. 거래처코드를 정확히 입력해 주세요.');

  const c=matches[0]||{code:raw,name:raw,jangkiName:''};
  const id=safeId(norm(c.code)||norm(c.name));
  const data={
    code:c.code||'',
    name:c.name||raw,
    jangkiName:c.jangkiName||'',
    bizNo:c.bizNo||'',
    identityAliases:mergeTaxIdentityAliases({},c),
    nampyeonghwaFlag:isNampyeonghwaCustomer(c),
    mode,
    source:'manual',
    updatedAt:firebase.firestore.FieldValue.serverTimestamp()
  };
  await userCol('bizRegRequestExclusions').doc(id).set(data,{merge:true});
  bizRegDynamicExclusions.set(id,{id,...data,updatedAt:null});
  $('bizRegExcludeInput').value='';
  renderBizRegExclusionList();
  if(taxCheckState.month){
    const beforeBiz=(taxCheckState.bizRegs||[]).length;
    const beforeClosed=(taxCheckState.closed||[]).length;
    taxCheckState.bizRegs=(taxCheckState.bizRegs||[]).filter(r=>!exclusionMatchesCustomer(data,r));
    taxCheckState.closed=(taxCheckState.closed||[]).filter(r=>!exclusionMatchesCustomer(data,r));
    if(beforeBiz!==taxCheckState.bizRegs.length||beforeClosed!==taxCheckState.closed.length){
      await saveTaxMonth();
      renderTaxCheck();
    }
  }
}
window.removeBizRegExclusion=async function(id){
  const r=bizRegDynamicExclusions.get(id);
  if(!r)return;
  if(!confirm(`${r.name||r.code} 거래처를 요청제외 목록에서 해제할까요?`))return;
  await userCol('bizRegRequestExclusions').doc(id).delete();
  bizRegDynamicExclusions.delete(id);
  renderBizRegExclusionList();
};


function taxIdentityParts(r){
  const a=r?.identityAliases||{};
  const uniq=arr=>[...new Set((arr||[]).map(norm).filter(Boolean))];
  return {
    codes:uniq([r?.code,...(a.codes||[])]),
    names:uniq([r?.name,r?.jangkiName,...(a.names||[])]),
    bizNos:uniq([r?.bizNo,...(a.bizNos||[])])
  };
}
function taxIdentityScore(a,b){
  const A=taxIdentityParts(a),B=taxIdentityParts(b);
  const hit=(x,y)=>x.some(v=>y.includes(v));
  if(hit(A.bizNos,B.bizNos))return 100;
  if(hit(A.codes,B.codes))return 80;
  if(hit(A.names,B.names))return 60;
  return 0;
}
function findTaxIdentityMatch(current,candidates){
  let best=null,bestScore=0,ties=0;
  for(const r of candidates||[]){
    const score=taxIdentityScore(current,r);
    if(score>bestScore){best=r;bestScore=score;ties=1}
    else if(score&&score===bestScore){ties++}
  }
  return bestScore&&ties===1?{row:best,score:bestScore}:null;
}
function mergeTaxIdentityAliases(prior,current){
  const P=taxIdentityParts(prior||{}),C=taxIdentityParts(current||{});
  return {
    codes:[...new Set([...P.codes,...C.codes])],
    names:[...new Set([...P.names,...C.names])],
    bizNos:[...new Set([...P.bizNos,...C.bizNos])]
  };
}
function taxCheckRowKey(r){
  const p=taxIdentityParts(r);
  return p.bizNos[0]||p.codes[0]||p.names[0]||'';
}
/* v4.78: 당월 수취를 다음 달로 미루는 월별 상태. 다음 달 점검에서는 미수취로 되돌린다. */
function taxNextCheckMonth(month){
  const m=String(month||'');
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(m))return '';
  const year=Number(m.slice(0,4)),mon=Number(m.slice(5,7));
  return mon===12?`${year+1}-01`:`${year}-${String(mon+1).padStart(2,'0')}`;
}
function taxDeferredThisMonth(r,month=taxCheckState.month){
  const to=String(r?.deferUntilMonth||'');
  return !!(to&&month&&month<to&&!r?.received&&!r?.excluded&&!r?.normal);
}
function taxPriorForMonth(prior,month){
  const row={...(prior||{})};
  if(row.deferUntilMonth&&month>=row.deferUntilMonth)row.deferUntilMonth='';
  return row;
}
/* v4.80: v4.78에서 직접추가한 거래처까지 정식코드 자동완료시킨 오표기만 정정한다.
   실제로 사람이 수취 체크한 기록은 autoCompletion이 지워지므로 수정하지 않는다. */
function taxLegacyManualAutoMistake(r){
  return !!(r?.manual&&r?.received&&r?.auto&&r?.autoCompletion);
}
function taxRepairLegacyManualAutoRow(r){
  if(!taxLegacyManualAutoMistake(r))return false;
  const auto=r.autoCompletion||{};
  const autoMemo=`${auto.completedMonth||''} 정식코드 전환 자동완료 · ${auto.matchedBy||''} 연결 · 정식코드 ${auto.currentCode||'-'}`;
  const memo=String(r.memo||'');
  if(autoMemo.trim()&&memo.includes(autoMemo)){
    r.memo=memo.replace(autoMemo,'').replace(/\/{2,}/g,'/').replace(/^\s*\/|\/\s*$/g,'').trim();
  }
  r.received=false;
  r.auto=false;
  r.autoCompletion=null;
  return true;
}
function taxRepairLegacyManualAutoRows(rows){
  let fixed=0;
  for(const row of rows||[])if(taxRepairLegacyManualAutoRow(row))fixed++;
  return fixed;
}
function taxRepairLegacyManualAutoArchive(archive){
  let fixed=0;
  for(const row of Object.values(archive||{}))if(taxRepairLegacyManualAutoRow(row))fixed++;
  return fixed;
}
function taxManualOriginMonth(r,month){
  const m=r?.manualOriginMonth||r?.carryFromMonth||month;
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(m||''))?m:month;
}
function taxManualRowUiLabel(r,month){
  const origin=taxManualOriginMonth(r,month);
  if(!origin||origin===month)return '이번 달 직접추가';
  return `${origin.replace('-','.')} 직접추가 → ${month.replace('-','.')} 이월`;
}
/* v4.79: "직접추가" 미수취 건만 전월 -> 당월로 이월한다.
   자동추출(임시코드/휴폐업)의 기존 규칙은 수정하지 않는다. */
function taxManualStillPending(row){
  if(!row?.manual||row.normal||row.excluded)return false;
  // 과거 정식코드 자동완료에 의해 수취로 잘못 찍힌 수기 재요청은 실제 수취가 아니다.
  if(row.received)return !!(row.auto&&row.autoCompletion);
  return true;
}
function taxCarryPendingManualRows(month,previousRows,currentRows,suppressed=[]){
  const rows=Array.isArray(currentRows)?currentRows:[];
  let added=0;
  for(const prior of previousRows||[]){
    if(!taxManualStillPending(prior)||isBizRegRequestExcluded(prior))continue;
    if((suppressed||[]).some(x=>taxIdentityScore(x,prior)>0))continue;
    if(rows.some(x=>taxIdentityScore(x,prior)>0))continue;
    const carried=taxPriorForMonth(prior,month);
    taxRepairLegacyManualAutoRow(carried);
    carried.received=false;
    carried.auto=false;
    carried.autoCompletion=null;
    carried.manual=true;
    carried.manualOriginMonth=taxManualOriginMonth(prior,taxShiftMonth(month,-1));
    carried.carryFromMonth=taxShiftMonth(month,-1);
    rows.push(carried);
    added++;
  }
  return added;
}
/* 같은 거래처의 기록이 여러 달에 반복되어도 가장 가까운 월의 상태를 이어받는다.
   기존 findTaxIdentityMatch는 동점이 2건이면 매칭이 실패하므로, 월별 이력에는 사용하지 않는다. */
function findPriorTaxStateMatch(customer,priorRows){
  let best=null,bestScore=0;
  for(const row of priorRows||[]){
    const score=taxIdentityScore(customer,row);
    if(score>bestScore){best=row;bestScore=score}
  }
  return best?{row:best,score:bestScore}:null;
}
function mergeTaxCheckArchive(base,rows){
  const out={...(base&&typeof base==='object'?base:{})};
  for(const r of rows||[]){
    const k=taxCheckRowKey(r);
    if(k)out[k]={...out[k],...r,identityAliases:mergeTaxIdentityAliases(out[k]||{},r)};
  }
  return out;
}
function rememberCurrentTaxCheckStates(){
  taxCheckState.bizRegStateArchive=mergeTaxCheckArchive(taxCheckState.bizRegStateArchive,taxCheckState.bizRegs||[]);
  taxCheckState.closedStateArchive=mergeTaxCheckArchive(taxCheckState.closedStateArchive,taxCheckState.closed||[]);
}
async function saveTaxMonth(){
  if(!user||!taxCheckState.month)return;
  taxRepairLegacyManualAutoRows(taxCheckState.bizRegs||[]);
  taxRepairLegacyManualAutoArchive(taxCheckState.bizRegStateArchive||{});
  rememberCurrentTaxCheckStates();
  await userCol('taxInvoiceChecks').doc(taxCheckState.month).set({
    bizRegs:taxCheckState.bizRegs||[],
    closed:taxCheckState.closed||[],
    notes:taxCheckState.notes||[],
    bizRegStateArchive:taxCheckState.bizRegStateArchive||{},
    closedStateArchive:taxCheckState.closedStateArchive||{},
    bizManualCarrySuppressed:taxCheckState.bizManualCarrySuppressed||[],
    closedManualCarrySuppressed:taxCheckState.closedManualCarrySuppressed||[],
    updatedAt:firebase.firestore.FieldValue.serverTimestamp()
  },{merge:true});
}
async function scanTaxCustomers(){
  const month=$('taxCheckMonth').value;
  if(!month)throw new Error('점검월을 선택해 주세요.');
  if(!cloud.customers.length)throw new Error('저장된 거래처 기준정보가 없습니다. 상단 거래처리스트 업데이트에서 최신 파일을 먼저 저장해 주세요.');
  const entries=cloud.customers,
        target=entries.filter(isTargetTaxGroup),
        tempCandidates=target.filter(c=>isTempCustomerCode(c.code)),
        excludedTemps=tempCandidates.filter(isBizRegRequestExcluded),
        temps=tempCandidates.filter(c=>!isBizRegRequestExcluded(c)),
        closedCandidates=target.filter(isClosedStatus),
        closedExcluded=closedCandidates.filter(isBizRegRequestExcluded),
        closed=closedCandidates.filter(c=>!isBizRegRequestExcluded(c)),
        allSnap=await userCol('taxInvoiceChecks').get(),
        oldSnap=await userCol('taxInvoiceChecks').doc(month).get(),
        old=oldSnap.exists?oldSnap.data():{},
        carryRows=[],
        closedCarryRows=[];
  for(const d of allSnap.docs.filter(d=>d.id<month).sort((a,b)=>b.id.localeCompare(a.id))){
    carryRows.push(...(d.data().bizRegs||[]));
    closedCarryRows.push(...(d.data().closed||[]));
  }
  // 예전 v4.78의 잘못된 수기 자동완료가 이번 달 재점검으로 되살아나지 않게 한다.
  taxRepairLegacyManualAutoRows(old.bizRegs||[]);
  taxRepairLegacyManualAutoArchive(old.bizRegStateArchive||{});
  taxRepairLegacyManualAutoRows(carryRows);
  const bizArchive=mergeTaxCheckArchive(old.bizRegStateArchive,old.bizRegs||[]);
  const closedArchive=mergeTaxCheckArchive(old.closedStateArchive,old.closed||[]);
  const bizPriorPool=[...(old.bizRegs||[]),...Object.values(bizArchive||{}),...carryRows];
  const closedPriorPool=[...(old.closed||[]),...Object.values(closedArchive||{}),...closedCarryRows];

  const autoBiz=temps.map(c=>{
    const m=findPriorTaxStateMatch(c,bizPriorPool),prior=taxPriorForMonth(m?.row||{},month);
    return {
      ...prior,
      name:c.name,
      code:c.code,
      jangkiName:c.jangkiName||prior.jangkiName||'',
      bizNo:c.bizNo||prior.bizNo||'',
      identityAliases:mergeTaxIdentityAliases(prior,c),
      nampyeonghwaFlag:isNampyeonghwaCustomer(c),
      received:!!prior.received,
      excluded:!!prior.excluded,
      normal:!!prior.normal,
      auto:!!prior.auto,
      manual:!!prior.manual,
      memo:prior.memo||''
    };
  });
  const autoClosed=closed.map(c=>{
    const m=findPriorTaxStateMatch(c,closedPriorPool),prior=taxPriorForMonth(m?.row||{},month);
    return {
      ...prior,
      name:c.name,
      code:c.code,
      jangkiName:c.jangkiName||prior.jangkiName||'',
      bizNo:c.bizNo||prior.bizNo||'',
      identityAliases:mergeTaxIdentityAliases(prior,c),
      status:c.status||prior.status||(/폐업/.test([c.name,c.jangkiName,c.memo].map(norm).join(' '))?'폐업':'휴업'),
      nampyeonghwaFlag:isNampyeonghwaCustomer(c),
      received:!!prior.received,
      excluded:!!prior.excluded,
      normal:!!prior.normal,
      manual:!!prior.manual,
      memo:prior.memo||''
    };
  });

  const manualBiz=(old.bizRegs||[]).filter(r=>r.manual&&!autoBiz.some(x=>exclusionMatchesCustomer(x,r))&&!isBizRegRequestExcluded(r));
  const manualClosed=(old.closed||[]).filter(r=>r.manual&&!autoClosed.some(x=>exclusionMatchesCustomer(x,r))&&!isBizRegRequestExcluded(r));
  const prevMonth=taxShiftMonth(month,-1);
  const prevData=allSnap.docs.find(d=>d.id===prevMonth)?.data()||{};
  const bizRows=[...autoBiz,...manualBiz],closedRows=[...autoClosed,...manualClosed];
  taxCarryPendingManualRows(month,prevData.bizRegs||[],bizRows,old.bizManualCarrySuppressed||[]);
  taxCarryPendingManualRows(month,prevData.closed||[],closedRows,old.closedManualCarrySuppressed||[]);

  taxCheckState={
    month,
    bizRegs:bizRows,
    closed:closedRows,
    notes:(Array.isArray(old.notes)?old.notes:[]).map(x=>normalizeTaxNote(x,'monthly',month)).filter(x=>x.text),
    bizRegStateArchive:mergeTaxCheckArchive(bizArchive,bizRows),
    closedStateArchive:mergeTaxCheckArchive(closedArchive,closedRows),
    bizManualCarrySuppressed:old.bizManualCarrySuppressed||[],
    closedManualCarrySuppressed:old.closedManualCarrySuppressed||[]
  };
  await autoCompletePriorBizRegs(entries,month);
  await saveTaxMonth();
  renderTaxCheck();
  $('taxScanStatus').textContent=`임시거래처 ${temps.length}곳 · 요청제외 ${excludedTemps.length}곳 · 휴/폐업 ${closed.length}곳${closedExcluded.length?` · 휴/폐업 중 요청제외 ${closedExcluded.length}곳`:''} · 기준 ${cloud.customerMasterMeta?.fileName||'저장된 거래처리스트'}`;
}
async function autoCompletePriorBizRegs(entries,currentMonth){
  const snap=await userCol('taxInvoiceChecks').get();
  for(const d of snap.docs){
    if(d.id>=currentMonth)continue;
    const data=d.data(),regs=data.bizRegs||[];
    let changed=taxRepairLegacyManualAutoRows(regs)>0;
    const archive=data.bizRegStateArchive||{};
    if(taxRepairLegacyManualAutoArchive(archive)>0)changed=true;
    for(const r of regs){
      if(r.received||r.excluded||r.manual)continue;
      const match=findTaxIdentityMatch(r,entries);
      const cur=match?.row;
      if(cur&&!isTempCustomerCode(cur.code)){
        r.received=true;r.auto=true;
        r.identityAliases=mergeTaxIdentityAliases(r,cur);
        r.autoCompletion={
          completedMonth:currentMonth,
          priorCode:r.code||'',priorName:r.name||'',priorJangkiName:r.jangkiName||'',
          currentCode:cur.code||'',currentName:cur.name||'',currentJangkiName:cur.jangkiName||'',
          matchedBy:match.score===100?'사업자번호':match.score===80?'거래처코드':'거래처명/장끼거래처명'
        };
        r.memo=appendMemoText(r.memo,`${currentMonth} 정식코드 전환 자동완료 · ${r.autoCompletion.matchedBy} 연결 · 정식코드 ${cur.code||'-'}`);
        changed=true;
      }
    }
    if(changed)await d.ref.set({
      bizRegs:regs,
      bizRegStateArchive:mergeTaxCheckArchive(archive,regs),
      updatedAt:firebase.firestore.FieldValue.serverTimestamp()
    },{merge:true});
  }
}
window.toggleBizReg=async function(i,checked){
  const r=taxCheckState.bizRegs[i];if(!r)return;
  r.received=checked;
  if(checked){
    r.excluded=false;r.normal=false;r.auto=false;r.autoCompletion=null;r.deferUntilMonth='';
    await clearTaxRowDynamicExclusion(r);
  }
  r.auto=false;if(!checked)r.autoCompletion=null;
  await saveTaxMonth();
  renderTaxCheck();
  renderBizRegExclusionList();
}
window.toggleBizRegExclude=async function(i,checked){
  const r=taxCheckState.bizRegs[i];if(!r)return;
  r.excluded=checked;
  if(checked){r.received=false;r.normal=false;r.auto=false;r.deferUntilMonth=''}
  const key=safeId(norm(r.code)||norm(r.name));
  if(checked){
    const data={code:r.code||'',name:r.name||'',jangkiName:r.jangkiName||'',nampyeonghwaFlag:!!r.nampyeonghwaFlag,createdFromMonth:taxCheckState.month||'',updatedAt:firebase.firestore.FieldValue.serverTimestamp()};
    await userCol('bizRegRequestExclusions').doc(key).set(data,{merge:true});
    bizRegDynamicExclusions.set(key,{id:key,...data,updatedAt:null});
    taxCheckState.closed=(taxCheckState.closed||[]).filter(x=>!exclusionMatchesCustomer(r,x));
  }else{
    await userCol('bizRegRequestExclusions').doc(key).delete().catch(()=>{});
    bizRegDynamicExclusions.delete(key);
  }
  await saveTaxMonth();
  renderTaxCheck();
  renderBizRegExclusionList();
}
window.toggleBizRegDeferred=async function(i,checked){
  const r=taxCheckState.bizRegs?.[i];if(!r)return;
  r.deferUntilMonth=checked?taxNextCheckMonth(taxCheckState.month):'';
  if(checked){
    r.received=false;r.excluded=false;r.normal=false;r.auto=false;r.autoCompletion=null;
    await clearTaxRowDynamicExclusion(r);
  }
  await saveTaxMonth();renderTaxCheck();renderBizRegExclusionList();
}
window.toggleClosedBizRegDeferred=async function(i,checked){
  const r=taxCheckState.closed?.[i];if(!r)return;
  r.deferUntilMonth=checked?taxNextCheckMonth(taxCheckState.month):'';
  if(checked){
    r.received=false;r.excluded=false;r.normal=false;
    await clearTaxRowDynamicExclusion(r);
  }
  await saveTaxMonth();renderTaxCheck();renderBizRegExclusionList();
}
window.saveBizMemo=async function(i,v){taxCheckState.bizRegs[i].memo=v;await saveTaxMonth()}
window.toggleClosedBizRegReceived=async function(i,checked){
  const r=taxCheckState.closed[i];if(!r)return;
  r.received=checked;
  if(checked){
    r.excluded=false;r.normal=false;r.deferUntilMonth='';
    await clearTaxRowDynamicExclusion(r);
  }
  await saveTaxMonth();
  renderTaxCheck();
  renderBizRegExclusionList();
}
window.toggleClosedBizRegExclude=async function(i,checked){
  const r=taxCheckState.closed[i];if(!r)return;
  r.excluded=checked;
  if(checked){r.received=false;r.normal=false;r.deferUntilMonth=''}

  const key=safeId(norm(r.code)||norm(r.name));
  if(checked){
    const data={
      code:r.code||'',
      name:r.name||'',
      jangkiName:r.jangkiName||'',
      nampyeonghwaFlag:!!r.nampyeonghwaFlag,
      createdFromMonth:taxCheckState.month||'',
      mode:'permanent',
      source:'closed_tax_check',
      updatedAt:firebase.firestore.FieldValue.serverTimestamp()
    };
    await userCol('bizRegRequestExclusions').doc(key).set(data,{merge:true});
    bizRegDynamicExclusions.set(key,{id:key,...data,updatedAt:null});
  }else{
    await userCol('bizRegRequestExclusions').doc(key).delete().catch(()=>{});
    bizRegDynamicExclusions.delete(key);
  }

  await saveTaxMonth();
  renderTaxCheck();
  renderBizRegExclusionList();
}
window.saveClosedBizMemo=async function(i,v){
  const r=taxCheckState.closed[i];if(!r)return;
  r.memo=String(v||'').trim();
  await saveTaxMonth();
}
window.toggleMonthlyTaxNote=async function(i,checked){
  const r=taxCheckState.notes[i];if(!r)return;
  r.done=checked;await saveTaxMonth();renderTaxCheck()
}
window.editMonthlyTaxNote=async function(i,v){
  const r=taxCheckState.notes[i];if(!r)return;
  const text=String(v||'').trim();if(!text){renderTaxCheck();return}
  r.text=text;await saveTaxMonth()
}
window.deleteMonthlyTaxNote=async function(i){
  taxCheckState.notes.splice(i,1);await saveTaxMonth();renderTaxCheck()
}
window.toggleGlobalTaxNote=async function(i,checked){
  const r=taxGlobalNotes[i];if(!r)return;
  r.done=checked;await saveTaxGlobalNotes();renderTaxCheck()
}
window.editGlobalTaxNote=async function(i,v){
  const r=taxGlobalNotes[i];if(!r)return;
  const text=String(v||'').trim();if(!text){renderTaxCheck();return}
  r.text=text;await saveTaxGlobalNotes()
}
window.deleteGlobalTaxNote=async function(i){
  taxGlobalNotes.splice(i,1);await saveTaxGlobalNotes();renderTaxCheck()
}
window.changeTaxNoteScope=async function(scope,i,next){
  if(scope===next)return;
  if(scope==='monthly'){
    const [r]=taxCheckState.notes.splice(i,1);if(!r)return;
    if(next==='global')taxGlobalNotes.push({...r,id:`global_${Date.now()}`,originMonth:'',carriedFromMonth:''});
    await saveTaxMonth();await saveTaxGlobalNotes();
  }else{
    const [r]=taxGlobalNotes.splice(i,1);if(!r)return;
    if(next==='monthly'){
      const id=`monthly_${Date.now()}`;
      taxCheckState.notes.push({...r,id,lineageId:id,originMonth:taxCheckState.month||'',carriedFromMonth:''});
    }
    await saveTaxGlobalNotes();await saveTaxMonth();
  }
  renderTaxCheck();
}
