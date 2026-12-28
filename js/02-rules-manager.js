/* js/02-rules-manager.js — 통합 규칙관리(거래처/품목/VAT/신상마켓 규칙)
   구 index.html 인라인 스크립트 L439~L789 (실행 순서 유지용 파일) */
// ===== v3.46 통합 규칙관리 =====
const ruleManagerState={customerPage:1,itemPage:1,perPage:100};
const ruleMasterLookupCache={source:null,size:-1,byCode:new Map(),byName:new Map()};
function ruleCustomerLookup(){
  const rows=cloud.runtimeCustomers||[];
  if(ruleMasterLookupCache.source!==rows||ruleMasterLookupCache.size!==rows.length){
    const codes=new Map(),names=new Map();
    for(const c of rows){
      const code=norm(c.code);
      if(code&&!codes.has(code))codes.set(code,c);
      for(const v of [c.name,c.jangkiName]){const key=norm(v);if(key&&!names.has(key))names.set(key,c)}
    }
    ruleMasterLookupCache.source=rows;ruleMasterLookupCache.size=rows.length;
    ruleMasterLookupCache.byCode=codes;ruleMasterLookupCache.byName=names;
  }
  return ruleMasterLookupCache;
}
function ruleCustomerByCode(code){return ruleCustomerLookup().byCode.get(norm(code))||null;}
function ruleFindCustomer(v){
  const q=norm(v);if(!q)return null;
  const m=ruleCustomerLookup();if(m.byCode.has(q))return m.byCode.get(q);
  const r=resolveCustomerAtDate(cloud.customerMaps,q);
  if(r.ok)return customerByLatestCode(r.value)||null;
  if(r.type==='ambiguous')return null;
  return m.byName.get(q)||null;
}
function ruleFindItem(v){
  const q=norm(v);if(!q)return null;
  if(cloud.itemByCode?.has(q))return cloud.itemByCode.get(q);
  const r=mapResolve(cloud.itemNameToCodes||new Map(),q);return r.ok?cloud.itemByCode.get(norm(r.value)):null;
}
function ruleSourceBadge(source){
  const cls=source==='user'?'user':source==='blocked'?'blocked':source==='ambiguous'?'ambiguous':source==='builtin'?'builtin':'base';
  const text={user:'사용자규칙',blocked:'자동연결 제외',ambiguous:'중복/확인필요',builtin:'기존/기본규칙',base:'기준정보 자동연결'}[cls];
  return `<span class="ruleSource ${cls}">${text}</span>`;
}
/* v4.90: 거래처규칙은 거래처계층그룹명을 지정한 이카운트 거래처만 보관한다.
   거래처 기준정보 전체/과거 판매자료를 변경하거나 삭제하지 않는다. */
const customerGroupRuleIndex={source:null,size:-1,codes:new Set(),jangki:new Set(),fallbackNames:new Set(),targetNames:new Set()};
function groupedCustomerRuleIndex(){
  const rows=cloud.runtimeCustomers||[];
  if(customerGroupRuleIndex.source!==rows||customerGroupRuleIndex.size!==rows.length){
    const codes=new Set(),jangki=new Set(),fallbackNames=new Set(),targetNames=new Set();
    for(const c of rows){
      if(!norm(c.group))continue;
      codes.add(norm(c.code));
      if(norm(c.jangkiName))jangki.add(norm(c.jangkiName));
      else if(norm(c.name))fallbackNames.add(norm(c.name));
      if(norm(c.name))targetNames.add(norm(c.name));
    }
    Object.assign(customerGroupRuleIndex,{source:rows,size:rows.length,codes,jangki,fallbackNames,targetNames});
  }
  return customerGroupRuleIndex;
}
function hasCustomerRuleGroupMaster(){return groupedCustomerRuleIndex().codes.size>0;}
function customerGroupMatches(alias,code=''){
  alias=norm(alias);code=norm(code);
  const idx=groupedCustomerRuleIndex();
  if(!idx.codes.size)return false;
  if(code&&idx.codes.has(code))return true;
  if(idx.jangki.has(alias)||idx.fallbackNames.has(alias))return true;
  const old=cloud.customerAliases?.get(alias);
  if(old){
    if(old.manualCode&&idx.codes.has(norm(old.manualCode)))return true;
    if(old.targetJangkiName&&idx.jangki.has(norm(old.targetJangkiName)))return true;
    if(old.targetName&&idx.targetNames.has(norm(old.targetName)))return true;
  }
  return false;
}
function requireCustomerRuleGroup(alias,target){
  const code=norm(target?.code||target);
  if(!code||!groupedCustomerRuleIndex().codes.has(code)){
    throw new Error('거래처계층그룹명이 설정된 이카운트 거래처만 거래처규칙을 저장할 수 있습니다. 거래처리스트에서 그룹명을 설정하고 다시 업데이트해 주세요.');
  }
}
/* v5.0 (B): 로그인·거래처리스트 업데이트 때 사용자가 저장한 거래처규칙을 서버에서 자동 삭제하지 않는다.
   v4.90~v4.98의 정리(prune)는 explicitUserMatch 표식이 없는 옛 수동매칭 규칙과
   사용자가 일부러 삭제한 '자동연결 제외'(disabled) 규칙까지 지워 버려,
   매칭해 둔 거래처가 다시 미매칭으로 돌아가거나 지운 규칙이 되살아났다.
   지금은 아무 문서도 지우지 않는다(Firestore 경로·구조는 그대로, 삭제 0건 고정). */
async function pruneUngroupedCustomerAliases(){
  return 0;
}
/* 화면 표시용: 지금도 그룹명 없이 남아 있는 규칙 수(지우지는 않는다). */
function ungroupedCustomerAliasCount(){
  if(!user||!hasCustomerRuleGroupMaster())return 0;
  let n=0;
  for(const [key,r] of cloud.customerAliases||new Map()){
    if(customerGroupMatches(key)||r?.explicitUserMatch===true)continue;
    n++;
  }
  return n;
}
function isShinsangMarketAuditCustomer(r){
  const shinsang=v=>/^신상마켓(?:$|[-_(/\s])/i.test(norm(v))||/^신마[-_]/i.test(norm(v));
  if(shinsang(r.key)||shinsang(r.name)||shinsang(r.jangki))return true;
  return (cloud.runtimeCustomers||[]).some(c=>norm(c.code)===norm(r.code)&&
    (shinsang(c.name)||shinsang(c.jangkiName)));
}
function customerAuditPairKey(names){return [...new Set(names.map(norm))].sort((a,b)=>a.localeCompare(b,'ko')).join('\u001f')}
function customerAuditDecisionId(row){return safeId('similar|'+customerAuditPairKey(row.names));}
function customerAuditDecisionMatches(row){
  const saved=cloud.customerAuditDecisions?.get(customerAuditDecisionId(row));
  return !!(saved&&saved.decision==='separate');
}

function customerRuleRows(){
  // 판매입력 장끼명 기준: 이카운트명과 장끼명이 다른 동일 업체를 두 줄로 표시하지 않는다.
  const keys=new Set();
  for(const c of cloud.runtimeCustomers||[]){
    if(!norm(c.group))continue;
    const key=norm(c.jangkiName)||norm(c.name);
    if(key)keys.add(key);
  }
  for(const [key,saved] of cloud.customerAliases||new Map()){
    if(customerGroupMatches(key)||saved?.explicitUserMatch===true)keys.add(key);
  }
  for(const key of recentSalesJangkiNames||new Set())if(customerGroupMatches(key))keys.add(key);
  const rows=[];
  for(const key of keys){
    const custom=cloud.customerAliases?.get(key);
    if(custom?.disabled){rows.push({key,source:'blocked',code:'',name:'',jangki:'',note:'삭제된 연결 · 재등장 방지 (제외 필터에서 복원 가능)'});continue}
    const preview=customerEffectiveRulePreview(key),resolved=preview.result,target=preview.target;
    const history=preview.periods.filter(x=>x.applied).length+(custom?.history?.length||0);
    const manualWithoutGroup=custom?.explicitUserMatch===true&&!customerGroupMatches(key);
    let note=manualWithoutGroup?'신규 거래처 직접 매칭 · 그룹명 미설정(기존 연결 유지)':custom?'사용자 저장 규칙 · 최신 적용일 연동':'거래처리스트의 장끼명 기준 자동연결';
    if(resolved?.type==='ambiguous')note=resolved.nameConflict?`⚠ 같은 이름의 다른 거래처 ${resolved.values?.length||2}곳(코드 ${(resolved.values||[]).join(' / ')}) · 둘 중 어느 곳인지 확인 필요`:'⚠ 같은 날짜에 여러 거래처코드 적용 · 연결 확인 필요';
    else if(resolved?.type==='jangkiMismatch')note='⚠ 이카운트 장끼명 불일치 · 연결 확인 필요';
    else if(!resolved?.ok)note='⚠ 해당 날짜에 적용 가능한 거래처코드 없음';
    else if(resolved.warning)note='⚠ '+resolved.warning;
    else if(preview.conflictCodes?.length>1)note+=` · ⚠ 이름이 겹치는 거래처 ${preview.conflictCodes.length}곳(코드 ${preview.conflictCodes.join(' / ')}) · 적용일로 구분`;
    if(history)note+=` · 적용일/이력 ${history}건`;
    if(custom?.sharedCodeApproved)note+=' · 동일 코드 개별 장끼명 승인';
    rows.push({key,source:custom?'user':resolved?.ok?'base':'ambiguous',code:resolved?.ok?norm(resolved.value):(resolved?.values||[]).join(', '),name:target?.name||custom?.targetName||'',jangki:target?.jangkiName||custom?.targetJangkiName||'',note,historyCount:history});
  }
  return rows.sort((a,b)=>a.key.localeCompare(b.key,'ko'));
}

/* ===== v4.87 장끼거래처명 기준 매칭 중복·유사명 검사 ===== */
function jangkiAuditName(v){return norm(v).normalize('NFKC').toLocaleLowerCase().replace(/[\s·•.,_\-]/g,'').replace(/[()（）\[\]{}]/g,'')}
function jangkiAuditCore(v){return jangkiAuditName(norm(v).replace(/\s*[（(][^）)]{1,24}[）)]\s*$/u,''))}
function jangkiAuditEditDistanceOne(a,b){
  if(Math.abs(a.length-b.length)>1)return false;
  let i=0,j=0,changes=0;
  while(i<a.length&&j<b.length){if(a[i]===b[j]){i++;j++;continue}
    if(++changes>1)return false;
    if(a.length>b.length)i++;else if(b.length>a.length)j++;else{i++;j++}
  }
  return changes+(a.length-i)+(b.length-j)<=1;
}
function jangkiAuditSimilar(a,b){
  const x=jangkiAuditCore(a),y=jangkiAuditCore(b);
  if(!x||!y||norm(a)===norm(b)||Math.min(x.length,y.length)<3)return false;
  if(x===y)return true;
  const short=x.length<y.length?x:y,long=x.length>=y.length?x:y;
  if(long.startsWith(short)&&long.length-short.length<=2&&short.length/long.length>=0.72)return true;
  return x.slice(0,2)===y.slice(0,2)&&Math.min(x.length,y.length)>=4&&jangkiAuditEditDistanceOne(x,y);
}
function isJangkiAuditRule(r){
  if(!r||r.source==='blocked'||!customerGroupMatches(r.key))return false;
  const key=norm(r.key);
  if(cloud.customerMaps?.jangki?.has(key))return true;
  if(cloud.customerAliases?.has(key))return true;
  const c=ruleCustomerByCode(r.code);
  // 장끼명이 비어있는 기준정보는 이카운트명을 실제 장끼명 대용으로 사용한다.
  return !!c&&!norm(c.jangkiName)&&norm(c.name)===key;
}
let customerAuditCachedIssues=null;
function customerMatchAuditRows(preloaded){
  if(customerAuditCachedIssues)return customerAuditCachedIssues;
  const usable=(preloaded||customerRuleRows()).filter(isJangkiAuditRule),issues=[];
  for(const r of usable.filter(x=>x.source==='ambiguous')){
    issues.push({kind:'duplicate',type:'한 장끼명 → 여러 코드',names:[r.key],codes:r.code,note:'기준정보에서 같은 장끼명에 서로 다른 거래처코드가 있습니다. 직접 확인이 필요합니다.'});
  }
  const byCode=new Map();
  for(const r of usable){
    if(!r.code||r.source==='ambiguous'||r.code.includes(','))continue;
    const code=norm(r.code);
    if(!byCode.has(code))byCode.set(code,[]);
    byCode.get(code).push(r);
  }
  for(const [code,rs] of byCode){
    const names=[...new Set(rs.map(r=>norm(r.key)))];
    if(names.length>1){
      const approved=rs.filter(r=>cloud.customerAliases?.get(norm(r.key))?.sharedCodeApproved).map(r=>r.key);
      issues.push({kind:'duplicate',type:'한 코드 ← 여러 장끼명',names,codes:code,note:approved.length?`동일 코드 개별 장끼명 사용을 승인한 규칙: ${approved.join(', ')} · 필요하면 검토하세요.`:'한 이카운트 거래처코드에 여러 장끼명이 연결됩니다. 어느 장끼명을 유지할지 확인해 주세요.'});
    }
  }
  // 이름만 비슷한 경우: 실제 서로 다른 거래처일 수도 있으므로 자동 합치거나 차단하지 않는다.
  const byFirstTwo=new Map(),seen=new Set();
  for(const r of usable){
    // 신상마켓 계정은 유사명 비교에서만 제외(별도 신상마켓 매칭 규칙은 유지).
    if(isShinsangMarketAuditCustomer(r))continue;
    const name=norm(r.key),core=jangkiAuditCore(name);
    if(core.length<3)continue;
    const bucket=core.slice(0,2);
    if(!byFirstTwo.has(bucket))byFirstTwo.set(bucket,[]);
    byFirstTwo.get(bucket).push(r);
  }
  for(const bucket of byFirstTwo.values()){
    // 전체 장끼명 목록이 커도 화면에서 검사로 브라우저가 멈추지 않게 제한한다.
    bucket.sort((a,b)=>jangkiAuditCore(a.key).localeCompare(jangkiAuditCore(b.key),'ko'));
    for(let i=0;i<bucket.length;i++){
      for(let j=i+1;j<bucket.length&&j<i+80;j++){
        const a=bucket[i],b=bucket[j];
        if(!jangkiAuditSimilar(a.key,b.key))continue;
        const pair=[norm(a.key),norm(b.key)].sort((x,y)=>x.localeCompare(y,'ko')).join('\u001f');
        if(seen.has(pair))continue;
        seen.add(pair);
        const codes=[...new Set([norm(a.code),norm(b.code)].filter(Boolean))];
        const issue={kind:'similar',type:'유사 장끼명',names:[a.key,b.key],codes:codes.sort().join(' / ')||'-',note:codes.length>1?'서로 다른 코드에 연결되어 있습니다. 실제 같은 거래처인지 검토하세요.':'같거나 미정인 코드입니다. 이름이 같은 거래처인지 검토하세요.'};
        issue.confirmed=customerAuditDecisionMatches(issue);
        issues.push(issue);
      }
    }
  }
  issues.sort((a,b)=>(a.kind===b.kind?0:a.kind==='duplicate'?-1:1)||a.names[0].localeCompare(b.names[0],'ko'));
  customerAuditCachedIssues=issues;
  return issues;
}
function customerCodeExistingNames(alias,code){
  alias=norm(alias);code=norm(code);
  if(!code)return [];
  return customerRuleRows().filter(r=>isJangkiAuditRule(r)&&r.source!=='ambiguous'&&norm(r.code)===code&&norm(r.key)!==alias).map(r=>norm(r.key));
}
let customerCodeChoiceOpen=false;
function askExistingCustomerCodeChoice(alias,code,names){
  if(customerCodeChoiceOpen)throw new Error('이미 코드 중복 선택창이 열려 있습니다. 먼저 선택을 완료해 주세요.');
  const modal=$('customerCodeChoiceModal'),meta=$('customerCodeChoiceMeta');
  if(!modal||!meta)throw new Error('중복코드 선택창을 열지 못했습니다. 저장을 취소했어요.');
  // textContent: user-controlled names cannot create HTML.
  meta.textContent=`새 장끼명: ${alias}\n연결하려는 코드: ${code}\n이미 연결된 장끼명: ${names.slice(0,10).join(' / ')}${names.length>10?' 외 '+(names.length-10)+'건':''}`;
  meta.style.whiteSpace='pre-wrap';
  modal.hidden=false;customerCodeChoiceOpen=true;
  return new Promise(resolve=>{
    const source=$('customerCodeChoiceSource'),separate=$('customerCodeChoiceSeparate'),cancel=$('customerCodeChoiceCancel');
    const previous=document.activeElement;
    const finish=answer=>{
      modal.hidden=true;customerCodeChoiceOpen=false;
      source.removeEventListener('click',onSource);
      separate.removeEventListener('click',onSeparate);
      cancel.removeEventListener('click',onCancel);
      document.removeEventListener('keydown',onKey);
      if(previous?.focus)previous.focus();
      resolve(answer);
    };
    const onSource=()=>finish('source'),onSeparate=()=>finish('separate'),onCancel=()=>finish('cancel');
    const onKey=e=>{if(e.key==='Escape'){e.preventDefault();finish('cancel')}};
    source.addEventListener('click',onSource);
    separate.addEventListener('click',onSeparate);
    cancel.addEventListener('click',onCancel);
    document.addEventListener('keydown',onKey);
    source.focus();
  });
}
function assertSingleJangkiCustomerCode(alias,code){
  return customerCodeExistingNames(alias,code);
}
function confirmSimilarJangkiAlias(alias,code){
  alias=norm(alias);code=norm(code);
  const others=customerRuleRows().filter(r=>isJangkiAuditRule(r)&&norm(r.key)!==alias&&jangkiAuditSimilar(alias,r.key));
  if(!others.length)return true;
  const names=[...new Set(others.map(r=>`${r.key}${r.code?' ('+r.code+')':''}`))].slice(0,6);
  return confirm(`비슷한 장끼거래처명이 있습니다.\n\n새 매칭: ${alias} → ${code}\n검토대상: ${names.join(' / ')}\n\n같은 거래처를 중복 연결하지 않는지 확인했나요? 서로 다른 거래처로 판단해 저장하려면 확인을 누르세요.`);
}
async function validateNewJangkiAlias(alias,code){
  alias=norm(alias);code=norm(code);
  const existing=cloud.customerAliases?.get(alias);
  // 사용자가 이 이름/코드 조합의 공유를 이미 직접 승인한 경우 다시 묻지 않는다.
  if(existing?.sharedCodeApproved&&norm(existing.manualCode)===code)return {save:true,sharedCodeApproved:true};
  const names=[...new Set(assertSingleJangkiCustomerCode(alias,code))];
  if(names.length){
    const chosen=await askExistingCustomerCodeChoice(norm(alias),norm(code),names);
    if(chosen==='source')return {save:false,message:`장끼에서 거래처명을 ${names[0]}(으)로 통일한 뒤 다시 변환해 주세요. 규칙은 저장하지 않았어요.`};
    if(chosen!=='separate')return {save:false,message:'사용자가 중복 코드 저장을 취소했어요. 기존 규칙은 그대로입니다.'};
    return {save:true,sharedCodeApproved:true};
  }
  if(!confirmSimilarJangkiAlias(alias,code))return {save:false,message:'유사 거래처명 확인을 취소했어요. 저장하지 않았어요.'};
  return {save:true,sharedCodeApproved:false};
}
// v4.92: 유사 장끼명 다중 선택. 선택은 이름 조합 기준이며, 실제 연결규칙은 변경하지 않는다.
const customerAuditSelectedPairs=new Set();
let customerAuditBulkSaving=false;
function customerAuditSelectableRows(rows){return (rows||[]).filter(r=>r.kind==='similar'&&!r.confirmed);}
function customerAuditSelectedRows(){
  return customerAuditSelectableRows(customerMatchAuditRows()).filter(r=>customerAuditSelectedPairs.has(customerAuditDecisionId(r)));
}
function updateCustomerAuditBulkToolbar(){
  const shown=window._customerAuditFilteredRows||[];
  const available=customerAuditSelectableRows(shown);
  const selected=customerAuditSelectedRows();
  const disabled=customerAuditBulkSaving;
  const count=$('rulesCustomerAuditSelectedCount');
  if(count)count.textContent=`선택 ${selected.length.toLocaleString()}건`;
  const apply=$('rulesCustomerAuditBulkConfirm');
  if(apply){apply.disabled=disabled||!selected.length;apply.textContent=disabled?'확정 저장 중…':`선택한 ${selected.length.toLocaleString()}건 서로 다른 거래처로 확정`;}
  const all=$('rulesCustomerAuditSelectAll');if(all)all.disabled=disabled||!available.length;
  const clear=$('rulesCustomerAuditClearSelection');if(clear)clear.disabled=disabled||!selected.length;
  const master=$('rulesCustomerAuditSelectVisible');
  if(master){
    const picked=available.filter(r=>customerAuditSelectedPairs.has(customerAuditDecisionId(r))).length;
    master.disabled=disabled||!available.length;
    master.checked=!!available.length&&picked===available.length;
    master.indeterminate=picked>0&&picked<available.length;
  }
  $('rulesCustomerAuditList')?.querySelectorAll?.('input[data-customer-audit-pair]')?.forEach(input=>{input.disabled=disabled;});
}
function renderCustomerMatchAudit(preloaded){
  const box=$('rulesCustomerAuditList'),summary=$('rulesCustomerAuditSummary');if(!box||!summary)return;
  const all=customerMatchAuditRows(preloaded),f=$('rulesCustomerAuditFilter')?.value||'all',q=norm($('rulesCustomerAuditSearch')?.value).toLowerCase();
  const pending=all.filter(x=>!x.confirmed),done=all.filter(x=>x.confirmed);
  // 검토 완료되었거나 삭제된 이름 조합은 선택 상태에서 제거한다.
  const eligible=new Set(customerAuditSelectableRows(all).map(customerAuditDecisionId));
  for(const id of customerAuditSelectedPairs)if(!eligible.has(id))customerAuditSelectedPairs.delete(id);
  const rows=(f==='confirmed'?done:pending.filter(x=>f==='all'||x.kind===f))
    .filter(r=>!q||[...r.names,r.codes,r.note].some(v=>String(v).toLowerCase().includes(q)));
  window._customerAuditFilteredRows=rows;
  const duplicates=pending.filter(r=>r.kind==='duplicate').length,similar=pending.filter(r=>r.kind==='similar').length;
  summary.innerHTML=`<span>미검토 <b>${pending.length.toLocaleString()}건</b></span><span>중복·충돌 <b>${duplicates.toLocaleString()}건</b></span><span>유사명 <b>${similar.toLocaleString()}건</b></span><span>서로 다른 거래처 확정 <b>${done.length.toLocaleString()}건</b></span><span>표시 ${rows.length.toLocaleString()}건</span>`;
  window._customerAuditVisibleRows=rows.slice(0,350);
  if(!rows.length){box.innerHTML='<div class="jobEmpty">해당 조건의 검토대상이 없습니다.</div>';updateCustomerAuditBulkToolbar();return;}
  const checkbox=window._customerAuditVisibleRows.map((r,i)=>r.kind==='similar'&&!r.confirmed
    ?`<input type="checkbox" data-customer-audit-pair="${i}" aria-label="${escAttr(r.names.join(' / '))} 선택" ${customerAuditSelectedPairs.has(customerAuditDecisionId(r))?'checked':''} onchange="toggleCustomerAuditSelection(${i},this.checked)">`
    :'<span class="rulesMuted">—</span>');
  box.innerHTML=`<table><thead><tr><th class="ruleAuditCheck"><input type="checkbox" id="rulesCustomerAuditSelectVisible" aria-label="검색결과 유사명 전체선택" onchange="toggleCustomerAuditVisibleAll(this.checked)"></th><th>검토 유형</th><th>장끼거래처명</th><th>연결된 코드</th><th>검토 내용</th><th>처리</th></tr></thead><tbody>${window._customerAuditVisibleRows.map((r,i)=>`<tr><td class="ruleAuditCheck">${checkbox[i]}</td><td class="ruleAuditType">${esc(r.type)}</td><td class="ruleAuditNames">${r.names.map(n=>`<button type="button" onclick="openCustomerMatchAuditRule('${escAttr(n)}')" title="${escAttr(n)} 규칙 수정">${esc(n)}</button>`).join('')}</td><td class="rulesCode">${esc(r.codes||'-')}</td><td>${esc(r.confirmed?'서로 다른 거래처로 검토 완료':r.note)}</td><td><div class="ruleAuditActions">${r.kind==='similar'?(r.confirmed?`<button class="btn light" type="button" onclick="undoSeparateCustomerAudit(${i})">판정 취소</button>`:`<button class="btn light" type="button" onclick="confirmSeparateCustomerAudit(${i})">서로 다른 거래처로 확정</button>`):'<span class="rulesMuted">규칙 수정에서 확인</span>'}</div></td></tr>`).join('')}</tbody></table>${rows.length>350?`<div class="rulesHint">표시는 상위 350건으로 제한했어. 상단의 검색결과 전체선택은 필터에 해당하는 ${rows.length.toLocaleString()}건 중 유사명 항목 전체에 적용돼.</div>`:''}`;
  updateCustomerAuditBulkToolbar();
}
window.toggleCustomerAuditSelection=function(index,checked){
  if(customerAuditBulkSaving)return;
  const row=window._customerAuditVisibleRows?.[Number(index)];
  if(!row||row.kind!=='similar'||row.confirmed)return;
  const key=customerAuditDecisionId(row);
  if(checked)customerAuditSelectedPairs.add(key);else customerAuditSelectedPairs.delete(key);
  updateCustomerAuditBulkToolbar();
};
window.toggleCustomerAuditVisibleAll=function(checked){
  if(customerAuditBulkSaving)return;
  for(const row of customerAuditSelectableRows(window._customerAuditFilteredRows)){
    const id=customerAuditDecisionId(row);
    if(checked)customerAuditSelectedPairs.add(id);else customerAuditSelectedPairs.delete(id);
  }
  renderCustomerMatchAudit();
};
window.confirmSelectedSeparateCustomerAudits=async function(){
  if(customerAuditBulkSaving)return;
  const rows=customerAuditSelectedRows();
  if(!rows.length){alert('확정할 유사 장끼명 항목을 먼저 선택해 주세요.');return;}
  if(!user){alert('로그인 후 처리해 주세요.');return;}
  if(!confirm(`선택한 ${rows.length.toLocaleString()}건을 모두 ‘서로 다른 거래처’로 확정할까요?\n\n유사명 검토대상에서 제외하고 Firebase에 저장합니다.\n기존 거래처 매칭규칙이나 매출 데이터는 변경하지 않습니다.`))return;
  customerAuditBulkSaving=true;
  const status=$('rulesCustomerAuditBulkStatus');
  let saved=0;
  try{
    updateCustomerAuditBulkToolbar();
    for(let p=0;p<rows.length;p+=400){
      const chunk=rows.slice(p,p+400),batch=db.batch();
      const stamp=Date.now();
      for(const row of chunk){
        const data={names:[...row.names],codesSignature:row.codes,decision:'separate',updatedAtMs:stamp,updatedAt:firebase.firestore.FieldValue.serverTimestamp()};
        const id=customerAuditDecisionId(row);
        batch.set(userCol('customerAuditDecisions').doc(id),data);
      }
      await batch.commit();
      if(!cloud.customerAuditDecisions)cloud.customerAuditDecisions=new Map();
      for(const row of chunk){
        const data={names:[...row.names],codesSignature:row.codes,decision:'separate',updatedAtMs:stamp,updatedAt:null};
        cloud.customerAuditDecisions.set(customerAuditDecisionId(row),data);
      }
      saved+=chunk.length;
      if(status)status.textContent=`Firebase 저장 ${saved.toLocaleString()} / ${rows.length.toLocaleString()}건`;
    }
    for(const row of rows)customerAuditSelectedPairs.delete(customerAuditDecisionId(row));
    customerAuditCachedIssues=null;
    renderCustomerMatchAudit();
    if(status)status.textContent=`✓ ${saved.toLocaleString()}건을 서로 다른 거래처로 확정했어.`;
  }catch(e){
    customerAuditCachedIssues=null;
    renderCustomerMatchAudit();
    if(status)status.textContent=`${saved.toLocaleString()}건 저장 후 오류 발생`;
    alert(`${saved.toLocaleString()}건 저장 완료, 나머지는 저장하지 못했어.\n${e.message||e}\n남은 항목을 다시 선택해 저장해 줘.`);
  }finally{
    customerAuditBulkSaving=false;
    updateCustomerAuditBulkToolbar();
  }
};

window.confirmSeparateCustomerAudit=async function(index){
  try{
    if(!user)throw new Error('로그인 후 처리해 주세요.');
    const row=window._customerAuditVisibleRows?.[Number(index)];
    if(!row||row.kind!=='similar')throw new Error('처리할 유사명 항목을 찾지 못했습니다. 다시 검사해 주세요.');
    if(customerAuditBulkSaving)throw new Error('일괄 확정 저장 중입니다.');
    if(!confirm(`${row.names.join(' / ')}\n\n실제로 서로 다른 거래처임을 확인했나요?\n확정하면 이 이름 조합은 유사명 경고에서 제외됩니다. 서로 연결하거나 규칙을 변경하지는 않습니다.`))return;
    const data={names:[...row.names],codesSignature:row.codes,decision:'separate',updatedAtMs:Date.now(),updatedAt:firebase.firestore.FieldValue.serverTimestamp()};
    const id=customerAuditDecisionId(row);
    await userCol('customerAuditDecisions').doc(id).set(data,{merge:false});
    if(!cloud.customerAuditDecisions)cloud.customerAuditDecisions=new Map();
    cloud.customerAuditDecisions.set(id,{...data,updatedAt:null});
    customerAuditCachedIssues=null;renderCustomerMatchAudit();
  }catch(e){alert(e.message||e)}
};
window.undoSeparateCustomerAudit=async function(index){
  try{
    if(!user)throw new Error('로그인 후 처리해 주세요.');
    const row=window._customerAuditVisibleRows?.[Number(index)];
    if(!row||row.kind!=='similar')throw new Error('복원할 항목을 찾지 못했습니다.');
    if(customerAuditBulkSaving)throw new Error('일괄 확정 저장 중입니다.');
    const id=customerAuditDecisionId(row);
    await userCol('customerAuditDecisions').doc(id).delete();
    cloud.customerAuditDecisions?.delete(id);
    customerAuditCachedIssues=null;renderCustomerMatchAudit();
  }catch(e){alert(e.message||e)}
};

window.openCustomerMatchAuditRule=function(key){
  const ruleRows=customerRuleRows(),r=ruleRows.find(v=>norm(v.key)===norm(key));
  const el=$('rulesCustomerBox');if(el)el.open=true;
  $('rulesCustomerAlias').value=norm(key);
  $('rulesCustomerTarget').value=r?.source==='ambiguous'?'':norm(r?.code||'');
  $('rulesCustomerSearch').value=norm(key);
  $('rulesCustomerFilter').value='all';ruleManagerState.customerPage=1;renderCustomerRules(ruleRows);
  el?.scrollIntoView({behavior:'smooth',block:'start'});
  $('rulesCustomerAlias').focus();
};
function downloadCustomerMatchAuditExcel(){
  try{
    const issues=customerMatchAuditRows(),wb=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['검토유형','장끼거래처명','연결 이카운트 거래처코드','검토 사유','검토 상태'],...issues.map(r=>[r.type,r.names.join(' / '),r.codes,r.note,r.confirmed?'서로 다른 거래처 확정':'검토 필요'])]),'장끼거래처매칭검토');
    XLSX.writeFile(wb,`장끼거래처_매칭검토_${new Date().toISOString().slice(0,10).replace(/-/g,'')}.xlsx`);
  }catch(e){alert(e?.message||e)}
}

function itemRuleRows(){
  const keys=new Set([...(cloud.itemMap?.keys?.()||[]),...(cloud.aliases?.keys?.()||[])]),rows=[];
  for(const key of keys){
    const custom=cloud.aliases.get(key),base=mapResolve(cloud.itemMap,key);
    if(custom){
      if(custom.disabled){rows.push({key,source:'blocked',code:'',name:'',note:'사용자가 기준정보 자동연결을 제외함'});continue}
      rows.push({key,source:'user',code:norm(custom.itemCode||custom.manualCode||''),name:norm(custom.itemName||ruleFindItem(custom.itemCode)?.name||''),note:custom.manualCode?'직접 코드 저장':'기준품목 연결'});continue;
    }
    if(base.ok){const i=cloud.itemByCode.get(norm(base.value));rows.push({key,source:'base',code:base.value,name:i?.name||key,note:'품목명 자동일치'});}
    else if(base.type==='ambiguous')rows.push({key,source:'ambiguous',code:(base.values||[]).join(', '),name:key,note:'동일 품목명에 여러 코드가 있어 자동확정 안 됨'});
  }
  return rows.sort((a,b)=>a.key.localeCompare(b.key,'ko'));
}
function vatRuleRows(){
  // v5.0 (D): 거래처당 한 줄, 키는 장끼명. 옛 이카운트명·코드 키로 남은 규칙은 같은 거래처 한 줄로 합쳐 보여준다.
  const groups=new Map();
  const addKey=key=>{
    const k=norm(key);if(!k||k==='__shinsang_default__')return;
    const canonical=vatRuleCanonicalKey(k)||k;
    if(!groups.has(canonical))groups.set(canonical,new Set());
    groups.get(canonical).add(k);
  };
  for(const key of Object.keys(LEARNED_VAT_RULES))addKey(key);
  for(const key of cloud.vatRules?.keys?.()||[])addKey(key);
  const rows=[];
  for(const [key,keys] of groups){
    const c=ruleFindCustomer(key);
    const info=getVatRuleInfo(key);
    const userKeys=[...keys].filter(k=>cloud.vatRules?.has?.(k));
    // 한 거래처에 장끼명 키와 옛 키가 함께 남아 있으면 정리 대상으로 알린다.
    const legacyKeys=userKeys.filter(k=>k!==key);
    const source=info.blocked?'blocked':userKeys.length?'user':'builtin';
    let note=userKeys.length?'Firebase 저장규칙':info.source==='기존 학습규칙'?'기존 학습규칙':'거래처리스트 장끼명 기준';
    if(legacyKeys.length)note+=` · 옛 키(${legacyKeys.join(', ')}) 규칙 있음 · 저장하거나 ‘옛 키 정리’를 누르면 한 줄로 정리`;
    rows.push({key,code:c?.code||'',mode:info.mode,source,note});
  }
  const sh=cloud.vatRules.has('__shinsang_default__')?cloud.vatRules.get('__shinsang_default__'):'separate';
  rows.push({key:'신상마켓-*',code:'',mode:sh==='none'?null:sh,source:cloud.vatRules.has('__shinsang_default__')?(sh==='none'?'blocked':'user'):'builtin',note:cloud.vatRules.has('__shinsang_default__')?'Firebase 신상마켓 기본규칙':'신상마켓 거래처 공통 기본규칙'});
  return rows.sort((a,b)=>a.key.localeCompare(b.key,'ko'));
}
/* v5.0 (D): 이미 저장된 옛 이카운트명·코드 키 VAT 규칙을 장끼명 한 줄로 정리한다(사용자가 직접 실행). */
window.cleanupLegacyVatRules=async function(){
  try{
    if(!user)throw new Error('로그인이 필요합니다.');
    const plan=[];
    for(const r of vatRuleRows()){
      if(r.key==='신상마켓-*')continue;
      const {canonical,keys}=vatRuleRelatedKeys(r.key);
      const legacy=keys.filter(k=>k!==canonical&&cloud.vatRules?.has?.(k));
      if(!legacy.length)continue;
      plan.push({key:canonical||r.key,legacy,mode:r.mode});
    }
    if(!plan.length){setRuleStatus('rulesVatStatus','✓ 정리할 옛 키 중복 VAT 규칙이 없습니다.','ok');return;}
    const total=plan.reduce((n,p)=>n+p.legacy.length,0);
    const detail=plan.slice(0,12).map(p=>`${p.key} ← 옛 키 ${p.legacy.join(', ')}`).join('\n');
    if(!confirm(`옛 이카운트명·코드 키로 남은 VAT 규칙 ${total}개를 장끼명 한 줄로 정리할까요?\n\n${detail}${plan.length>12?`\n외 ${plan.length-12}건`:''}\n\n지금 적용 중인 값은 장끼명 규칙으로 옮기고, 옛 키 문서만 지웁니다.`))return;
    let removed=0;
    for(const p of plan){
      if(!cloud.vatRules?.has?.(p.key)){
        const mode=p.mode||'none';
        await userCol('vatRules').doc(safeId(p.key)).set({customer:p.key,mode,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
        cloud.vatRules.set(p.key,mode);
      }
      for(const k of p.legacy){
        await userCol('vatRules').doc(safeId(k)).delete();
        cloud.vatRules.delete(k);removed++;
      }
    }
    setRuleStatus('rulesVatStatus',`✓ 옛 키 VAT 규칙 ${removed}개를 장끼명 기준으로 정리했습니다.`,'ok');
    renderRulesDashboard();
  }catch(e){setRuleStatus('rulesVatStatus',esc(e.message||e),'bad')}
};
function filterRuleRows(rows,q,filter){q=norm(q).toLowerCase();return rows.filter(r=>(filter==='blocked'?r.source==='blocked':r.source!=='blocked'&&(!filter||filter==='all'||r.source===filter))&&(!q||Object.values(r).some(v=>String(v??'').toLowerCase().includes(q))))}
function rulePager(rows,page,per){const pages=Math.max(1,Math.ceil(rows.length/per));page=Math.min(Math.max(1,page),pages);return {page,pages,rows:rows.slice((page-1)*per,page*per)}}
function renderRulesSummary(preloaded){
  const box=$('rulesSummary');if(!box)return;
  const cr=preloaded||customerRuleRows(),ir=itemRuleRows(),vr=vatRuleRows();
  box.innerHTML=`<div><small>거래처 적용규칙</small><b>${cr.length.toLocaleString()}개</b><div class="small">사용자 ${cr.filter(x=>x.source==='user').length.toLocaleString()} · 제외 ${cr.filter(x=>x.source==='blocked').length.toLocaleString()}</div></div><div><small>품목 적용규칙</small><b>${ir.length.toLocaleString()}개</b><div class="small">사용자 ${ir.filter(x=>x.source==='user').length.toLocaleString()} · 제외 ${ir.filter(x=>x.source==='blocked').length.toLocaleString()}</div></div><div><small>VAT 적용규칙</small><b>${vr.length.toLocaleString()}개</b><div class="small">사용자 ${vr.filter(x=>x.source==='user').length.toLocaleString()}</div></div><div><small>신상마켓 입금명 영구매칭</small><b>${(shinsangDepositAliases?.size||0).toLocaleString()}개</b></div>`;
}
function renderCustomerRules(preloaded){
  const box=$('rulesCustomerList');if(!box)return;let rows=filterRuleRows(preloaded||customerRuleRows(),$('rulesCustomerSearch')?.value,$('rulesCustomerFilter')?.value);const p=rulePager(rows,ruleManagerState.customerPage,ruleManagerState.perPage);ruleManagerState.customerPage=p.page;$('rulesCustomerPage').textContent=`${p.page}/${p.pages} · ${rows.length.toLocaleString()}개`;$('rulesCustomerPrev').disabled=p.page<=1;$('rulesCustomerNext').disabled=p.page>=p.pages;
  if(!p.rows.length){box.innerHTML='<div class="jobEmpty">조건에 맞는 거래처 규칙이 없습니다.</div>';return}
  box.innerHTML=`<table><thead><tr><th>장끼거래처명</th><th>연결 거래처코드</th><th>이카운트 거래처명</th><th>이카운트 장끼거래처명</th><th>출처</th><th>적용일/설명</th><th>관리</th></tr></thead><tbody>${p.rows.map(r=>`<tr><td><b>${esc(r.key)}</b></td><td class="rulesCode">${esc(r.code||'-')}</td><td>${esc(r.name||'-')}</td><td>${esc(r.jangki||'-')}</td><td>${ruleSourceBadge(r.source)}</td><td class="rulesMuted">${esc(r.note||'')}</td><td><div class="ruleActions"><button class="btn light" onclick="editCustomerRule('${escAttr(r.key)}')">수정</button>${r.historyCount?`<button class="btn light" onclick="showCustomerRuleHistory('${escAttr(r.key)}')">이력</button>`:''}${r.source==='blocked'?`<button class="btn light" onclick="restoreCustomerRule('${escAttr(r.key)}')">복원</button>`:`<button class="btn light" onclick="deleteCustomerRule('${escAttr(r.key)}','${escAttr(r.source)}')">삭제</button>`}</div></td></tr>`).join('')}</tbody></table>`;
}
function renderItemRules(){
  const box=$('rulesItemList');if(!box)return;let rows=filterRuleRows(itemRuleRows(),$('rulesItemSearch')?.value,$('rulesItemFilter')?.value);const p=rulePager(rows,ruleManagerState.itemPage,ruleManagerState.perPage);ruleManagerState.itemPage=p.page;$('rulesItemPage').textContent=`${p.page}/${p.pages} · ${rows.length.toLocaleString()}개`;$('rulesItemPrev').disabled=p.page<=1;$('rulesItemNext').disabled=p.page>=p.pages;
  if(!p.rows.length){box.innerHTML='<div class="jobEmpty">조건에 맞는 품목 규칙이 없습니다.</div>';return}
  box.innerHTML=`<table><thead><tr><th>원본/장끼 품목명</th><th>연결 품목코드</th><th>이카운트 품목명</th><th>출처</th><th>설명</th><th>관리</th></tr></thead><tbody>${p.rows.map(r=>`<tr><td><b>${esc(r.key)}</b></td><td class="rulesCode">${esc(r.code||'-')}</td><td>${esc(r.name||'-')}</td><td>${ruleSourceBadge(r.source)}</td><td class="rulesMuted">${esc(r.note||'')}</td><td><div class="ruleActions"><button class="btn light" onclick="editItemRule('${escAttr(r.key)}')">수정</button>${r.source==='blocked'?`<button class="btn light" onclick="restoreItemRule('${escAttr(r.key)}')">복원</button>`:`<button class="btn light" onclick="deleteItemRule('${escAttr(r.key)}','${escAttr(r.source)}')">삭제</button>`}</div></td></tr>`).join('')}</tbody></table>`;
}
function renderVatRules(){
  const box=$('rulesVatList');if(!box)return;const rows=filterRuleRows(vatRuleRows(),$('rulesVatSearch')?.value,$('rulesVatFilter')?.value);if(!rows.length){box.innerHTML='<div class="jobEmpty">조건에 맞는 VAT 규칙이 없습니다.</div>';return}
  box.innerHTML=`<table><thead><tr><th>거래처/적용대상</th><th>거래처코드</th><th>현재 적용값</th><th>출처</th><th>설명</th><th>관리</th></tr></thead><tbody>${rows.map(r=>`<tr><td><b>${esc(r.key)}</b></td><td class="rulesCode">${esc(r.code||'-')}</td><td>${r.mode?esc(vatModeText(r.mode)):'자동적용 안 함'}</td><td>${ruleSourceBadge(r.source)}</td><td class="rulesMuted">${esc(r.note||'')}</td><td><div class="ruleActions"><button class="btn light" onclick="editVatRule('${escAttr(r.key)}')">수정</button>${r.source==='blocked'?`<button class="btn light" onclick="restoreVatRule('${escAttr(r.key)}')">복원</button>`:`<button class="btn light" onclick="deleteVatRule('${escAttr(r.key)}','${escAttr(r.source)}')">삭제</button>`}</div></td></tr>`).join('')}</tbody></table>`;
}
function renderShinsangRules(){
  const box=$('rulesShinsangList');if(!box)return;const q=norm($('rulesShinsangSearch')?.value).toLowerCase();const rows=[...(shinsangDepositAliases||new Map()).values()].filter(r=>!q||[r.description,r.aliasKey,r.code,r.name].some(v=>String(v||'').toLowerCase().includes(q))).sort((a,b)=>norm(a.description||a.aliasKey).localeCompare(norm(b.description||b.aliasKey),'ko'));
  if(!rows.length){box.innerHTML='<div class="jobEmpty">저장된 신상마켓 입금명 영구매칭이 없습니다.</div>';return}
  box.innerHTML=`<table><thead><tr><th>입금 기재내용</th><th>매칭키</th><th>연결 거래처코드</th><th>거래처명</th><th>관리</th></tr></thead><tbody>${rows.map(r=>`<tr><td><b>${esc(r.description||r.aliasKey)}</b></td><td class="rulesCode">${esc(r.aliasKey||'')}</td><td class="rulesCode">${esc(r.code||'')}</td><td>${esc(r.name||'')}</td><td><div class="ruleActions"><button class="btn light" onclick="editShinsangRule('${escAttr(r.aliasKey)}')">수정</button><button class="btn light" onclick="deleteShinsangRule('${escAttr(r.aliasKey)}')">삭제</button></div></td></tr>`).join('')}</tbody></table>`;
}
let customerAuditRefreshTimer=null;
function renderCustomerRulesAfterSave(){
  // Keep the edit form responsive: the expensive all-customer similarity audit is deferred.
  customerAuditCachedIssues=null;
  const rows=customerRuleRows();
  renderRulesSummary(rows);
  renderCustomerRules(rows);
  if(customerAuditRefreshTimer)clearTimeout(customerAuditRefreshTimer);
  customerAuditRefreshTimer=setTimeout(()=>{
    customerAuditRefreshTimer=null;
    if($('rulesCustomerAuditBox')?.open)renderCustomerMatchAudit();
    else if($('rulesCustomerAuditSummary'))$('rulesCustomerAuditSummary').textContent='규칙이 변경됐어요. 검토함을 열거나 다시 검사해 주세요.';
  },250);
}
function renderRulesDashboard(){
  customerAuditCachedIssues=null;
  const rows=customerRuleRows();
  renderRulesSummary(rows);
  renderCustomerRules(rows);renderItemRules();renderVatRules();renderShinsangRules();
  renderPendingCustomerMasterReview();
  if($('rulesCustomerAuditBox')?.open)renderCustomerMatchAudit(rows);
}
function setRuleStatus(id,msg,kind=''){const el=$(id);if(!el)return;el.className='ruleStatus '+kind;el.innerHTML=msg}
async function saveCustomerRuleFromManager(){try{
  if(!user)throw new Error('로그인 후 저장해 주세요.');
  const alias=norm($('rulesCustomerAlias').value),q=norm($('rulesCustomerTarget').value);
  if(!alias||!q)throw new Error('장끼거래처명과 연결할 거래처를 모두 입력해 주세요.');
  const t=ruleFindCustomer(q);
  let data,msg;
  if(t){
    data={alias,targetName:t.name||'',targetJangkiName:t.jangkiName||'',manualCode:t.code||'',allowMissingCode:false,manualCodeExplicit:false,disabled:false,source:'rulesManager',updatedAt:firebase.firestore.FieldValue.serverTimestamp()};
    msg=`✓ <b>${esc(alias)}</b> → <b>${esc(t.code||'')} ${esc(t.name||'')}</b> 저장완료 · 최신 거래처리스트 연동`;
  }else{
    if(!/^[0-9][0-9-]*$/.test(q))throw new Error('최신 거래처리스트에서 찾지 못했습니다. 목록에 없는 거래처는 거래처코드를 숫자로 직접 입력해 주세요.');
    data={alias,targetName:'',targetJangkiName:'',manualCode:q,allowMissingCode:true,manualCodeExplicit:true,disabled:false,source:'rulesManagerManualCode',updatedAt:firebase.firestore.FieldValue.serverTimestamp()};
    msg=`✓ <b>${esc(alias)}</b> → 수기 거래처코드 <b>${esc(q)}</b> 저장완료 · 최신 거래처리스트에 없어도 사용`;
  }
  // '추가/수정 저장'은 사용자가 코드를 직접 확정하는 기능이다.
  // 거래처리스트에 아직 등록/그룹 지정되지 않은 신규 거래처도 허용한다.
  data.explicitUserMatch=true;
  const existing=cloud.customerAliases?.get(alias);
  // v5.02: 수기 저장일(YYYYMMDD). 이 날짜부터는 사용자가 고른 코드를 우선하고,
  // 그 전 날짜는 기존 적용일·history 판정을 지켜 과거 매출 변환을 보존한다.
  // 같은 코드를 다시 저장할 때는 처음 수기 저장한 날을 유지한다.
  data.manualCodeFrom=(existing?.explicitUserMatch===true&&norm(existing?.manualCode)===norm(data.manualCode)&&norm(existing?.manualCodeFrom||''))||customerAsOf();
  if(existing?.history) data.history=[...existing.history];
  const choice=await validateNewJangkiAlias(alias,data.manualCode);
  if(!choice.save){setRuleStatus('rulesCustomerStatus',esc(choice.message),'warn');return;}
  data.sharedCodeApproved=choice.sharedCodeApproved;
  await userCol('customerAliases').doc(safeId(alias)).set(data,{merge:false});
  cloud.customerAliases.set(alias,{...data,updatedAt:null});
  setRuleStatus('rulesCustomerStatus',msg,'ok');
  renderCustomerRulesAfterSave();
}catch(e){setRuleStatus('rulesCustomerStatus',esc(e.message||e),'bad')}}
async function saveItemRuleFromManager(){try{if(!user)throw new Error('로그인 후 저장해 주세요.');const alias=norm($('rulesItemAlias').value),q=norm($('rulesItemTarget').value);if(!alias||!q)throw new Error('원본 품목명과 연결할 품목을 모두 입력해 주세요.');const t=ruleFindItem(q),code=t?.code||q,data={alias,itemCode:code,itemName:t?.name||'(수동 지정 코드)',manualCode:!t,disabled:false,source:'rulesManager',updatedAt:firebase.firestore.FieldValue.serverTimestamp()};await userCol('itemAliases').doc(safeId(alias)).set(data,{merge:false});cloud.aliases.set(alias,{...data,updatedAt:null});setRuleStatus('rulesItemStatus',`✓ <b>${esc(alias)}</b> → <b>${esc(code)} ${esc(t?.name||'')}</b> 저장완료`,'ok');updateMasterStats();renderRulesDashboard()}catch(e){setRuleStatus('rulesItemStatus',esc(e.message||e),'bad')}}
async function saveVatRuleFromManager(){try{
  if(!user)throw new Error('로그인 후 저장해 주세요.');
  const q=norm($('rulesVatCustomer').value),mode=$('rulesVatMode').value;
  if(!q)throw new Error('거래처를 입력해 주세요.');
  // v5.0 (D): 저장 키는 항상 장끼명 하나. 옛 이카운트명·코드 키 규칙은 같은 거래처 줄로 정리된다.
  let msg;
  if(q==='신상마켓-*'){
    const saved=await saveVatRuleForCustomer(q,mode,{name:'신상마켓-*'});
    msg=`✓ <b>${esc(q)}</b> · ${esc(vatModeText(mode))} 저장완료`;
  }else{
    const t=ruleFindCustomer(q);
    const saved=await saveVatRuleForCustomer(q,mode,{code:t?.code||'',name:t?.name||q,jangkiName:t?.jangkiName||''});
    msg=`✓ <b>${esc(q)}</b> · ${esc(vatModeText(mode))} 저장완료 · 장끼명 <b>${esc(saved.key)}</b>${saved.removed.length?` (옛 키 ${saved.removed.length}건 정리)`:''}`;
  }
  setRuleStatus('rulesVatStatus',msg,'ok');
  renderRulesDashboard();
}catch(e){setRuleStatus('rulesVatStatus',esc(e.message||e),'bad')}}
async function saveShinsangRuleFromManager(){try{if(!user)throw new Error('로그인 후 저장해 주세요.');const raw=norm($('rulesShinsangAlias').value),q=norm($('rulesShinsangTarget').value);if(!raw||!q)throw new Error('입금 기재내용과 연결할 거래처를 모두 입력해 주세요.');const t=ruleFindCustomer(q);if(!t)throw new Error('거래처 기준정보에서 연결할 거래처를 찾지 못했습니다.');const aliasKey=shinsangCompact(raw),data={aliasKey,description:raw,code:t.code||'',name:t.name||'',updatedAt:firebase.firestore.FieldValue.serverTimestamp()};await userCol('shinsangDepositAliases').doc(safeId(aliasKey)).set(data,{merge:false});shinsangDepositAliases.set(aliasKey,{...data,updatedAt:null});setRuleStatus('rulesShinsangStatus',`✓ <b>${esc(raw)}</b> → <b>${esc(t.code)} ${esc(t.name)}</b> 저장완료`,'ok');renderRulesDashboard()}catch(e){setRuleStatus('rulesShinsangStatus',esc(e.message||e),'bad')}}
window.editCustomerRule=function(key){const r=customerRuleRows().find(x=>x.key===key);$('rulesCustomerAlias').value=key;$('rulesCustomerTarget').value=r?.code||'';$('rulesCustomerAlias').focus()}
window.deleteCustomerRule=async function(key,source){try{
  if(!user)throw new Error('로그인이 필요합니다.');
  if(!confirm(`${key} 거래처 연결규칙을 삭제할까요?\n원본 거래처리스트는 삭제되지 않으며, 이 장끼명은 삭제 후 자동연결에서도 제외됩니다.\n복원이 필요하면 필터에서 ‘자동연결 제외’를 선택하세요.`))return;
  const data={alias:key,disabled:true,source:'rulesManagerBlock',updatedAt:firebase.firestore.FieldValue.serverTimestamp()};
  await userCol('customerAliases').doc(safeId(key)).set(data,{merge:false});
  cloud.customerAliases.set(key,{...data,updatedAt:null});
  renderCustomerRulesAfterSave();
}catch(e){alert(e.message||e)}};
window.showCustomerRuleHistory=function(key){
  const {periods}=customerEffectiveRulePreview(key),saved=cloud.customerAliases?.get(norm(key));
  const lines=periods.map(r=>`${r.applied||'적용일 미지정'} · ${r.code} ${r.name}`);
  for(const h of saved?.history||[])lines.push(`${h.from||'이전'}~${h.through||'기간 미지정'} · ${h.code} ${h.name||''} (기존 저장규칙)`);
  showCustomerNotice(`${key} · 이카운트 거래처 연결이력`,lines.length?lines:['저장된 적용일 변경이력이 없습니다.']);
};

window.restoreCustomerRule=async function(key){try{await userCol('customerAliases').doc(safeId(key)).delete();cloud.customerAliases.delete(key);renderCustomerRulesAfterSave()}catch(e){alert(e.message||e)}}
window.editItemRule=function(key){const r=itemRuleRows().find(x=>x.key===key);$('rulesItemAlias').value=key;$('rulesItemTarget').value=r?.code||'';$('rulesItemAlias').focus()}
window.deleteItemRule=async function(key,source){try{if(!user)throw new Error('로그인이 필요합니다.');if(source==='user'){if(!confirm(`${key} 사용자 품목규칙을 삭제할까요?\n기준정보 자동연결이 있으면 그 규칙으로 돌아갑니다.`))return;await userCol('itemAliases').doc(safeId(key)).delete();cloud.aliases.delete(key)}else{if(!confirm(`${key} 기준정보 자동연결을 사용하지 않도록 제외할까요?`))return;const data={alias:key,disabled:true,source:'rulesManagerBlock',updatedAt:firebase.firestore.FieldValue.serverTimestamp()};await userCol('itemAliases').doc(safeId(key)).set(data,{merge:false});cloud.aliases.set(key,{...data,updatedAt:null})}updateMasterStats();renderRulesDashboard()}catch(e){alert(e.message||e)}}
window.restoreItemRule=async function(key){try{await userCol('itemAliases').doc(safeId(key)).delete();cloud.aliases.delete(key);updateMasterStats();renderRulesDashboard()}catch(e){alert(e.message||e)}}
window.editVatRule=function(key){$('rulesVatCustomer').value=key;const r=vatRuleRows().find(x=>x.key===key);if(r?.mode)$('rulesVatMode').value=r.mode;$('rulesVatCustomer').focus()}
window.deleteVatRule=async function(key,source){try{
  if(!user)throw new Error('로그인이 필요합니다.');
  if(source==='user'){
    if(!confirm(`${key} 사용자 VAT 규칙을 삭제할까요?\n같은 거래처에 옛 이카운트명·코드 키로 남은 규칙도 함께 지웁니다.\n기존 학습/기본규칙이 있으면 그 값으로 돌아갑니다.`))return;
    const removed=await deleteVatRuleForCustomer(key);
    setRuleStatus('rulesVatStatus',`✓ <b>${esc(key)}</b> VAT 규칙을 삭제했습니다.${removed.length>1?` (옛 키 ${removed.length-1}건 포함)`:''}`,'ok');
  }else{
    if(!confirm(`${key} VAT 자동적용을 제외할까요?\n다음 변환부터 필요하면 검수 대상으로 올라옵니다.`))return;
    await saveVatRuleForCustomer(key,'none');
  }
  renderRulesDashboard();
}catch(e){alert(e.message||e)}}
window.restoreVatRule=async function(key){try{await deleteVatRuleForCustomer(key);renderRulesDashboard()}catch(e){alert(e.message||e)}}
window.editShinsangRule=function(key){const r=shinsangDepositAliases.get(key);$('rulesShinsangAlias').value=r?.description||key;$('rulesShinsangTarget').value=r?.code||'';$('rulesShinsangAlias').focus()}
window.deleteShinsangRule=async function(key){try{if(!user)throw new Error('로그인이 필요합니다.');if(!confirm(`${shinsangDepositAliases.get(key)?.description||key} 영구매칭을 삭제할까요?`))return;await userCol('shinsangDepositAliases').doc(safeId(key)).delete();shinsangDepositAliases.delete(key);renderRulesDashboard()}catch(e){alert(e.message||e)}}
function downloadAllRulesExcel(){try{const wb=XLSX.utils.book_new();const c=customerRuleRows(),i=itemRuleRows(),v=vatRuleRows(),sh=[...(shinsangDepositAliases||new Map()).values()];XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['장끼거래처명','연결 거래처코드','이카운트 거래처명','이카운트 장끼거래처명','출처','설명'],...c.map(r=>[r.key,r.code,r.name,r.jangki,r.source,r.note])]),'거래처규칙');XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['원본/장끼 품목명','연결 품목코드','이카운트 품목명','출처','설명'],...i.map(r=>[r.key,r.code,r.name,r.source,r.note])]),'품목규칙');XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['거래처/적용대상','거래처코드','적용값','출처','설명'],...v.map(r=>[r.key,r.code,r.mode?vatModeText(r.mode):'자동적용 안 함',r.source,r.note])]),'VAT규칙');XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['입금 기재내용','매칭키','거래처코드','거래처명','장끼거래처명'],...sh.map(r=>[r.description||r.aliasKey,r.aliasKey,r.code,r.name,r.jangkiName||''])]),'신상마켓입금매칭');XLSX.writeFile(wb,`매출자동화_전체규칙_${new Date().toISOString().slice(0,10).replace(/-/g,'')}.xlsx`)}catch(e){alert(e.message||e)}}
function setupRuleManager(){
  setupCustomerMasterReview();
  let auditInputTimer=null;
  $('rulesCustomerAuditSearch')?.addEventListener('input',()=>{customerAuditSelectedPairs.clear();clearTimeout(auditInputTimer);auditInputTimer=setTimeout(renderCustomerMatchAudit,120)});
  $('rulesCustomerAuditFilter')?.addEventListener('change',()=>{customerAuditSelectedPairs.clear();renderCustomerMatchAudit()});
  $('rulesCustomerAuditRefresh')?.addEventListener('click',()=>{customerAuditSelectedPairs.clear();customerAuditCachedIssues=null;renderCustomerMatchAudit()});
  $('rulesCustomerAuditExport')?.addEventListener('click',downloadCustomerMatchAuditExcel);
  $('rulesCustomerAuditSelectAll')?.addEventListener('click',()=>window.toggleCustomerAuditVisibleAll(true));
  $('rulesCustomerAuditClearSelection')?.addEventListener('click',()=>{customerAuditSelectedPairs.clear();renderCustomerMatchAudit()});
  $('rulesCustomerAuditBulkConfirm')?.addEventListener('click',window.confirmSelectedSeparateCustomerAudits);
  $('rulesCustomerAuditBox')?.addEventListener('toggle',()=>{if($('rulesCustomerAuditBox').open)renderCustomerMatchAudit()});
  $('rulesCustomerSave')?.addEventListener('click',saveCustomerRuleFromManager);$('rulesItemSave')?.addEventListener('click',saveItemRuleFromManager);$('rulesVatSave')?.addEventListener('click',saveVatRuleFromManager);$('rulesShinsangSave')?.addEventListener('click',saveShinsangRuleFromManager);$('rulesExportBtn')?.addEventListener('click',downloadAllRulesExcel);
  $('rulesCustomerClear')?.addEventListener('click',()=>{$('rulesCustomerAlias').value='';$('rulesCustomerTarget').value=''});$('rulesItemClear')?.addEventListener('click',()=>{$('rulesItemAlias').value='';$('rulesItemTarget').value=''});$('rulesVatClear')?.addEventListener('click',()=>{$('rulesVatCustomer').value=''});$('rulesShinsangClear')?.addEventListener('click',()=>{$('rulesShinsangAlias').value='';$('rulesShinsangTarget').value=''});
  $('rulesCustomerSearch')?.addEventListener('input',()=>{ruleManagerState.customerPage=1;renderCustomerRules()});$('rulesCustomerFilter')?.addEventListener('change',()=>{ruleManagerState.customerPage=1;renderCustomerRules()});$('rulesCustomerPrev')?.addEventListener('click',()=>{ruleManagerState.customerPage--;renderCustomerRules()});$('rulesCustomerNext')?.addEventListener('click',()=>{ruleManagerState.customerPage++;renderCustomerRules()});
  $('rulesItemSearch')?.addEventListener('input',()=>{ruleManagerState.itemPage=1;renderItemRules()});$('rulesItemFilter')?.addEventListener('change',()=>{ruleManagerState.itemPage=1;renderItemRules()});$('rulesItemPrev')?.addEventListener('click',()=>{ruleManagerState.itemPage--;renderItemRules()});$('rulesItemNext')?.addEventListener('click',()=>{ruleManagerState.itemPage++;renderItemRules()});
  $('rulesVatSearch')?.addEventListener('input',renderVatRules);$('rulesVatFilter')?.addEventListener('change',renderVatRules);$('rulesShinsangSearch')?.addEventListener('input',renderShinsangRules);
  $('rulesVatCleanup')?.addEventListener('click',window.cleanupLegacyVatRules);
  renderRulesDashboard();
}


