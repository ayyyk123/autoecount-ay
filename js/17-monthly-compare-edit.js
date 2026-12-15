/* js/17-monthly-compare-edit.js — 월매출 비교 금액 직접수정 · 확인취소
   구 index.html 인라인 스크립트 L5564~L5922 (실행 순서 유지용 파일) */
// ===== v4.38 월매출 비교 금액 직접수정 =====
// 엑셀금액(rawSource)은 원본 표시용으로 고정.
// 규칙적용금액(source)과 이카운트 합계(ecount)는 각각 직접 수정 가능하며,
// 수정값은 비교월별 Firebase에 자동저장된다.
function monthlyCompareRowId(r,i=0){
  if(r?._monthlyRowId)return r._monthlyRowId;
  const sig=[
    r?.loc||'',r?.key||'',r?.code||'',r?.name||'',
    r?.rawSource==null?'':Number(r.rawSource),
    r?.ecount==null?'':Number(r.ecount),i
  ].join('|');
  const id='MCR_'+simpleHash(sig);
  if(r)r._monthlyRowId=id;
  return id;
}
function monthlyCompareRememberAuto(rows){
  (rows||[]).forEach((r,i)=>{
    monthlyCompareRowId(r,i);
    if(r._autoValuesSaved!==true){
      r.autoSource=r.source==null?null:Number(r.source);
      r.autoEcount=r.ecount==null?null:Number(r.ecount);
      r.autoDiff=Number(r.diff||0);
      r.autoStatus=r.status||'';
      r._autoValuesSaved=true;
    }
  });
}
async function loadMonthlyCompareAdjustments(month){
  if(!user||!month)return {};
  try{
    const snap=await userCol('monthlySalesCompareAdjustments').doc(month).get();
    if(!snap.exists)return {};
    const d=snap.data()||{};
    // v4.43: 매칭규칙이 바뀐 뒤에는 이전 규칙의 수동수정값을 자동복원하지 않는다.
    if(Number(d.matchRuleVersion||0)<MONTHLY_COMPARE_MATCH_RULE_VERSION)return {};
    return {...(d.adjustments||{})};
  }catch(e){
    console.warn('월매출 수정금액 불러오기 실패',e);
    return {};
  }
}
function recalcMonthlyCompareRow(r){
  if(!r)return;
  const sourceMissing=r.source===null||r.source===undefined||r.source==='';
  const ecountMissing=r.ecount===null||r.ecount===undefined||r.ecount==='';
  if(sourceMissing&&ecountMissing){
    r.diff=0;
    r.status=r.autoStatus||'매칭확인 필요';
    return;
  }
  if(sourceMissing){
    r.diff=Number(r.ecount||0);
    r.status='이카운트에만 있음';
    return;
  }
  if(ecountMissing){
    r.diff=-Number(r.source||0);
    r.status='원본에만 있음';
    return;
  }
  r.diff=Math.round(Number(r.ecount||0)-Number(r.source||0));
  r.status=r.diff===0?'일치':'금액불일치';
}
function applyMonthlyCompareAdjustmentToRow(r,adj){
  if(!r)return;
  const oldSource=adj&&adj.amount!==undefined?adj.amount:undefined; // v4.32~4.33 호환
  const hasSource=adj&&(adj.sourceAmount!==undefined||oldSource!==undefined);
  const hasEcount=adj&&adj.ecountAmount!==undefined;

  if(hasSource){
    const v=Number(adj.sourceAmount!==undefined?adj.sourceAmount:oldSource);
    r.source=Number.isFinite(v)?Math.round(v):0;
    r.manualRuleAdjusted=true;
  }else{
    r.source=r.autoSource==null?null:Number(r.autoSource);
    r.manualRuleAdjusted=false;
  }

  if(hasEcount){
    const v=Number(adj.ecountAmount);
    r.ecount=Number.isFinite(v)?Math.round(v):0;
    r.manualEcountAdjusted=true;
  }else{
    r.ecount=r.autoEcount==null?null:Number(r.autoEcount);
    r.manualEcountAdjusted=false;
  }

  r.manualAdjusted=!!(r.manualRuleAdjusted||r.manualEcountAdjusted);
  recalcMonthlyCompareRow(r);

  // 아무 수정도 없으면 원래 자동 상태를 그대로 유지
  if(!r.manualAdjusted){
    r.diff=Number(r.autoDiff||0);
    r.status=r.autoStatus||r.status;
  }
}
function applyMonthlyCompareAdjustments(rows,adjustments){
  monthlyCompareRememberAuto(rows);
  (rows||[]).forEach((r,i)=>applyMonthlyCompareAdjustmentToRow(r,adjustments?.[monthlyCompareRowId(r,i)]));
}
function collectMonthlyCompareAdjustments(){
  const out={};
  (compareState.rows||[]).forEach((r,i)=>{
    if(!r.manualRuleAdjusted&&!r.manualEcountAdjusted)return;
    const x={updatedAtMs:Date.now()};
    if(r.manualRuleAdjusted)x.sourceAmount=Number(r.source||0);
    if(r.manualEcountAdjusted)x.ecountAmount=Number(r.ecount||0);
    out[monthlyCompareRowId(r,i)]=x;
  });
  return out;
}
async function saveMonthlyCompareAdjustments(){
  if(!user||compareState.mode!=='sales')return;
  const month=$('monthlyCompareMonth')?.value||compareState.meta?.compareMonth||'';
  if(!/^\d{4}-\d{2}$/.test(month))return;
  await userCol('monthlySalesCompareAdjustments').doc(month).set({
    month,
    matchRuleVersion:MONTHLY_COMPARE_MATCH_RULE_VERSION,
    adjustments:collectMonthlyCompareAdjustments(),
    updatedAtMs:Date.now(),
    updatedAt:firebase.firestore.FieldValue.serverTimestamp()
  },{merge:false});
}
window.updateMonthlyCompareAmount=async function(index,field,value){
  try{
    const r=(compareState.rows||[])[Number(index)];
    if(!r)return;
    monthlyCompareRememberAuto(compareState.rows||[]);
    const raw=String(value??'').replace(/,/g,'').trim();
    const isRule=field==='source';
    const isEcount=field==='ecount';
    if(!isRule&&!isEcount)return;

    if(raw===''){
      if(isRule){
        r.source=r.autoSource==null?null:Number(r.autoSource);
        r.manualRuleAdjusted=false;
      }else{
        r.ecount=r.autoEcount==null?null:Number(r.autoEcount);
        r.manualEcountAdjusted=false;
      }
    }else{
      const n=Number(raw.replace(/[^0-9.-]/g,''));
      if(!Number.isFinite(n))throw new Error('금액을 숫자로 입력해 주세요.');
      if(isRule){
        r.source=Math.round(n);
        r.manualRuleAdjusted=true;
      }else{
        r.ecount=Math.round(n);
        r.manualEcountAdjusted=true;
      }
    }

    r.manualAdjusted=!!(r.manualRuleAdjusted||r.manualEcountAdjusted);
    recalcMonthlyCompareRow(r);
    if(!r.manualAdjusted){
      r.diff=Number(r.autoDiff||0);
      r.status=r.autoStatus||r.status;
    }

    await saveMonthlyCompareAdjustments();
    renderCompare();

    const mismatch=(compareState.rows||[]).filter(x=>x.status!=='일치').length;
    const st=$('monthlyCompareStatus');
    if(st){
      st.textContent=mismatch
        ?`수정금액 자동저장 완료 · 아직 불일치/확인 ${mismatch}건`
        :'✓ 모든 항목 금액 일치 · 상단의 ‘일치확인 완료 + 저장·다운로드’를 눌러 월 확인을 마무리하세요.';
    }
  }catch(e){alert(e.message||e)}
};
function updateMonthlyCompareConfirmButton(){
  const btn=$('confirmMonthlyCompareBtn');
  if(!btn)return;
  const rows=compareState.mode==='sales'?(compareState.rows||[]):[];
  const mismatch=rows.filter(r=>r.status!=='일치').length;
  btn.disabled=!rows.length||mismatch>0;
  btn.title=!rows.length
    ?'먼저 월매출 비교를 실행해 주세요.'
    :mismatch
      ?`불일치/확인 ${mismatch}건을 먼저 맞춰주세요.`
      :'전 항목 일치 · 월 확인완료 저장 가능';
}
function monthlyEditableAmountCell(r,rowIndex,field){
  const isRule=field==='source';
  const value=isRule?r.source:r.ecount;
  const manual=isRule?!!r.manualRuleAdjusted:!!r.manualEcountAdjusted;
  const title=isRule
    ?'규칙적용금액을 수정합니다. 빈칸으로 지우면 자동 계산값으로 복원됩니다.'
    :'이카운트 합계금액을 수정합니다. 빈칸으로 지우면 원래 이카운트 파일값으로 복원됩니다.';
  return `<div>
    <input class="monthlyConfirmAmountInput ${manual?'manual':''}" type="number" step="1"
      value="${value==null?'':Number(value)}"
      onchange="updateMonthlyCompareAmount(${rowIndex},'${field}',this.value)"
      title="${title}">
    ${manual?'<div class="monthlyManualMark">수동 수정 · 자동저장</div>':''}
  </div>`;
}


// ===== v4.45 월매출 확인취소 + 원본 거래처 합쳐비교 =====
window.resetMonthlyCompareAdjustment=async function(index){
  try{
    if(compareState.mode!=='sales')return;
    const r=(compareState.rows||[])[Number(index)];if(!r)return;
    monthlyCompareRememberAuto(compareState.rows||[]);
    r.source=r.autoSource==null?null:Number(r.autoSource);
    r.ecount=r.autoEcount==null?null:Number(r.autoEcount);
    r.manualRuleAdjusted=false;r.manualEcountAdjusted=false;r.manualAdjusted=false;
    r.diff=Number(r.autoDiff||0);r.status=r.autoStatus||r.status;
    await saveMonthlyCompareAdjustments();
    renderCompare();
    const st=$('monthlyCompareStatus');if(st)st.textContent=`확인완료 취소 · ${r.name||''} · 자동 비교값으로 복원했습니다.`;
  }catch(e){alert(e.message||e)}
};
function monthlyMergeMemberId(r){
  if(r?._monthlyMergeMemberId)return r._monthlyMergeMemberId;
  const sig=[r?.loc||'',r?.key||'',r?.name||'',r?.code||'',r?.rawSource==null?'':Number(r.rawSource)].join('|');
  const id='MMM_'+simpleHash(sig);if(r)r._monthlyMergeMemberId=id;return id;
}
function monthlyCloneMergeRow(r){
  const c={...r};
  c.matchDetails=(r.matchDetails||[]).map(x=>({...x}));
  c.ecountCustomerGroups=(r.ecountCustomerGroups||[]).map(x=>({...x,reasons:[...(x.reasons||[])]}));
  c.ecountCodes=[...(r.ecountCodes||[])];
  c._mergeMemberIds=[...(r._mergeMemberIds||[monthlyMergeMemberId(r)])];
  c._mergeOriginalRows=(r._mergeOriginalRows||[]).map(x=>monthlyCloneMergeRow(x));
  return c;
}
function monthlyGroupsFromMatchDetails(details){
  const map=new Map();
  for(const m of (details||[])){
    const code=norm(m?.code||''),name=norm(m?.name||''),jangki=norm(m?.jangki||'');
    const key=code?'C:'+code:'N:'+monthlyCompactName(name);
    if(!key||key==='N:')continue;
    if(!map.has(key))map.set(key,{code,name,jangki,amount:0,rows:0,reasons:[]});
    const g=map.get(key);g.amount+=Number(m?.amount||0);g.rows++;
    if(!g.jangki&&jangki)g.jangki=jangki;
    if(m?.reason&&!g.reasons.includes(m.reason))g.reasons.push(m.reason);
  }
  return [...map.values()];
}
function monthlyBuildMergedRow(parts){
  const flat=[];
  for(const p of parts){
    if(p?._mergeOriginalRows?.length)flat.push(...p._mergeOriginalRows.map(monthlyCloneMergeRow));
    else flat.push(monthlyCloneMergeRow(p));
  }
  const loc=flat[0]?.loc||'';
  const names=flat.map(x=>x.name||'').filter(Boolean);
  const memberIds=[...new Set(flat.flatMap(x=>x._mergeMemberIds||[monthlyMergeMemberId(x)]))];
  const rawVals=flat.map(x=>x.rawSource).filter(x=>x!==null&&x!==undefined&&x!=='');
  const srcVals=flat.map(x=>x.autoSource!==undefined?x.autoSource:x.source).filter(x=>x!==null&&x!==undefined&&x!=='');
  const ecVals=flat.map(x=>x.autoEcount!==undefined?x.autoEcount:x.ecount).filter(x=>x!==null&&x!==undefined&&x!=='');
  const rawSource=rawVals.length?rawVals.reduce((a,b)=>a+Number(b||0),0):null;
  const source=srcVals.length?srcVals.reduce((a,b)=>a+Number(b||0),0):null;
  const ecount=ecVals.length?ecVals.reduce((a,b)=>a+Number(b||0),0):null;
  const matchDetails=flat.flatMap(x=>(x.matchDetails||[]).map(m=>({...m})));
  const groups=monthlyGroupsFromMatchDetails(matchDetails);
  const diff=(source==null&&ecount==null)?0:Number(ecount||0)-Number(source||0);
  let status='일치';if(source==null)status='이카운트에만 있음';else if(ecount==null)status='원본에만 있음';else if(diff!==0)status='금액불일치';
  const noteParts=[`원본 ${flat.length}거래처 합쳐비교: ${names.join(' + ')}`];
  if(groups.length>=2)noteParts.push(`⚠ ${groups.length}개 이카운트 거래처 합산 · 분할 확인 필요`);
  return {
    key:`MERGE:${loc}:${memberIds.join('+')}`,
    name:names.join(' + '),code:'',loc,
    rawSource,source,ecount,diff,status,
    note:noteParts.join(' · '),special:true,
    matchDetails,
    ecountName:[...new Set(matchDetails.map(m=>norm(m.name)).filter(Boolean))].join(' / '),
    ecountJangki:[...new Set(matchDetails.map(m=>norm(m.jangki)).filter(Boolean))].join(' / '),
    ecountCodes:[...new Set(matchDetails.map(m=>norm(m.code)).filter(Boolean))],
    ecountCustomerGroups:groups,splitCustomerCount:groups.length,splitCustomer:groups.length>=2,
    mergedSource:true,mergedSourceCount:flat.length,mergeMemberNames:names,_mergeMemberIds:memberIds,_mergeOriginalRows:flat,
    autoSource:source,autoEcount:ecount,autoDiff:diff,autoStatus:status,_autoValuesSaved:true,
    manualRuleAdjusted:false,manualEcountAdjusted:false,manualAdjusted:false,
    _monthlyOriginalIndex:Math.min(...flat.map(x=>Number(x._monthlyOriginalIndex||0)))
  };
}
async function loadMonthlyCompareMerges(month){
  if(!user||!month)return {};
  try{const snap=await userCol('monthlySalesCompareMerges').doc(month).get();return snap.exists?{...(snap.data()?.groups||{})}:{}}catch(e){console.warn('월매출 합쳐비교 불러오기 실패',e);return {}}
}
async function saveMonthlyCompareMerges(){
  if(!user||compareState.mode!=='sales')return;
  const month=$('monthlyCompareMonth')?.value||compareState.meta?.compareMonth||'';if(!/^\d{4}-\d{2}$/.test(month))return;
  const groups=compareState.monthlyMerges||{};
  await userCol('monthlySalesCompareMerges').doc(month).set({month,groups,updatedAtMs:Date.now(),updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:false});
}
function applyMonthlyCompareMerges(rows,groups){
  const out=[...rows];
  const defs=Object.values(groups||{}).filter(g=>Array.isArray(g.memberIds)&&g.memberIds.length>=2);
  for(const g of defs){
    const parts=[];
    for(const id of g.memberIds){
      const i=out.findIndex(r=>monthlyMergeMemberId(r)===id);if(i<0){parts.length=0;break}parts.push(out[i]);
    }
    if(parts.length!==g.memberIds.length)continue;
    const merged=monthlyBuildMergedRow(parts);
    const idxs=parts.map(p=>out.indexOf(p)).sort((a,b)=>b-a),insertAt=Math.min(...idxs);
    for(const i of idxs)out.splice(i,1);
    out.splice(insertAt,0,merged);
  }
  return out;
}
window.pickMonthlyCompareMerge=async function(index){
  try{
    if(compareState.mode!=='sales')return;
    const all=compareState.rows||[],r=all[Number(index)];if(!r)return;
    const rowId=monthlyCompareRowId(r,Number(index));
    if(!monthlyMergePickRowId){
      monthlyMergePickRowId=rowId;renderCompare();
      const st=$('monthlyCompareStatus');if(st)st.textContent=`합쳐비교 1차 선택: ${r.name||''} · 합칠 다른 거래처의 ‘합쳐비교’ 버튼을 눌러주세요.`;
      return;
    }
    if(monthlyMergePickRowId===rowId){monthlyMergePickRowId='';renderCompare();return;}
    const firstIndex=all.findIndex((x,i)=>monthlyCompareRowId(x,i)===monthlyMergePickRowId),a=all[firstIndex];
    if(!a){monthlyMergePickRowId='';renderCompare();throw new Error('첫 번째 선택 거래처를 찾지 못했습니다. 다시 선택해 주세요.');}
    if(a.loc!==r.loc)throw new Error('매장과 창고 거래처는 서로 합쳐비교할 수 없습니다.');
    if(!confirm(`'${a.name}' + '${r.name}'을(를) 하나로 합쳐서 비교할까요?\n\n두 거래처의 원본금액과 연결된 이카운트 금액을 각각 합산해 다시 판정합니다. 기존 수동 수정값은 제거됩니다.`))return;
    const merged=monthlyBuildMergedRow([a,r]);
    const ia=all.indexOf(a),ib=all.indexOf(r),insertAt=Math.min(ia,ib);
    [ia,ib].sort((x,y)=>y-x).forEach(i=>all.splice(i,1));
    all.splice(insertAt,0,merged);
    const groupId='MMG_'+simpleHash(merged._mergeMemberIds.slice().sort().join('|'));
    compareState.monthlyMerges={...(compareState.monthlyMerges||{}),[groupId]:{id:groupId,memberIds:[...merged._mergeMemberIds],names:[...merged.mergeMemberNames],loc:merged.loc}};
    monthlyMergePickRowId='';
    await saveMonthlyCompareMerges();
    await saveMonthlyCompareAdjustments();
    renderCompare();
    const st=$('monthlyCompareStatus');if(st)st.textContent=`합쳐비교 저장 완료 · ${merged.name} · ${merged.status==='일치'?'금액 일치':'아직 '+merged.status}`;
  }catch(e){alert(e.message||e)}
};
window.undoMonthlyCompareMerge=async function(index){
  try{
    if(compareState.mode!=='sales')return;
    const all=compareState.rows||[],i=Number(index),r=all[i];if(!r?.mergedSource)return;
    if(!confirm(`'${r.name}' 합쳐비교를 취소하고 원래 거래처들로 다시 나눌까요?`))return;
    const originals=(r._mergeOriginalRows||[]).map(monthlyCloneMergeRow);
    if(!originals.length)throw new Error('원래 거래처 정보를 찾지 못했습니다. 월매출 비교를 다시 실행해 주세요.');
    all.splice(i,1,...originals);
    const ids=new Set(r._mergeMemberIds||[]),groups={...(compareState.monthlyMerges||{})};
    for(const [k,g] of Object.entries(groups))if((g.memberIds||[]).some(x=>ids.has(x)))delete groups[k];
    compareState.monthlyMerges=groups;monthlyMergePickRowId='';
    await saveMonthlyCompareMerges();await saveMonthlyCompareAdjustments();renderCompare();
    const st=$('monthlyCompareStatus');if(st)st.textContent=`합쳐비교 취소 · ${originals.map(x=>x.name).join(' / ')}`;
  }catch(e){alert(e.message||e)}
};
function monthlyCompareManageButtons(r,ri){
  const manual=!!(r.manualRuleAdjusted||r.manualEcountAdjusted);
  const selected=monthlyMergePickRowId&&monthlyMergePickRowId===monthlyCompareRowId(r,ri);
  return `<div class="monthlyManageBtns">
    ${manual?`<button type="button" class="btn light" onclick="resetMonthlyCompareAdjustment(${ri})">확인취소</button>`:''}
    ${r.mergedSource?`<button type="button" class="btn light" onclick="undoMonthlyCompareMerge(${ri})">합치기취소</button>`:`<button type="button" class="btn light" onclick="pickMonthlyCompareMerge(${ri})">${selected?'선택취소':'합쳐비교'}</button>`}
    <button type="button" class="btn light" onclick="excludeMonthlyCompareRow(${ri})">비교제외</button>
  </div>${r.mergedSource?`<div class="monthlyMergeMark">원본 ${Number(r.mergedSourceCount||0)}거래처 합쳐비교</div>`:''}`;
}

