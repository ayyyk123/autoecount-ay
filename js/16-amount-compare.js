/* js/16-amount-compare.js — 거래처 금액 비교(월매출 비교)
   구 index.html 인라인 스크립트 L4803~L5563 (실행 순서 유지용 파일) */
// ===== 거래처 금액 비교 =====
// 잔액 비교는 기존의 코드/거래처명 기준 비교를 유지합니다.
function customerCanonical(row){
  if(row.code)return 'C:'+norm(row.code);
  const maps=cloud.customerMaps||{jangki:new Map(),ecount:new Map()},r=resolveCustomer(maps,row.name);
  if(r.ok)return 'C:'+norm(r.value);
  return 'N:'+norm(row.name)
}
function aggregateCompare(rows){
  const m=new Map();
  for(const r of rows){
    const k=customerCanonical(r);
    if(!m.has(k))m.set(k,{key:k,name:r.name||r.code,code:r.code||'',amount:0,rawAmount:0,loc:r.loc,note:''});
    const x=m.get(k);x.amount+=Number(r.amount||0);x.rawAmount+=Number(r.rawAmount??r.amount??0);if(!x.name&&r.name)x.name=r.name;
  }
  return m
}
async function parseCompareFile(file,kind,loc){if(!file)return[];const p=await genericExcelObjects(file);return extractRows(p,kind,loc)}

function compareModeForInput(inputId){return String(inputId||'').startsWith('monthly')?'sales':String(inputId||'').startsWith('balance')?'balance':''}
function compareMonthFromFilename(name){const s=String(name||'');let m=/(20\d{2})[-_.]?(0[1-9]|1[0-2])(?:[-_.]?\d{2})?/.exec(s);return m?`${m[1]}-${m[2]}`:''}
function syncMonthlyCompareMonthFromFiles(){const vals=['monthlyStoreFile','monthlyWarehouseFile','monthlyEcountFile'].map(id=>compareMonthFromFilename($(id)?.files?.[0]?.name||'')).filter(Boolean);if(!vals.length)return;const unique=[...new Set(vals)];if(unique.length===1&&$('monthlyCompareMonth')){$('monthlyCompareMonth').value=unique[0];try{localStorage.setItem(MONTHLY_COMPARE_MONTH_KEY,unique[0])}catch(e){}renderMonthlySalesCompareHistory()}}
function invalidateCompareResult(inputId){
  const mode=compareModeForInput(inputId);
  if(!mode)return;
  const status=$(mode==='sales'?'monthlyCompareStatus':'balanceCompareStatus');
  if(status)status.textContent='';
  if(compareState.mode===mode){compareState={...compareState,rows:[],mode:'',meta:{}};renderCompare()}
}
window.clearCompareFile=function(inputId,e){
  if(e){e.preventDefault();e.stopPropagation()}
  const input=$(inputId);if(input)input.value='';
  updateCompareFileSelection(inputId);
  invalidateCompareResult(inputId);
}
function updateCompareFileSelection(inputId){
  const input=$(inputId),status=$(inputId+'Status'),label=$(inputId+'Label');
  if(!input||!status)return;
  const f=input.files?.[0]||null;
  if(f){
    status.innerHTML=`<span class="compareFileName" title="${escAttr(f.name)}">✓ ${esc(f.name)}</span><button type="button" class="compareFileClear" title="파일 빼기" onclick="clearCompareFile('${escAttr(inputId)}',event)">×</button>`;
    status.classList.add('selected');
    label?.classList.add('compareSelected');
  }else{
    status.textContent='선택된 파일 없음';
    status.title='';
    status.classList.remove('selected');
    label?.classList.remove('compareSelected');
  }
}
function setupCompareFileSelectionStatus(){
  const ids=['balanceStoreFile','balanceWarehouseFile','balanceEcountFile','monthlyStoreFile','monthlyWarehouseFile','monthlyEcountFile'];
  ids.forEach(id=>{
    const input=$(id);if(!input)return;
    input.addEventListener('change',()=>{invalidateCompareResult(id);updateCompareFileSelection(id);if(id.startsWith('monthly'))syncMonthlyCompareMonthFromFiles()});
    updateCompareFileSelection(id);
  });
}

function monthlyCompactName(v){
  let s=norm(v);
  try{s=s.normalize('NFKC')}catch(e){}
  return s.toLowerCase().replace(/\s+/g,'')
}
function monthlyNameVariants(v){
  const raw=norm(v);if(!raw)return[];
  const vals=new Set([raw]);
  for(const m of raw.matchAll(/\[([^\]]+)\]/g))if(norm(m[1]))vals.add(norm(m[1]));
  for(const x of [...vals])for(const p of x.split(/[\/／]/))if(norm(p))vals.add(norm(p));
  const transformed=new Set();
  for(const original of [...vals]){
    let q=norm(original);
    for(let guard=0;guard<5;guard++){
      const before=q;
      q=q.replace(/^\([^)]*년[^)]*~\)/,'').replace(/^\d{2,4}년\d{1,2}월~/,'').trim();
      q=q.replace(/^남평화-/,'').replace(/^신상마켓-/,'').replace(/^누죤-/,'').replace(/^\(A\)/i,'').trim();
      if(q===before)break;
    }
    if(q)transformed.add(q);
    const noBracket=q.replace(/\[[^\]]+\]/g,'').trim();if(noBracket)transformed.add(noBracket);
    const noTail=q.replace(/\([^()]*\)$/,'').trim();if(noTail&&noTail.length>=2)transformed.add(noTail);
    const noKnownTail=q.replace(/\((택배|법인|별도)\)$/i,'').trim();if(noKnownTail)transformed.add(noKnownTail);
  }
  for(const x of transformed)vals.add(x);
  return [...new Set([...vals].map(monthlyCompactName).filter(Boolean))]
}
function monthlyLevenshtein(a,b){
  if(a===b)return 0;
  if(Math.abs(a.length-b.length)>1)return 2;
  let prev=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++){
    const cur=[i];
    for(let j=1;j<=b.length;j++)cur[j]=Math.min(cur[j-1]+1,prev[j]+1,prev[j-1]+(a[i-1]===b[j-1]?0:1));
    prev=cur;
  }
  return prev[b.length]
}
function monthlyCustomerLocByCode(code){
  const c=(cloud.runtimeCustomers||[]).find(x=>norm(x.code)===norm(code));
  if(!c)return'';
  const g=[c.group,c.branch,c.nampyeonghwa].map(norm).join(' ');
  if(/본점|창고/.test(g))return'warehouse';
  if(/동대문점|매장|남평화/.test(g))return'store';
  return''
}
function inferMonthlyEcountLoc(row){
  const byCode=monthlyCustomerLocByCode(row.code);if(byCode)return byCode;
  const s=[row.name,row.jangki].map(norm).join(' ');
  if(/\(A\)/i.test(s))return'warehouse';
  if(/남평화|신상마켓/.test(s))return'store';
  return''
}
async function parseMonthlySourcePivot(file,loc){
  if(!file)return {rows:[],excluded:[],zeroCount:0,vatAdjustedCount:0};
  const wb=await readWb(file);let found=null;
  for(const sh of wb.SheetNames){
    const a=aoaFromSheet(wb,sh);
    for(let i=0;i<Math.min(30,a.length);i++){
      const h=(a[i]||[]).map(norm),nameI=h.findIndex(x=>x==='Row Labels'||x==='행 레이블'||x==='거래처'||x==='거래처명'),amountI=h.findIndex(x=>x==='합계'||x==='합계액'||/^합계\s*[:：]/.test(x)||x.includes('합계액'));
      if(nameI>=0&&amountI>=0){found={a,hi:i,nameI,amountI};break}
    }
    if(found)break;
  }
  if(!found)throw new Error(`${file.name}: 월매출 파일에서 거래처 열과 합계금액 열을 찾지 못했습니다. (지원: Row Labels/행 레이블/거래처 + 합계/합계액/합계 : 합계액)`);
  const rows=[],excluded=[];let zeroCount=0,vatAdjustedCount=0;
  for(const r of found.a.slice(found.hi+1)){
    const name=norm(r[found.nameI]);if(!name)continue;
    const amount=num(r[found.amountI]);if(!Number.isFinite(amount))continue;
    if(name==='<합  계>'||name==='Grand Total'||name==='총합계')continue;
    if(amount===0){zeroCount++;continue}
    if(isSampleCustomer(name)){excluded.push({name,amount,loc,reason:'S/P 샘플'});continue}
    if(name==='신상마켓(디테일)'){excluded.push({name,amount,loc,reason:'신상마켓(디테일)'});continue}
    let compareAmount=amount,vatAdjusted=false;
    if(loc==='store'&&name.startsWith('신상마켓-')){compareAmount=roundAway(amount*1.1);vatAdjusted=true;vatAdjustedCount++}
    const rr=resolveCustomer(cloud.customerMaps||{jangki:new Map(),ecount:new Map()},name);
    rows.push({name,code:rr.ok?norm(rr.value):'',rawAmount:amount,amount:compareAmount,loc,vatAdjusted,aliases:monthlyNameVariants(name)})
  }
  return {rows,excluded,zeroCount,vatAdjustedCount}
}
async function parseMonthlyEcount(file){
  if(!file)return {rows:[],zeroCount:0};
  const wb=await readWb(file);let found=null;
  for(const sh of wb.SheetNames){
    const a=aoaFromSheet(wb,sh);
    for(let i=0;i<Math.min(30,a.length);i++){
      const h=(a[i]||[]).map(norm),codeI=h.indexOf('거래처코드'),nameI=h.findIndex(x=>x==='거래처명'||x==='거래처'),sumI=h.findIndex(x=>x==='합계'||x==='합계액'||/^합계\s*[:：]/.test(x)||x.includes('합계액')),jangkiI=h.indexOf('장끼거래처명');
      if(nameI>=0&&sumI>=0){found={a,hi:i,codeI,nameI,sumI,jangkiI};break}
    }
    if(found)break;
  }
  if(!found)throw new Error(`${file.name}: 이카운트 월매출 파일에서 거래처명과 합계 열을 찾지 못했습니다. 거래처코드는 없어도 비교할 수 있습니다.`);
  const rows=[];let zeroCount=0;
  for(const r of found.a.slice(found.hi+1)){
    const code=found.codeI>=0?norm(r[found.codeI]):'',name=norm(r[found.nameI]),jangki=found.jangkiI>=0?norm(r[found.jangkiI]):'';
    if(!code&&!name&&!jangki)continue;
    const amount=num(r[found.sumI]);if(!Number.isFinite(amount))continue;
    if(amount===0){zeroCount++;continue}
    const row={code,name,jangki,amount};
    row.loc=inferMonthlyEcountLoc(row);row.aliases=[...new Set([...monthlyNameVariants(name),...monthlyNameVariants(jangki)])];
    rows.push(row)
  }
  return {rows,zeroCount}
}

/* ===== v4.42 월매출: 장끼거래처명 정확일치 우선·단독 매칭 =====
   세금계산서 발행 기준 보호:
   - 원본 장끼 거래처명과 이카운트 '장끼거래처명'이 정확히 같은 거래처가 있으면 그 거래처를 우선 잠근다.
   - 다른 이카운트 거래처가 단순히 '거래처명'만 같은 경우에는 같은 원본금액에 합산하지 않는다.
   - 단, 장끼명 정확일치 거래처와 동일한 이카운트 거래처코드(동일 거래처)가 여러 행으로 나뉜 경우에는 함께 합산 가능.
*/
function monthlyEcountIdentity(e){
  const code=norm(e?.code||'');
  if(code)return 'C:'+code;
  return 'N:'+monthlyCompactName(e?.name||'')+'|J:'+monthlyCompactName(e?.jangki||'');
}
function monthlyExactJangkiSourceIndexes(e,sources){
  const j=monthlyCompactName(e?.jangki||'');
  if(!j)return [];
  const out=[];
  (sources||[]).forEach((s,i)=>{
    if(monthlyCompactName(s?.name||'')!==j)return;
    if(e?.loc&&s?.loc&&e.loc!==s.loc)return;
    out.push(i);
  });
  return out;
}

function monthlyPairScore(e,s){
  let score=0,reason='';
  if(e.loc&&s.loc&&e.loc!==s.loc)score-=300;
  if(e.code&&s.code&&norm(e.code)===norm(s.code)){score+=1000;reason='거래처코드 일치'}
  if(monthlyCompactName(e.jangki)&&monthlyCompactName(e.jangki)===monthlyCompactName(s.name)){score+=500;reason=reason||'장끼명 정확일치'}
  const inter=e.aliases.filter(a=>s.aliases.includes(a));
  if(inter.length){score+=400+Math.min(30,Math.max(...inter.map(x=>x.length)));reason=reason||'거래처명/별칭 일치'}
  if(!inter.length){
    let bestContain=0;
    for(const a of e.aliases)for(const b of s.aliases)if(Math.min(a.length,b.length)>=3&&(a.includes(b)||b.includes(a)))bestContain=Math.max(bestContain,Math.min(a.length,b.length));
    if(bestContain){score+=200+Math.min(30,bestContain);reason=reason||'변경명/포함명 연결'}
    else{
      let fuzzy=false;
      outer:for(const a of e.aliases)for(const b of s.aliases){if(a.length>=3&&a.length<=12&&b.length>=3&&b.length<=12&&monthlyLevenshtein(a,b)<=1){fuzzy=true;break outer}}
      if(fuzzy){score+=100;reason=reason||'유사명 연결'}
    }
  }
  return {score,reason}
}
function assignMonthlyEcountRows(sources,ecountRows){
  const codeMap=new Map(),aliasMap=new Map();
  const add=(map,key,i)=>{if(!key)return;if(!map.has(key))map.set(key,new Set());map.get(key).add(i)};
  sources.forEach((s,i)=>{if(s.code)add(codeMap,norm(s.code),i);for(const a of s.aliases)add(aliasMap,a,i)});

  const assigned=new Map(),unassigned=[],ambiguous=[];
  const pushAssign=(i,e,match)=>{if(!assigned.has(i))assigned.set(i,[]);assigned.get(i).push({e,match})};

  // v4.43:
  // 거래처명으로 연결되는 행 + 장끼거래처명으로 연결되는 행을 모두 원본 거래처 금액에 합산한다.
  // 단, 세금계산서 발행 대상 거래처는 build 단계에서 '장끼거래처명 정확일치' 거래처를 우선 귀속한다.
  for(const e of ecountRows){
    let idxs=new Set();
    if(e.code&&codeMap.has(norm(e.code)))for(const i of codeMap.get(norm(e.code)))idxs.add(i);
    for(const a of e.aliases)if(aliasMap.has(a))for(const i of aliasMap.get(a))idxs.add(i);
    if(!idxs.size)idxs=new Set(sources.map((_,i)=>i));

    let candidates=[];
    for(const i of idxs){
      const m=monthlyPairScore(e,sources[i]);
      if(m.score>=100)candidates.push({i,...m});
    }
    candidates.sort((a,b)=>b.score-a.score);
    if(!candidates.length){unassigned.push(e);continue}
    if(candidates.length>1&&candidates[0].score===candidates[1].score){
      ambiguous.push({e,candidates:candidates.slice(0,4)});
      continue;
    }
    pushAssign(candidates[0].i,e,candidates[0]);
  }

  let exactJangkiPriorityCount=0;
  for(const [i,list] of assigned){
    const s=sources[i];
    if(list.some(x=>monthlyCompactName(x.e?.jangki||'')&&monthlyCompactName(x.e.jangki)===monthlyCompactName(s?.name||''))) exactJangkiPriorityCount++;
  }
  return {assigned,unassigned,ambiguous,exactJangkiPriorityCount};
}

function monthlyDistinctEcountCustomers(list){
  const map=new Map();
  for(const x of (list||[])){
    const e=x?.e||{};
    const code=norm(e.code||'');
    const name=norm(e.name||'');
    const key=code?`C:${code}`:`N:${monthlyCompactName(name)}`;
    if(!key||key==='N:')continue;
    if(!map.has(key)){
      map.set(key,{
        code,
        name,
        jangki:norm(e.jangki||''),
        amount:0,
        rows:0,
        reasons:new Set()
      });
    }
    const v=map.get(key);
    v.amount+=Number(e.amount||0);
    v.rows++;
    if(e.jangki&&!v.jangki)v.jangki=norm(e.jangki||'');
    if(x?.match?.reason)v.reasons.add(x.match.reason);
  }
  return [...map.values()].map(x=>({...x,reasons:[...x.reasons]}));
}
function monthlySplitCustomerSummary(r){
  const groups=r?.ecountCustomerGroups||[];
  if(!groups.length)return '';
  return groups.map((g,i)=>{
    const bits=[`${i+1}. ${g.name||'(거래처명 없음)'}`];
    if(g.jangki&&g.jangki!==g.name)bits.push(`장끼명 ${g.jangki}`);
    if(g.code)bits.push(`코드 ${g.code}`);
    bits.push(`${Number(g.amount||0).toLocaleString()}원`);
    return bits.join(' · ');
  }).join(' / ');
}

function buildMonthlyCompareRows(sources,ecountRows,assignResult){
  const rows=[];
  sources.forEach((s,i)=>{
    const list=assignResult.assigned.get(i)||[];
    const ecount=list.reduce((sum,x)=>sum+Number(x.e.amount||0),0);
    let status='일치';
    if(!list.length)status='원본에만 있음';
    else if(ecount!==Number(s.amount||0))status='금액불일치';

    const matchDetails=list.map(x=>({
      code:x.e.code||'',
      name:x.e.name||'',
      jangki:x.e.jangki||'',
      amount:Number(x.e.amount||0),
      reason:x.match.reason||''
    }));

    const customerGroups=monthlyDistinctEcountCustomers(list);
    const splitCustomerCount=customerGroups.length;
    const splitCustomer=splitCustomerCount>=2;

    const notes=[];
    if(s.vatAdjusted)notes.push('신상마켓 VAT 10% 포함 환산');
    if(splitCustomer){
      notes.push(`⚠ ${splitCustomerCount}개 이카운트 거래처 합산 · 분할 확인 필요`);
    }else if(list.length>1){
      notes.push(`같은 이카운트 거래처 ${list.length}행 합산`);
    }

    const reasons=[...new Set(list.map(x=>x.match.reason).filter(Boolean))];
    if(reasons.some(x=>x==='유사명 연결'))notes.push('유사명 연결');
    else if(reasons.some(x=>x==='변경명/포함명 연결'))notes.push('변경명/포함명 연결');

    rows.push({
      key:`S:${s.loc}:${s.name}`,
      name:s.name,
      // 원본 장끼의 기준코드는 그대로 보존하되,
      // 세금계산서 발행대상 이카운트 거래처는 프로그램이 결정하지 않는다.
      code:s.code||'',
      ecountName:[...new Set(matchDetails.map(m=>norm(m.name)).filter(Boolean))].join(' / '),
      ecountJangki:[...new Set(matchDetails.map(m=>norm(m.jangki)).filter(Boolean))].join(' / '),
      ecountCodes:[...new Set(matchDetails.map(m=>norm(m.code)).filter(Boolean))],
      ecountCustomerGroups:customerGroups,
      splitCustomerCount,
      splitCustomer,
      loc:s.loc,
      rawSource:Number(s.rawAmount||0),
      source:Number(s.amount||0),
      ecount:list.length?ecount:null,
      diff:(list.length?ecount:0)-Number(s.amount||0),
      status,
      note:notes.join(' · '),
      special:!!(s.vatAdjusted||splitCustomer||reasons.some(x=>x==='유사명 연결'||x==='변경명/포함명 연결')),
      matchDetails
    })
  });

  for(const e of assignResult.unassigned){
    rows.push({
      key:`E:${e.code||e.name}`,
      name:e.jangki||e.name,
      ecountName:e.name||'',
      ecountJangki:e.jangki||'',
      ecountCodes:e.code?[e.code]:[],
      ecountCustomerGroups:[{code:e.code||'',name:e.name||'',jangki:e.jangki||'',amount:Number(e.amount||0),rows:1,reasons:[]}],
      splitCustomerCount:1,
      splitCustomer:false,
      code:e.code||'',
      loc:e.loc||inferCustomerLoc('C:'+norm(e.code),e.name),
      rawSource:null,source:null,ecount:Number(e.amount||0),diff:Number(e.amount||0),
      status:'이카운트에만 있음',
      note:`이카운트: ${e.name}${e.jangki?' / 장끼 '+e.jangki:''}`,
      special:false,matchDetails:[]
    })
  }

  for(const a of assignResult.ambiguous){
    const e=a.e;
    rows.push({
      key:`A:${e.code||e.name}`,
      name:e.jangki||e.name,
      ecountName:e.name||'',
      ecountJangki:e.jangki||'',
      ecountCodes:e.code?[e.code]:[],
      ecountCustomerGroups:[{code:e.code||'',name:e.name||'',jangki:e.jangki||'',amount:Number(e.amount||0),rows:1,reasons:[]}],
      splitCustomerCount:1,
      splitCustomer:false,
      code:e.code||'',
      loc:e.loc||'',
      rawSource:null,source:null,ecount:Number(e.amount||0),diff:Number(e.amount||0),
      status:'매칭확인 필요',
      note:'동일 우선순위 후보가 여러 개라 자동연결하지 않음',
      special:false,matchDetails:[]
    })
  }
  return rows
}
async function runMonthlySalesCompare(){
  const [s,w,e]=await Promise.all([
    parseMonthlySourcePivot($('monthlyStoreFile').files[0],'store'),
    parseMonthlySourcePivot($('monthlyWarehouseFile').files[0],'warehouse'),
    parseMonthlyEcount($('monthlyEcountFile').files[0])
  ]);
  const sources=[...s.rows,...w.rows],assignResult=assignMonthlyEcountRows(sources,e.rows);
  let rows=buildMonthlyCompareRows(sources,e.rows,assignResult);
  const compareMonth=$('monthlyCompareMonth')?.value||'';
  const savedMerges=await loadMonthlyCompareMerges(compareMonth);
  rows=applyMonthlyCompareMerges(rows,savedMerges);
  const meta={
    storeCount:s.rows.length,warehouseCount:w.rows.length,ecountCount:e.rows.length,
    excludedCount:s.excluded.length+w.excluded.length,excluded:[...s.excluded,...w.excluded],
    vatAdjustedCount:s.vatAdjustedCount+w.vatAdjustedCount,sourceZeroCount:s.zeroCount+w.zeroCount,ecountZeroCount:e.zeroCount,
    exactJangkiPriorityCount:Number(assignResult.exactJangkiPriorityCount||0),
    splitCustomerCount:rows.filter(r=>r.splitCustomer).length,
    matchRuleVersion:MONTHLY_COMPARE_MATCH_RULE_VERSION,
    sourceTotal:sources.reduce((a,x)=>a+Number(x.amount||0),0),ecountTotal:e.rows.reduce((a,x)=>a+Number(x.amount||0),0),
    compareMonth,
    sourceFiles:{store:$('monthlyStoreFile')?.files?.[0]?.name||'',warehouse:$('monthlyWarehouseFile')?.files?.[0]?.name||'',ecount:$('monthlyEcountFile')?.files?.[0]?.name||''}
  };
  monthlyCompareRememberAuto(rows);
  rows.forEach((r,i)=>r._monthlyOriginalIndex=i);
  const savedAdjustments=await loadMonthlyCompareAdjustments(meta.compareMonth);
  applyMonthlyCompareAdjustments(rows,savedAdjustments);
  const savedExclusions=await loadMonthlyCompareExclusions(meta.compareMonth);
  const activeRows=[],manualExcluded=[];
  for(const r of rows){if(savedExclusions[monthlyCompareExcludeId(r)])manualExcluded.push(r);else activeRows.push(r)}
  const restoredCount=activeRows.filter(r=>r.manualAdjusted).length;
  $('monthlyCompareStatus').textContent=`비교대상 매장 ${meta.storeCount}건 · 창고 ${meta.warehouseCount}건 · 이카운트 ${meta.ecountCount}건 · 다중거래처 합산 ${Number(meta.splitCustomerCount||0)}건 · 기본제외 ${meta.excludedCount}건 · 수동제외 ${manualExcluded.length}건 · 신상마켓 VAT환산 ${meta.vatAdjustedCount}건${restoredCount?` · 저장된 수정금액 ${restoredCount}건 복원`:''}`;
  compareState={...compareState,rows:activeRows,manualExcluded,monthlyMerges:savedMerges,mode:'sales',meta,specialOpen:false};monthlyMergePickRowId='';renderCompare()
}

function balanceDateFromFileName(name){
  const m=/(20\d{2})[-_.]?(\d{2})[-_.]?(\d{2})/.exec(String(name||''));
  return m?`${m[1]}-${m[2]}-${m[3]}`:'';
}
function balanceReportEndDateFromRows(rows){
  for(const r of (rows||[]).slice(0,8)){
    const s=(r||[]).map(x=>norm(x)).filter(Boolean).join(' ');
    const m=/(20\d{2})[\/.-](\d{2})[\/.-](\d{2})\s*~\s*(20\d{2})[\/.-](\d{2})[\/.-](\d{2})/.exec(s);
    if(m)return `${m[4]}-${m[5]}-${m[6]}`;
  }
  return '';
}
function balanceMaxDate(rows,dateI){
  let max='';
  if(dateI<0)return max;
  for(const r of rows||[]){
    const d=ymd(r[dateI])||norm(r[dateI]);
    if(/^\d{4}-\d{2}-\d{2}$/.test(d)&&d>max)max=d;
  }
  return max;
}
function isBalanceShinsang(name){return /신상마켓/.test(norm(name))}
function isBalanceEcountClearing(name){
  const n=norm(name);
  return n==='(주)우리은행'||n==='은행정리'||n==='입금자명미확인';
}
function balanceNameVariants(v){
  const vals=new Set(monthlyNameVariants(v));
  let raw=norm(v);
  if(!raw)return[];
  const extras=new Set();

  // 현금영수증 보조계정은 원거래처명으로도 연결
  const noReceipt=raw.replace(/\s*현금영수증\s*$/,'').trim();
  if(noReceipt&&noReceipt!==raw)for(const x of monthlyNameVariants(noReceipt))extras.add(x);

  // 링크샵/남평화 등 보조 접두어 제거
  let q=raw;
  for(let guard=0;guard<6;guard++){
    const before=q;
    q=q.replace(/^★[^★]+★/,'').trim();
    q=q.replace(/^\([^)]*년[^)]*~[^)]*\)/,'').trim();
    q=q.replace(/^\d{2,4}년\d{1,2}월~/,'').trim();
    q=q.replace(/^남평화-/,'').replace(/^누죤-/,'').replace(/^링크샵-/,'').replace(/^\(A\)/i,'').trim();
    if(q===before)break;
  }
  if(q)for(const x of monthlyNameVariants(q))extras.add(x);

  // 마지막 괄호 안/밖도 별칭으로 사용
  const tail=/^(.*)\(([^()]*)\)$/.exec(raw);
  if(tail){
    for(const x of monthlyNameVariants(tail[1]))extras.add(x);
    for(const x of monthlyNameVariants(tail[2]))extras.add(x);
  }

  for(const x of extras)vals.add(x);
  return [...vals].filter(Boolean)
}
function resolveBalanceCustomerCode(name){
  const direct=resolveCustomer(cloud.customerMaps||{jangki:new Map(),ecount:new Map()},name);
  if(direct.ok)return {ok:true,code:norm(direct.value),reason:'저장 거래처코드'};

  const aliases=new Set(balanceNameVariants(name));
  const matches=[];
  for(const c of cloud.runtimeCustomers||[]){
    let hit=false;
    for(const part of String(c.jangkiName||'').split(',')){
      if(balanceNameVariants(part).some(a=>aliases.has(a))){hit=true;break}
    }
    if(!hit&&balanceNameVariants(c.name||'').some(a=>aliases.has(a)))hit=true;
    if(hit)matches.push(c);
  }
  const codes=[...new Set(matches.map(c=>norm(c.code)).filter(Boolean))];
  if(codes.length===1)return {ok:true,code:codes[0],reason:'저장 거래처 별칭'};
  return {ok:false,code:'',reason:''}
}
async function parseBalanceSourceSnapshot(file,loc){
  if(!file)return {rows:[],excluded:[],snapshotDate:'',zeroCount:0,sampleCount:0,shinsangCount:0};
  const wb=await readWb(file);let found=null;
  for(const sh of wb.SheetNames){
    const a=aoaFromSheet(wb,sh);
    for(let i=0;i<Math.min(20,a.length);i++){
      const h=(a[i]||[]).map(norm),
            nameI=h.indexOf('거래처명'),
            balanceI=h.indexOf('최종잔액'),
            dateI=h.indexOf('최종거래일');
      if(nameI>=0&&balanceI>=0){found={a,hi:i,nameI,balanceI,dateI};break}
    }
    if(found)break;
  }
  if(!found)throw new Error(`${file.name}: '거래처명 / 최종잔액' 열을 찾지 못했습니다.`);

  const rows=[],excluded=[];
  let zeroCount=0,sampleCount=0,shinsangCount=0;
  for(const r of found.a.slice(found.hi+1)){
    const name=norm(r[found.nameI]);if(!name||name==='<합  계>'||name==='총합계'||name==='Grand Total')continue;
    const amount=num(r[found.balanceI]);if(!Number.isFinite(amount))continue;

    if(amount===0){
      zeroCount++;excluded.push({loc,name,amount,reason:'최종잔액 0원 · 이카운트 잔액파일 미출력'});continue;
    }
    if(isSampleCustomer(name)){
      sampleCount++;excluded.push({loc,name,amount,reason:'S/P·SP 판매입력 제외 거래처'});continue;
    }
    if(isBalanceShinsang(name)){
      shinsangCount++;excluded.push({loc,name,amount,reason:'신상마켓 잔액 별도확인 · VAT/계정분리로 단순비교 제외'});continue;
    }

    const cr=resolveBalanceCustomerCode(name);
    rows.push({
      name,
      code:cr.ok?cr.code:'',
      rawAmount:amount,
      amount,
      loc,
      aliases:balanceNameVariants(name),
      codeReason:cr.reason||''
    });
  }
  const snapshotDate=balanceDateFromFileName(file.name)||balanceMaxDate(found.a.slice(found.hi+1),found.dateI);
  return {rows,excluded,snapshotDate,zeroCount,sampleCount,shinsangCount}
}
function inferBalanceEcountLoc(row,locText=''){
  const byCode=monthlyCustomerLocByCode(row.code);if(byCode)return byCode;
  const s=[locText,row.name,row.jangki].map(norm).join(' ');
  if(/남평화|신상마켓/.test(s))return'store';
  if(/\(A\)/i.test(s))return'warehouse';
  return''
}
async function parseBalanceEcountSnapshot(file){
  if(!file)return {rows:[],excluded:[],reportEndDate:'',shinsangCount:0,clearingCount:0};
  const wb=await readWb(file);let found=null,allRowsForDate=[];
  for(const sh of wb.SheetNames){
    const a=aoaFromSheet(wb,sh);
    allRowsForDate.push(...a.slice(0,8));
    for(let i=0;i<Math.min(20,a.length);i++){
      const h=(a[i]||[]).map(norm),
            codeI=h.indexOf('거래처코드'),
            nameI=h.indexOf('거래처명'),
            jangkiI=h.indexOf('장끼거래처명'),
            balanceI=h.indexOf('잔액'),
            locI=h.indexOf('창고/남평화');
      if(codeI>=0&&nameI>=0&&balanceI>=0){found={a,hi:i,codeI,nameI,jangkiI,balanceI,locI};break}
    }
    if(found)break;
  }
  if(!found)throw new Error(`${file.name}: 이카운트의 '거래처코드 / 거래처명 / 잔액' 열을 찾지 못했습니다.`);

  const rows=[],excluded=[];
  let shinsangCount=0,clearingCount=0;
  for(const r of found.a.slice(found.hi+1)){
    const code=norm(r[found.codeI]),
          name=norm(r[found.nameI]),
          jangki=found.jangkiI>=0?norm(r[found.jangkiI]):'',
          locText=found.locI>=0?norm(r[found.locI]):'';
    if(!code&&!name&&!jangki)continue;
    const amount=num(r[found.balanceI]);if(!Number.isFinite(amount)||amount===0)continue;

    if(isBalanceShinsang(name)||isBalanceShinsang(jangki)){
      shinsangCount++;excluded.push({loc:'store',name:name||jangki,amount,reason:'신상마켓 잔액 별도확인 · VAT/계정분리로 단순비교 제외'});continue;
    }
    if(isBalanceEcountClearing(name)){
      clearingCount++;excluded.push({loc:'',name,amount,reason:'이카운트 정리계정 · 장끼 거래처 잔액 비교 제외'});continue;
    }

    const master=(cloud.runtimeCustomers||[]).find(c=>norm(c.code)===code);
    const aliases=new Set([
      ...balanceNameVariants(name),
      ...balanceNameVariants(jangki),
      ...balanceNameVariants(master?.name||''),
      ...balanceNameVariants(master?.jangkiName||'')
    ]);
    for(const part of String(jangki||'').split(',')){
      for(const a of balanceNameVariants(part))aliases.add(a);
    }
    const row={code,name,jangki,amount,locText};
    row.loc=inferBalanceEcountLoc(row,locText);
    row.aliases=[...aliases].filter(Boolean);
    rows.push(row)
  }
  return {
    rows,excluded,
    reportEndDate:balanceReportEndDateFromRows(allRowsForDate),
    shinsangCount,clearingCount
  }
}
function groupBalanceSourceRows(rows){
  const m=new Map();
  for(const r of rows){
    const key=r.code?`${r.loc}|C:${norm(r.code)}`:`${r.loc}|N:${monthlyCompactName(r.name)}`;
    if(!m.has(key))m.set(key,{
      key,name:r.name,code:r.code||'',loc:r.loc,amount:0,rawAmount:0,
      aliases:[],members:[],codeReason:r.codeReason||''
    });
    const x=m.get(key);
    x.amount+=Number(r.amount||0);
    x.rawAmount+=Number(r.rawAmount||0);
    x.members.push({name:r.name,amount:Number(r.amount||0)});
    x.aliases=[...new Set([...x.aliases,...(r.aliases||[])])];
    if(!x.code&&r.code)x.code=r.code;
  }
  return [...m.values()]
}
function buildBalanceCompareRows(sources,ecountRows,assignResult){
  const rows=[];
  sources.forEach((s,i)=>{
    const list=assignResult.assigned.get(i)||[];
    const ecount=list.reduce((sum,x)=>sum+Number(x.e.amount||0),0);
    let status='일치';
    if(!list.length)status='원본에만 있음';
    else if(ecount!==Number(s.amount||0))status='금액불일치';

    const notes=[];
    if((s.members||[]).length>1){
      notes.push(`원본 ${s.members.length}행 합산: ${s.members.map(x=>`${x.name} ${Number(x.amount).toLocaleString()}`).join(' + ')}`);
    }
    if(list.length>1){
      notes.push(`이카운트 ${list.length}행 합산: ${list.map(x=>`${x.e.jangki||x.e.name} ${Number(x.e.amount||0).toLocaleString()}`).join(' + ')}`);
    }
    const reasons=[...new Set(list.map(x=>x.match.reason).filter(Boolean))];
    if(reasons.some(x=>x==='유사명 연결'))notes.push('유사명 연결');
    else if(reasons.some(x=>x==='변경명/포함명 연결'))notes.push('변경명/포함명 연결');
    else if(reasons.some(x=>x==='거래처명/별칭 일치')&&s.codeReason==='저장 거래처 별칭')notes.push('저장 거래처 별칭 연결');

    const matchDetails=list.map(x=>({
      code:x.e.code||'',
      name:x.e.name||'',
      jangki:x.e.jangki||'',
      amount:Number(x.e.amount||0),
      reason:x.match.reason||''
    }));
    rows.push({
      key:`B:${s.key}`,
      name:(s.members||[]).length>1?`${s.name} 외 ${(s.members||[]).length-1}건`:s.name,
      code:s.code||'',loc:s.loc,
      rawSource:Number(s.rawAmount||0),source:Number(s.amount||0),
      ecount:list.length?ecount:null,
      diff:(list.length?ecount:0)-Number(s.amount||0),
      status,note:notes.join(' · '),
      special:notes.length>0,
      matchDetails,
      sourceDetails:s.members||[]
    })
  });

  for(const e of assignResult.unassigned){
    rows.push({
      key:`BE:${e.code||e.name}`,name:e.jangki||e.name,code:e.code||'',
      loc:e.loc||inferBalanceEcountLoc(e,e.locText||''),
      rawSource:null,source:null,ecount:Number(e.amount||0),diff:Number(e.amount||0),
      status:'이카운트에만 있음',
      note:`이카운트: ${e.name}${e.jangki?' / 장끼 '+e.jangki:''}`,
      special:false,matchDetails:[]
    })
  }
  for(const a of assignResult.ambiguous){
    const e=a.e;
    const candidateNames=a.candidates.map(x=>sources[x.i]?.name).filter(Boolean).slice(0,4);
    rows.push({
      key:`BA:${e.code||e.name}`,name:e.jangki||e.name,code:e.code||'',loc:e.loc||'',
      rawSource:null,source:null,ecount:Number(e.amount||0),diff:Number(e.amount||0),
      status:'매칭확인 필요',
      note:`동일 우선순위 후보가 여러 개${candidateNames.length?': '+candidateNames.join(', '):''}`,
      special:false,matchDetails:[]
    })
  }
  return rows
}
function balanceDateWarningText(storeDate,warehouseDate,ecountDate){
  const dates=[storeDate,warehouseDate].filter(Boolean);
  const sourceDate=dates.length&&dates.every(x=>x===dates[0])?dates[0]:(dates.length?dates.join(' / '):'');
  if(!sourceDate||!ecountDate||sourceDate===ecountDate)return '';
  return `기준일 불일치 · 매장/창고 ${sourceDate} · 이카운트 ${ecountDate}`;
}
async function runBalanceCompare(){
  const [s,w,e]=await Promise.all([
    parseBalanceSourceSnapshot($('balanceStoreFile').files[0],'store'),
    parseBalanceSourceSnapshot($('balanceWarehouseFile').files[0],'warehouse'),
    parseBalanceEcountSnapshot($('balanceEcountFile').files[0])
  ]);

  const dateWarning=balanceDateWarningText(s.snapshotDate,w.snapshotDate,e.reportEndDate);
  if(dateWarning){
    const ok=confirm(
      `[잔액 비교 기준일 확인]\n\n${dateWarning}\n\n기준일이 다르면 정상 거래도 불일치로 나올 수 있습니다.\n그래도 비교를 계속할까요?`
    );
    if(!ok){
      $('balanceCompareStatus').textContent=dateWarning+' · 비교 중단';
      return;
    }
  }

  const sources=groupBalanceSourceRows([...s.rows,...w.rows]);
  const assignResult=assignMonthlyEcountRows(sources,e.rows);
  const rows=buildBalanceCompareRows(sources,e.rows,assignResult);
  const excluded=[...s.excluded,...w.excluded,...e.excluded];
  const meta={
    storeCount:s.rows.length,
    warehouseCount:w.rows.length,
    ecountCount:e.rows.length,
    excludedCount:excluded.length,
    excluded,
    sourceZeroCount:s.zeroCount+w.zeroCount,
    sampleExcludedCount:s.sampleCount+w.sampleCount,
    shinsangExcludedCount:s.shinsangCount+w.shinsangCount+e.shinsangCount,
    ecountClearingExcludedCount:e.clearingCount,
    sourceTotal:sources.reduce((a,x)=>a+Number(x.amount||0),0),
    ecountTotal:e.rows.reduce((a,x)=>a+Number(x.amount||0),0),
    storeDate:s.snapshotDate||'',
    warehouseDate:w.snapshotDate||'',
    ecountDate:e.reportEndDate||'',
    dateWarning
  };

  const parts=[
    `비교대상 매장 ${meta.storeCount}건`,
    `창고 ${meta.warehouseCount}건`,
    `이카운트 ${meta.ecountCount}건`,
    `비교제외 ${meta.excludedCount}건`,
    `S/P·SP ${meta.sampleExcludedCount}건`,
    `0원 ${meta.sourceZeroCount}건`,
    `신상마켓 ${meta.shinsangExcludedCount}건`
  ];
  if(meta.ecountClearingExcludedCount)parts.push(`정리계정 ${meta.ecountClearingExcludedCount}건`);
  if(dateWarning)parts.push(`⚠ ${dateWarning}`);
  $('balanceCompareStatus').textContent=parts.join(' · ');

  compareState={...compareState,rows,mode:'balance',meta,specialOpen:false};
  renderCompare()
}
async function runCompare(mode){
  try{
    if(selectedFiles.customer.length)await buildRuntimeCustomerMaps();
    const ids=mode==='balance'?['balanceStoreFile','balanceWarehouseFile','balanceEcountFile']:['monthlyStoreFile','monthlyWarehouseFile','monthlyEcountFile'];
    if(ids.some(id=>!$(id)?.files?.[0]))throw new Error('비교에 필요한 파일 3개를 모두 선택해 주세요.');
    if(mode==='sales')await runMonthlySalesCompare();else await runBalanceCompare();
  }catch(e){alert(e.message||e)}
}
function inferCustomerLoc(key,name){
  const code=key.startsWith('C:')?key.slice(2):'',c=(cloud.runtimeCustomers||[]).find(x=>norm(x.code)===norm(code)||norm(x.name)===norm(name));
  const b=norm(c?.branch||'')+' '+norm(c?.group||'');
  if(/창고|본점/.test(b))return'warehouse';
  if(/매장|동대문점|남평화/.test(b))return'store';
  return''
}


