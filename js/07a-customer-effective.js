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
/* v5.0 (F): 적용일 칸에 글자·기호가 섞여 있어도 날짜를 최대한 안전하게 읽어낸다.
   끝나는 날짜(26.3.31)와 '~' 뒤의 종료일을 버리지 않고, '폐업26.2.13'(폐업일까지)·
   '6월부터'(연도 생략)·'26.3.31까지'·'26.1~26.3'(월 단위 기간)도 기간으로 해석한다.
   날짜를 읽을 수 없을 때만 예전처럼 해석 불가(uncertain)로 남긴다. */
function customerAppliedRefParts(ref){
  const s=String(ref??'').replace(/\D/g,'');
  if(/^\d{8}$/.test(s))return {y:+s.slice(0,4),m:+s.slice(4,6),d:+s.slice(6,8)};
  const now=new Date();
  return {y:now.getFullYear(),m:now.getMonth()+1,d:now.getDate()};
}
function customerAppliedDateOk(p){
  if(!p||p.m<1||p.m>12)return false;
  if(p.d==null)return true;
  // 2월 29일까지 허용하려고 윤년(2000년) 기준 일수를 쓴다.
  return p.d>=1&&p.d<=new Date(2000,p.m,0).getDate();
}
/* 한 구간(예: '26.1.1', '26.1', '3.31', '6월', '26년6월')에서 날짜 하나를 뽑는다. */
function customerAppliedSegmentDate(seg){
  const s=String(seg||'');
  const m=s.match(/(\d{1,4})\s*(?:년|[.\/-])\s*(\d{1,2})(?:\s*(?:월|[.\/-])\s*(\d{1,2}))?\s*일?/);
  if(m){
    const g1=String(m[1]),g2=+m[2],g3=m[3]!=null?+m[3]:null;
    if(g1.length>=2){
      const y=g1.length===4?+g1:2000+ +g1;
      const cand={y,m:g2,d:g3};
      if(y>=1990&&y<=2099&&customerAppliedDateOk(cand))return cand;
    }
    // '3.31'처럼 연도 없이 월.일만 적은 경우
    const monthFirst={y:null,m:+g1,d:g2};
    if(g1.length<=2&&customerAppliedDateOk(monthFirst))return monthFirst;
  }
  const mm=s.match(/(\d{1,2})\s*월(?:\s*(\d{1,2})\s*일?)?/);
  if(mm){
    const cand={y:null,m:+mm[1],d:mm[2]!=null?+mm[2]:null};
    if(customerAppliedDateOk(cand))return cand;
  }
  return null;
}
function customerAppliedStartYmd(p){
  if(!p||!customerAppliedDateOk(p)||p.y<1990||p.y>2099)return '';
  return `${p.y}${String(p.m).padStart(2,'0')}${String(p.d||1).padStart(2,'0')}`;
}
function customerAppliedEndYmd(p){
  if(!p||!customerAppliedDateOk(p)||p.y<1990||p.y>2099)return '';
  return p.d!=null?`${p.y}${String(p.m).padStart(2,'0')}${String(p.d).padStart(2,'0')}`:customerEndOfMonth(p.y,p.m);
}
/* 연도가 생략된 시작일('6월부터')은 거래일 기준 가장 최근에 지난 그 달로 본다. */
function customerAppliedStartYear(p,ref){
  return (ref.m*100+ref.d)>=(p.m*100+(p.d||1))?ref.y:ref.y-1;
}
function customerAppliedPeriod(raw,ref){
  const text=norm(raw).replace(/\s/g,'');
  // 이카운트 엑셀에서 비어 있는 적용일이나 '-' 표시는 미지정으로 취급한다.
  if(!text||/^[\-–—]+$/.test(text))return {start:'',end:'',label:'',known:false,unspecified:true};
  // 'x'만 적힌 칸은 날짜가 아니라 확인불가 표시다.
  if(/^[xX×]$/.test(text))return {start:'',end:'',label:text,known:false,uncertain:true};
  const unknown={start:'',end:'',label:text,known:false,uncertain:true};
  // '부터~까지'를 '~' 기간 표기로 바꿔 시작/종료를 나눠 읽는다.
  const normalized=text.replace(/부터/g,'~').replace(/까지/g,'').replace(/[〜]/g,'~');
  const parts=normalized.split('~');
  if(parts.length>2)return unknown;
  const refParts=customerAppliedRefParts(ref);
  const till=/까지|폐업|휴업/.test(text),only=/만/.test(text)&&!/만원/.test(text),closed=/폐업|휴업/.test(text);
  if(parts.length===2){
    let startPart=parts[0],endPart=parts[1];
    // v5.02: '26.06~다시', '25년12월~다시'처럼 '~' 뒤에 '다시(재개)' 표기만 붙은 경우
    // 끝나는 날짜가 정해지지 않은 기간(그 시작일부터 계속)으로 읽는다.
    if(endPart&&/^(?:다시|재개|복귀|계속|재사용|재적용|복원)$/.test(endPart)&&startPart&&customerAppliedSegmentDate(startPart))endPart='';
    const start=startPart?customerAppliedSegmentDate(startPart):null;
    const end=endPart?customerAppliedSegmentDate(endPart):null;
    if((startPart&&!start)||(endPart&&!end)||(!start&&!end))return unknown;
    let sY=start?start.y:null,eY=end?end.y:null;
    if(start&&end){
      if(sY==null&&eY==null){eY=refParts.y+(start.m>end.m?1:0);sY=start.m>end.m?refParts.y:eY;}
      else if(sY==null)sY=start.m>end.m?eY-1:eY;
      else if(eY==null)eY=end.m<start.m?sY+1:sY;
    }else if(start)sY=start.y!=null?start.y:customerAppliedStartYear(start,refParts);
    else if(end)eY=end.y!=null?end.y:refParts.y;
    const startYmd=start?customerAppliedStartYmd({...start,y:sY}):'';
    const endYmd=end?customerAppliedEndYmd({...end,y:eY}):'';
    if((start&&!startYmd)||(end&&!endYmd))return unknown;
    return {start:startYmd,end:endYmd,label:text,known:true,unspecified:false,precision:(start?.d||end?.d)?'day':'month',open:!end,endOnly:!start};
  }
  const part=customerAppliedSegmentDate(parts[0]);
  if(!part)return unknown;
  if(till&&!only){ // '26.3.31까지', '폐업26.2.13' → 그 날까지만 유효한 기간으로 본다.
    const y=part.y!=null?part.y:refParts.y;
    const end=customerAppliedEndYmd({...part,y});
    if(!end)return unknown;
    return {start:'',end,label:text,known:true,unspecified:false,precision:part.d?'day':'month',open:false,endOnly:true,closed};
  }
  const y=part.y!=null?part.y:customerAppliedStartYear(part,refParts);
  const start=customerAppliedStartYmd({...part,y});
  if(!start)return unknown;
  const end=only?customerAppliedEndYmd({...part,y}):'';
  return {start,end,label:text,known:true,unspecified:false,precision:part.d?'day':'month',open:!end,only};
}
function customerEffectiveCandidates(alias,saved=null,rows=cloud.runtimeCustomers||[]){
  alias=norm(alias);const idx=customerEffectiveIndex(rows);
  const pull=(map,key)=>map.get(norm(key))||[];
  const unique=list=>{const seen=new Set(),out=[];for(const c of list){if(!c||seen.has(c))continue;seen.add(c);out.push(c)}return out};
  const nameRows=unique([...pull(idx.byJangki,alias),...pull(idx.byName,alias)]);
  const nameCodes=[...new Set(nameRows.map(c=>norm(c.code)).filter(Boolean))];
  // v5.0 (E): 장끼명이 있는 업체와 이카운트명만 같은 '다른 업체'가 겹치면
  // 한쪽 코드로 조용히 확정하지 않는다. 두 후보를 모두 적용일 판정에 넣어
  // 같은 날짜에 둘 다 유효하면 검수(ambiguous)로 올려 사용자가 고르게 한다.
  const conflictCodes=nameCodes.length>1?nameCodes:[];
  let list,via;
  if(conflictCodes.length){list=nameRows;via='nameConflict'}
  else{
    // 장끼명이 가장 우선. 거래처명이 우연히 같은 별개 업체는 섞지 않는다.
    list=pull(idx.byJangki,alias);via='jangki';
    if(!list.length&&saved?.targetJangkiName){list=pull(idx.byJangki,saved.targetJangkiName);via='savedJangki'}
    if(!list.length&&saved?.targetName){list=pull(idx.byName,saved.targetName);via='savedEcount'}
    if(!list.length){list=pull(idx.byName,alias);via='ecountName'}
    if(!list.length&&saved?.manualCode){list=pull(idx.byCode,saved.manualCode);via='savedCode'}
  }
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
  return {rows:list.filter(c=>!c.use||norm(c.use)==='YES'),via,conflictCodes};
}
function customerChooseByAppliedDate(records,rawDate){
  const date=customerAsOf(rawDate),group=records.map(c=>({...c,_period:customerAppliedPeriod(c.applied||'',date)}));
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
    // v5.02: 규칙관리·매출변환에서 사용자가 직접 저장한 날(manualCodeFrom)부터는
    // 거래처리스트 적용일이 비었거나 해석 불가·만료·미래여도, 기존 종료일·history와
    // 겹쳐도 사용자가 방금 고른 코드를 우선한다. 저장일 이전 날짜는 아래 기존
    // 적용일·history 판정을 그대로 써서 과거 매출 변환의 옛 코드를 지킨다.
    const manualFrom=norm(alias.manualCodeFrom||'');
    if(manualFrom&&asOf>=manualFrom){
      const row=selectedRows[0]||null;
      if(row||alias.allowMissingCode===true){
        return {ok:true,value:code,via:row?'explicitUserMatch':'explicitManualCode',customer:row,period:row?customerAppliedPeriod(row.applied||'',asOf):null,
          warning:row&&norm(row.jangkiName)&&norm(row.jangkiName)!==key?'이카운트 장끼명 불일치(사용자 직접 지정)':''};
      }
    }
    if(chosen.ok){
      const oldBoundedPeriod=choice.ok&&norm(choice.value)!==code&&
        choice.period?.known&&!!choice.period?.end&&
        (!chosen.period?.known || !chosen.period?.start || chosen.period.start>asOf);
      if(!oldBoundedPeriod){
        // 변경 전 거래에 해당하는 기존 역사 코드도 보존한다.
        // 단, 거래처리스트의 현재 적용일이 이미 수기 코드와 같은 코드를 고른 경우에는
        // 기간이 겹치거나 남은 옛 history보다 현재 적용일을 따른다.
        const autoAgrees=choice.ok&&norm(choice.value)===code;
        if(!autoAgrees&&history?.ok&&history.value!==code)return history;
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
    // v5.0 (E): 이름이 겹치는 다른 업체 때문이면 검수 화면에서 둘 중 고를 수 있게 사유를 밝혀 준다.
    if(candidates.conflictCodes?.length>1)return {...choice,nameConflict:true,values:[...candidates.conflictCodes],detail:`'${key}' 이름이 서로 다른 거래처 ${candidates.conflictCodes.length}곳에 겹칩니다(코드 ${candidates.conflictCodes.join(' / ')}). 둘 중 어느 거래처인지 선택해 주세요.`};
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
  const candidates=customerEffectiveCandidates(key,alias);
  const raw=candidates.rows;
  const periods=raw.map(c=>({code:norm(c.code),name:c.name,applied:c.applied||'',period:customerAppliedPeriod(c.applied||'',asOf)}));
  return {result,target,periods,conflictCodes:candidates.conflictCodes||[]};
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
