/* js/25-purchase-slip-check.js — 사입비 엑셀 · 판매금액 대조
   구 index.html 인라인 스크립트 L10329~L10919 (실행 순서 유지용 파일) */
// ===== v4.38 사입비 엑셀 · 판매금액 대조 =====
// 목적: 사입비/1% 비교가 아니라 엑셀 판매금액과 프로그램 자동변환용 실제 판매데이터 금액을 대조한다.
// v4.49: 거래처명은 '후보 선택'에 적극 사용한다.
// - 같은 날짜 + 같은 금액이 유일하면 자동일치
// - 같은 금액이 여러 건이면 거래처명이 더 잘 맞는 후보를 우선
// - 금액이 다르면 같은/유사 거래처명 후보만 검수후보로 표시
// - 이름도 금액도 안 맞는데 단순히 금액이 가장 가깝다는 이유로 다른 거래처를 억지 매칭하지 않는다.
// 검수필요 행의 검수결과/메모는 Firebase에 저장하고 동일 엑셀을 다시 올리면 복원한다.
let purchaseSlipState={rows:[],results:[],reviews:{},fileName:'',sessionId:''};

function purchaseSlipSetStatus(msg,kind=''){
  const el=$('purchaseSlipStatus');if(!el)return;
  el.className='purchaseSlipProgress '+(kind||'');
  el.textContent=msg||'';
}
function purchaseSlipMoney(v){return Number(v||0).toLocaleString('ko-KR')+'원'}
function purchaseSlipAllSales(){
  const map=new Map();
  for(const x of purchaseSlipTicketSnapshot(state||{}))map.set(x.key||`${x.date}|${x.loc}|${x.no}|${x.cust}`,x);
  for(const j of jobCache||[])for(const x of (j.ticketSales||[]))map.set(x.key||`${x.date}|${x.loc}|${x.no}|${x.cust}`,x);
  return [...map.values()];
}
function purchaseSlipSalesSameDate(date,sales){
  return (sales||[]).filter(x=>String(x.date||'')===String(date||'')&&Number(x.amount||0)>0);
}

function purchaseSlipNameScore(excelName,programName){
  const ea=monthlyNameVariants(excelName||''),pa=monthlyNameVariants(programName||'');
  if(!ea.length||!pa.length)return {score:0,reason:''};

  const inter=ea.filter(x=>pa.includes(x));
  if(inter.length)return {score:300+Math.min(30,Math.max(...inter.map(x=>x.length))),reason:'거래처명 일치'};

  let contain=0;
  for(const a of ea)for(const b of pa){
    if(Math.min(a.length,b.length)>=3&&(a.includes(b)||b.includes(a)))contain=Math.max(contain,Math.min(a.length,b.length));
  }
  if(contain)return {score:200+Math.min(30,contain),reason:'거래처명 포함/변형 일치'};

  for(const a of ea)for(const b of pa){
    if(a.length>=3&&a.length<=12&&b.length>=3&&b.length<=12&&monthlyLevenshtein(a,b)<=1){
      return {score:100,reason:'거래처명 유사'};
    }
  }
  return {score:0,reason:''};
}
function purchaseSlipRankByNameAndAmount(list,excelName,excelAmount){
  return (list||[]).map(x=>{
    const ns=purchaseSlipNameScore(excelName,x.cust||'');
    return {x,nameScore:ns.score,nameReason:ns.reason,diff:Math.abs(Number(x.amount||0)-Number(excelAmount||0))};
  }).sort((a,b)=>b.nameScore-a.nameScore||a.diff-b.diff||String(a.x.cust||'').localeCompare(String(b.x.cust||''),'ko'));
}

async function recoverPurchaseSlipTicketSalesForJob(job){
  if(!job?.id)return [];
  const existing=Array.isArray(job.ticketSales)?job.ticketSales:[];
  if(existing.length)return existing;

  const refs=(job.fileRefs||[]).filter(r=>r&&r.kind==='jangki');
  if(!refs.length)return [];

  const details=[];
  for(const ref of refs){
    try{
      const file=await downloadJobFile(job.id,ref);
      const wb=await readWb(file);
      const c=classifyFile(file,wb);
      if(c.kind==='detail'&&c.loc)details.push(c);
    }catch(e){
      console.warn('판매금액 대조용 과거 장끼 상세 복원 실패',job.id,ref?.name,e);
    }
  }
  if(!details.length)return [];

  const gd=groupDetails(details),out=[];
  for(const t of gd.tickets.values()){
    let code='';
    try{
      const rr=resolveCustomer(cloud.customerMaps||{jangki:new Map(),ecount:new Map()},t.cust||'');
      if(rr?.ok)code=norm(rr.value);
    }catch(e){}
    out.push({
      key:t.key||keyTicket(t.loc,t.date,t.no,t.cust),
      date:String(t.date||''),
      loc:t.loc||'',
      no:Number(t.no)||0,
      cust:t.cust||'',
      code,
      amount:purchaseSlipTicketAmount(t)
    });
  }

  if(out.length){
    job.ticketSales=out;
    try{
      await cloudJobDoc(job.id).set({
        ticketSales:out,
        updatedAtMs:Date.now(),
        updatedAt:firebase.firestore.FieldValue.serverTimestamp()
      },{merge:true});
    }catch(e){console.warn('복원한 판매 상세 저장 실패',job.id,e)}
  }
  return out;
}

async function purchaseSlipEnsureSalesDates(dates){
  const wanted=[...new Set((dates||[]).map(String).filter(d=>/^\d{8}$/.test(d)))];
  let sales=purchaseSlipAllSales();
  let missing=wanted.filter(d=>!purchaseSlipSalesSameDate(d,sales).length);
  if(!missing.length)return {sales,recoveredJobs:0,missing:[]};

  let recoveredJobs=0;
  const candidates=(jobCache||[]).filter(job=>{
    const ds=salesForJob(job).map(x=>String(x.date||''));
    return missing.some(d=>ds.includes(d));
  });

  for(const job of candidates){
    const before=Array.isArray(job.ticketSales)?job.ticketSales.length:0;
    const recovered=await recoverPurchaseSlipTicketSalesForJob(job);
    if(recovered.length&&!before)recoveredJobs++;
  }

  sales=purchaseSlipAllSales();
  missing=wanted.filter(d=>!purchaseSlipSalesSameDate(d,sales).length);
  return {sales,recoveredJobs,missing};
}

function purchaseSlipHeaderKey(v){
  return norm(v).toLowerCase().replace(/\s+/g,'').replace(/[()（）]/g,'');
}
function purchaseSlipFindHeader(a){
  const aliases={
    date:['날짜','일자','확인일','판매일','거래일'],
    customer:['거래처','거래처명','상호','업체명','판매처'],
    amount:['판매금액','장끼금액','장끼액','장끼매출','매출액','판매액'],
    memo:['비고','메모','적요','판독메모']
  };
  const keys={};
  for(const [k,vals] of Object.entries(aliases))keys[k]=new Set(vals.map(purchaseSlipHeaderKey));
  let best=null;
  for(let i=0;i<Math.min(30,a.length);i++){
    const row=(a[i]||[]).map(purchaseSlipHeaderKey),idx={};
    for(const k of Object.keys(keys))idx[k]=row.findIndex(x=>keys[k].has(x));
    const score=(idx.amount>=0?3:0)+(idx.date>=0?1:0)+(idx.customer>=0?1:0);
    if(!best||score>best.score)best={hi:i,idx,score};
  }
  return best&&best.idx.amount>=0?best:null;
}
async function parsePurchaseSlipExcel(file){
  const wb=await readWb(file);
  let found=null;
  for(const sh of wb.SheetNames){
    const a=aoaFromSheet(wb,sh),h=purchaseSlipFindHeader(a);
    if(h){found={a,sh,...h};break}
  }
  if(!found)throw new Error(`${file.name}: '판매금액' 또는 '장끼금액' 열을 찾지 못했습니다.`);

  const rows=[];
  for(const r of found.a.slice(found.hi+1)){
    const customer=found.idx.customer>=0?norm(r[found.idx.customer]):'';
    const amount=found.idx.amount>=0?Math.abs(Math.round(num(r[found.idx.amount]))):0;
    const rawDate=found.idx.date>=0?r[found.idx.date]:'';
    const date=rawDate?(excelValueToYmd(rawDate)||ymd(rawDate)):'';
    const memo=found.idx.memo>=0?norm(r[found.idx.memo]):'';
    if(!amount&&!date&&!customer)continue;
    if(!(amount>0))continue;
    rows.push({date,customer,amount,memo});
  }
  if(!rows.length)throw new Error(`${file.name}: 비교할 판매금액 행을 찾지 못했습니다.`);
  return rows;
}

function purchaseSlipMakeSessionId(rows){
  const sig=(rows||[]).map((r,i)=>`${i}|${r.date||''}|${Math.round(Number(r.amount||0))}|${norm(r.customer||'')}`).join('||');
  return 'PSCR_'+simpleHash(sig||String(Date.now()));
}
async function purchaseSlipLoadSavedReviews(){
  purchaseSlipState.reviews={};
  if(!user||!purchaseSlipState.sessionId)return;
  try{
    const snap=await userCol('purchaseSalesCompareReviews').doc(purchaseSlipState.sessionId).get();
    if(snap.exists)purchaseSlipState.reviews={...(snap.data().reviews||{})};
  }catch(e){console.warn('판매금액 검수결과 불러오기 실패',e)}
}
async function purchaseSlipLoadExcel(file){
  try{
    if(!file)throw new Error('판매금액 비교 엑셀을 선택해 주세요.');
    purchaseSlipSetStatus(`${file.name} 읽는 중…`,'warn');
    const rows=await parsePurchaseSlipExcel(file);
    purchaseSlipState={
      rows,
      results:[],
      reviews:{},
      fileName:file.name||'',
      sessionId:purchaseSlipMakeSessionId(rows)
    };
    await purchaseSlipLoadSavedReviews();
    const dates=[...new Set(rows.map(r=>r.date).filter(Boolean))];
    if(dates.length===1&&$('purchaseSlipDate'))$('purchaseSlipDate').value=ymdToInput(dates[0]);
    renderPurchaseSlipRows();
    if($('purchaseSlipDownloadBtn'))$('purchaseSlipDownloadBtn').disabled=true;
    if($('purchaseSlipSaveReviewBtn'))$('purchaseSlipSaveReviewBtn').disabled=true;
    const saved=Object.values(purchaseSlipState.reviews||{}).filter(x=>x&&x.outcome&&x.outcome!=='pending').length;
    const noDate=rows.filter(r=>!r.date).length;
    purchaseSlipSetStatus(
      `${file.name} · 판매금액 ${rows.length}건 불러옴${dates.length?` · 날짜 ${dates.map(formatDisplayDate).join(', ')}`:''}${noDate?` · 날짜없는 행 ${noDate}건은 기본 확인 날짜 사용`:''}${saved?` · 저장된 검수 ${saved}건 불러옴`:''}.`,
      'ok'
    );
  }catch(e){
    purchaseSlipState={rows:[],results:[],reviews:{},fileName:file?.name||'',sessionId:''};
    renderPurchaseSlipRows();
    purchaseSlipSetStatus(e.message||String(e),'bad');
  }
}

function purchaseSlipReviewAt(i){
  return purchaseSlipState.reviews?.[String(i)]||{outcome:'pending',memo:''};
}
window.purchaseSlipSetReview=function(i,key,value){
  const k=String(i),cur={...purchaseSlipReviewAt(i)};
  cur[key]=value;
  purchaseSlipState.reviews={...(purchaseSlipState.reviews||{}),[k]:cur};
  if($('purchaseSlipSaveReviewBtn'))$('purchaseSlipSaveReviewBtn').disabled=!purchaseSlipState.results.length;
  renderPurchaseSlipRows();
};
async function savePurchaseSlipReviews(){
  try{
    if(!user)throw new Error('로그인 후 저장할 수 있습니다.');
    if(!purchaseSlipState.results.length)throw new Error('먼저 판매금액 대조를 실행해 주세요.');
    if(!purchaseSlipState.sessionId)purchaseSlipState.sessionId=purchaseSlipMakeSessionId(purchaseSlipState.rows);

    const reviews={...(purchaseSlipState.reviews||{})};
    const reviewNeeded=purchaseSlipState.results
      .map((r,i)=>({r,i}))
      .filter(x=>x.r?.status==='검수필요');
    const completed=reviewNeeded.filter(x=>{
      const rv=reviews[String(x.i)]||{};
      return rv.outcome&&rv.outcome!=='pending';
    }).length;

    await userCol('purchaseSalesCompareReviews').doc(purchaseSlipState.sessionId).set({
      fileName:purchaseSlipState.fileName||'',
      rows:purchaseSlipState.rows.map(r=>({
        date:r.date||'',
        customer:r.customer||'',
        amount:Math.round(Number(r.amount||0))
      })),
      reviews,
      summary:{
        total:purchaseSlipState.rows.length,
        autoMatched:purchaseSlipState.results.filter(r=>r.status==='일치').length,
        reviewNeeded:reviewNeeded.length,
        reviewCompleted:completed
      },
      updatedAtMs:Date.now(),
      updatedAt:firebase.firestore.FieldValue.serverTimestamp()
    },{merge:true});

    if($('purchaseSlipSaveReviewBtn'))$('purchaseSlipSaveReviewBtn').disabled=true;
    renderPurchaseSlipRows();
    purchaseSlipSetStatus(
      `검수결과 저장 완료 · 검수필요 ${reviewNeeded.length}건 중 ${completed}건 검수완료`,
      completed===reviewNeeded.length?'ok':'warn'
    );
  }catch(e){purchaseSlipSetStatus(e.message||String(e),'bad')}
}

function purchaseSlipReviewSelectHtml(i,result){
  if(!result||result.status!=='검수필요')return '<span class="small">자동일치</span>';
  const rv=purchaseSlipReviewAt(i),v=rv.outcome||'pending';
  const opts=[
    ['pending','미확인'],
    ['ok','정상 확인'],
    ['excel_fix','엑셀 판매금액 수정'],
    ['program_check','프로그램 판매데이터 확인'],
    ['exclude','해당없음/제외']
  ];
  return `<select onchange="purchaseSlipSetReview(${i},'outcome',this.value)">${opts.map(([x,t])=>`<option value="${x}" ${v===x?'selected':''}>${t}</option>`).join('')}</select>`;
}
function purchaseSlipReviewMemoHtml(i,result){
  if(!result||result.status!=='검수필요')return '';
  const rv=purchaseSlipReviewAt(i);
  return `<input class="purchaseSlipReviewMemo" value="${escAttr(rv.memo||'')}" oninput="purchaseSlipSetReview(${i},'memo',this.value)" placeholder="확인내용 메모">`;
}

function renderPurchaseSlipRows(){
  const body=$('purchaseSlipRows');if(!body)return;
  if(!purchaseSlipState.rows.length){
    body.innerHTML='<tr><td colspan="11" class="small">판매금액 비교 엑셀을 업로드해 주세요.</td></tr>';
    return;
  }
  body.innerHTML=purchaseSlipState.rows.map((r,i)=>{
    const result=purchaseSlipState.results[i]||{};
    const program=result.program||null;
    const programInfo=program
      ?`${esc(program.cust||'')}<br><span class="small">${program.loc==='store'?'매장':'창고'} · No.${Number(program.no||0)}</span>`
      :(result.status==='검수필요'?'<span class="small">매칭 후보 없음</span>':'-');
    const programAmount=program?Number(program.amount||0):0;
    const diff=program?programAmount-Number(r.amount||0):null;
    const diffHtml=diff===null?'-':`<span class="purchaseSlipDiff ${diff===0?'ok':'bad'}">${diff>0?'+':''}${Number(diff).toLocaleString('ko-KR')}원</span>`;
    const rv=purchaseSlipReviewAt(i);
    const reviewSaved=result.status==='검수필요'&&rv.outcome&&rv.outcome!=='pending'
      ?`<div class="small" style="margin-top:4px;color:#15803d;font-weight:800">검수입력됨</div>`:'';

    return `<tr>
      <td>${i+1}</td>
      <td><input type="date" value="${escAttr(ymdToInput(r.date||''))}" oninput="purchaseSlipUpdateRow(${i},'date',this.value)"></td>
      <td><input value="${escAttr(r.customer||'')}" oninput="purchaseSlipUpdateRow(${i},'customer',this.value)" placeholder="참고용 거래처"></td>
      <td class="amount"><b>${purchaseSlipMoney(r.amount||0)}</b></td>
      <td><div class="purchaseSlipProgramInfo">${programInfo}</div></td>
      <td class="amount">${program?`<b>${purchaseSlipMoney(programAmount)}</b>`:'-'}</td>
      <td class="amount">${diffHtml}</td>
      <td>${result.status?`<span class="purchaseSlipStatusPill ${result.kind||''}">${esc(result.status)}</span>`:'-'}</td>
      <td>${purchaseSlipReviewSelectHtml(i,result)}${reviewSaved}</td>
      <td>${purchaseSlipReviewMemoHtml(i,result)}</td>
      <td><button class="btn light" type="button" onclick="purchaseSlipDeleteRow(${i})">×</button></td>
    </tr>`;
  }).join('');
}

window.purchaseSlipUpdateRow=function(i,key,value){
  const r=purchaseSlipState.rows[i];if(!r)return;
  if(key==='date')r[key]=dateInputToYmd(value);
  else if(key==='amount')r[key]=Number(String(value).replace(/[^0-9.-]/g,''))||0;
  else r[key]=value;
  purchaseSlipState.results=[];
  purchaseSlipState.reviews={};
  purchaseSlipState.sessionId=purchaseSlipMakeSessionId(purchaseSlipState.rows);
  renderPurchaseSlipRows();
  if($('purchaseSlipDownloadBtn'))$('purchaseSlipDownloadBtn').disabled=true;
  if($('purchaseSlipSaveReviewBtn'))$('purchaseSlipSaveReviewBtn').disabled=true;
};
window.purchaseSlipDeleteRow=function(i){
  purchaseSlipState.rows.splice(i,1);
  purchaseSlipState.results=[];
  purchaseSlipState.reviews={};
  purchaseSlipState.sessionId=purchaseSlipMakeSessionId(purchaseSlipState.rows);
  renderPurchaseSlipRows();
  if($('purchaseSlipDownloadBtn'))$('purchaseSlipDownloadBtn').disabled=true;
  if($('purchaseSlipSaveReviewBtn'))$('purchaseSlipSaveReviewBtn').disabled=true;
};

async function purchaseSlipCompare(){
  try{
    if(!purchaseSlipState.rows.length)throw new Error('대조할 데이터가 없습니다. 판매금액 비교 엑셀을 먼저 업로드해 주세요.');

    const defaultDate=dateInputToYmd($('purchaseSlipDate')?.value||'');
    const dates=[...new Set(purchaseSlipState.rows.map(r=>String(r?.date||defaultDate)).filter(d=>/^\d{8}$/.test(d)))];

    purchaseSlipSetStatus('프로그램 판매데이터 확인 중… 과거 작업이면 저장된 원본에서 판매 상세를 자동 복원합니다.','warn');
    const ensured=await purchaseSlipEnsureSalesDates(dates);
    const sales=ensured.sales;
    const used=new Set();
    const results=[];

    for(let i=0;i<purchaseSlipState.rows.length;i++){
      const r=purchaseSlipState.rows[i]||{};
      const date=String(r.date||defaultDate);
      const excelAmount=Math.round(Number(r.amount||0));

      if(!date){
        results.push({status:'검수필요',kind:'bad',program:null,detail:'날짜가 없어 프로그램 판매데이터를 찾을 수 없습니다.'});
        continue;
      }
      if(!(excelAmount>0)){
        results.push({status:'검수필요',kind:'bad',program:null,detail:'엑셀 판매금액이 비어 있거나 0원입니다.'});
        continue;
      }

      const same=purchaseSlipSalesSameDate(date,sales);
      if(!same.length){
        const msg=ensured.missing.includes(date)
          ?`${formatDisplayDate(date)} 과거 작업의 판매 원본을 찾지 못해 프로그램 판매데이터를 복원할 수 없습니다.`
          :`${formatDisplayDate(date)} 프로그램 판매데이터가 없습니다.`;
        results.push({status:'검수필요',kind:'bad',program:null,detail:msg});
        continue;
      }

      const unused=same.filter(x=>!used.has(x.key||`${x.date}|${x.loc}|${x.no}|${x.cust}`));
      const exact=same.filter(x=>Math.round(Number(x.amount||0))===excelAmount);
      const availableExact=exact.filter(x=>!used.has(x.key||`${x.date}|${x.loc}|${x.no}|${x.cust}`));

      // 1) 같은 날짜 + 같은 금액
      //    - 후보가 1건이면 금액만으로도 안전하게 자동일치
      //    - 후보가 여러 건이면 거래처명 점수로 구분 가능한 경우에만 자동일치
      if(availableExact.length===1){
        const x=availableExact[0],ns=purchaseSlipNameScore(r.customer,x.cust||'');
        const k=x.key||`${x.date}|${x.loc}|${x.no}|${x.cust}`;
        used.add(k);
        results.push({
          status:'일치',
          kind:'ok',
          program:x,
          detail:`같은 날짜·판매금액 일치${ns.score?` · ${ns.reason}`:''}`
        });
        continue;
      }

      if(availableExact.length>1){
        const ranked=purchaseSlipRankByNameAndAmount(availableExact,r.customer,excelAmount);
        const top=ranked[0],second=ranked[1];
        if(top&&top.nameScore>0&&(!second||top.nameScore>second.nameScore)){
          const x=top.x,k=x.key||`${x.date}|${x.loc}|${x.no}|${x.cust}`;
          used.add(k);
          results.push({
            status:'일치',
            kind:'ok',
            program:x,
            detail:`같은 금액 ${availableExact.length}건 중 ${top.nameReason}로 자동선택`
          });
          continue;
        }
        results.push({
          status:'검수필요',
          kind:'bad',
          program:top?.nameScore>0?top.x:null,
          detail:`같은 판매금액 ${purchaseSlipMoney(excelAmount)} 후보가 ${availableExact.length}건이라 거래처 확인이 필요합니다.`
        });
        continue;
      }

      // 2) 같은 금액이 없으면, 금액이 가깝다는 이유만으로 전혀 다른 거래처를 보여주지 않는다.
      //    거래처명이 같은/유사한 후보가 있을 때만 그 거래처의 금액차이를 검수하게 한다.
      const rankedByName=purchaseSlipRankByNameAndAmount(unused.length?unused:same,r.customer,excelAmount)
        .filter(z=>z.nameScore>0);

      if(rankedByName.length){
        const top=rankedByName[0];
        results.push({
          status:'검수필요',
          kind:'bad',
          program:top.x,
          detail:`정확한 금액은 없지만 ${top.nameReason} 후보 · 엑셀 ${purchaseSlipMoney(excelAmount)} / 프로그램 ${purchaseSlipMoney(top.x.amount)}`
        });
        continue;
      }

      // 3) 같은 금액이 있었지만 이미 다른 엑셀행에 사용된 경우는 해당 사실만 알리고,
      //    다른 거래처의 '근접금액'을 임의 후보로 붙이지 않는다.
      const consumed=exact.length&&!availableExact.length;
      results.push({
        status:'검수필요',
        kind:'bad',
        program:null,
        detail:consumed
          ?`같은 판매금액 ${purchaseSlipMoney(excelAmount)} 프로그램 건은 있지만 이미 다른 엑셀 행과 1:1 매칭되었습니다.`
          :`같은 날짜에 동일 판매금액도, 거래처명이 일치하는 프로그램 판매건도 없습니다.`
      });
    }

    purchaseSlipState.results=results;
    renderPurchaseSlipRows();

    const ok=results.filter(x=>x.status==='일치').length;
    const reviewNeeded=results.filter(x=>x.status==='검수필요').length;
    const reviewed=results.map((r,i)=>({r,i})).filter(x=>{
      if(x.r.status!=='검수필요')return false;
      const rv=purchaseSlipReviewAt(x.i);
      return rv.outcome&&rv.outcome!=='pending';
    }).length;
    const pending=reviewNeeded-reviewed;
    const recoveredNote=ensured.recoveredJobs?` · 과거 작업 ${ensured.recoveredJobs}건 판매상세 자동복원`:'';

    purchaseSlipSetStatus(
      `판매금액 대조 완료 · 자동일치 ${ok}건 · 검수필요 ${reviewNeeded}건 · 검수완료 ${reviewed}건 · 미확인 ${pending}건${recoveredNote}`,
      pending?'warn':'ok'
    );
    if($('purchaseSlipDownloadBtn'))$('purchaseSlipDownloadBtn').disabled=false;
    if($('purchaseSlipSaveReviewBtn'))$('purchaseSlipSaveReviewBtn').disabled=false;
  }catch(e){purchaseSlipSetStatus(e.message||String(e),'bad')}
}

function downloadPurchaseSlipCheck(){
  try{
    if(!purchaseSlipState.results.length)throw new Error('먼저 판매금액 대조를 실행해 주세요.');
    const defaultDate=dateInputToYmd($('purchaseSlipDate')?.value||'');
    const outcomeLabel={
      pending:'미확인',
      ok:'정상 확인',
      excel_fix:'엑셀 판매금액 수정',
      program_check:'프로그램 판매데이터 확인',
      exclude:'해당없음/제외'
    };
    const rows=purchaseSlipState.rows.map((r,i)=>{
      const res=purchaseSlipState.results[i]||{},p=res.program||{},rv=purchaseSlipReviewAt(i);
      const excelAmount=Number(r.amount||0),programAmount=p?Number(p.amount||0):0;
      return [
        r.date||defaultDate,
        r.customer||'',
        excelAmount,
        p.cust||'',
        p.loc==='store'?'매장':p.loc==='warehouse'?'창고':'',
        p.no||'',
        p?programAmount:'',
        p?programAmount-excelAmount:'',
        res.status||'',
        outcomeLabel[rv.outcome||'pending']||rv.outcome||'',
        rv.memo||'',
        res.detail||'',
        purchaseSlipState.fileName||''
      ];
    });
    const ws=XLSX.utils.aoa_to_sheet([[
      '날짜','엑셀 거래처(참고)','엑셀 판매금액',
      '프로그램 거래처','구분','장끼 No.','프로그램 판매금액','차액',
      '자동판정','검수결과','검수메모','상세','원본파일'
    ],...rows]);
    ws['!cols']=[
      {wch:12},{wch:25},{wch:16},{wch:25},{wch:10},{wch:10},{wch:18},{wch:14},
      {wch:14},{wch:20},{wch:30},{wch:70},{wch:30}
    ];
    const wb=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb,ws,'판매금액 대조');
    const dates=[...new Set(rows.map(r=>r[0]).filter(Boolean))];
    const suffix=dates.length===1?dates[0]:'결과';
    XLSX.writeFile(wb,`판매금액_자동변환대조_${suffix}.xlsx`);
  }catch(e){alert(e.message||e)}
}

function downloadPurchaseSlipTemplate(){
  try{
    const wb=XLSX.utils.book_new();
    const ws=XLSX.utils.aoa_to_sheet([
      ['날짜','거래처','판매금액','비고'],
      ['2026-09-29','예시거래처',579200,'거래처는 참고용']
    ]);
    ws['!cols']=[{wch:14},{wch:28},{wch:16},{wch:34}];
    XLSX.utils.book_append_sheet(wb,ws,'판매금액 비교용');
    XLSX.writeFile(wb,'판매금액_자동변환비교용_양식.xlsx');
  }catch(e){alert(e.message||e)}
}

function updatePurchaseSlipExcelStatus(){
  const input=$('purchaseSlipExcelFile'),status=$('purchaseSlipExcelFileStatus'),label=$('purchaseSlipExcelFileLabel');
  if(!input||!status)return;
  const f=input.files?.[0];
  if(f){
    status.innerHTML=`<span class="compareFileName" title="${escAttr(f.name)}">✓ ${esc(f.name)}</span>`;
    status.classList.add('selected');
    label?.classList.add('compareSelected');
  }else{
    status.textContent='선택된 파일 없음';
    status.classList.remove('selected');
    label?.classList.remove('compareSelected');
  }
}

function setupPurchaseSlipCheck(){
  if(!$('purchaseSlipCheckSection'))return;
  const d=new Date(),today=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  if($('purchaseSlipDate')&&!$('purchaseSlipDate').value)$('purchaseSlipDate').value=today;

  $('purchaseSlipExcelFile')?.addEventListener('change',()=>{
    updatePurchaseSlipExcelStatus();
    const f=$('purchaseSlipExcelFile')?.files?.[0];
    if(f)purchaseSlipLoadExcel(f);
    else{
      purchaseSlipState={rows:[],results:[],reviews:{},fileName:'',sessionId:''};
      renderPurchaseSlipRows();
      purchaseSlipSetStatus('판매금액 비교 엑셀을 올려주세요.','');
    }
  });
  if($('purchaseSlipCompareBtn'))$('purchaseSlipCompareBtn').onclick=purchaseSlipCompare;
  if($('purchaseSlipSaveReviewBtn'))$('purchaseSlipSaveReviewBtn').onclick=savePurchaseSlipReviews;
  if($('purchaseSlipDownloadBtn'))$('purchaseSlipDownloadBtn').onclick=downloadPurchaseSlipCheck;
  if($('purchaseSlipTemplateBtn'))$('purchaseSlipTemplateBtn').onclick=downloadPurchaseSlipTemplate;
  updatePurchaseSlipExcelStatus();
}
setupPurchaseSlipCheck();


const WORK_TAB_KEY='autoecount-ay-work-tab-v1';
const SALES_SUB_TAB_KEY='autoecount-ay-sales-sub-tab-v1';
const WORK_TABS=['sales','tax','expense','ar','rules','activity','inventory'];
const SALES_SUB_TABS=['daily','receipt','all'];
// 메뉴 패널이 속한 최상위 탭과 매출변환 하위 탭
const MENU_PANEL_WORK_TAB={taxInvoiceCheck:'tax',shinsangCompare:'tax',amountCompare:'tax',cashClose:'expense'};
const MENU_PANEL_SALES_SUB={receipt:'receipt',generalLedger:'receipt'};
let activeWorkTab='sales';
let activeSalesSubTab='daily';
let taxMonthLoadSeq=0;
const MENU_PREF_KEY='autoecount-ay-menu-prefs-v1';
const MENU_DEFAULT_ORDER=[
  'jobs','reviewGroup','receipt','generalLedger','vatAuto','results','purchaseSlip','taxInvoiceCheck','shinsangCompare','amountCompare','cashClose'
];
const REVIEW_DEFAULT_ORDER=['vatPending','issues'];
let menuBoard=null;
let reviewBoard=null;
let menuSaveTimer=null;

