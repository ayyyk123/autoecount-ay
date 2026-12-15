/* js/27-ar-data.js — 미수관리 데이터(파싱 · 주간 재계산 · 설정)
   구 index.html 인라인 스크립트 L11710~L12330 (실행 순서 유지용 파일) */
// ===== v3.35 미수관리 =====
function arMoney(v){return Math.round(Number(v||0)).toLocaleString('ko-KR')+'원'}
function arIsoToYmd(v){return norm(v).replace(/-/g,'').slice(0,8)}
function arYmdToIso(v){v=ymd(v);return v?`${v.slice(0,4)}-${v.slice(4,6)}-${v.slice(6,8)}`:''}
function arShortDate(v){v=ymd(v);return v?`${Number(v.slice(4,6))}/${Number(v.slice(6,8))}`:''}
function arShortDateWeekday(v){v=ymd(v);if(!v)return '';const d=arDateObj(v);if(!d||Number.isNaN(d.getTime()))return arShortDate(v);const days=['일','월','화','수','목','금','토'];return `${Number(v.slice(4,6))}/${Number(v.slice(6,8))}(${days[d.getDay()]})`}
function arDateObj(v){v=ymd(v);if(!v)return null;return new Date(Number(v.slice(0,4)),Number(v.slice(4,6))-1,Number(v.slice(6,8)))}
function arDateDiffDays(a,b){const x=arDateObj(a),y=arDateObj(b);return x&&y?Math.round((y-x)/86400000):0}
function arPrevSunday(run){const d=arDateObj(run);if(!d)return '';const dow=d.getDay();const diff=dow===0?7:dow;d.setDate(d.getDate()-diff);return `${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}`}
function arOneMonthPassed(sampleDate,cutoff){const s=arDateObj(sampleDate),c=arDateObj(cutoff);if(!s||!c)return false;const y=s.getFullYear(),m=s.getMonth()+1,day=s.getDate();const last=new Date(y,m+1,0).getDate();const next=new Date(y,m,Math.min(day,last));return c>=next}
function arCustomerMaster(code){return (cloud.customers||[]).find(x=>norm(x.code)===norm(code))||null}
function arLocationFrom(row){const loc=norm(row.locationRaw);if(/남평화/.test(loc))return 'nampyeonghwa';const c=arCustomerMaster(row.code);return c&&isNampyeonghwaCustomer(c)?'nampyeonghwa':'warehouse'}
function arLocationLabel(v){return v==='nampyeonghwa'?'남평화':'창고'}
function arStatusLabel(row){if(row.action?.paymentComplete)return '입금완료';if(row.status==='review')return '확인필요';if(row.status==='contact')return '연락대상';if(row.status==='wait')return '정상대기';return '자동제외'}
function arStatusClass(row){if(row.action?.paymentComplete)return 'paid';return row.status||'excluded'}
function arSafeCode(code){return safeId(norm(code)||'no-code')}
function arFileListText(files){return files&&files.length?files.map(f=>f.name).join(' · '):'선택된 파일 없음'}
function arSetLoading(on,text=''){
  arState.loading=!!on;$('arWorkArea')?.classList.toggle('arLoading',!!on);
  if(text&&$('arRunStatus'))$('arRunStatus').textContent=text;
}
function arPickIndex(headers,names){const h=headers.map(norm);for(const n of names){const i=h.indexOf(n);if(i>=0)return i}return -1}
function arFindHeaderByAliases(rows,requiredGroups){for(let i=0;i<Math.min(rows.length,35);i++){const h=(rows[i]||[]).map(norm);if(requiredGroups.every(g=>g.some(x=>h.includes(x))))return i}return -1}
function arMergeIntervals(intervals){const xs=(intervals||[]).filter(x=>x.min&&x.max).sort((a,b)=>a.min.localeCompare(b.min));const out=[];for(const x of xs){const last=out[out.length-1];if(last&&x.min<=last.max){if(x.max>last.max)last.max=x.max}else out.push({...x})}return out}
function arInIntervals(date,intervals){return (intervals||[]).some(x=>date>=x.min&&date<=x.max)}

async function parseArSalesFiles(files){
  const slipMap=new Map(),intervals=[];
  for(const file of [...files]){
    const wb=await readWb(file);let fmin='',fmax='',found=false;
    for(const sh of wb.SheetNames){
      const a=aoaFromSheet(wb,sh);const hi=arFindHeaderByAliases(a,[['일자'],['거래처코드'],['공급가액']]);if(hi<0)continue;found=true;
      const h=a[hi].map(norm),dateI=arPickIndex(h,['일자']),seqI=arPickIndex(h,['순번','No.','NO.','No','전표번호']),codeI=arPickIndex(h,['거래처코드','거래처']),nameI=arPickIndex(h,['거래처명']),supI=arPickIndex(h,['공급가액','공급가']),taxI=arPickIndex(h,['부가세','세액']),memoI=arPickIndex(h,['적요','적요명','메모']);
      for(const r of a.slice(hi+1)){
        const date=ymd(r[dateI]),code=norm(r[codeI]);if(!date||!code)continue;
        if(!fmin||date<fmin)fmin=date;if(!fmax||date>fmax)fmax=date;
        const seq=seqI>=0?norm(r[seqI]):'',name=nameI>=0?norm(r[nameI]):'';
        const key=[date,seq,code].join('|');let o=slipMap.get(key);if(!o)o={key,date,seq,code,name,amount:0,memos:[],rowCount:0};
        o.amount+=num(r[supI])+(taxI>=0?num(r[taxI]):0);o.rowCount++;
        const memo=memoI>=0?norm(r[memoI]):'';if(memo&&!o.memos.includes(memo))o.memos.push(memo);
        if(!o.name&&name)o.name=name;slipMap.set(key,o);
      }
    }
    if(!found)throw new Error(`${file.name}: 판매자료 헤더(일자/거래처코드/공급가액)를 찾지 못했습니다.`);
    if(fmin&&fmax)intervals.push({min:fmin,max:fmax});
  }
  const rows=[...slipMap.values()].map(o=>({...o,amount:Math.round(o.amount),memo:o.memos.join(' / '),sample:/sample|샘플/i.test(o.memos.join(' '))})).sort((a,b)=>a.date.localeCompare(b.date)||a.key.localeCompare(b.key));
  return {rows,intervals:arMergeIntervals(intervals)};
}
async function parseArPaymentFiles(files){
  const map=new Map(),intervals=[];
  for(const file of [...files]){
    const wb=await readWb(file);let fmin='',fmax='',found=false;
    for(const sh of wb.SheetNames){
      const a=aoaFromSheet(wb,sh);const hi=arFindHeaderByAliases(a,[['일자'],['거래처','거래처코드'],['금액']]);if(hi<0)continue;found=true;
      const h=a[hi].map(norm),dateI=arPickIndex(h,['일자']),seqI=arPickIndex(h,['순번','No.','NO.','No']),codeI=arPickIndex(h,['거래처','거래처코드']),nameI=arPickIndex(h,['거래처명']),amtI=arPickIndex(h,['금액','입금액']),memoI=arPickIndex(h,['적요명','적요','메모']);
      for(const r of a.slice(hi+1)){
        const date=ymd(r[dateI]),code=norm(r[codeI]);if(!date||!code)continue;
        if(!fmin||date<fmin)fmin=date;if(!fmax||date>fmax)fmax=date;
        const seq=seqI>=0?norm(r[seqI]):'',name=nameI>=0?norm(r[nameI]):'',amount=Math.round(num(r[amtI])),memo=memoI>=0?norm(r[memoI]):'';
        const key=[date,seq,code].join('|');const prev=map.get(key);
        if(prev){prev.amount+=amount;if(memo&&!prev.memo.includes(memo))prev.memo=[prev.memo,memo].filter(Boolean).join(' / ');if(!prev.name&&name)prev.name=name}
        else map.set(key,{key,date,seq,code,name,amount,memo});
      }
    }
    if(!found)throw new Error(`${file.name}: 입금자료 헤더(일자/거래처/금액)를 찾지 못했습니다.`);
    if(fmin&&fmax)intervals.push({min:fmin,max:fmax});
  }
  return {rows:[...map.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.key.localeCompare(b.key)),intervals:arMergeIntervals(intervals)};
}
function parseArBalanceFile(wb){
  let best=null;
  for(const sh of wb.SheetNames){const a=aoaFromSheet(wb,sh);const hi=arFindHeaderByAliases(a,[['거래처코드'],['거래처명'],['잔액','미수잔액']]);if(hi>=0){best={a,hi,sh};if(/정리전/.test(sh))break}}
  if(!best)throw new Error('미수잔액 파일에서 거래처코드/거래처명/잔액 헤더를 찾지 못했습니다.');
  const h=best.a[best.hi].map(norm),pick=(x)=>arPickIndex(h,x);
  const dayI=pick(['입금지정요일','입금요일']),locI=pick(['창고/남평화','구분','매장/창고']),codeI=pick(['거래처코드']),nameI=pick(['거래처명']),jangkiI=pick(['장끼거래처명']),openingI=pick(['기초채권','이월잔액']),salesI=pick(['재고매출','매출']),receiptI=pick(['수금합계','입금합계','수금']),balanceI=pick(['잔액','미수잔액']);
  const rows=[];
  for(const r of best.a.slice(best.hi+1)){
    const code=norm(r[codeI]),name=norm(r[nameI]);if(!code||!name)continue;
    const rawBalance=r[balanceI];if(rawBalance==null||rawBalance==='')continue;
    rows.push({paymentDay:dayI>=0?norm(r[dayI]):'',locationRaw:locI>=0?norm(r[locI]):'',code,name,jangkiName:jangkiI>=0?norm(r[jangkiI]):'',carryover:openingI>=0?Math.round(num(r[openingI])):null,periodSales:salesI>=0?Math.round(num(r[salesI])):null,periodReceipts:receiptI>=0?Math.round(num(r[receiptI])):null,balance:Math.round(num(rawBalance))});
  }
  const periodText=norm(best.a[0]?.[0]);return {rows,periodText,sheet:best.sh};
}

async function saveArHistory(){
  if(!user)return;
  const previousVersion=String(arState.historyMeta?.version||'');
  const version=String(Date.now()),all=[...arState.sales.map(x=>({t:'s',...x})),...arState.payments.map(x=>({t:'p',...x}))],CHUNK=160,WRITE_BATCH=8;
  const col=userCol('arHistoryChunks');
  // v4.85: 데이터 저장 요청을 8문서 단위로 묶되 원본이 모두 기록되기 전에는 최신 버전을 교체하지 않는다.
  for(let p=0;p<all.length;p+=CHUNK*WRITE_BATCH){
    const batch=db.batch();
    for(let k=p;k<Math.min(all.length,p+CHUNK*WRITE_BATCH);k+=CHUNK){
      const idx=Math.floor(k/CHUNK),id=`${version}_${String(idx).padStart(5,'0')}`;
      batch.set(col.doc(id),{version,index:idx,rows:all.slice(k,k+CHUNK)});
    }
    await batch.commit();
    if(p%(CHUNK*WRITE_BATCH*4)===0)await backupYieldToBrowser();
  }
  const dates=all.map(x=>x.date).filter(Boolean).sort();const meta={version,salesCount:arState.sales.length,paymentCount:arState.payments.length,minDate:dates[0]||'',maxDate:dates[dates.length-1]||'',updatedAtMs:Date.now(),updatedAt:firebase.firestore.FieldValue.serverTimestamp()};
  await userCol('settings').doc('arHistoryMeta').set(meta,{merge:true});arState.historyMeta={...meta,updatedAt:null};
  // 이전 전체 컬렉션 .get()는 모든 옛 문서를 브라우저에 올려 메모리 부담을 일으켰음.
  // 직전 사용 버전만 최대 20문서씩 삭제한다. 그 외 구버전/고아 문서는 자동 삭제하지 않는다.
  if(previousVersion&&previousVersion!==version){
    try{
      for(;;){
        const snap=await col.where('version','==',previousVersion).limit(20).get();
        if(snap.empty)break;
        const batch=db.batch();for(const d of snap.docs)batch.delete(d.ref);
        await batch.commit();
        await backupYieldToBrowser();
      }
    }catch(e){console.warn('미수 이전 버전 청크 정리 실패(현재 데이터는 보존됨)',e)}
  }
  renderArHistoryStatus();
}
async function syncArHistoryFromSelected(salesFiles,paymentFiles){
  if(!user)throw new Error('로그인이 필요합니다.');let changed=false;
  if(salesFiles?.length){const parsed=await parseArSalesFiles(salesFiles);arState.sales=arState.sales.filter(x=>!arInIntervals(x.date,parsed.intervals));const m=new Map(arState.sales.map(x=>[x.key,x]));for(const x of parsed.rows)m.set(x.key,x);arState.sales=[...m.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.key.localeCompare(b.key));changed=true}
  if(paymentFiles?.length){const parsed=await parseArPaymentFiles(paymentFiles);arState.payments=arState.payments.filter(x=>!arInIntervals(x.date,parsed.intervals));const m=new Map(arState.payments.map(x=>[x.key,x]));for(const x of parsed.rows)m.set(x.key,x);arState.payments=[...m.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.key.localeCompare(b.key));changed=true}
  if(!changed)throw new Error('동기화할 판매 또는 입금 파일을 선택해 주세요.');await saveArHistory();return true;
}
async function loadArHistory(){
  arState.sales=[];arState.payments=[];arState.historyMeta=null;if(!user)return;
  const metaSnap=await userCol('settings').doc('arHistoryMeta').get();if(!metaSnap.exists){renderArHistoryStatus();return}const meta=metaSnap.data()||{},version=String(meta.version||'');if(!version)return;
  const snap=await userCol('arHistoryChunks').where('version','==',version).get();const docs=snap.docs.map(d=>d.data()).sort((a,b)=>Number(a.index||0)-Number(b.index||0));
  for(const d of docs)for(const x of d.rows||[]){if(x.t==='s'){const {t,...r}=x;arState.sales.push(r)}else if(x.t==='p'){const {t,...r}=x;arState.payments.push(r)}}
  arState.historyMeta=meta;renderArHistoryStatus();
}
function renderArHistoryStatus(){const el=$('arHistoryStatus');if(!el)return;const m=arState.historyMeta;if(!m){el.textContent='저장된 미수 판매·입금 이력 없음 · 첫 실행은 1/1~현재 전체자료 권장';return}el.innerHTML=`Firebase 정규화 이력 · 판매장끼 <b>${Number(m.salesCount||0).toLocaleString()}</b>건 · 입금 <b>${Number(m.paymentCount||0).toLocaleString()}</b>건<br>${arShortDate(m.minDate)} ~ ${arShortDate(m.maxDate)} · 원본 엑셀파일 자체는 저장하지 않음`;}

async function loadArCustomerSettings(){arState.customerSettings=new Map();if(!user)return;const snap=await userCol('arCustomerSettings').get();for(const d of snap.docs){const x=d.data()||{};arState.customerSettings.set(norm(x.code||d.id),x)}}
async function saveArCustomerSetting(code,patch){
  if(!user)return;
  code=norm(code);
  const prev=arState.customerSettings.get(code)||{};
  arState.customerSettings.set(code,{...prev,...patch,updatedAtMs:Date.now()});
  arQueueCustomerSettingWrite(code,{...patch,updatedAtMs:Date.now()});
  return arState.customerSettings.get(code);
}

function arPaymentDayNumber(text){text=norm(text);if(/요일답장필요/.test(text))return null;if(/당일/.test(text))return 0;if(/월/.test(text))return 1;if(/화/.test(text))return 2;if(/수/.test(text))return 3;if(/목/.test(text))return 4;if(/금/.test(text))return 5;if(/토/.test(text))return 6;if(/일/.test(text))return 7;return null}
function arHasScheduledPaymentDay(text){return arPaymentDayNumber(text)!==null}
function arSampleLabel(x){if(!x)return '';const base=x.full&&!x.uncertain?`SAMPLE ${arMoney(x.amount)}`:`SAMPLE 포함 ${arMoney(x.amount)}`;return x.generalAmount>0?`${base} / 일반 ${arMoney(x.generalAmount)}`:base}
function arTransactionsFor(code,cutoff){const sales=arState.sales.filter(x=>x.code===code&&x.date<=cutoff),payments=arState.payments.filter(x=>x.code===code&&x.date<=cutoff);return {sales,payments}}
function arLastPayment(code,through){
  // 수금보고서의 실제 양수 입금만 마지막입금일로 취급한다. 반제/취소 음수는 제외.
  const key=norm(code),limit=ymd(through)||'99999999';
  let last='';
  for(const p of arState.payments||[]){
    if(norm(p.code)!==key||!ymd(p.date)||p.date>limit||Number(p.amount||0)<=0)continue;
    if(!last||p.date>last)last=p.date;
  }
  return last;
}
function arEstimateOutstandingStart(code,target,cutoff,options={}){
  target=Math.max(0,Math.round(Number(target||0)));
  if(target<=0)return {label:'',exact:true,date:'',diff:0};

  code=norm(code);cutoff=ymd(cutoff)||'99999999';

  // v4.51
  // 잔액파일의 현재 미수잔액을 '정답'으로 두고,
  // 그 잔액이 어떤 최근 매출들로 구성되어 있는지를 뒤에서부터 역산한다.
  //
  // 입금/반품은 오래된 미수부터 차감(FIFO)되므로,
  // 현재 남아 있는 미수는 원칙적으로 '가장 최근 양수 매출들의 꼬리 부분'이다.
  // 따라서 과거 이력 시작 전 기초잔액을 억지로 만들어 5월 같은 오래된 날짜를
  // 남기는 대신, 현재 잔액만큼 최근 매출을 거꾸로 채워 가장 오래된 남은 매출일을 찾는다.
  const sales=(arState.sales||[])
    .filter(x=>norm(x.code)===code&&x.date&&x.date<=cutoff&&Number(x.amount||0)>0&&!(options.excludeCutoffPositive&&x.date===cutoff)&&(!options.minDate||x.date>=options.minDate))
    .map(x=>({
      date:x.date,
      amount:Math.max(0,Math.round(Number(x.amount||0))),
      key:String(x.key||'')
    }))
    .filter(x=>x.amount>0)
    .sort((a,b)=>b.date.localeCompare(a.date)||b.key.localeCompare(a.key));

  if(!sales.length)return {label:'거래이력 부족(추)',exact:false,date:'',diff:target};

  let need=target;
  const used=[];
  for(const x of sales){
    if(need<=0)break;
    const take=Math.min(need,x.amount);
    if(take>0){
      used.push({date:x.date,amount:take,sourceAmount:x.amount,key:x.key});
      need-=take;
    }
  }

  if(need>0){
    const oldest=sales[sales.length-1]?.date||'';
    return {
      label:oldest?`${arShortDate(oldest)} 이전(추)`:'거래이력 부족(추)',
      exact:false,
      date:oldest,
      diff:Math.round(need),
      remainingAmount:Math.round(target-need)
    };
  }

  const dates=[...new Set(used.map(x=>x.date))].sort();
  const startDate=dates[0]||'';
  const oneDay=dates.length===1;
  return {
    label:startDate?(oneDay?arShortDate(startDate):`${arShortDate(startDate)}~`):'',
    exact:true,
    date:startDate,
    diff:0,
    oneDay,
    remainingAmount:target,
    allocation:used
  };
}
function arFindSampleMatch(code,target,cutoff,startDate=''){
  if(target<=0)return null;const from=startDate||'00000000';
  const xs=arState.sales.filter(x=>x.code===code&&x.sample&&x.date<=cutoff&&x.date>=from);if(!xs.length)return null;
  const saleAmount=Math.round(xs.filter(x=>Number(x.amount||0)>0).reduce((s,x)=>s+Number(x.amount||0),0));
  const returnAmount=Math.round(Math.abs(xs.filter(x=>Number(x.amount||0)<0).reduce((s,x)=>s+Number(x.amount||0),0)));
  const net=Math.round(saleAmount-returnAmount);if(net<=0)return null;
  const amount=Math.min(Math.round(target),net),generalAmount=Math.max(0,Math.round(target)-amount);if(amount<=0)return null;
  const positives=xs.filter(x=>Number(x.amount||0)>0).sort((a,b)=>a.date.localeCompare(b.date));
  const date=positives[0]?.date||xs.map(x=>x.date).sort()[0]||'',lastDate=xs.map(x=>x.date).sort().slice(-1)[0]||date;
  const uncertain=net>Math.round(target),full=!uncertain&&Math.abs(amount-Math.round(target))<=1;
  const details=xs.slice().sort((a,b)=>a.date.localeCompare(b.date)||String(a.seq||'').localeCompare(String(b.seq||''))).map(x=>({date:x.date,seq:x.seq||'',amount:Math.round(Number(x.amount||0)),memo:x.memo||''}));
  return {date,lastDate,amount,netAmount:net,saleAmount,returnAmount,generalAmount,full,uncertain,details,old:date?arOneMonthPassed(date,cutoff):false,source:`SAMPLE 판매 ${arMoney(saleAmount)} - SAMPLE 반품 ${arMoney(returnAmount)} = SAMPLE 순액 ${arMoney(net)}`};
}
function arPaymentsAfter(code,cutoff,through='99999999'){return arState.payments.filter(x=>x.code===code&&x.date>cutoff&&x.date<=through).reduce((s,x)=>s+x.amount,0)}
function arPaymentsOn(code,date){return arState.payments.filter(x=>x.code===code&&x.date===date).reduce((s,x)=>s+Math.max(0,Number(x.amount||0)),0)}
function arPaymentProgress(code,cutoff,target,through='99999999'){const xs=arState.payments.filter(x=>x.code===code&&x.date>cutoff&&x.date<=through&&Number(x.amount||0)>0).sort((a,b)=>a.date.localeCompare(b.date)||String(a.key||'').localeCompare(String(b.key||'')));let total=0,completedDate='';for(const x of xs){total+=Math.max(0,Number(x.amount||0));if(!completedDate&&target>0&&total>=target)completedDate=x.date}return {total:Math.round(total),completedDate}}
function arSampleDateLabel(x){if(!x||!x.date)return '';const a=arShortDate(x.date),b=x.lastDate&&x.lastDate!==x.date?arShortDate(x.lastDate):'';return b?`${a}~${b}`:a}
function arSampleOnly(r){return !!(r.sampleMatch&&Number(r.sampleMatch.generalAmount||0)<=0&&Number(r.sampleMatch.amount||0)>=Math.max(0,Number(r.baseBalance||0)-1))}
function arSalesOn(code,date){return arState.sales.filter(x=>x.code===code&&x.date===date).reduce((s,x)=>s+x.amount,0)}
function arLatestHistoryDate(){const d=[...arState.sales.map(x=>x.date),...arState.payments.map(x=>x.date)].filter(Boolean).sort();return d[d.length-1]||''}
function arWeeklyCycleStart(cutoff){
  const d=arDateObj(cutoff);if(!d)return '';
  d.setDate(d.getDate()-7);
  return `${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}`;
}
function arReconcileWeeklyBase(b,cutoff){
  // v4.21: 잔액파일의 '최종 잔액'을 기준점으로 그대로 사용한다.
  // 주간 잔액파일은 일요일 반품/입금까지 반영되어 있고 일요일 정상매출(+)은 아직 미반영된 운영방식이므로,
  // 기준일(일요일)부터 최신 판매이력까지의 양수 매출만 잔액파일 위에 추가한다.
  // 기준일 당일 반품(-)과 입금은 이미 잔액파일에 있으므로 다시 반영하지 않는다.
  // 기준일 다음날부터의 반품/입금은 refreshArWeekPayments()에서 현재 미수잔액에 차감된다.
  const fileBalance=Math.round(Number(b?.balance||0));
  if(!cutoff)return {fileBalance,balance:fileBalance,adjustment:0,applied:false,start:'',sales:0,paid:0,through:''};
  const code=norm(b.code),through=arLatestHistoryDate()||cutoff;
  const addedSales=(arState.sales||[])
    .filter(x=>norm(x.code)===code&&x.date>=cutoff&&x.date<=through&&Number(x.amount||0)>0)
    .reduce((sum,x)=>sum+Math.round(Number(x.amount||0)),0);
  const balance=Math.round(fileBalance+addedSales);
  return {
    fileBalance,
    balance,
    adjustment:Math.round(addedSales),
    applied:Math.round(addedSales)!==0,
    start:cutoff,
    sales:Math.round(addedSales),
    paid:0,
    through,
    sourceMode:'fileFinalBalance'
  };
}
function arClassifyRow(b,runDate,cutoff,mode='weekly'){
  const setting=arState.customerSettings.get(norm(b.code))||{},paymentDay=norm(b.paymentDay||setting.paymentDay),location=arLocationFrom(b),permanentExclude=!!setting.permanentExclude;
  const currentMode=mode==='current',recon=currentMode?{fileBalance:Math.round(b.balance||0),balance:Math.round(b.balance||0),adjustment:0,applied:false,start:''}:arReconcileWeeklyBase(b,cutoff),baseBalance=Math.round(recon.balance),latest=arLatestHistoryDate()||runDate,relief=currentMode?{paymentTotal:0,returnTotal:0,total:0}:arResolutionProgress(b.code,cutoff,baseBalance,latest),weekPaid=Math.round(relief.paymentTotal||0),weekReturned=Math.round(relief.returnTotal||0),remaining=Math.max(0,baseBalance-Math.round(relief.total||0)),lastPayment=arLastPayment(b.code,cutoff),est=arEstimateOutstandingStart(b.code,baseBalance,cutoff,{excludeCutoffPositive:mode==='weekly'}),sample=arFindSampleMatch(b.code,baseBalance,cutoff,est.date);
  const fileDiff=(b.carryover==null||b.periodSales==null||b.periodReceipts==null)?null:Math.round((b.carryover+b.periodSales-b.periodReceipts)-Math.round(Number(b.balance||0)));
  let status='contact',reason=currentMode?'현재 기준 미수잔액 남음':'전주 미수잔액 남음';const samplePrefix=sample?`${arSampleLabel(sample)} · `:'';
  if(baseBalance<=0){status='excluded';reason='미수잔액 없음'}
  else if(Math.abs(baseBalance)<600){status='excluded';reason='600원 미만 별도표시'}
  else if(Number.isFinite(Number(setting.uncollectibleAmount))&&Number(setting.uncollectibleAmount)>0&&Math.round(Number(setting.uncollectibleAmount))===baseBalance){status='excluded';reason='못 받는 금액 확정 · 현재 잔액과 일치'}
  else if(fileDiff!=null&&fileDiff!==0){status='review';reason=`미수파일 계산불일치 ${arMoney(fileDiff)} · 거래내역 확인 필요`}
  else if(sample&&sample.full&&!sample.uncertain){if(sample.old){status='contact';reason=`${sample.source} · 1개월 경과 · 반납요청`}else{status='excluded';reason=`${sample.source} · 1개월 미만 연락제외`}}
  else {
    const due=arPaymentDayNumber(paymentDay),runObj=arDateObj(runDate),runDow=runObj?((runObj.getDay()+6)%7)+1:1;
    if(/요일답장필요/.test(paymentDay)){status='review';reason=samplePrefix+'입금요일 답장/확인 필요'}
    else if(due!==null){
      if(due===0){status=remaining>0?'contact':'wait';reason=samplePrefix+(remaining>0?(currentMode?'당일입금 거래처 · 현재 미수 미입금':'당일입금 거래처 · 전주 미수 미입금'):'당일입금 완결')}
      else if(runDow<due){status='wait';reason=samplePrefix+`${paymentDay} 입금예정 · 해당 요일에 확인`}
      else {status=remaining>0?'contact':'wait';reason=samplePrefix+(remaining>0?`${paymentDay} 입금일 도래/경과 · 미입금 확인`:`${paymentDay} 입금 완결`)}
    } else {status=remaining>0?'contact':'wait';reason=samplePrefix+(remaining>0?(currentMode?'현재 미수잔액 남음 · 입금요일 미지정':'전주 미수잔액 남음 · 입금요일 미지정'):(currentMode?'현재 미수 완결':'전주 미수 완결'))}
    if(!est.exact&&status!=='excluded')reason+=` · 미수 시작일 ${est.label}`;
  }
  return {...b,weekKey:runDate,runDate,cutoff,mode,paymentDay,location,permanentExclude,fileBaseBalance:recon.fileBalance,historyBalanceAdjustment:recon.adjustment,historyBalanceAdjusted:!!recon.applied,historyBalanceStart:recon.start||'',historyPeriodSales:recon.sales??null,historyPeriodReceipts:recon.paid??null,baseBalance,weekPaid,weekReturned,remaining,lastPayment,lastPaymentAtCutoff:lastPayment,outstandingLabel:est.label,outstandingExact:est.exact,outstandingDate:est.date,outstandingDiff:est.diff,sampleMatch:sample,status,reason,fileDiff,action:{}};
}

async function saveArWeekBase(runDate,cutoff,rows,periodText='',mode='weekly'){
  if(!user)throw new Error('로그인이 필요합니다.');const weekKey=runDate,version=String(Date.now()),CHUNK=110;
  for(let p=0;p<rows.length;p+=CHUNK){const idx=Math.floor(p/CHUNK);await userCol('arWeekChunks').doc(`${safeId(weekKey)}_${version}_${String(idx).padStart(4,'0')}`).set({weekKey,version,index:idx,rows:rows.slice(p,p+CHUNK)});}
  const meta={weekKey,version,runDate,cutoff,mode,periodText,rowCount:rows.length,totalBalance:rows.reduce((s,x)=>s+x.baseBalance,0),createdAtMs:Date.now(),updatedAt:firebase.firestore.FieldValue.serverTimestamp()};await userCol('arWeeks').doc(safeId(weekKey)).set(meta,{merge:true});
  try{const old=await userCol('arWeekChunks').where('weekKey','==',weekKey).get();const del=old.docs.filter(d=>String(d.data()?.version||'')!==version);for(let p=0;p<del.length;p+=350){const b=db.batch();for(const d of del.slice(p,p+350))b.delete(d.ref);await b.commit()}}catch(e){console.warn('이전 미수 주간청크 정리 실패',e)}
  arState.weekMeta=meta;arState.activeWeek=weekKey;arState.weekRows=rows;try{localStorage.setItem(AR_LAST_WEEK_KEY,weekKey)}catch(e){}await loadArWeeksIndex();await loadArWeekActions(weekKey);refreshArWeekPayments();renderArAll();
}
async function loadArWeeksIndex(){arState.weeks=[];if(!user)return;const snap=await userCol('arWeeks').get();arState.weeks=snap.docs.map(d=>d.data()).sort((a,b)=>String(b.runDate||'').localeCompare(String(a.runDate||'')));const sel=$('arWeekSelect');if(sel){const current=arState.activeWeek||sel.value;sel.innerHTML='<option value="">저장된 정리기록 선택</option>'+arState.weeks.map(w=>`<option value="${escAttr(w.weekKey)}">${arYmdToIso(w.runDate)} · ${Number(w.rowCount||0).toLocaleString()}곳</option>`).join('');if(current&&arState.weeks.some(w=>w.weekKey===current))sel.value=current}}
async function loadArWeekActions(weekKey){arState.actions=new Map();if(!user||!weekKey)return;const snap=await userCol('arWeekActions').where('weekKey','==',weekKey).get();for(const d of snap.docs){const x=d.data()||{};arState.actions.set(norm(x.code),x)}}
async function loadArWeek(weekKey){if(!user||!weekKey)return;arSetLoading(true,'저장된 정리기록을 불러오는 중…');try{const metaSnap=await userCol('arWeeks').doc(safeId(weekKey)).get();if(!metaSnap.exists)throw new Error('선택한 정리기록을 찾지 못했습니다.');const meta=metaSnap.data()||{},version=String(meta.version||'');const snap=await userCol('arWeekChunks').where('weekKey','==',weekKey).get();const docs=snap.docs.map(d=>d.data()).filter(x=>String(x.version||'')===version).sort((a,b)=>Number(a.index||0)-Number(b.index||0));const rows=[];for(const d of docs)rows.push(...(d.rows||[]));arState.activeWeek=weekKey;arState.weekMeta=meta;arState.weekRows=rows;await loadArWeekActions(weekKey);refreshArWeekPayments();if($('arRunDate'))$('arRunDate').value=arYmdToIso(meta.runDate);if($('arWeekSelect'))$('arWeekSelect').value=weekKey;try{localStorage.setItem(AR_LAST_WEEK_KEY,weekKey)}catch(e){}renderArAll();$('arRunStatus').textContent=`${arYmdToIso(meta.runDate)} ${meta.mode==='current'?'현재기준 정리':'월요일 주간정리'}를 불러왔습니다.`}finally{arSetLoading(false)}}
async function deleteArWeek(weekKey){
  if(!user)throw new Error('로그인이 필요합니다.');
  if(!weekKey)throw new Error('삭제할 정리기록을 먼저 선택해 주세요.');
  const meta=(arState.weeks||[]).find(w=>String(w.weekKey||'')===String(weekKey||''))||{};
  const dateText=arYmdToIso(meta.runDate||weekKey)||weekKey;
  const modeText=meta.mode==='current'?'현재기준 정리':'월요일 주간정리';
  if(!confirm(`${dateText} ${modeText} 기록을 삭제할까요?\n\n삭제되는 것: 해당 정리 결과·체크/메모\n유지되는 것: 판매/입금 거래이력·거래처 설정·다른 메뉴 자료`))return;
  arSetLoading(true,'선택한 미수 정리기록을 삭제하는 중…');
  try{
    const [chunkSnap,actionSnap]=await Promise.all([
      userCol('arWeekChunks').where('weekKey','==',weekKey).get(),
      userCol('arWeekActions').where('weekKey','==',weekKey).get()
    ]);
    const refs=[...chunkSnap.docs.map(d=>d.ref),...actionSnap.docs.map(d=>d.ref),userCol('arWeeks').doc(safeId(weekKey))];
    for(let p=0;p<refs.length;p+=350){
      const batch=db.batch();
      for(const ref of refs.slice(p,p+350))batch.delete(ref);
      await batch.commit();
    }
    if(String(arState.activeWeek||'')===String(weekKey)){
      arState.activeWeek='';arState.weekMeta=null;arState.weekRows=[];arState.actions=new Map();
      try{localStorage.removeItem(AR_LAST_WEEK_KEY)}catch(e){}
    }
    await loadArWeeksIndex();
    if($('arWeekSelect'))$('arWeekSelect').value='';
    renderArAll();
    if($('arRunStatus'))$('arRunStatus').textContent=`✓ ${dateText} ${modeText} 기록을 삭제했습니다. 판매·입금 거래이력과 다른 메뉴 자료는 유지됩니다.`;
  }finally{arSetLoading(false)}
}
async function saveArAction(code,patch){if(!user||!arState.activeWeek)return;const view=typeof arCaptureViewPosition==='function'?arCaptureViewPosition():null;code=norm(code);const prev=arState.actions.get(code)||{},next={...prev,...patch,weekKey:arState.activeWeek,code,updatedAtMs:Date.now()};arState.actions.set(code,next);await userCol('arWeekActions').doc(safeId(`${arState.activeWeek}|${code}`)).set({...next,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});refreshArWeekPayments();renderArAll();if(view&&typeof arRestoreViewPosition==='function')arRestoreViewPosition(view);}
function refreshArWeekPayments(){
  const latest=arLatestHistoryDate()||'99999999';
  for(const r of arState.weekRows){
    const prog=arPaymentProgress(r.code,r.cutoff,Number(r.baseBalance||0),latest);
    r.runDatePaid=prog.total;
    r.runDateResolved=Number(r.baseBalance||0)>0&&prog.total>=Number(r.baseBalance||0);
    r.runDatePartial=!r.runDateResolved&&prog.total>0;
    r.paymentCompletedDate=prog.completedDate||'';
    r.lastPayment=arLastPayment(r.code,latest)||r.lastPaymentAtCutoff||'';
    if(!r.lastPaymentAtCutoff)r.lastPaymentAtCutoff=arLastPayment(r.code,r.cutoff);
    r.action=arState.actions.get(norm(r.code))||{};
    r.weekPaid=prog.total;
    r.remaining=Math.max(0,Number(r.baseBalance||0)-prog.total);
    r.paidCandidate=arIsResolved(r);
  }
}
function arHasManualResolution(r){return typeof (r?.action||{}).manualResolved==='boolean'}
function arIsResolved(r){const a=r?.action||{};return typeof a.manualResolved==='boolean'?a.manualResolved:!!r?.runDateResolved}
function arIsPartial(r){if(arHasManualResolution(r))return false;return !r?.runDateResolved&&!!r?.runDatePartial}
function arResolutionPlain(r){const a=r?.action||{};if(typeof a.manualResolved==='boolean')return a.manualResolved?'해소(수동)':'미해소(수동)';return r?.runDateResolved?'해소':r?.runDatePartial?'부분입금':'미해소'}
window.arSetManualResolution=function(code,checked){saveArAction(code,{manualResolved:!!checked,manualResolvedAtMs:Date.now()}).catch(e=>alert(e.message||e))}
window.arClearManualResolution=function(code){saveArAction(code,{manualResolved:null,manualResolvedAtMs:null}).catch(e=>alert(e.message||e))}
function arEffectiveBalance(r){
  const a=r?.action||{};
  if(a.reviewStatus==='done'&&Number.isFinite(Number(a.reviewedBalance)))return Math.max(0,Math.round(Number(a.reviewedBalance)));
  return Math.max(0,Math.round(Number(r?.baseBalance||0)));
}
function arIsShinsangRow(r){
  const c=arCustomerMaster(r.code)||{};
  return /신상마켓/i.test([r.name,r.jangkiName,r.locationRaw,c.name,c.jangkiName].map(norm).join(' '));
}
function arUncollectibleAmount(code){const s=arState.customerSettings.get(norm(code))||{};const n=Number(s.uncollectibleAmount);return Number.isFinite(n)&&n>0?Math.round(n):0}
function arUncollectibleMatches(r){const n=arUncollectibleAmount(r.code);return n>0&&n===Math.round(Number(r.baseBalance||0))}
function arReviewRouteToBox(r){
  const a=r.action||{};
  if(a.reviewStatus==='need')return true;
  if(a.reviewStatus==='done'){
    const bal=Number.isFinite(Number(a.reviewedBalance))?Math.max(0,Math.round(Number(a.reviewedBalance))):Number(r.baseBalance||0);
    if(bal<=0)return true;
    return !a.reviewReturnToList;
  }
  return false;
}
const AR_COLUMNS=[
  {key:'location',label:'구분',filter:'location'},
  {key:'paymentDay',label:'입금요일',filter:'paymentDay'},
  {key:'code',label:'거래처코드',filter:'text'},
  {key:'name',label:'거래처명 (장끼거래처명)',filter:'text',wide:true},
  {key:'carryover',label:'이월잔액',filter:'text'},
  {key:'periodSales',label:'매출액',filter:'text'},
  {key:'periodReceipts',label:'입금액',filter:'text'},
  {key:'baseBalance',label:'미수잔액',filter:'text'},
  {key:'offset',label:'상계처리',filter:'text',action:true},
  {key:'adjustedBalance',label:'상계후잔액',filter:'text'},
  {key:'lastPayment',label:'마지막입금일',filter:'text'},
  {key:'outstanding',label:'미수시작일',filter:'text'},
  {key:'streak',label:'연속등장',filter:'streak'},
  {key:'sample',label:'SAMPLE',filter:'sample'},
  {key:'resolution',label:'미수해소',filter:'resolution'},
  {key:'shipStatus',label:'물건출고',filter:'ship',action:true},
  {key:'review',label:'별표',filter:'review',action:true},
  {key:'uncollectible',label:'못받음확정',filter:'uncollectible',action:true}
];
const AR_DEFAULT_COLUMN_ORDER=AR_COLUMNS.map(x=>x.key);
function arColumnDef(key){return AR_COLUMNS.find(x=>x.key===key)||null}
function arLoadColumnOrder(){
  let xs=[];try{xs=JSON.parse(localStorage.getItem(AR_COLUMN_ORDER_KEY)||'[]')}catch(e){}
  const valid=xs.filter(k=>AR_DEFAULT_COLUMN_ORDER.includes(k));for(const k of AR_DEFAULT_COLUMN_ORDER)if(!valid.includes(k))valid.push(k);arState.columnOrder=valid;return valid;
}
function arColumnOrder(){return arState.columnOrder?.length?arState.columnOrder:arLoadColumnOrder()}
function arSaveColumnOrder(){try{localStorage.setItem(AR_COLUMN_ORDER_KEY,JSON.stringify(arState.columnOrder||AR_DEFAULT_COLUMN_ORDER))}catch(e){}}
const AR_DEFAULT_WIDTHS={location:82,paymentDay:96,code:105,name:220,carryover:92,periodSales:92,periodReceipts:92,baseBalance:95,offset:190,adjustedBalance:100,lastPayment:92,outstanding:105,streak:82,sample:155,resolution:105,shipStatus:105,review:260,uncollectible:170};
function arLoadColumnWidths(){if(Object.keys(arState.columnWidths||{}).length)return arState.columnWidths;let x={};try{x=JSON.parse(localStorage.getItem(AR_COLUMN_WIDTH_KEY)||'{}')||{}}catch(e){}for(const k of AR_DEFAULT_COLUMN_ORDER){const n=Number(x[k]);if(Number.isFinite(n)&&n>=60&&n<=500)arState.columnWidths[k]=n}return arState.columnWidths}
function arColumnWidth(key){arLoadColumnWidths();return Math.round(Number(arState.columnWidths[key]||AR_DEFAULT_WIDTHS[key]||100))}
function arSaveColumnWidths(){try{localStorage.setItem(AR_COLUMN_WIDTH_KEY,JSON.stringify(arState.columnWidths||{}))}catch(e){}}
function arTableWidth(){return arColumnOrder().reduce((s,k)=>s+arColumnWidth(k),0)}
window.arStartResize=function(ev,key){ev.preventDefault();ev.stopPropagation();const startX=ev.clientX,startW=arColumnWidth(key);const move=e=>{const w=Math.max(60,Math.min(500,Math.round(startW+(e.clientX-startX))));arState.columnWidths[key]=w;document.querySelectorAll(`col[data-ar-col="${CSS.escape(key)}"]`).forEach(c=>c.style.width=w+'px');const tw=arTableWidth();document.querySelectorAll('.arDataTable').forEach(t=>{t.style.width=tw+'px';t.style.minWidth=tw+'px'})};const up=()=>{document.removeEventListener('mousemove',move);document.removeEventListener('mouseup',up);arSaveColumnWidths();renderArResultTable()};document.addEventListener('mousemove',move);document.addEventListener('mouseup',up)}
function arLoadBoxOpen(){if(Object.keys(arState.boxOpen||{}).length)return;try{arState.boxOpen=JSON.parse(localStorage.getItem(AR_BOX_OPEN_KEY)||'{}')||{}}catch(e){arState.boxOpen={}}}
function arBoxIsOpen(key){arLoadBoxOpen();return arState.boxOpen[key]!==false}
window.arRememberBoxOpen=function(key,open){arLoadBoxOpen();arState.boxOpen[key]=!!open;try{localStorage.setItem(AR_BOX_OPEN_KEY,JSON.stringify(arState.boxOpen))}catch(e){}}
window.arDragColumnStart=function(ev,key){try{ev.dataTransfer.effectAllowed='move';ev.dataTransfer.setData('text/plain',key)}catch(e){}}
window.arDropColumn=function(ev,targetKey){
  ev.preventDefault();let source='';try{source=ev.dataTransfer.getData('text/plain')}catch(e){}if(!source||source===targetKey)return;
  const order=[...arColumnOrder()],a=order.indexOf(source),b=order.indexOf(targetKey);if(a<0||b<0)return;order.splice(a,1);order.splice(b,0,source);arState.columnOrder=order;arSaveColumnOrder();renderArResultTable();
}
function arBoxFilterObj(boxKey){if(!arState.boxFilters)arState.boxFilters={};if(!arState.boxFilters[boxKey])arState.boxFilters[boxKey]={};return arState.boxFilters[boxKey]}
function arBoxSortObj(boxKey){if(!arState.boxSorts)arState.boxSorts={};return arState.boxSorts[boxKey]||{key:'',dir:''}}
function arSetBoxSort(boxKey,key,dir){if(!arState.boxSorts)arState.boxSorts={};if(!dir)delete arState.boxSorts[boxKey];else arState.boxSorts[boxKey]={key,dir}}
function arPlainValue(r,key){
  const a=r.action||{},eff=arEffectiveBalance(r);
  if(key==='location')return arLocationLabel(r.location);
  if(key==='paymentDay')return r.paymentDay||'';
  if(key==='code')return r.code||'';
  if(key==='name')return [r.name,r.jangkiName].filter(Boolean).join(' / ');
  if(key==='carryover')return r.carryover==null?'':String(Math.round(Number(r.carryover||0)));
  if(key==='periodSales')return r.periodSales==null?'':String(Math.round(Number(r.periodSales||0)));
  if(key==='periodReceipts')return r.periodReceipts==null?'':String(Math.round(Number(r.periodReceipts||0)));
  if(key==='baseBalance')return String(eff);
  if(key==='lastPayment')return r.lastPayment||'';
  if(key==='outstanding')return r.outstandingLabel||'';
  if(key==='streak')return String(Math.max(1,Number(r.consecutiveWeeks||1)));
  if(key==='sample')return r.sampleMatch?`${arSampleDateLabel(r.sampleMatch)} · ${arMoney(Math.round(Number(r.sampleMatch.amount||0)))}`:'없음';
  if(key==='resolution')return arResolutionPlain(r);
  if(key==='shipStatus')return a.shipStatus==='X'?(a.shipAutoCarry?'X 자동이월':'X'):'O';
  if(key==='review')return a.reviewStatus==='need'?(a.reviewAutoCarry?'확인필요 자동이월':'확인필요'):a.reviewStatus==='done'?'확인완료':'없음';
  if(key==='uncollectible')return arUncollectibleAmount(r.code)>0?`등록 ${arMoney(arUncollectibleAmount(r.code))}`:'미등록';
  return '';
}
const AR_MONEY_COLUMN_KEYS=new Set(['carryover','periodSales','periodReceipts','baseBalance','adjustedBalance']);
function arFilterOptionLabel(key,value){if(value==='')return '(빈값)';if(AR_MONEY_COLUMN_KEYS.has(key)&&Number.isFinite(Number(value)))return arMoney(Number(value));if(key==='streak'&&Number.isFinite(Number(value)))return `${Number(value)}주째`;if(key==='lastPayment')return arShortDateWeekday(value)||value;return value}
function arBoxRawRows(boxKey){const groups=arGroupRows();return groups[boxKey]||[]}
function arDistinctFilterValues(boxKey,key){const vals=[...new Set(arBoxRawRows(boxKey).map(r=>String(arPlainValue(r,key)??'')))];vals.sort((a,b)=>arCompareValues(key,a,b));return vals}
function arCompareValues(key,a,b){
  if(AR_MONEY_COLUMN_KEYS.has(key)||key==='streak')return Number(a||0)-Number(b||0);
  if(key==='paymentDay'){const da=arPaymentDayNumber(a),db=arPaymentDayNumber(b),aa=da===null?99:da,bb=db===null?99:db;return aa-bb||String(a).localeCompare(String(b),'ko')}
  if(key==='lastPayment')return String(a).localeCompare(String(b));
  return String(a).localeCompare(String(b),'ko',{numeric:true,sensitivity:'base'});
}
function arCompareRows(a,b,key,dir){let av=arPlainValue(a,key),bv=arPlainValue(b,key),c=arCompareValues(key,av,bv);if(c===0)c=String(a.name||'').localeCompare(String(b.name||''),'ko');return dir==='desc'?-c:c}
function arPassBoxFilters(r,boxKey){const f=arBoxFilterObj(boxKey);for(const [key,selected] of Object.entries(f)){if(!Array.isArray(selected))continue;if(selected.length===0)return false;const v=String(arPlainValue(r,key)??'');if(!selected.includes(v))return false}return true}
function arRowsForBox(boxKey){let rows=arBoxRawRows(boxKey).filter(r=>arPassBoxFilters(r,boxKey));const sort=arBoxSortObj(boxKey);if(sort.key&&sort.dir)rows=rows.slice().sort((a,b)=>arCompareRows(a,b,sort.key,sort.dir));return rows}
window.arCloseColumnMenu=function(){document.querySelectorAll('.arFilterPopup').forEach(x=>x.remove())}
window.arOpenColumnMenu=function(ev,boxKey,key){
  ev.preventDefault();ev.stopPropagation();arCloseColumnMenu();const def=arColumnDef(key);if(!def)return;const values=arDistinctFilterValues(boxKey,key),current=arBoxFilterObj(boxKey)[key],selected=new Set(Array.isArray(current)?current:values),sort=arBoxSortObj(boxKey),rect=ev.currentTarget.getBoundingClientRect();
  const pop=document.createElement('div');pop.className='arFilterPopup';pop.addEventListener('mousedown',e=>e.stopPropagation());
  const title=document.createElement('div');title.className='arFilterPopupTitle';title.textContent=def.label;pop.appendChild(title);
  const sortRow=document.createElement('div');sortRow.className='arFilterSortRow';let tempDir=sort.key===key?sort.dir:'';[['','정렬없음'],['asc','오름차순'],['desc','내림차순']].forEach(([d,t])=>{const b=document.createElement('button');b.type='button';b.className='arFilterSortBtn'+(tempDir===d?' active':'');b.textContent=t;b.onclick=()=>{tempDir=d;sortRow.querySelectorAll('button').forEach(x=>x.classList.remove('active'));b.classList.add('active')};sortRow.appendChild(b)});pop.appendChild(sortRow);
  const search=document.createElement('input');search.className='arFilterSearch';search.placeholder='목록 검색';pop.appendChild(search);
  const quick=document.createElement('div');quick.className='arFilterQuick';const allBtn=document.createElement('button'),noneBtn=document.createElement('button');allBtn.type=noneBtn.type='button';allBtn.textContent='전체 선택';noneBtn.textContent='전체 해제';quick.append(allBtn,noneBtn);pop.appendChild(quick);
  const list=document.createElement('div');list.className='arFilterList';const checks=[];for(const value of values){const lab=document.createElement('label');lab.className='arFilterCheck';lab.dataset.search=arFilterOptionLabel(key,value).toLowerCase();const cb=document.createElement('input');cb.type='checkbox';cb.checked=selected.has(value);cb.dataset.value=value;const sp=document.createElement('span');sp.textContent=arFilterOptionLabel(key,value);lab.append(cb,sp);list.appendChild(lab);checks.push(cb)}pop.appendChild(list);
  const setVisible=(checked)=>{list.querySelectorAll('.arFilterCheck').forEach(l=>{if(l.style.display!=='none')l.querySelector('input').checked=checked})};allBtn.onclick=()=>setVisible(true);noneBtn.onclick=()=>setVisible(false);search.oninput=()=>{const q=search.value.trim().toLowerCase();list.querySelectorAll('.arFilterCheck').forEach(l=>l.style.display=!q||l.dataset.search.includes(q)?'flex':'none')};
  const actions=document.createElement('div');actions.className='arFilterActions';const cancel=document.createElement('button'),apply=document.createElement('button');cancel.type=apply.type='button';cancel.textContent='취소';apply.textContent='적용';apply.className='apply';cancel.onclick=arCloseColumnMenu;apply.onclick=()=>{const picked=checks.filter(x=>x.checked).map(x=>x.dataset.value);if(picked.length===values.length)delete arBoxFilterObj(boxKey)[key];else arBoxFilterObj(boxKey)[key]=picked;if(tempDir)arSetBoxSort(boxKey,key,tempDir);else if(sort.key===key)arSetBoxSort(boxKey,'','');arCloseColumnMenu();renderArResultTable()};actions.append(cancel,apply);pop.appendChild(actions);
  document.body.appendChild(pop);const pw=270,ph=Math.min(390,pop.offsetHeight||390);let left=Math.min(window.innerWidth-pw-8,Math.max(8,rect.right-pw)),top=rect.bottom+4;if(top+ph>window.innerHeight-8)top=Math.max(8,rect.top-ph-4);pop.style.left=left+'px';pop.style.top=top+'px';search.focus();
}
if(!window.__arColumnMenuOutsideBound){window.__arColumnMenuOutsideBound=true;document.addEventListener('mousedown',e=>{if(!e.target.closest?.('.arFilterPopup')&&!e.target.closest?.('.arHeaderFilterBtn')&&!e.target.closest?.('.arHeaderLabelBtn'))arCloseColumnMenu()});document.addEventListener('keydown',e=>{if(e.key==='Escape')arCloseColumnMenu()})}
function arGroupRows(){
  const groups={warehouse:[],warehouseSample:[],scheduled:[],nampyeonghwa:[],nampyeonghwaSample:[],shinsang:[],low:[],review:[],excludedUncollectible:[]};
  for(const r of arState.weekRows||[]){
    if(Number(r.baseBalance||0)<=0)continue;
    r.action=arState.actions.get(norm(r.code))||r.action||{};
    if(arUncollectibleMatches(r)){groups.excludedUncollectible.push(r);continue;}
    if(arReviewRouteToBox(r)){groups.review.push(r);continue;}
    const bal=arEffectiveBalance(r);if(bal<=0)continue;
    if(arHasScheduledPaymentDay(r.paymentDay)){groups.scheduled.push(r);continue;}
    if(arIsShinsangRow(r)){groups.shinsang.push(r);continue;}
    if(bal<600){groups.low.push(r);continue;}
    const sampleOnly=arSampleOnly(r);
    if(r.location==='nampyeonghwa')groups[sampleOnly?'nampyeonghwaSample':'nampyeonghwa'].push(r);
    else groups[sampleOnly?'warehouseSample':'warehouse'].push(r);
  }
  for(const xs of Object.values(groups))xs.sort((a,b)=>Number(arEffectiveBalance(b))-Number(arEffectiveBalance(a))||String(a.name||'').localeCompare(String(b.name||''),'ko'));
  return groups;
}
function renderArSummary(){
  const groups=arGroupRows(),rows=['warehouse','warehouseSample','scheduled','nampyeonghwa','nampyeonghwaSample','shinsang','low','review'].flatMap(k=>groups[k]);
  const resolved=rows.filter(r=>arIsResolved(r)).length;
  if($('arSumCount'))$('arSumCount').textContent=`${rows.length.toLocaleString()}곳`;
  if($('arSumBalance'))$('arSumBalance').textContent=arMoney(rows.reduce((s,x)=>s+arEffectiveBalance(x),0));
  if($('arSumResolved'))$('arSumResolved').textContent=`${resolved.toLocaleString()}곳`;
}
function arResolutionCell(r){
  const a=r.action||{},manual=typeof a.manualResolved==='boolean',resolved=arIsResolved(r),partial=arIsPartial(r),amt=Number(r.runDatePaid||0);
  const d=!manual&&r.paymentCompletedDate?arShortDate(r.paymentCompletedDate):'';
  const label=resolved?'해소':partial?'부분입금':'미해소';
  const extra=manual?'<span class="arManualBadge">수동</span><button class="arTinyAction" type="button" onclick="event.stopPropagation();arClearManualResolution(\''+escAttr(r.code)+'\')">자동</button>':(d?`<span class="small">· ${esc(d)} 완료</span>`:(partial?`<span class="small">· ${arMoney(amt)}</span>`:''));
  return `<span class="arInlineCell"><label class="arResolutionCheck"><input type="checkbox" ${resolved?'checked ':''}onchange="arSetManualResolution('${escAttr(r.code)}',this.checked)">${label}</label>${extra}</span>`;
}
function arSampleDetailsForRow(r){const x=r.sampleMatch;if(!x)return [];if(Array.isArray(x.details)&&x.details.length)return x.details;const from=r.outstandingDate||'00000000',cutoff=r.cutoff||'99999999';return arState.sales.filter(v=>v.code===r.code&&v.sample&&v.date>=from&&v.date<=cutoff).sort((a,b)=>a.date.localeCompare(b.date)||String(a.seq||'').localeCompare(String(b.seq||''))).map(v=>({date:v.date,seq:v.seq||'',amount:Math.round(Number(v.amount||0)),memo:v.memo||''}))}
window.arToggleSampleDetail=function(code){if(!arState.sampleExpanded)arState.sampleExpanded={};arState.sampleExpanded[code]=!arState.sampleExpanded[code];renderArResultTable(true)}
function arSampleCell(r){const x=r.sampleMatch;if(!x)return '-';const date=arSampleDateLabel(x),amount=Number(x.amount||0),open=!!arState.sampleExpanded?.[r.code],details=arSampleDetailsForRow(r);let detail='';if(open){detail=`<div class="arSampleDetail">${details.length?details.map(d=>{const n=Number(d.amount||0),cls=n<0?'neg':'pos',kind=n<0?'반품':'판매';return `<div class="arSampleDetailRow"><span>${esc(arShortDate(d.date)||d.date)}${d.seq?` · No.${esc(d.seq)}`:''} · ${kind}</span><b class="${cls}">${n>0?'+':''}${esc(arMoney(n))}</b></div>`}).join(''):'<div>상세 SAMPLE 거래를 찾지 못했습니다.</div>'}</div>`}const general=Number(x.generalAmount||0)>0?` <span class="small">· 일반미수 ${esc(arMoney(x.generalAmount))} 포함</span>`:'';return `<button class="arSampleToggle" type="button" onclick="arToggleSampleDetail('${escAttr(r.code)}')">${esc(date||'날짜미상')} · ${esc(arMoney(amount))} ${open?'▲':'▼'}</button>${general}${detail}`;}
function arShipCell(r){const a=r.action||{},v=a.shipStatus==='X'?'X':'O',carry=v==='X'&&a.shipAutoCarry;return `<span class="arInlineCell"><select class="arShipSelect ${v==='X'?'shipX':''}" onchange="arSetShipStatus('${escAttr(r.code)}',this.value)"><option value="O"${v==='O'?' selected':''}>O</option><option value="X"${v==='X'?' selected':''}>X</option></select>${carry?'<span class="arCarryBadge">자동이월</span>':''}</span>`}
function arReviewCell(r,boxKey){
  const a=r.action||{},status=a.reviewStatus||'',carry=!!a.reviewAutoCarry,carryBadge=carry?'<span class="arCarryBadge">자동이월</span>':'';
  if(status==='need'){
    const val=Number.isFinite(Number(a.reviewedBalance))?Number(a.reviewedBalance):'';
    return `<span class="arInlineCell"><button class="arStarBtn need" title="거래내역 확인 필요" onclick="arToggleReview('${escAttr(r.code)}')">★</button>${carryBadge}<span class="arReviewControls"><input id="arReviewBalance_${arSafeCode(r.code)}" type="number" step="1" value="${escAttr(val)}" placeholder="확인후 잔액"><select id="arReviewReturn_${arSafeCode(r.code)}"><option value="stay">별표박스 유지</option><option value="return">잔액 남으면 원래박스로</option></select><button class="btn light" type="button" onclick="arCompleteReview('${escAttr(r.code)}')">확인완료</button></span></span>`;
  }
  if(status==='done'){
    const bal=Number.isFinite(Number(a.reviewedBalance))?Math.round(Number(a.reviewedBalance)):0,ret=!!a.reviewReturnToList;
    const extra=boxKey==='review'&&bal>0&&!ret?`<button class="arTinyAction" type="button" onclick="arReturnReviewed('${escAttr(r.code)}')">원래박스로</button>`:'';
    return `<span class="arInlineCell"><button class="arStarBtn done" title="확인완료 · 다시 확인하려면 클릭" onclick="arMarkReviewAgain('${escAttr(r.code)}')">★</button><span class="arReviewDoneMeta">확인후 ${arMoney(bal)}${ret&&bal>0?' · 복귀':' · 완료'}</span>${extra}</span>`;
  }
  return `<button class="arStarBtn" title="거래내역 확인 필요로 이동" onclick="arToggleReview('${escAttr(r.code)}')">☆</button>`;
}
function arUncollectibleCell(r){const amt=arUncollectibleAmount(r.code),setting=arState.customerSettings.get(norm(r.code))||{},reason=norm(setting.uncollectibleReason||'');return `<span class="arInlineCell">${amt>0?`<span class="arUncollectibleTag" title="${escAttr(reason||'사유 미입력')}">등록 ${arMoney(amt)}</span>`:''}<button class="arTinyAction" type="button" onclick="arRegisterUncollectible('${escAttr(r.code)}')">${amt>0?'수정':'못받음 등록'}</button></span>`}
function arCellHtml(r,key,boxKey){
  if(key==='location')return arLocationLabel(r.location);
  if(key==='paymentDay')return esc(r.paymentDay||'-');
  if(key==='code')return `<b>${esc(r.code)}</b>`;
  if(key==='name')return `<b>${esc(r.name)}</b>${r.jangkiName?` <span class="small">(${esc(r.jangkiName)})</span>`:''}`;
  if(key==='carryover')return r.carryover==null?'-':arMoney(r.carryover);
  if(key==='periodSales')return r.periodSales==null?'-':arMoney(r.periodSales);
  if(key==='periodReceipts')return r.periodReceipts==null?'-':arMoney(r.periodReceipts);
  if(key==='baseBalance'){if(r.carriedOnly)return `<span class="small">잔액파일 미등장</span>`;const eff=arEffectiveBalance(r),manual=r.action?.reviewStatus==='done'&&Number.isFinite(Number(r.action?.reviewedBalance));return `<span class="arInlineCell"><b>${arMoney(eff)}</b>${manual&&eff!==Number(r.baseBalance||0)?`<span class="small">· 확인전 ${arMoney(r.baseBalance)}</span>`:''}</span>`;}
  if(key==='lastPayment')return r.lastPayment?arShortDateWeekday(r.lastPayment):'-';
  if(key==='outstanding')return esc(r.outstandingLabel||'-');
  if(key==='streak'){const n=Math.max(1,Number(r.consecutiveWeeks||1)),cls=n>=4?' strong':n>=2?' hot':'';return `<span class="arStreakBadge${cls}">${n}주째</span>`;}
  if(key==='sample')return arSampleCell(r);
  if(key==='resolution')return arResolutionCell(r);
  if(key==='shipStatus')return arShipCell(r);
  if(key==='review')return arReviewCell(r,boxKey);
  if(key==='uncollectible')return arUncollectibleCell(r);
  return '-';
}
function arHeaderHtml(boxKey){
  const filter=arBoxFilterObj(boxKey),sort=arBoxSortObj(boxKey);
  return arColumnOrder().map(key=>{const d=arColumnDef(key);if(!d)return '';const active=Array.isArray(filter[key]),mark=sort.key===key?(sort.dir==='asc'?'▲':'▼'):'',w=arColumnWidth(key);return `<th data-ar-col="${escAttr(key)}" style="width:${w}px;min-width:${w}px;max-width:${w}px" ondragover="event.preventDefault()" ondrop="arDropColumn(event,'${escAttr(key)}')"><div class="arThTop"><span class="arDragHandle" draggable="true" ondragstart="arDragColumnStart(event,'${escAttr(key)}')" title="드래그해서 열 순서 변경">⋮⋮</span><button type="button" class="arHeaderLabelBtn${active?' active':''}" draggable="false" title="${escAttr(d.label)} · 클릭해서 필터/정렬" onclick="arOpenColumnMenu(event,'${escAttr(boxKey)}','${escAttr(key)}')"><span class="arHeaderLabelText">${esc(d.label)}</span>${mark?`<span class="arSortMark">${mark}</span>`:''}</button><span class="arColResizer" draggable="false" title="드래그해서 열 너비 조절" onmousedown="arStartResize(event,'${escAttr(key)}')"></span></div></th>`}).join('');
}
function arRowsTable(rows,boxKey){
  const filtered=arRowsForBox(boxKey);if(!filtered.length)return '<div class="jobEmpty">현재 필터에 해당하는 거래처가 없습니다.</div>';const order=arColumnOrder(),tw=arTableWidth(),cols=order.map(key=>`<col data-ar-col="${escAttr(key)}" style="width:${arColumnWidth(key)}px">`).join('');
  const head=`<table class="arDataTable" style="width:${tw}px;min-width:${tw}px"><colgroup>${cols}</colgroup><thead><tr>${arHeaderHtml(boxKey)}</tr></thead><tbody>`;
  const body=filtered.map(r=>{const blocked=r.action?.shipStatus==='X',resolved=arIsResolved(r),rowCls=[blocked?'arShipBlocked':'',resolved?'arPaymentResolved':''].filter(Boolean).join(' ');return `<tr class="${rowCls}">${order.map(key=>`<td data-ar-col="${escAttr(key)}">${arCellHtml(r,key,boxKey)}</td>`).join('')}</tr>`}).join('');return head+body+'</tbody></table>';
}
const AR_BOX_DEFS=[
  {key:'warehouse',title:'창고 거래처 자동정리',cls:'arBoxWarehouse',hint:'입금요일 미지정 일반 미수 · SAMPLE만/신상마켓/600원 미만/별표 대상은 각각 다른 박스로 분리'},
  {key:'warehouseSample',title:'창고 · SAMPLE 잔액만 남은 거래처',cls:'arBoxSample',hint:'입금요일 미지정이며 SAMPLE 판매·반품 순액만 미수로 남은 창고 거래처'},
  {key:'scheduled',title:'입금요일 지정 거래처',cls:'arBoxScheduled',hint:'입금요일이 설정된 거래처를 창고·남평화 구분 없이 한곳에 모아 표시'},
  {key:'nampyeonghwa',title:'남평화 거래처 자동정리',cls:'arBoxNampyeonghwa',hint:'입금요일 미지정 일반 미수 · SAMPLE만/신상마켓/600원 미만/별표 대상은 각각 다른 박스로 분리'},
  {key:'nampyeonghwaSample',title:'남평화 · SAMPLE 잔액만 남은 거래처',cls:'arBoxSample',hint:'입금요일 미지정이며 SAMPLE 판매·반품 순액만 미수로 남은 남평화 거래처'},
  {key:'shinsang',title:'신상마켓',cls:'arBoxShinsang',hint:'신상마켓 거래처는 창고/남평화 일반목록에서 제외하여 통합 표시'},
  {key:'low',title:'600원 미만 소액잔액',cls:'arBoxLow',hint:'1원~599원 미수잔액을 일반 자동정리에서 제외하여 통합 표시'},
  {key:'review',title:'★ 거래내역 확인 필요',cls:'arBoxReview',hint:'노란 별 = 확인 필요 · 초록 별 = 확인완료. 확인 후 잔액을 입력하고, 잔액이 남으면 원래 박스로 돌려보낼지 선택'}
];
function arBoxHtml(def,rows){
  const total=rows.reduce((s,r)=>s+arEffectiveBalance(r),0),open=arBoxIsOpen(def.key),filtered=arRowsForBox(def.key);
  return `<details class="arResultBox ${def.cls||''}" ${open?'open':''} ontoggle="arRememberBoxOpen('${escAttr(def.key)}',this.open)"><summary><span>${esc(def.title)}</span><span class="arBoxMeta">${rows.length.toLocaleString()}곳 · ${arMoney(total)}${filtered.length!==rows.length?` · 필터 ${filtered.length}곳`:''}</span><span class="arBoxActions"><button class="btn light" type="button" onclick="event.preventDefault();event.stopPropagation();arExportBoxExcel('${escAttr(def.key)}')">이 박스 엑셀</button></span></summary><div class="arBoxHint">${esc(def.hint||'')}</div><div class="arResultBody">${arRowsTable(rows,def.key)}</div></details>`;
}
function arUncollectibleManagerHtml(){
  const entries=[...arState.customerSettings.entries()].map(([code,x])=>({code,amount:Number(x?.uncollectibleAmount||0),name:(arState.weekRows||[]).find(r=>norm(r.code)===norm(code))?.name||arCustomerMaster(code)?.name||''})).filter(x=>Number.isFinite(x.amount)&&x.amount>0).sort((a,b)=>a.name.localeCompare(b.name,'ko'));
  const open=arBoxIsOpen('uncollectibleManager');
  const body=entries.length?`<table class="arManagerTable"><thead><tr><th>거래처코드</th><th>거래처명</th><th>못 받는 확정금액</th><th>현재 정리잔액</th><th>현재 제외상태</th><th>관리</th></tr></thead><tbody>${entries.map(x=>{const r=(arState.weekRows||[]).find(z=>norm(z.code)===norm(x.code)),cur=r?Number(r.baseBalance||0):null,match=r&&Math.round(cur)===Math.round(x.amount);return `<tr><td><b>${esc(x.code)}</b></td><td>${esc(x.name||'')}</td><td>${arMoney(x.amount)}</td><td>${cur==null?'-':arMoney(cur)}</td><td>${match?'<span class="arUncollectibleTag arUncollectibleMatch">금액 일치 · 자동정리 제외</span>':'금액 불일치'}</td><td><button class="arTinyAction danger" onclick="arClearUncollectible('${escAttr(x.code)}')">등록삭제</button></td></tr>`}).join('')}</tbody></table>`:'<div class="jobEmpty">등록된 못 받는 확정금액이 없습니다. 각 거래처 행의 ‘못받음 등록’에서 등록할 수 있습니다.</div>';
  return `<details class="arResultBox arBoxManager" ${open?'open':''} ontoggle="arRememberBoxOpen('uncollectibleManager',this.open)"><summary><span>못 받는 금액 확정 관리</span><span class="arBoxMeta">${entries.length.toLocaleString()}곳</span></summary><div class="arBoxHint">거래처별 확정금액과 새 잔액파일의 미수잔액이 <b>정확히 같을 때만</b> 자동정리 결과에서 제외합니다. 금액이 달라지면 다시 자동정리 박스에 표시됩니다.</div><div class="arResultBody">${body}</div></details>`;
}
function renderArResultTable(){
  const box=$('arResultTable');if(!box)return;
  if(!(arState.weekRows||[]).length){box.innerHTML='<div class="jobEmpty">미수 자동정리를 실행하면 결과가 표시됩니다.</div>'+arUncollectibleManagerHtml();return;}
  const groups=arGroupRows();box.innerHTML=AR_BOX_DEFS.map(d=>arBoxHtml(d,groups[d.key]||[])).join('')+arUncollectibleManagerHtml();
}
function renderArAssigneeGroups(){}
function renderArWeeklyTable(){}
function renderArAll(){refreshArWeekPayments();renderArSummary();renderArResultTable()}
function arReclassifyCode(code){const i=arState.weekRows.findIndex(r=>r.code===code);if(i<0)return;const old=arState.weekRows[i],next=arClassifyRow(old,old.runDate,old.cutoff,old.mode||'weekly');next.action=arState.actions.get(norm(code))||old.action||{};arState.weekRows[i]=next;}
window.arToggleAction=(code,key,value)=>saveArAction(code,{[key]:value}).catch(e=>alert(e.message||e));
window.arEditPaymentDay=(code,value)=>saveArCustomerSetting(code,{paymentDay:norm(value)}).then(()=>{arReclassifyCode(code);renderArAll()}).catch(e=>alert(e.message||e));
window.arTogglePermanentExclude=(code,value)=>saveArCustomerSetting(code,{permanentExclude:!!value}).then(()=>{arReclassifyCode(code);renderArAll()}).catch(e=>alert(e.message||e));
window.arSetShipStatus=(code,value)=>saveArAction(code,{shipStatus:value==='X'?'X':'O'}).catch(e=>alert(e.message||e));
window.arToggleReview=async function(code){try{const prev=arState.actions.get(norm(code))||{};if(prev.reviewStatus==='need'){if(!confirm('별표 확인필요를 취소하고 원래 박스로 돌릴까요?'))return;await saveArAction(code,{reviewStatus:'',reviewedBalance:null,reviewReturnToList:false,reviewCompletedAtMs:null});}else await saveArAction(code,{reviewStatus:'need',reviewedBalance:null,reviewReturnToList:false,reviewCompletedAtMs:null});}catch(e){alert(e.message||e)}}
window.arMarkReviewAgain=async function(code){try{if(!confirm('이 거래처를 다시 거래내역 확인 필요(노란 별)로 바꿀까요?'))return;await saveArAction(code,{reviewStatus:'need',reviewReturnToList:false,reviewCompletedAtMs:null});}catch(e){alert(e.message||e)}}
window.arCompleteReview=async function(code){try{const id=arSafeCode(code),input=$(`arReviewBalance_${id}`),sel=$(`arReviewReturn_${id}`),n=Number(input?.value);if(!Number.isFinite(n)||n<0)throw new Error('확인 후 잔액을 0원 이상 숫자로 입력해 주세요.');const bal=Math.round(n),ret=bal>0&&(sel?.value==='return');await saveArAction(code,{reviewStatus:'done',reviewedBalance:bal,reviewReturnToList:ret,reviewCompletedAtMs:Date.now()});}catch(e){alert(e.message||e)}}
window.arReturnReviewed=async function(code){try{const a=arState.actions.get(norm(code))||{},bal=Number(a.reviewedBalance||0);if(bal<=0)throw new Error('확인 후 잔액이 0원이면 원래 미수박스로 보낼 필요가 없습니다.');await saveArAction(code,{reviewStatus:'done',reviewReturnToList:true});}catch(e){alert(e.message||e)}}
window.arRegisterUncollectible=async function(code){try{const r=(arState.weekRows||[]).find(x=>norm(x.code)===norm(code)),prev=arUncollectibleAmount(code),base=r?Math.round(Number(r.baseBalance||0)):prev;const ans=prompt('이 거래처에서 실제로 못 받는 것으로 확정된 금액을 입력하세요.\n새 잔액파일의 미수잔액이 이 금액과 정확히 같을 때만 자동정리에서 제외됩니다.',String(prev||base||''));if(ans===null)return;const n=Number(String(ans).replace(/,/g,''));if(!Number.isFinite(n)||n<=0)throw new Error('1원 이상의 확정금액을 입력해 주세요.');await saveArCustomerSetting(code,{uncollectibleAmount:Math.round(n),uncollectibleRegisteredAtMs:Date.now()});renderArAll();}catch(e){alert(e.message||e)}}
window.arClearUncollectible=async function(code){try{if(!confirm('이 거래처의 못 받는 확정금액 등록을 삭제할까요?'))return;await saveArCustomerSetting(code,{uncollectibleAmount:null,uncollectibleRegisteredAtMs:null});renderArAll();}catch(e){alert(e.message||e)}}

function arExportRowObject(r){
  const a=r.action||{};return {
    location:arLocationLabel(r.location),paymentDay:r.paymentDay||'',code:r.code||'',name:[r.name,r.jangkiName].filter(Boolean).join(' / '),carryover:r.carryover==null?'':r.carryover,periodSales:r.periodSales==null?'':r.periodSales,periodReceipts:r.periodReceipts==null?'':r.periodReceipts,baseBalance:arEffectiveBalance(r),lastPayment:r.lastPayment?arYmdToIso(r.lastPayment):'',outstanding:r.outstandingLabel||'',sample:r.sampleMatch?`${arSampleDateLabel(r.sampleMatch)} · ${arMoney(Number(r.sampleMatch.amount||0))}`:'',resolution:arHasManualResolution(r)?arResolutionPlain(r):(r.runDateResolved?'해소':r.runDatePartial?`부분입금 ${arMoney(r.runDatePaid||0)}`:'미해소'),shipStatus:a.shipStatus==='X'?'X':'O',review:a.reviewStatus==='need'?'확인필요':a.reviewStatus==='done'?`확인완료 · 잔액 ${arMoney(a.reviewedBalance||0)}`:'',uncollectible:arUncollectibleAmount(r.code)>0?arUncollectibleAmount(r.code):''
  };
}
function arSheetFromRows(rows){
  const order=arColumnOrder(),headers=order.map(k=>arColumnDef(k)?.label||k),data=rows.map(r=>{const o=arExportRowObject(r);return order.map(k=>o[k]??'')});const aoa=[headers,...data];const ws=XLSX.utils.aoa_to_sheet(aoa);
  ws['!autofilter']={ref:`A1:${XLSX.utils.encode_col(Math.max(0,headers.length-1))}${Math.max(1,aoa.length)}`};ws['!freeze']={xSplit:0,ySplit:1,topLeftCell:'A2',activePane:'bottomLeft',state:'frozen'};
  ws['!cols']=order.map(k=>({wch:Math.max(8,Math.round(arColumnWidth(k)/7))}));
  rows.forEach((r,i)=>{if(r.action?.shipStatus!=='X')return;for(let c=0;c<headers.length;c++){const addr=XLSX.utils.encode_cell({r:i+1,c});if(ws[addr])ws[addr].s={...(ws[addr].s||{}),font:{...((ws[addr].s||{}).font||{}),color:{rgb:'FFFF0000'}}};}});
  return ws;
}
function arFilteredBoxRows(boxKey){return arRowsForBox(boxKey);}
window.arExportBoxExcel=function(boxKey){try{const def=AR_BOX_DEFS.find(x=>x.key===boxKey);if(!def)throw new Error('저장할 박스를 찾지 못했습니다.');const rows=arFilteredBoxRows(boxKey),wb=XLSX.utils.book_new(),date=arState.activeWeek||arIsoToYmd($('arRunDate')?.value)||'미수정리';XLSX.utils.book_append_sheet(wb,arSheetFromRows(rows),def.title.slice(0,31));XLSX.writeFile(wb,`미수정리_${def.title.replace(/[\\/:*?\[\]]/g,'_')}_${date}.xlsx`,{cellStyles:true});}catch(e){alert(e.message||e)}}
function exportArAllExcel(){
  if(!(arState.weekRows||[]).length){alert('저장할 미수 자동정리 결과가 없습니다.');return}const wb=XLSX.utils.book_new(),date=arState.activeWeek||arIsoToYmd($('arRunDate')?.value)||'미수정리';
  for(const def of AR_BOX_DEFS){const rows=arFilteredBoxRows(def.key);XLSX.utils.book_append_sheet(wb,arSheetFromRows(rows),def.title.slice(0,31));}
  XLSX.writeFile(wb,`미수정리_전체_${date}.xlsx`,{cellStyles:true});
}

async function runArMonday(){
  if(!user)throw new Error('로그인이 필요합니다.');if(!arSelectedFiles.balance)throw new Error('미수잔액 파일을 선택해 주세요.');const runDate=arIsoToYmd($('arRunDate').value);if(!runDate)throw new Error('정리 기준일을 선택해 주세요.');arSetLoading(true,'미수자료 분석 중…');
  try{if(arSelectedFiles.sales.length||arSelectedFiles.payments.length){$('arRunStatus').textContent='판매·입금 최신자료를 먼저 Firebase 거래이력에 동기화하는 중…';await syncArHistoryFromSelected(arSelectedFiles.sales,arSelectedFiles.payments)}if(!arState.sales.length)throw new Error('판매 거래이력이 없습니다. 첫 실행은 1/1~현재 판매자료를 넣어 주세요.');if(!arState.payments.length)throw new Error('입금 거래이력이 없습니다. 마지막 입금일 분석을 위해 첫 실행은 1/1~현재 입금자료를 넣어 주세요.');const parsed=parseArBalanceFile(await readWb(arSelectedFiles.balance)),runObj=arDateObj(runDate),mode=(runObj&&runObj.getDay()===1)?'weekly':'current',cutoff=mode==='weekly'?arPrevSunday(runDate):runDate,targets=parsed.rows.filter(b=>Number(b.balance||0)>0),rows=targets.map(b=>arClassifyRow(b,runDate,cutoff,mode));await saveArWeekBase(runDate,cutoff,rows,parsed.periodText,mode);const modeLabel=mode==='weekly'?'월요일 주간정리':'현재기준 정리';await safeLogActivity('미수관리',mode==='weekly'?'월요일 미수 자동정리':'현재기준 미수 자동정리',`${arYmdToIso(runDate)} · ${rows.length.toLocaleString()}곳 · ${arMoney(rows.reduce((s,x)=>s+Number(x.baseBalance||0),0))}`,`남평화 ${rows.filter(x=>x.location==='nampyeonghwa').length}곳 · 일반/창고 ${rows.filter(x=>x.location==='warehouse').length}곳 · 입금요일 지정 ${rows.filter(x=>arHasScheduledPaymentDay(x.paymentDay)).length}곳`,`arweek:${runDate}`);$('arRunStatus').innerHTML=mode==='weekly'?`✓ ${arYmdToIso(runDate)} ${modeLabel} 완료 · 전주 미완결 ${rows.length.toLocaleString()}곳 · 판매/입금 분석 기준 ${arShortDate(cutoff)}까지 · 입금요일은 잔액파일 값을 우선 적용했습니다.`:`✓ ${arYmdToIso(runDate)} ${modeLabel} 완료 · 현재 잔액 0원 초과 ${rows.length.toLocaleString()}곳 · 판매/입금 분석 기준 ${arShortDate(cutoff)}까지 · 입금요일은 잔액파일 값을 우선 적용했습니다.`}finally{arSetLoading(false)}}
async function loadArData(){if(!user)return;try{await Promise.all([loadArHistory(),loadArCustomerSettings(),loadArWeeksIndex(),arLoadOutstandingMemoHistory()]);let week='';try{week=localStorage.getItem(AR_LAST_WEEK_KEY)||''}catch(e){}if(!week&&arState.weeks.length)week=arState.weeks[0].weekKey;if(week&&arState.weeks.some(x=>x.weekKey===week))await loadArWeek(week);else renderArAll()}catch(e){console.warn('미수관리 Firebase 불러오기 실패',e);if($('arHistoryStatus'))$('arHistoryStatus').textContent='미수관리 Firebase 자료 불러오기 실패: '+(e.message||e)}}
function setupArUI(){
  const bindFiles=(id,key,labelId,multiple=true)=>{$(id)?.addEventListener('change',e=>{let arr=[...e.target.files];const seen=new Set();arr=arr.filter(f=>{const k=`${f.name}|${f.size}|${f.lastModified}`;if(seen.has(k))return false;seen.add(k);return true});if(multiple)arSelectedFiles[key]=arr;else arSelectedFiles[key]=arr[0]||null;if($(labelId))$(labelId).textContent=multiple?arFileListText(arr):(arr[0]?.name||'선택된 파일 없음')})};
  bindFiles('arBalanceFile','balance','arBalanceFileNames',false);bindFiles('arSalesFiles','sales','arSalesFileNames',true);bindFiles('arPaymentFiles','payments','arPaymentFileNames',true);
  if($('arSyncHistoryBtn'))$('arSyncHistoryBtn').onclick=async()=>{try{arSetLoading(true,'판매·입금 자료 동기화 중…');await syncArHistoryFromSelected(arSelectedFiles.sales,arSelectedFiles.payments);refreshArWeekPayments();renderArAll();$('arRunStatus').textContent='✓ 판매·입금 거래이력 동기화 완료 · 자동정리 결과의 마지막입금/미수해소 상태를 갱신했습니다.'}catch(e){alert(e.message||e)}finally{arSetLoading(false)}};
  if($('arRunBtn'))$('arRunBtn').onclick=()=>runArMonday().catch(e=>alert(e.message||e));
  if($('arLoadWeekBtn'))$('arLoadWeekBtn').onclick=()=>loadArWeek($('arWeekSelect').value).catch(e=>alert(e.message||e));
  if($('arDeleteWeekBtn'))$('arDeleteWeekBtn').onclick=()=>deleteArWeek($('arWeekSelect').value).catch(e=>alert(e.message||e));
  if($('arCompactWeeksBtnV484'))$('arCompactWeeksBtnV484').onclick=()=>arCompactWeeksV484().catch(e=>alert(e.message||e));
  if($('arExportAllBtn'))$('arExportAllBtn').onclick=()=>exportArAllExcel();
  renderArAll();
}



