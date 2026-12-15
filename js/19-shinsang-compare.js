/* js/19-shinsang-compare.js — 신상마켓 입금 · 매출 공급가액 비교
   구 index.html 인라인 스크립트 L6437~L6895 (실행 순서 유지용 파일) */
// ===== 신상마켓 입금 · 매출 공급가액 비교 v3.44 =====
function shinsangCompact(v){
  let s=norm(v);try{s=s.normalize('NFKC')}catch(e){}
  return s.toLowerCase().replace(/[^0-9a-z가-힣]/gi,'');
}
function shinsangStripPrefix(v){
  let s=norm(v);try{s=s.normalize('NFKC')}catch(e){}
  for(let i=0;i<5;i++){
    const before=s;
    s=s.replace(/^남평화\s*[-_:·]?\s*/i,'')
       .replace(/^신상마켓\s*[-_:·]?\s*/i,'')
       .replace(/^신마\s*[-_:·]?\s*/i,'')
       .trim();
    if(s===before)break;
  }
  return s;
}
function shinsangNameVariants(v){
  const raw=shinsangStripPrefix(v);if(!raw)return[];
  const vals=new Set([raw]);
  const tail=/^(.*)\(([^()]*)\)$/.exec(raw);
  if(tail){if(norm(tail[1]))vals.add(norm(tail[1]));if(norm(tail[2]))vals.add(norm(tail[2]));}
  const noTrailingEng=raw.replace(/[A-Za-z]+$/,'').trim();if(noTrailingEng&&noTrailingEng!==raw)vals.add(noTrailingEng);
  const noTrailingKor=raw.replace(/[가-힣]+$/,'').trim();if(noTrailingKor&&noTrailingKor!==raw)vals.add(noTrailingKor);
  const out=new Set();for(const x of vals){const k=shinsangCompact(x);if(k)out.add(k)}
  return [...out];
}
function shinsangIsSalesName(name,jangki,sheetName=''){
  return /신상마켓/i.test([name,jangki,sheetName].map(norm).join(' '));
}
function shinsangIsDepositRow(desc,name,code){
  const s=[desc,name].map(norm).join(' ');
  if(/^신마/i.test(norm(desc)))return true;
  if(/신상마켓/i.test(s))return true;
  if(code){const c=(cloud.runtimeCustomers||[]).find(x=>norm(x.code)===norm(code));if(c&&/신상마켓/i.test([c.name,c.jangkiName].join(' ')))return true;}
  return false;
}
function shinsangFindHeader(rows,type){
  for(let i=0;i<Math.min(rows.length,35);i++){
    const h=(rows[i]||[]).map(norm);
    if(type==='sales'&&h.includes('거래처명')&&h.includes('공급가액'))return i;
    if(type==='deposit'&&h.includes('기재내용')&&h.includes('입금'))return i;
  }
  return -1;
}
async function parseShinsangSalesFiles(files){
  const grouped=new Map();let foundSheets=0,sourceRows=0;
  for(const file of files||[]){
    const wb=await readWb(file);
    for(const sh of wb.SheetNames){
      const a=aoaFromSheet(wb,sh),hi=shinsangFindHeader(a,'sales');if(hi<0)continue;foundSheets++;
      const h=a[hi].map(norm),codeI=h.indexOf('거래처코드'),nameI=h.indexOf('거래처명'),jangkiI=h.indexOf('장끼거래처명'),supI=h.indexOf('공급가액');
      for(const r of a.slice(hi+1)){
        const code=codeI>=0?norm(r[codeI]):'',name=norm(r[nameI]),jangki=jangkiI>=0?norm(r[jangkiI]):'',amount=Math.round(num(r[supI]));
        if(!name&&!code)continue;if(!shinsangIsSalesName(name,jangki,sh))continue;sourceRows++;
        const aliases=[...new Set([...shinsangNameVariants(name),...shinsangNameVariants(jangki)])];
        const key=code?'C:'+code:'N:'+(aliases[0]||shinsangCompact(name));
        if(!grouped.has(key))grouped.set(key,{key,code,name,jangki,amount:0,aliases:new Set(),members:[]});
        const x=grouped.get(key);x.amount+=amount;x.members.push({name,jangki,amount});for(const al of aliases)x.aliases.add(al);if(!x.name&&name)x.name=name;if(!x.jangki&&jangki)x.jangki=jangki;
      }
    }
  }
  if(!foundSheets)throw new Error('신상마켓 매출자료에서 `거래처명 / 공급가액` 열을 찾지 못했습니다.');
  return {rows:[...grouped.values()].map(x=>({...x,amount:Math.round(x.amount),aliases:[...x.aliases]})),sourceRows,foundSheets};
}
async function parseShinsangDepositFiles(files){
  const rows=[];let foundSheets=0,sourceRows=0;
  for(const file of files||[]){
    const wb=await readWb(file);
    for(const sh of wb.SheetNames){
      const a=aoaFromSheet(wb,sh),hi=shinsangFindHeader(a,'deposit');if(hi<0)continue;foundSheets++;
      const h=a[hi].map(norm),descI=h.indexOf('기재내용'),amtI=h.indexOf('입금'),nameI=h.indexOf('거래처명'),codeI=h.indexOf('거래처코드');
      for(const r of a.slice(hi+1)){
        const desc=norm(r[descI]),amount=Math.round(num(r[amtI])),name=nameI>=0?norm(r[nameI]):'',code=codeI>=0?norm(r[codeI]):'';
        if(!desc&&!name&&!code)continue;if(!amount)continue;if(!shinsangIsDepositRow(desc,name,code))continue;sourceRows++;
        rows.push({id:`D${rows.length+1}`,desc,amount,name,code,aliasKey:shinsangCompact(desc),aliases:[...new Set([...shinsangNameVariants(desc),...shinsangNameVariants(name)])]});
      }
    }
  }
  if(!foundSheets)throw new Error('신상마켓 입금자료에서 `기재내용 / 입금` 열을 찾지 못했습니다.');
  return {rows,sourceRows,foundSheets};
}

/* ===== v4.41 신상마켓 전 거래처 검색형 영구매칭 ===== */
function shinsangMasterCustomers(){
  const src=(cloud.runtimeCustomers?.length?cloud.runtimeCustomers:(cloud.customers||[]));
  return src.filter(c=>{
    if(c?.use&&norm(c.use)!=='YES')return false;
    return shinsangIsSalesName(c?.name||'',c?.jangkiName||'');
  }).slice().sort((a,b)=>norm(a.name||a.jangkiName).localeCompare(norm(b.name||b.jangkiName),'ko'));
}
function shinsangMasterChoiceText(c){
  const name=norm(c?.name||''),jangki=norm(c?.jangkiName||''),code=norm(c?.code||'');
  const bits=[];
  if(name)bits.push(name);
  if(jangki&&jangki!==name)bits.push(jangki);
  if(code)bits.push(code);
  return bits.join(' · ');
}
function shinsangFindMasterCustomer(v){
  const q=norm(v);if(!q)return null;
  const compact=shinsangCompact(q),all=shinsangMasterCustomers();
  let x=all.find(c=>norm(c.code)===q||norm(c.name)===q||norm(c.jangkiName)===q||shinsangMasterChoiceText(c)===q);
  if(x)return x;
  x=all.find(c=>shinsangCompact(c.code)===compact||shinsangCompact(c.name)===compact||shinsangCompact(c.jangkiName)===compact||shinsangCompact(shinsangMasterChoiceText(c))===compact);
  return x||null;
}
function shinsangMasterCustomerByCode(code){
  code=norm(code);if(!code)return null;
  return shinsangMasterCustomers().find(c=>norm(c.code)===code)||null;
}
function shinsangMasterDatalistHtml(){
  return shinsangMasterCustomers().map(c=>`<option value="${escAttr(shinsangMasterChoiceText(c))}"></option>`).join('');
}

function shinsangSalesIndex(sales){
  const codeMap=new Map(),aliasMap=new Map();
  const add=(m,k,i)=>{if(!k)return;if(!m.has(k))m.set(k,new Set());m.get(k).add(i)};
  sales.forEach((s,i)=>{if(s.code)add(codeMap,norm(s.code),i);for(const a of s.aliases||[])add(aliasMap,a,i)});
  return {codeMap,aliasMap};
}
function shinsangUniqueIndex(set){return set&&set.size===1?[...set][0]:-1}
function shinsangResolveDeposit(dep,sales,index){
  const saved=shinsangDepositAliases.get(dep.aliasKey);
  if(saved?.code){
    const i=sales.findIndex(x=>norm(x.code)===norm(saved.code));
    if(i>=0)return {i,reason:'저장된 입금명 매칭'};
    const target=shinsangMasterCustomerByCode(saved.code)||{code:saved.code||'',name:saved.name||'',jangkiName:saved.jangkiName||''};
    return {i:-1,reason:'저장된 영구매칭 · 당월 매출 없음',savedTarget:target,savedMatch:true};
  }
  if(dep.code){const i=shinsangUniqueIndex(index.codeMap.get(norm(dep.code)));if(i>=0)return {i,reason:'거래처코드 일치'};}
  const candidate=new Set();for(const a of dep.aliases||[])if(index.aliasMap.has(a))for(const i of index.aliasMap.get(a))candidate.add(i);
  if(candidate.size===1)return {i:[...candidate][0],reason:dep.name?'거래처명 일치':'신마+거래처명 일치'};
  if(!candidate.size){
    const loose=new Set();
    for(let i=0;i<sales.length;i++)for(const a of dep.aliases||[])for(const b of sales[i].aliases||[]){if(Math.min(a.length,b.length)>=3&&(a.includes(b)||b.includes(a))){loose.add(i);break}}
    if(loose.size===1)return {i:[...loose][0],reason:'포함명 자동연결'};
  }
  return {i:-1,reason:candidate.size>1?'동일명 후보 여러 개':'매칭 필요'};
}
function shinsangReviewKey(r){
  if(!r)return'';
  if(r.type==='sales')return safeId(`sales|${norm(r.code)||shinsangCompact(r.name||r.jangki||r.key)}`);
  const d=r.dep||r.deposits?.[0]||{};return safeId(`deposit|${shinsangCompact(d.desc||r.name||r.key)}|${norm(d.code)}|${Number(d.amount||r.deposit||0)}`);
}
function shinsangReviewFor(r){const k=shinsangReviewKey(r);return (shinsangCompareState.reviews||{})[k]||{key:k,done:false,memo:'',confirmedAmount:null}}
function shinsangReviewsFromHistory(month){
  const h=shinsangCompareHistoryByMonth(month),out={};
  for(const x of (h?.reviews||[])){
    if(!x?.key)continue;
    const raw=x.confirmedAmount;
    out[x.key]={key:x.key,done:!!x.done,memo:String(x.memo||''),confirmedAmount:(raw===null||raw===undefined||raw==='')?null:Number(raw),updatedAtMs:Number(x.updatedAtMs||0)};
  }
  return out;
}
function applyShinsangSavedReviews(month){shinsangCompareState.reviews=shinsangReviewsFromHistory(month)}
function shinsangHasManualConfirmedAmount(r){const rv=shinsangReviewFor(r),v=rv.confirmedAmount;return v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v))}
function shinsangConfirmedAmountFor(r){
  if(shinsangHasManualConfirmedAmount(r))return Number(shinsangReviewFor(r).confirmedAmount);
  if(r?.type==='sales'&&r?.status==='일치')return Number(r.sales||0);
  return null;
}
function shinsangReviewComplete(r){return r?.status==='일치'||(!!shinsangReviewFor(r).done&&shinsangHasManualConfirmedAmount(r))}
function shinsangReviewSnapshot(){return Object.values(shinsangCompareState.reviews||{}).filter(x=>x&&(x.done||String(x.memo||'').trim()||(x.confirmedAmount!==null&&x.confirmedAmount!==undefined&&x.confirmedAmount!==''))).map(x=>({key:x.key,done:!!x.done,memo:String(x.memo||''),confirmedAmount:(x.confirmedAmount===null||x.confirmedAmount===undefined||x.confirmedAmount==='')?null:Number(x.confirmedAmount),updatedAtMs:Number(x.updatedAtMs||Date.now())}))}
async function persistShinsangReviews(){
  const month=$('shinsangCompareMonth')?.value||'';if(!user||!/^[0-9]{4}-[0-9]{2}$/.test(month))return;
  const reviews=shinsangReviewSnapshot();
  await userCol('shinsangCompareHistory').doc(month).set({month,reviews,confirmed:false,reviewUpdatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
  const idx=(shinsangCompareHistory||[]).findIndex(x=>x.month===month);const current={...(idx>=0?shinsangCompareHistory[idx]:{}),month,reviews,confirmed:false};
  if(idx>=0)shinsangCompareHistory[idx]=current;else shinsangCompareHistory.push(current);
  renderShinsangCompareHistory();
}
async function updateShinsangReview(key,patch){
  if(!shinsangCompareState.reviews)shinsangCompareState.reviews={};
  const cur=shinsangCompareState.reviews[key]||{key,done:false,memo:'',confirmedAmount:null};shinsangCompareState.reviews[key]={...cur,...patch,key,updatedAtMs:Date.now()};
  renderShinsangCompare();
  try{await persistShinsangReviews()}catch(e){console.warn('신상마켓 확인상태 저장 실패',e);$('shinsangCompareStatus').innerHTML=`<span class="bad">확인상태 저장 실패: ${esc(e.message||e)}</span>`}
}
function shinsangUnresolvedRows(){return (shinsangCompareState.rows||[]).filter(r=>r.status!=='일치'&&!shinsangReviewComplete(r))}
function rebuildShinsangCompareRows(){
  const sales=shinsangCompareState.sales||[],deps=shinsangCompareState.deposits||[],idx=shinsangSalesIndex(sales),assigned=new Map(),unmatched=[];
  for(const d of deps){
    const m=shinsangResolveDeposit(d,sales,idx);
    if(m.i>=0){
      if(!assigned.has(m.i))assigned.set(m.i,[]);
      assigned.get(m.i).push({...d,matchReason:m.reason});
    }else{
      unmatched.push({...d,matchReason:m.reason,savedTarget:m.savedTarget||null,savedMatch:!!m.savedMatch});
    }
  }
  const rows=[];
  sales.forEach((x,i)=>{
    const ds=assigned.get(i)||[],depTotal=ds.reduce((a,b)=>a+Number(b.amount||0),0),diff=depTotal-Number(x.amount||0);
    const status=depTotal===0?'입금없음':diff===0?'일치':'금액불일치';
    rows.push({type:'sales',key:x.key,code:x.code,name:x.name,jangki:x.jangki,sales:Number(x.amount||0),deposit:depTotal,diff,status,deposits:ds,reason:[...new Set(ds.map(d=>d.matchReason).filter(Boolean))].join(', ')});
  });
  for(const d of unmatched){
    const t=d.savedTarget||null,status=d.savedMatch?'당월 매출없음':'입금 매칭필요';
    rows.push({type:'unmatched',key:'U:'+d.id,code:t?.code||d.code||'',name:t?.name||d.name||'',jangki:t?.jangkiName||'',sales:null,deposit:Number(d.amount||0),diff:Number(d.amount||0),status,deposits:[d],reason:d.matchReason||'매칭 필요',dep:d,savedTarget:t,savedMatch:!!d.savedMatch});
  }
  rows.sort((a,b)=>{const rank={'입금 매칭필요':0,'당월 매출없음':1,'금액불일치':2,'입금없음':3,'일치':4};return (rank[a.status]??9)-(rank[b.status]??9)||Math.abs(Number(b.diff||0))-Math.abs(Number(a.diff||0))||norm(a.name).localeCompare(norm(b.name),'ko')});
  shinsangCompareState.rows=rows;renderShinsangCompare();
}
function shinsangStatusBadge(status){const cls=status==='일치'?'ok':(status==='입금 매칭필요'||status==='당월 매출없음')?'warn':'bad';return `<span class="shinsangBadge ${cls}">${esc(status)}</span>`}
function shinsangRowVisible(r){
  const f=shinsangCompareState.filter||'mismatch',review=shinsangReviewFor(r),complete=shinsangReviewComplete(r);
  if(f==='mismatch'&&(r.status==='일치'||complete))return false;
  if(f==='reviewed'&&!complete)return false;
  if(f==='match'&&r.status!=='일치')return false;
  if(f==='amount'&&r.status!=='금액불일치')return false;
  if(f==='missing'&&r.status!=='입금없음')return false;
  if(f==='unmatched'&&r.status!=='입금 매칭필요')return false;
  const q=shinsangCompact(shinsangCompareState.search);if(!q)return true;
  return shinsangCompact([r.code,r.name,r.jangki,...(r.deposits||[]).map(x=>x.desc),review.memo,shinsangConfirmedAmountFor(r)].join(' ')).includes(q);
}
function renderShinsangCompare(){
  const sum=$('shinsangCompareSummary'),table=$('shinsangCompareTable'),count=$('shinsangCompareCount');if(!sum||!table)return;
  const rows=shinsangCompareState.rows||[],salesRows=rows.filter(r=>r.type==='sales'),unmatched=rows.filter(r=>r.type==='unmatched');
  const totalSales=salesRows.reduce((a,b)=>a+Number(b.sales||0),0),totalDep=salesRows.reduce((a,b)=>a+Number(b.deposit||0),0),diff=totalDep-totalSales,matched=salesRows.filter(r=>r.status==='일치').length;
  const problemRows=rows.filter(r=>r.status!=='일치'),reviewed=problemRows.filter(r=>shinsangReviewComplete(r)).length,unresolved=problemRows.length-reviewed;
  const finalAmounts=rows.map(r=>shinsangConfirmedAmountFor(r)).filter(v=>v!==null),confirmedTotal=finalAmounts.reduce((a,b)=>a+Number(b||0),0);
  if($('confirmShinsangCompareBtn'))$('confirmShinsangCompareBtn').disabled=!rows.length||unresolved>0;
  sum.innerHTML=rows.length?`<div><small>매출 공급가액</small><b>${totalSales.toLocaleString()}원</b></div><div><small>연결된 입금합계</small><b>${totalDep.toLocaleString()}원</b></div><div><small>전체 차이</small><b class="${diff===0?'ok':'bad'}">${diff.toLocaleString()}원</b></div><div><small>최종 확정금액</small><b>${confirmedTotal.toLocaleString()}원</b><div class="small">${finalAmounts.length.toLocaleString()}건 입력/자동</div></div><div><small>확인필요</small><b class="${unresolved?'bad':'ok'}">${unresolved.toLocaleString()}건${reviewed?` · 완료 ${reviewed.toLocaleString()}`:''}</b></div>`:'';
  const visible=rows.filter(shinsangRowVisible);if(count)count.textContent=rows.length?`표시 ${visible.length.toLocaleString()} / ${rows.length.toLocaleString()} · 미완료 ${unresolved.toLocaleString()}`:'';
  document.querySelectorAll('[data-shinsang-filter]').forEach(b=>b.classList.toggle('active',b.dataset.shinsangFilter===shinsangCompareState.filter));
  if(!rows.length){table.innerHTML='<div class="jobEmpty">매출액/입금내역 파일을 넣고 비교해 주세요.</div>';return}
  let h='<table class="shinsangTable"><thead><tr><th>상태</th><th>거래처</th><th>거래처코드</th><th>매출 공급가액</th><th>입금합계</th><th>차이</th><th>최종 확정금액</th><th>입금 기재내용</th><th>연결근거 / 매칭</th><th>확인완료</th><th>메모</th></tr></thead><tbody>';
  for(const r of visible){
    const review=shinsangReviewFor(r),key=shinsangReviewKey(r),desc=(r.deposits||[]).map(d=>`${d.desc||'(기재내용 없음)'} ${Number(d.amount||0).toLocaleString()}원`).join(' + '),confirmedAmount=shinsangConfirmedAmountFor(r),complete=shinsangReviewComplete(r);
    let action=esc(r.reason||'');
    if(r.status==='입금 매칭필요'||r.status==='당월 매출없음'){
      const dep=r.dep||r.deposits?.[0],saved=r.savedTarget||null;
      const current=saved?shinsangMasterChoiceText(saved):'';
      action=`<div class="shinsangMap">
        <input id="shinsangMap_${escAttr(dep.id)}" class="shinsangMapSearch" type="text" list="shinsangMasterCustomerList" value="${escAttr(current)}" placeholder="신상마켓 거래처명/장끼명/코드 검색">
        <button class="btn light" type="button" onclick="saveShinsangDepositAlias('${escAttr(dep.id)}')">${saved?'매칭변경':'영구매칭'}</button>
        <div class="shinsangMapHint">${saved?`현재 영구매칭: ${esc(saved.name||saved.jangkiName||saved.code)} · 당월 매출 없음`:`전 신상마켓 거래처 ${shinsangMasterCustomers().length.toLocaleString()}곳에서 검색`}</div>
      </div>`;
    }
    const reviewCell=r.status==='일치'?'<span class="shinsangBadge ok">자동일치</span>':`<label class="shinsangReviewCheck"><input type="checkbox" data-shinsang-review-check="${escAttr(key)}" ${review.done?'checked':''}>확인완료</label>${complete?'<div class="shinsangReviewSaved">✓ 저장됨</div>':review.done&&!shinsangHasManualConfirmedAmount(r)?'<div class="shinsangAmountNeed">확정금액 입력필요</div>':''}`;
    const memoCell=r.status==='일치'?'<span class="small">-</span>':`<input class="shinsangReviewMemo" type="text" data-shinsang-review-memo="${escAttr(key)}" value="${escAttr(review.memo||'')}" placeholder="확인내용 / 수정내용 메모">`;
    const amountValue=confirmedAmount===null?'':String(Number(confirmedAmount));
    const amountHint=r.status==='일치'&&!shinsangHasManualConfirmedAmount(r)?'<div class="shinsangAutoAmount">매출액 자동확정</div>':'';
    const amountCell=`<input class="shinsangConfirmedAmount" type="text" inputmode="numeric" data-shinsang-confirmed-amount="${escAttr(key)}" data-shinsang-auto-amount="${r.status==='일치'?String(Number(r.sales||0)):''}" value="${escAttr(amountValue)}" placeholder="확정금액">${amountHint}`;
    h+=`<tr class="${complete&&r.status!=='일치'?'reviewDone':''}"><td>${shinsangStatusBadge(r.status)}</td><td><b>${esc(r.name||'(매칭 전 입금)')}</b>${r.jangki&&r.jangki!==r.name?`<div class="small">${esc(r.jangki)}</div>`:''}</td><td>${esc(r.code||'')}</td><td class="shinsangMoney">${r.sales==null?'':Number(r.sales).toLocaleString()}</td><td class="shinsangMoney">${Number(r.deposit||0).toLocaleString()}</td><td class="shinsangMoney ${Number(r.diff||0)===0?'ok':'bad'}">${Number(r.diff||0).toLocaleString()}</td><td class="shinsangReviewCell">${amountCell}</td><td class="shinsangDesc">${esc(desc)}</td><td>${action}</td><td class="shinsangReviewCell">${reviewCell}</td><td>${memoCell}</td></tr>`;
  }
  h+='</tbody></table>';h+=`<datalist id="shinsangMasterCustomerList">${shinsangMasterDatalistHtml()}</datalist>`;table.innerHTML=h;
  table.querySelectorAll('[data-shinsang-review-check]').forEach(el=>el.addEventListener('change',()=>{
    const key=el.dataset.shinsangReviewCheck,row=(shinsangCompareState.rows||[]).find(r=>shinsangReviewKey(r)===key);
    if(el.checked&&row&&!shinsangHasManualConfirmedAmount(row)){
      el.checked=false;alert('확인완료 전에 이 거래처의 최종 확정금액을 입력해 주세요.');
      table.querySelector(`[data-shinsang-confirmed-amount="${CSS.escape(key)}"]`)?.focus();return;
    }
    updateShinsangReview(key,{done:!!el.checked});
  }));
  table.querySelectorAll('[data-shinsang-review-memo]').forEach(el=>el.addEventListener('change',()=>updateShinsangReview(el.dataset.shinsangReviewMemo,{memo:el.value||''})));
  table.querySelectorAll('[data-shinsang-confirmed-amount]').forEach(el=>el.addEventListener('change',()=>{
    const key=el.dataset.shinsangConfirmedAmount,raw=String(el.value||'').replace(/[^0-9-]/g,'');
    if(raw===''||raw==='-'){updateShinsangReview(key,{confirmedAmount:null});return}
    const amount=Number(raw);if(!Number.isFinite(amount)){alert('확정금액을 숫자로 입력해 주세요.');return}
    updateShinsangReview(key,{confirmedAmount:Math.round(amount)});
  }));
}

async function loadShinsangDepositAliases(){
  shinsangDepositAliases=new Map();if(!user){renderRulesDashboard();return;}
  try{const snap=await userCol('shinsangDepositAliases').get();for(const d of snap.docs){const x=d.data()||{};if(x.aliasKey)shinsangDepositAliases.set(norm(x.aliasKey),x)}}catch(e){console.warn('신상마켓 입금명 매칭 불러오기 실패',e)}
  renderRulesDashboard();
}
window.saveShinsangDepositAlias=async function(depId){
  try{
    if(!user)throw new Error('로그인이 필요합니다.');
    const dep=(shinsangCompareState.deposits||[]).find(x=>x.id===depId);if(!dep)throw new Error('입금내역을 찾지 못했습니다.');
    const input=$('shinsangMap_'+depId),value=norm(input?.value||'');if(!value)throw new Error('연결할 신상마켓 거래처를 검색해서 선택해 주세요.');
    const target=shinsangFindMasterCustomer(value);if(!target)throw new Error('전체 신상마켓 거래처 목록에서 일치하는 거래처를 찾지 못했습니다. 목록에서 하나를 선택해 주세요.');
    const data={aliasKey:dep.aliasKey,description:dep.desc||'',code:target.code||'',name:target.name||'',jangkiName:target.jangkiName||'',updatedAt:firebase.firestore.FieldValue.serverTimestamp()};
    await userCol('shinsangDepositAliases').doc(safeId(dep.aliasKey||dep.desc)).set(data,{merge:true});
    shinsangDepositAliases.set(dep.aliasKey,{...data,updatedAt:null});
    renderRulesDashboard();rebuildShinsangCompareRows();
  }catch(e){alert(e.message||e)}
}
function shinsangCompareHistoryByMonth(month){return (shinsangCompareHistory||[]).find(x=>x.month===month)||null}
async function loadShinsangCompareHistory(){
  if(!user){shinsangCompareHistory=[];renderShinsangCompareHistory();return}
  try{
    const snap=await userCol('shinsangCompareHistory').get();
    shinsangCompareHistory=snap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>String(b.month||'').localeCompare(String(a.month||'')));
  }catch(e){console.warn('신상마켓 월별 맞춤 기록 불러오기 실패',e);shinsangCompareHistory=[]}
  renderShinsangCompareHistory();
}
function shinsangWorkSalesSnapshot(){
  return (shinsangCompareState.sales||[]).map(x=>({key:x.key||'',code:x.code||'',name:x.name||'',jangki:x.jangki||'',amount:Number(x.amount||0),aliases:[...(x.aliases||[])]}));
}
function shinsangWorkDepositSnapshot(){
  return (shinsangCompareState.deposits||[]).map(x=>({id:x.id||'',desc:x.desc||'',amount:Number(x.amount||0),name:x.name||'',code:x.code||'',aliasKey:x.aliasKey||'',aliases:[...(x.aliases||[])]}));
}
async function saveShinsangCompareWork(month){
  if(!user||!/^[0-9]{4}-[0-9]{2}$/.test(month||''))return;
  const sales=shinsangWorkSalesSnapshot(),deposits=shinsangWorkDepositSnapshot(),meta={...(shinsangCompareState.meta||{}),compareMonth:month};
  if(!sales.length&&!deposits.length)return;
  await userCol('shinsangCompareWork').doc(month).set({month,sales,deposits,meta,updatedAtMs:Date.now(),updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:false});
}
async function loadShinsangCompareWork(month,{quiet=false}={}){
  if(!user||!/^[0-9]{4}-[0-9]{2}$/.test(month||''))return false;
  try{
    const doc=await userCol('shinsangCompareWork').doc(month).get();
    if(!doc.exists){
      shinsangCompareState.sales=[];shinsangCompareState.deposits=[];shinsangCompareState.rows=[];shinsangCompareState.meta={compareMonth:month};applyShinsangSavedReviews(month);
      renderShinsangCompare();if($('downloadShinsangCompareBtn'))$('downloadShinsangCompareBtn').disabled=true;
      if(!quiet&&$('shinsangCompareStatus'))$('shinsangCompareStatus').textContent='이 달에 저장된 작업목록이 없습니다. 매출액/입금내역 파일을 넣고 비교해 주세요.';
      return false;
    }
    const x=doc.data()||{};
    shinsangCompareState.sales=Array.isArray(x.sales)?x.sales:[];shinsangCompareState.deposits=Array.isArray(x.deposits)?x.deposits:[];shinsangCompareState.meta={...(x.meta||{}),compareMonth:month};applyShinsangSavedReviews(month);rebuildShinsangCompareRows();
    if($('downloadShinsangCompareBtn'))$('downloadShinsangCompareBtn').disabled=!(shinsangCompareState.rows||[]).length;
    const unresolved=shinsangUnresolvedRows().length,reviewed=(shinsangCompareState.rows||[]).filter(r=>r.status!=='일치'&&shinsangReviewComplete(r)).length;
    if(!quiet&&$('shinsangCompareStatus'))$('shinsangCompareStatus').innerHTML=`✓ ${esc(month)} 저장 작업목록 복원 · ${unresolved?`<span class="bad">미완료 ${unresolved.toLocaleString()}건</span>`:'<span class="ok">확인필요 처리 완료</span>'}${reviewed?` · 확인완료 ${reviewed.toLocaleString()}건`:''}`;
    return true;
  }catch(e){console.warn('신상마켓 작업목록 불러오기 실패',e);if(!quiet&&$('shinsangCompareStatus'))$('shinsangCompareStatus').innerHTML=`<span class="bad">저장 작업목록 불러오기 실패: ${esc(e.message||e)}</span>`;return false}
}
function renderShinsangCompareHistory(){
  const box=$('shinsangCompareHistory'),expanded=$('shinsangHistoryExpanded');if(!box)return;
  const selected=$('shinsangCompareMonth')?.value||'';
  let year=Number((selected||'').slice(0,4));if(!year)year=new Date().getFullYear();
  const items=[],detailPanels=[];
  for(let m=1;m<=12;m++){
    const month=`${year}-${String(m).padStart(2,'0')}`,x=shinsangCompareHistoryByMonth(month);
    if(!x){items.push(`<div class="monthlyHistoryItem"><div class="mhTop"><b>${m}월</b><span class="statusPill">미확인</span></div><div class="mhMeta">맞춤 기록 없음</div></div>`);continue}
    const reviews=Array.isArray(x.reviews)?x.reviews:[],reviewDone=reviews.filter(r=>r?.done&&r.confirmedAmount!==null&&r.confirmedAmount!==undefined&&r.confirmedAmount!=='').length;
    if(!x.confirmed){
      const progress=reviewDone?`확인완료 ${reviewDone.toLocaleString()}건 저장됨`:'맞춤 기록 없음';
      items.push(`<div class="monthlyHistoryItem"><div class="mhTop"><b>${m}월</b><span class="statusPill ${reviewDone?'warn':''}">${reviewDone?'확인중':'미확인'}</span></div><div class="mhMeta ${reviewDone?'shinsangHistoryProgress':''}">${progress}</div></div>`);continue;
    }
    const checked=monthlyHistoryCheckedText(x),autoMatched=Number(x.autoMatchedCount??x.matchedCount??0),manual=Number(x.manualConfirmedCount??(x.reviewItems||[]).length),salesTotal=Number(x.salesTotal||0),depositTotal=Number(x.depositTotal||0),confirmedTotal=Number(x.confirmedTotal||0);
    const fileBtn=x.fileAvailable?`<button class="btn light" type="button" onclick="downloadSavedShinsangCompareFile('${month}')">결과파일 다시받기</button>`:'';
    const isOpen=shinsangHistoryOpenMonths.has(month);
    const detailBtn=`<button class="btn light" type="button" onclick="toggleShinsangHistoryDetails('${month}')">${isOpen?'확인내역 접기':'확인완료 내역'}</button>`;
    const fileMeta=x.fileAvailable?`${esc(x.fileName||'결과파일 보관됨')} · ${Math.max(1,Math.round(Number(x.fileBytes||0)/1024)).toLocaleString()}KB`:'결과파일 없음';
    items.push(`<div class="monthlyHistoryItem ok"><div class="mhTop"><b>${m}월</b><span class="statusPill ok">✓ 확인완료</span></div><div class="mhMeta">${esc(checked||'확인일 기록')}<br>자동일치 ${autoMatched.toLocaleString()}곳 · 수동확인 ${manual.toLocaleString()}건<br>매출 ${salesTotal.toLocaleString()} · 입금 ${depositTotal.toLocaleString()} · 확정 ${confirmedTotal.toLocaleString()}<br>${fileMeta}</div><div class="mhBtns">${detailBtn}${fileBtn}</div></div>`);
    if(isOpen){
      const reviewItems=Array.isArray(x.reviewItems)?x.reviewItems:[];
      const body=reviewItems.length?`<div class="shinsangHistoryDetailTableWrap"><table><thead><tr><th>거래처</th><th>원래 상태</th><th>매출</th><th>입금</th><th>차이</th><th>최종 확정금액</th><th>메모</th></tr></thead><tbody>${reviewItems.map(r=>`<tr><td>${esc(r.name||r.code||'(매칭 전 입금)')}</td><td>${esc(r.status||'')}</td><td class="shinsangMoney">${r.sales==null?'':Number(r.sales||0).toLocaleString()}</td><td class="shinsangMoney">${Number(r.deposit||0).toLocaleString()}</td><td class="shinsangMoney">${Number(r.diff||0).toLocaleString()}</td><td class="shinsangMoney">${r.confirmedAmount==null?'':Number(r.confirmedAmount||0).toLocaleString()}</td><td class="memo">${esc(r.memo||'(메모 없음)')}</td></tr>`).join('')}</tbody></table></div>`:'<div>수동 확인한 내역 없음 · 전 거래처가 자동으로 금액 일치했습니다.</div>';
      detailPanels.push(`<div class="shinsangHistoryDetail"><div class="shinsangHistoryDetailHead"><div><b>${m}월 확인완료 내역</b><div class="small">자동일치 ${autoMatched.toLocaleString()}곳 · 수동확인 ${manual.toLocaleString()}건</div></div><button class="btn light" type="button" onclick="toggleShinsangHistoryDetails('${month}')">접기</button></div>${body}</div>`);
    }
  }
  box.innerHTML=items.join('');
  if(expanded)expanded.innerHTML=detailPanels.join('');
}
window.toggleShinsangHistoryDetails=function(month){if(shinsangHistoryOpenMonths.has(month))shinsangHistoryOpenMonths.delete(month);else shinsangHistoryOpenMonths.add(month);renderShinsangCompareHistory()}

async function deleteOldShinsangCompareFileChunks(month,keepVersion=''){
  const snap=await userCol('shinsangCompareFiles').get();
  const old=snap.docs.filter(d=>{const x=d.data()||{};return x.month===month&&String(x.version||'')!==String(keepVersion||'')});
  for(let p=0;p<old.length;p+=350){const batch=db.batch();old.slice(p,p+350).forEach(d=>batch.delete(d.ref));await batch.commit()}
}
function buildShinsangCompareWorkbook(){
  const rows=shinsangCompareState.rows||[];if(!rows.length)throw new Error('먼저 신상마켓 입금·매출 비교를 실행해 주세요.');
  const month=$('shinsangCompareMonth')?.value||'';
  const result=[['비교월',month],[],['상태','확인완료','최종 확정금액','확인메모','거래처코드','거래처명','장끼거래처명','매출 공급가액','입금합계','차이','입금 기재내용','연결근거']];
  const details=[['비교월',month],[],['거래처코드','거래처명','기재내용','입금액','연결근거']];
  for(const r of rows){
    const rv=shinsangReviewFor(r),finalAmount=shinsangConfirmedAmountFor(r);result.push([r.status,r.status==='일치'?'자동일치':shinsangReviewComplete(r)?'확인완료':rv.done?'확정금액 미입력':'미확인',finalAmount==null?'':Number(finalAmount),rv.memo||'',r.code||'',r.name||'',r.jangki||'',r.sales==null?'':Number(r.sales||0),Number(r.deposit||0),Number(r.diff||0),(r.deposits||[]).map(d=>d.desc).join(' / '),r.reason||'']);
    for(const d of r.deposits||[])details.push([r.code||d.code||'',r.name||d.name||'',d.desc||'',Number(d.amount||0),d.matchReason||r.reason||'']);
  }
  const salesRows=rows.filter(r=>r.type==='sales'),unmatched=rows.filter(r=>r.type==='unmatched'),manual=rows.filter(r=>r.status!=='일치'&&shinsangReviewComplete(r)),unresolved=rows.filter(r=>r.status!=='일치'&&!shinsangReviewComplete(r));
  const confirmedAmounts=rows.map(r=>shinsangConfirmedAmountFor(r)).filter(v=>v!==null);
  const summary=[
    ['비교월',month],
    ['자동일치 거래처',salesRows.filter(r=>r.status==='일치').length],
    ['수동 확인완료',manual.length],
    ['미확인/확정금액 미입력',unresolved.length],
    ['금액불일치 원본건수',salesRows.filter(r=>r.status==='금액불일치').length],
    ['입금없음 원본건수',salesRows.filter(r=>r.status==='입금없음').length],
    ['입금 매칭필요 원본건수',unmatched.length],
    ['매출 공급가액 합계',salesRows.reduce((a,b)=>a+Number(b.sales||0),0)],
    ['연결된 입금 합계',salesRows.reduce((a,b)=>a+Number(b.deposit||0),0)],
    ['전체 차이',salesRows.reduce((a,b)=>a+Number(b.diff||0),0)],
    ['최종 확정금액 합계',confirmedAmounts.reduce((a,b)=>a+Number(b||0),0)],
    ['확정금액 입력/자동 건수',confirmedAmounts.length],
    ['매출 원본파일',(shinsangCompareState.meta?.salesFiles||[]).join(' / ')],
    ['입금 원본파일',(shinsangCompareState.meta?.depositFiles||[]).join(' / ')]
  ];
  const wb=XLSX.utils.book_new(),ws=XLSX.utils.aoa_to_sheet(result),wd=XLSX.utils.aoa_to_sheet(details),wm=XLSX.utils.aoa_to_sheet(summary);
  ws['!cols']=[{wch:16},{wch:16},{wch:16},{wch:32},{wch:20},{wch:34},{wch:30},{wch:16},{wch:16},{wch:14},{wch:45},{wch:24}];wd['!cols']=[{wch:20},{wch:34},{wch:35},{wch:16},{wch:24}];wm['!cols']=[{wch:26},{wch:80}];
  XLSX.utils.book_append_sheet(wb,wm,'확인요약');XLSX.utils.book_append_sheet(wb,ws,'비교결과');XLSX.utils.book_append_sheet(wb,wd,'입금상세');return wb;
}

async function saveShinsangCompareResultFile(month,wb,fileName){
  const base64=XLSX.write(wb,{type:'base64',bookType:'xlsx'}),version=String(Date.now()),chunks=[];
  for(let i=0;i<base64.length;i+=SHINSANG_COMPARE_FILE_CHUNK)chunks.push(base64.slice(i,i+SHINSANG_COMPARE_FILE_CHUNK));
  for(let p=0;p<chunks.length;p+=300){
    const batch=db.batch();
    chunks.slice(p,p+300).forEach((data,j)=>{const idx=p+j,id=`${safeId(month)}_${version}_${String(idx).padStart(4,'0')}`;batch.set(userCol('shinsangCompareFiles').doc(id),{month,version,index:idx,data})});
    await batch.commit();
  }
  await deleteOldShinsangCompareFileChunks(month,version);
  return {version,chunkCount:chunks.length,bytes:Math.ceil(base64.length*3/4)};
}
async function confirmShinsangCompare(){
  if(!user)throw new Error('로그인이 필요합니다.');
  const rows=shinsangCompareState.rows||[];if(!rows.length)throw new Error('먼저 신상마켓 입금·매출 비교를 실행해 주세요.');
  const month=$('shinsangCompareMonth')?.value||'';if(!/^[0-9]{4}-[0-9]{2}$/.test(month))throw new Error('비교월을 선택해 주세요.');
  const unresolved=shinsangUnresolvedRows();if(unresolved.length)throw new Error(`아직 확인완료하지 않은 항목이 ${unresolved.length}건 있습니다. 이카운트 확인 후 각 행의 확인완료를 체크해 주세요.`);
  const salesRows=rows.filter(r=>r.type==='sales'),autoMatched=salesRows.filter(r=>r.status==='일치'),problemRows=rows.filter(r=>r.status!=='일치'),salesTotal=salesRows.reduce((a,b)=>a+Number(b.sales||0),0),depositTotal=salesRows.reduce((a,b)=>a+Number(b.deposit||0),0),confirmedTotal=rows.map(r=>shinsangConfirmedAmountFor(r)).filter(v=>v!==null).reduce((a,b)=>a+Number(b||0),0);
  const reviewItems=problemRows.map(r=>{const rv=shinsangReviewFor(r);return {key:shinsangReviewKey(r),code:r.code||'',name:r.name||'',jangki:r.jangki||'',status:r.status||'',sales:r.sales==null?null:Number(r.sales||0),deposit:Number(r.deposit||0),diff:Number(r.diff||0),descriptions:(r.deposits||[]).map(d=>d.desc||'').filter(Boolean),memo:rv.memo||'',confirmedAmount:shinsangConfirmedAmountFor(r),confirmed:true,confirmedAtMs:Number(rv.updatedAtMs||Date.now())}});
  const wb=buildShinsangCompareWorkbook(),now=Date.now(),fileName=`신상마켓_입금매출비교_${month.replace('-','')}_확인완료_${new Date(now).toISOString().slice(0,10).replace(/-/g,'')}.xlsx`;
  const file=await saveShinsangCompareResultFile(month,wb,fileName),meta=shinsangCompareState.meta||{};
  await userCol('shinsangCompareHistory').doc(month).set({
    month,status:'confirmed',confirmed:true,allMatched:problemRows.length===0,note:'신상마켓 입금합계와 매출 공급가액 월 확인 완료',
    checkedAtMs:now,checkedAt:firebase.firestore.FieldValue.serverTimestamp(),matchedCount:autoMatched.length,autoMatchedCount:autoMatched.length,manualConfirmedCount:problemRows.length,remainingCount:0,mismatchCount:problemRows.length,
    reviews:shinsangReviewSnapshot(),reviewItems,salesTotal,depositTotal,confirmedTotal,salesRows:Number(meta.salesRows||0),depositRows:Number(meta.depositRows||0),sourceFiles:{sales:meta.salesFiles||[],deposit:meta.depositFiles||[]},
    fileAvailable:true,fileName,fileVersion:file.version,fileChunkCount:file.chunkCount,fileBytes:file.bytes,updatedAt:firebase.firestore.FieldValue.serverTimestamp()
  },{merge:true});
  shinsangHistoryOpenMonths.add(month);await loadShinsangCompareHistory();
  $('shinsangCompareStatus').textContent=`✓ ${month} 확인완료 저장 · 자동일치 ${autoMatched.length}곳 · 수동확인 ${problemRows.length}건 · 결과파일 Firebase 보관`;
  alert(`${month} 신상마켓 확인완료 기록과 메모, 결과 엑셀을 저장했습니다.`);
}
window.downloadSavedShinsangCompareFile=async function(month){
  try{
    if(!user)throw new Error('로그인이 필요합니다.');
    const h=shinsangCompareHistoryByMonth(month);if(!h?.fileAvailable||!h.fileVersion)throw new Error('저장된 결과파일이 없습니다.');
    const snap=await userCol('shinsangCompareFiles').get();
    const docs=snap.docs.map(d=>d.data()||{}).filter(x=>x.month===month&&String(x.version||'')===String(h.fileVersion)).sort((a,b)=>Number(a.index||0)-Number(b.index||0));
    if(!docs.length)throw new Error('결과파일 조각을 찾지 못했습니다.');
    const base64=docs.map(x=>x.data||'').join(''),bin=atob(base64),arr=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)arr[i]=bin.charCodeAt(i);
    const blob=new Blob([arr],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=h.fileName||`신상마켓_입금매출비교_${month.replace('-','')}_결과.xlsx`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch(e){alert(e.message||e)}
};
async function runShinsangCompare(){
  try{
    const salesFiles=[...($('shinsangSalesFile')?.files||[])],depositFiles=[...($('shinsangDepositFile')?.files||[])];
    if(!salesFiles.length&&!depositFiles.length)throw new Error('신상마켓 매출액 또는 입금내역 파일을 선택해 주세요.');
    const salesInput=salesFiles.length?salesFiles:depositFiles,depositInput=depositFiles.length?depositFiles:salesFiles;
    $('shinsangCompareStatus').textContent='파일을 읽고 거래처별 금액을 합산하는 중…';
    const [s,d]=await Promise.all([parseShinsangSalesFiles(salesInput),parseShinsangDepositFiles(depositInput)]);
    shinsangCompareState.sales=s.rows;shinsangCompareState.deposits=d.rows;shinsangCompareState.meta={compareMonth:$('shinsangCompareMonth')?.value||'',salesRows:s.sourceRows,depositRows:d.sourceRows,salesFiles:salesInput.map(f=>f.name),depositFiles:depositInput.map(f=>f.name)};
    const compareMonth=$('shinsangCompareMonth')?.value||'';
    applyShinsangSavedReviews(compareMonth);
    rebuildShinsangCompareRows();
    let workSaved=true;try{await saveShinsangCompareWork(compareMonth)}catch(saveErr){workSaved=false;console.warn('신상마켓 작업목록 저장 실패',saveErr)}
    const problems=shinsangUnresolvedRows().length,reviewed=shinsangCompareState.rows.filter(r=>r.status!=='일치'&&shinsangReviewComplete(r)).length;
    $('shinsangCompareStatus').innerHTML=`<span class="${problems?'bad':'ok'}">${problems?`확인필요 ${problems.toLocaleString()}건`:'✓ 확인필요 처리 완료'}</span>${reviewed?` · 확인완료 ${reviewed.toLocaleString()}건`:''} · 매출 ${s.rows.length.toLocaleString()}거래처 · 입금 ${d.rows.length.toLocaleString()}건 · ${workSaved?'<span class="ok">작업목록 Firebase 저장됨</span>':'<span class="bad">작업목록 저장 실패 · 새로고침 전 재시도 필요</span>'}`;
    $('downloadShinsangCompareBtn').disabled=false;
  }catch(e){$('shinsangCompareStatus').innerHTML=`<span class="bad">${esc(e.message||e)}</span>`;shinsangCompareState.rows=[];renderShinsangCompare();$('downloadShinsangCompareBtn').disabled=true;}
}
function downloadShinsangCompareExcel(){
  try{const month=$('shinsangCompareMonth')?.value||'월미지정';XLSX.writeFile(buildShinsangCompareWorkbook(),`신상마켓_입금매출비교_확정목록_${month}.xlsx`)}catch(e){alert(e.message||e)}
}
function setupShinsangCompareUI(){
  const sales=$('shinsangSalesFile'),dep=$('shinsangDepositFile'),search=$('shinsangCompareSearch'),month=$('shinsangCompareMonth');
  const update=()=>{if($('shinsangSalesFileStatus'))$('shinsangSalesFileStatus').textContent=sales?.files?.length?[...sales.files].map(f=>f.name).join(' · '):'선택된 파일 없음';if($('shinsangDepositFileStatus'))$('shinsangDepositFileStatus').textContent=dep?.files?.length?[...dep.files].map(f=>f.name).join(' · '):'선택된 파일 없음'};
  sales?.addEventListener('change',()=>{update();$('downloadShinsangCompareBtn').disabled=true;if($('confirmShinsangCompareBtn'))$('confirmShinsangCompareBtn').disabled=true});dep?.addEventListener('change',()=>{update();$('downloadShinsangCompareBtn').disabled=true;if($('confirmShinsangCompareBtn'))$('confirmShinsangCompareBtn').disabled=true});
  $('runShinsangCompareBtn')?.addEventListener('click',runShinsangCompare);$('downloadShinsangCompareBtn')?.addEventListener('click',downloadShinsangCompareExcel);$('confirmShinsangCompareBtn')?.addEventListener('click',()=>confirmShinsangCompare().catch(e=>alert(e.message||e)));
  document.querySelectorAll('[data-shinsang-filter]').forEach(b=>b.addEventListener('click',()=>{shinsangCompareState.filter=b.dataset.shinsangFilter||'all';renderShinsangCompare()}));
  search?.addEventListener('input',e=>{shinsangCompareState.search=e.target.value||'';renderShinsangCompare()});
  month?.addEventListener('change',async()=>{try{localStorage.setItem(SHINSANG_COMPARE_MONTH_KEY,month.value||'')}catch(e){}applyShinsangSavedReviews(month.value||'');renderShinsangCompareHistory();await loadShinsangCompareWork(month.value||'')});
  update();renderShinsangCompareHistory();renderShinsangCompare();
}

