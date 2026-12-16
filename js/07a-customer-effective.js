/* v4.89: 장끼 원본명 + 판매일자 + 거래처리스트 적용일을 기준으로 연결한다.
   Firestore에 저장된 구형 alias 구조를 그대로 읽고, 변경 이력을 추가 저장한다. */
let recentSalesJangkiNames=new Set();
const customerEffectiveCache={source:null,size:-1,byJangki:new Map(),byName:new Map(),byCode:new Map()};
function customerEffectiveIndex(rows=cloud.runtimeCustomers||[]){
  if(customerEffectiveCache.source!==rows||customerEffectiveCache.size!==rows.length){
    const byJangki=new Map(),byName=new Map(),byCode=new Map();
    const add=(m,k,c)=>{k=norm(k);if(!k)return;if(!m.has(k))m.set(k,[]);m.get(k).push(c)};
    for(const c of rows){add(byJangki,c.jangkiName,c);add(byName,c.name,c);add(byCode,c.code,c)}
    Object.assign(customerEffectiveCache,{source:rows,size:rows.length,byJangki,byName,byCode});
  }
  return customerEffectiveCache;
}
function customerAsOf(v){
  const s=String(v||'').replace(/\D/g,'');
  if(/^20\d{6}$/.test(s)){const y=+s.slice(0,4),m=+s.slice(4,6),d=+s.slice(6,8);const o=new Date(y,m-1,d);return o.getFullYear()===y&&o.getMonth()+1===m&&o.getDate()===d?s:''}
  const today=new Date();return `${today.getFullYear()}${String(today.getMonth()+1).padStart(2,'0')}${String(today.getDate()).padStart(2,'0')}`;
}
function customerDayBefore(s){const d=new Date(+s.slice(0,4),+s.slice(4,6)-1,+s.slice(6,8)-1);return `${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}`}
function customerEndOfMonth(y,m){return `${y}${String(m).padStart(2,'0')}${String(new Date(y,m,0).getDate()).padStart(2,'0')}`}
function customerAppliedPeriod(raw){
  const text=norm(raw).replace(/\s/g,'');
  // 이카운트 엑셀에서 비어 있는 적용일이나 '-' 표시는 미지정으로 취급한다.
  if(!text||/^[\-–—]+$/.test(text))return {start:'',end:'',label:'',known:false,unspecified:true};
  // '폐업26.2.13'은 날짜 변경 규칙이 아니라 폐업 메모이므로 적용일로 취급하지 않는다.
  if(/폐업|휴업|^x$/i.test(text))return {start:'',end:'',label:text,known:false,uncertain:true};
  const m=text.match(/(20\d{2}|\d{2})\s*(?:년|[./-])\s*(\d{1,2})(?:\s*(?:월|[./-])\s*(\d{1,2})일?)?/);
  if(!m)return {start:'',end:'',label:text,known:false,uncertain:true};
  const y=+m[1] < 100 ? 2000 + +m[1] : +m[1], mo=+m[2],day=m[3]?+m[3]:null;
  if(mo<1||mo>12||(day!==null&&(day<1||day>new Date(y,mo,0).getDate())))return {start:'',end:'',label:text,known:false,uncertain:true};
  const first=`${y}${String(mo).padStart(2,'0')}${String(day||1).padStart(2,'0')}`;
  const last=day?first:customerEndOfMonth(y,mo);
  const only=/만/.test(text),through=/까지/.test(text)||(/^[~〜]/.test(text)&&!text.endsWith('~'));
  const from=/[~〜]/.test(text)&&!through||/다시/.test(text);
  return {start:through&&!only?'':first,end:through||only?last:'',label:text,known:true,unspecified:false,precision:day?'day':'month',open:from};
}
function customerEffectiveCandidates(alias,saved=null,rows=cloud.runtimeCustomers||[]){
  alias=norm(alias);const idx=customerEffectiveIndex(rows);
  const pull=(map,key)=>map.get(norm(key))||[];
  // 장끼명이 가장 우선. 거래처명이 우연히 같은 별개 업체는 섞지 않는다.
  let list=pull(idx.byJangki,alias),via='jangki';
  if(!list.length&&saved?.targetJangkiName){list=pull(idx.byJangki,saved.targetJangkiName);via='savedJangki'}
  if(!list.length&&saved?.targetName){list=pull(idx.byName,saved.targetName);via='savedEcount'}
  if(!list.length){list=pull(idx.byName,alias);via='ecountName'}
  if(!list.length&&saved?.manualCode){list=pull(idx.byCode,saved.manualCode);via='savedCode'}
  // 같은 장끼명의 이전 코드(G열 장끼명)와 새 코드(E열 거래처명·G열 공란)가
  // 각각 다른 열로 조회되는 경우, 사용자가 직접 저장한 코드를 반드시 기간 비교에 포함한다.
  // 여기서 추가하는 것은 '사용자가 지정한 코드'뿐이다. 별개의 거래처를 이름 유사성으로 합치지 않는다.
  if(saved?.manualCode){
    const selected=pull(idx.byCode,saved.manualCode);
    if(selected.length){
      const seen=new Set(list);
      list=[...list,...selected.filter(c=>!seen.has(c))];
      if(via==='jangki')via='jangkiAndSavedCode';
    }
  }
  // 삭제/재업로드 등으로 같은 코드가 여러 줄 있어도 원본 행은 유지해 기간만 평가한다.
  return {rows:list.filter(c=>!c.use||norm(c.use)==='YES'),via};
}
function customerChooseByAppliedDate(records,rawDate){
  const date=customerAsOf(rawDate),group=records.map(c=>({...c,_period:customerAppliedPeriod(c.applied||'')}));
  const dated=group.filter(c=>c._period.start),uniqueStarts=[...new Set(dated.map(c=>c._period.start))].sort();
  const firstStart=uniqueStarts[0]||'',datedSelected=[],undatedSelected=[];
  for(const c of group){
    const p=c._period;
    if(p.uncertain){ // x·폐업일·해석 불가 적용일은 임의로 날짜를 확정하지 않는다.
      continue;
    }
    if(p.start&&date<p.start)continue;
    if(p.end&&date>p.end)continue;
    if(!p.start&&!p.end&&firstStart&&date>=firstStart)continue; // 날짜 없는 코드는 새 코드 시작일 이전에만 기본값으로 사용
    if(p.start&&!p.end){
      const next=uniqueStarts.find(s=>s>p.start);
      if(next&&date>=next)continue; // 다음 코드의 적용 시작일 이전까지만 사용
    }
    if(p.unspecified)undatedSelected.push(c);
    else datedSelected.push(c);
  }
  // 기간이 명시된 과거 코드가 유효할 때는 그 코드를 우선하고,
  // 명시된 기간이 끝나면 적용일 미지정 코드가 기본값이 된다.
  const selected=datedSelected.length?datedSelected:undatedSelected;
  const byCode=new Map();for(const c of selected){if(!byCode.has(norm(c.code)))byCode.set(norm(c.code),c)}
  if(byCode.size===1){const c=byCode.values().next().value;return {ok:true,value:norm(c.code),customer:c,period:c._period,via:'effectiveDate'}}
  if(byCode.size>1)return {ok:false,type:'ambiguous',values:[...byCode.keys()],detail:`${date} 적용일의 거래처코드가 겹칩니다.`};
  return {ok:false,type:'missing',detail:`${date}에 적용되는 거래처코드가 없습니다.`};
}
function customerEffectiveHistory(saved,date){
  const valid=(saved?.history||[]).filter(h=>{
    const p=h||{};return (!p.from||date>=p.from)&&(!p.through||date<=p.through)&&norm(p.code);
  });
  const codes=[...new Set(valid.map(x=>norm(x.code)))];
  if(codes.length===1)return {ok:true,value:codes[0],via:'customerAliasHistory',history:true};
  if(codes.length>1)return {ok:false,type:'ambiguous',values:codes,via:'customerAliasHistory'};
  return null;
}
function resolveCustomerAtDate(maps,name,date){
  const key=norm(name),asOf=customerAsOf(date),alias=cloud.customerAliases?.get(key);
  if(!key)return {ok:false,type:'missing'};
  if(alias?.disabled)return {ok:false,type:'blocked',via:'customerDisabled'};
  const candidates=customerEffectiveCandidates(key,alias),choice=customerChooseByAppliedDate(candidates.rows,asOf);
  const history=customerEffectiveHistory(alias,asOf);
  // v4.98: '앞으로 이 거래처로 매칭'은 이용자가 코드까지 확인하고 지정한 규칙.
  // 자동 장끼명 매칭에서 다른 코드가 잡히더라도 입력한 코드가 해당 일자에
  // 사용 가능한 경우 그 선택을 존중한다. 단, 적용일이 아직 시작되지 않은
  // 코드를 과거 거래일로 소급 적용하지 않으며 종료일이 명시된 과거 코드는 보존한다.
  if(alias?.explicitUserMatch===true && norm(alias.manualCode)){
    const code=norm(alias.manualCode);
    const selectedRows=candidates.rows.filter(c=>norm(c.code)===code);
    const chosen=customerChooseByAppliedDate(selectedRows,asOf);
    if(chosen.ok){
      const oldBoundedPeriod=choice.ok&&norm(choice.value)!==code&&
        choice.period?.known&&!!choice.period?.end&&
        (!chosen.period?.known || !chosen.period?.start || chosen.period.start>asOf);
      if(!oldBoundedPeriod){
        // 변경 전 거래에 해당하는 기존 역사 코드도 보존한다.
        if(history?.ok&&history.value!==code)return history;
        return {...chosen,via:'explicitUserMatch',warning:norm(chosen.customer?.jangkiName)&&norm(chosen.customer.jangkiName)!==key?'이카운트 장끼명 불일치(사용자 직접 지정)':''};
      }
    }
    // 목록에 아직 반영되지 않은 신규 코드도 사용자가 숫자 코드로
    // 직접 확정했다면, 자동 유사명 연결 대신 해당 코드를 적용한다.
    if(!selectedRows.length&&alias.allowMissingCode===true){
      if(history?.ok)return history;
      return {ok:true,value:code,via:'explicitManualCode'};
    }
  }
  // 이카운트 거래처명만 같고 장끼명은 다른 경우 자동으로 엉뚱한 코드를 선택하지 않는다.
  const nameMismatch=choice.ok&&norm(choice.customer.jangkiName)&&norm(choice.customer.jangkiName)!==key;
  if(history?.ok&&(!choice.ok||history.value!==choice.value)){
    if(!choice.ok)return history;
    // 같은 거래일에 보존된 구코드와 신코드가 겹치면 임의 선택하지 않는다.
    if(history.value!==choice.value)return {ok:false,type:'ambiguous',values:[history.value,choice.value],detail:`${asOf} 구코드와 신코드의 적용기간이 겹칩니다. 거래처리스트 적용일을 확인해 주세요.`};
  }
  if(choice.ok){
    if(nameMismatch&&!alias)return {ok:false,type:'jangkiMismatch',via:candidates.via,values:[choice.value],customer:choice.customer,detail:`판매 장끼명 '${key}'과 이카운트 장끼거래처명 '${choice.customer.jangkiName}'이 다릅니다. 규칙관리에서 연결을 확인해 주세요.`};
    // 기존 사용자 규칙이 특정 중복후보를 선택한 경우 해당 코드가 현재 유효하면 존중한다.
    if(alias?.selectedFromAmbiguous&&alias.manualCode&&candidates.rows.some(x=>norm(x.code)===norm(alias.manualCode))){
      const chosen=customerChooseByAppliedDate(candidates.rows.filter(x=>norm(x.code)===norm(alias.manualCode)),asOf);
      if(chosen.ok)return {...chosen,via:'userAmbiguousSelection'};
    }
    return {...choice,via:alias?'customerAliasEffectiveDate':candidates.via,warning:nameMismatch?'장끼명 불일치(사용자 지정 연결)':''};
  }
  if(choice.type==='ambiguous'){
    if(alias?.manualCode){const selected=customerChooseByAppliedDate(candidates.rows.filter(x=>norm(x.code)===norm(alias.manualCode)),asOf);
      if(selected.ok)return {...selected,via:'userSelectedCode'};
    }
    return choice;
  }
  if(history)return history;
  // 기준정보에 없는 코드를 사용자가 직접 지정한 규칙만 기존처럼 예외 허용한다.
  if(alias?.manualCode&&alias.allowMissingCode===true&&!candidates.rows.length)return {ok:true,value:norm(alias.manualCode),via:'explicitManualCode'};
  if(alias?.manualCode)return {ok:false,type:'missing',staleCode:norm(alias.manualCode),detail:'지정한 거래처코드가 해당 적용일의 거래처리스트에 없습니다.'};
  return choice;
}
function customerEffectiveRulePreview(key,asOf){
  const alias=cloud.customerAliases?.get(norm(key));
  const result=resolveCustomerAtDate(cloud.customerMaps||{},key,asOf);
  const target=result.ok?(customerEffectiveIndex().byCode.get(result.value)||[])[0]:null;
  const raw=customerEffectiveCandidates(key,alias).rows;
  const periods=raw.map(c=>({code:norm(c.code),name:c.name,applied:c.applied||'',period:customerAppliedPeriod(c.applied||'')}));
  return {result,target,periods};
}
function customerMismatchWarnings(names,asOf){
  const bad=[];
  for(const key of new Set((names||[]).map(norm).filter(Boolean))){
    const r=resolveCustomerAtDate(cloud.customerMaps,key,asOf);
    if(r.type==='jangkiMismatch'||r.warning)bad.push({name:key,code:r.ok?r.value:(r.values||[]).join('/'),expected:r.customer?.jangkiName||'',reason:r.detail||r.warning});
  }
  return bad;
}
function showCustomerNotice(title,items){
  if(!items?.length)return;
  const modal=document.getElementById('customerChangeNoticeModal');
  if(!modal){alert(`${title}\n`+items.slice(0,15).map(x=>typeof x==='string'?x:JSON.stringify(x)).join('\n'));return}
  document.getElementById('customerChangeNoticeTitle').textContent=title;
  const list=document.getElementById('customerChangeNoticeList');list.replaceChildren();
  for(const v of items.slice(0,100)){
    const p=document.createElement('div');p.className='customerNoticeLine';p.textContent=typeof v==='string'?v:JSON.stringify(v);list.appendChild(p);
  }
  if(items.length>100){const p=document.createElement('div');p.textContent=`외 ${items.length-100}건`;list.appendChild(p)}
  modal.hidden=false;document.getElementById('customerChangeNoticeOk').focus();
}
function closeCustomerNotice(){const modal=document.getElementById('customerChangeNoticeModal');if(modal)modal.hidden=true}
