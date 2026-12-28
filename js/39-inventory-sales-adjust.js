/* js/39-inventory-sales-adjust.js — 매출 보정 오버레이(수정·추가·삭제) + 날짜별 거래처 매출 패널
   · 원본 매출변환 데이터(jobs·inventorySales 등)는 절대 덮어쓰거나 삭제하지 않는다.
   · users/{uid}/inventorySalesAdjustments 컬렉션(로컬 미리보기는 localStorage)에 보정 레코드만 쌓는다.
   · InvCalc(현재고 계산)는 항상 "원본 판매 + 이 보정 레이어"를 적용한다(js/36-inventory-calc.js).
   · 패널은 재고관리 [판매 내역(−)] 날짜 클릭, 매출변환 작업목록 날짜/매출금액 클릭 시 열린다.
     (매출변환의 기존 샘플·택배비·화물비 상세 표시는 그대로 두고 그 아래에 별도 섹션으로 붙는다.) */

function invAdjNewId(){return 'SAJ_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,8);}
function invAdjTimeText(ms){const n=Number(ms||0);if(!n)return '—';const d=new Date(n);return Number.isNaN(d.getTime())?'—':d.toLocaleString('ko-KR');}
function invAdjEmptySnap(){return {style:'',color:'',size:'',qty:0,amount:0};}
function invAdjRowSnap(rec){return {style:norm(rec&&rec.name||''),color:norm(rec&&rec.color||''),size:norm(rec&&rec.size||''),qty:Number(rec&&rec.qty||0),amount:Number(rec&&rec.amt||0)};}
function invAdjSnapHtml(o,emptyText){
  if(!o||(!o.style&&!o.color&&!o.size&&!Number(o.qty)&&!Number(o.amount)))return `<span class="inv-muted">${invEsc(emptyText||'—')}</span>`;
  const parts=[];
  if(o.style)parts.push(`<b>${invEsc(o.style)}</b>`);
  if(o.color)parts.push(invEsc(o.color));
  if(o.size)parts.push(invEsc(o.size));
  return `${parts.join(' · ')} <span class="inv-muted">× ${invFmtNum(o.qty)} · ${invFmtNum(o.amount)}원</span>`;
}
/* ── 매출변환 작업(job)에서 해당 날짜·채널의 변환된 판매 행 자동 읽기 (읽기 전용) ──
   · 재고관리 [매출변환 판매 불러오기](invSyncSalesFromJobs)와 똑같은 규칙을 재사용한다.
     1) 로컬 IndexedDB 매출변환 작업: 원본 장끼 파일이 있으면 invParseSalesWorkbook 으로 파싱,
        없으면 job.state.salesRows + salesRowMeta(저장된 변환 판매행)에서 행을 뽑는다.
     2) 그 밖(클라우드 작업만 있는 경우): job.fileRefs 의 jangki 원본을 내려받아 같은 파서로 파싱.
   · 파싱 결과는 invAggregateSalesByKey 로 집계해 재고관리 판매행과 같은 모양으로 맞춘다.
   · 원본 job · inventorySales 는 절대 수정/삭제하지 않는다. 이 브라우저 메모리 캐시에만 둔다. */
const invAdjJobSalesCache=new Map(); /* key=jobId|dateYmd|loc -> {status:'loading'|'ready'|'error',rows,error,stamp,uid,date,loc} */
function invAdjJobSalesKey(jobId,dateYmd,loc){return `${String(jobId)}|${dateYmd}|${loc||''}`;}
function invAdjJobStamp(jobId){
  try{
    const j=(typeof jobCache!=='undefined'?jobCache:[]).find(x=>x&&String(x.id)===String(jobId));
    if(j&&(j.updatedAtMs||j.updatedAt))return String(j.updatedAtMs||j.updatedAt);
  }catch(e){}
  return '';
}
function invAdjHasInventorySalesRows(dateYmd,loc){
  for(const r of (invState.salesRows||[])){
    if(!r)continue;
    if(invDashToYmd(r.d||r.date||'')!==dateYmd)continue;
    const rl=r.loc==='store'?'store':'warehouse';
    if(loc&&rl!==loc)continue;
    return true;
  }
  return false;
}
function invAdjRecordsFromStoredSalesRows(rows,rowMeta,dateYmd,loc){
  /* invSyncSalesFromJobs 의 '저장된 판매행' 변환과 같은 규칙.
     저장된 판매행 r[14]=공급가액, r[15]=부가세 → 패널에서 공급가액·부가세·합계로 나눠 보여 준다. */
  const out=[];const meta=rowMeta||[];
  for(let i=0;i<(rows||[]).length;i++){
    const r=rows[i]||[];const m=meta[i]||{};
    const d=invParseDateCell(r[0]);
    if(!d||(dateYmd&&d!==dateYmd))continue;
    const rowLoc=m.loc==='store'?'store':'warehouse';
    if(loc&&rowLoc!==loc)continue;
    const qty=Number(r[11]||0);if(!qty)continue;
    const supply=Number(r[14]||0)||(Number(r[12]||0)*qty);
    const tax=Number(r[15]||0);
    out.push({d,loc:rowLoc,name:norm(r[8]),color:'',size:norm(r[10]),qty,cust:norm(m.cust||r[2]),amt:supply,vat:tax,vatApplies:tax!==0});
  }
  return out;
}
function invAdjNoColFromHeader(row){
  const texts=(row||[]).map(c=>invNormText(c).replace(/\s+/g,''));
  for(const a of ['NO.','NO','번호','전표번호']){const i=texts.indexOf(a);if(i>=0)return i;}
  return -1;
}
/* 패널용 장끼 상세 파서: 기존 invParseSalesWorkbook 과 같은 열/행 규칙을 쓰되(재고 수량 차감 로직과 동일),
   '부가세' 행은 품목 행으로 만들지 않고 그 장끼(No.·거래처)의 부가세 금액으로만 기록해 품목 행마다 부가세를 배분한다.
   → 공급가액 합 + 부가세 합 = 일별정산 판매액 − 반품액 (부가세 포함)과 같아진다.
   → 부가세 행/금액은 재고 수량(qty)에 절대 섞이지 않는다(부가세 행의 수량 ±1은 버린다). */
function invAdjParseSalesWorkbookWithVat(wb,opts={}){
  /* opts.exclusions: 작업의 itemOneTimeExclusions — buildSales(js/10-sales-convert.js) 와 같은
     occurrenceKey(itemrow|장끼키|품목행 순번|원본 상품명) 규칙으로 그 행을 매출 내역에서도 제외한다.
     제외된 행은 opts.excludedOut/out.excludedRecords 에 담아(부가세 배분 후 금액) 위쪽 최종매출·배지 계산에 쓴다. */
  const out={records:[],excludedRecords:[]};
  const exclusions=(opts.exclusions&&Object.keys(opts.exclusions).length)?opts.exclusions:null;
  if(!wb||!Array.isArray(wb.SheetNames))return out;
  for(const sh of wb.SheetNames){
    const aoa=invSheetAoa(wb,sh);
    if(!aoa.length)continue;
    const hi=invFindSalesHeaderRow(aoa);
    if(hi<0)continue;
    const cols=invSalesColsFromHeader(aoa[hi]);
    if(cols.date<0||cols.name<0||cols.qty<0)continue;
    const noCol=invAdjNoColFromHeader(aoa[hi]);
    const sheetHint=/매장|store/i.test(sh)?'store':(/창고|warehouse/i.test(sh)?'warehouse':'');
    const ticketMap=new Map();
    const productIdxByTicket=new Map();
    for(let i=hi+1;i<aoa.length;i++){
      const row=aoa[i]||[];
      const d=invParseDateCell(row[cols.date]);
      if(!d)continue;
      const name=norm(row[cols.name]);
      const kind=cols.kind>=0?norm(row[cols.kind]):'';
      const cust=norm((cols.cust>=0?norm(row[cols.cust]):'')||(cols.custCode>=0?norm(row[cols.custCode]):''));
      const loc=invSalesRowLoc(row,cols,{fileName:opts.fileName,sheetName:sh,locHint:sheetHint});
      const noRaw=noCol>=0?String(row[noCol]??''):'';
      const noVal=noRaw.trim();
      const tk=`${loc}|${d}|${noVal}|${invNormText(cust)}`;
      if(name==='부가세'){
        if(!ticketMap.has(tk))ticketMap.set(tk,{vat:0,hasVat:true,rows:[]});
        const t=ticketMap.get(tk);
        let va=cols.amt>=0?num(row[cols.amt]):0;
        if((/반품|취소|반출/.test(kind)||num(row[cols.qty])<0)&&va>0)va=-va;
        t.vat+=va;t.hasVat=true;
        continue;
      }
      const isSaleKind=['판매','반품'].includes(kind);
      /* buildSales 의 productIndex 는 '그 장끼의 판매·반품 행(부가세 제외)' 순번 — 수량 0·이름 빈 행도 순번에 포함된다. */
      let occurrenceKey='';
      if(exclusions&&isSaleKind){
        const tkey=keyTicket(loc,d,noRaw,cust);
        const pIdx=productIdxByTicket.get(tkey)||0;
        productIdxByTicket.set(tkey,pIdx+1);
        occurrenceKey=safeId(`itemrow|${tkey}|${pIdx}|${name}`);
      }
      if(!name)continue;
      const qtyRaw=num(row[cols.qty]);
      if(!qtyRaw)continue;
      let qty=qtyRaw;
      if(/반품|취소|반출/.test(kind))qty=-Math.abs(qty);
      else if(/판매|출고/.test(kind))qty=Math.abs(qty);
      let amt=cols.amt>=0?num(row[cols.amt]):0;
      if(qty<0&&amt>0)amt=-amt;
      const color=cols.color>=0?norm(row[cols.color]):'';
      const size=cols.size>=0?norm(row[cols.size]):'';
      const rec={d,loc,name,color,size,qty,cust,amt,vat:0,vatApplies:false};
      const excluded=!!(occurrenceKey&&exclusions[occurrenceKey]);
      if(excluded){rec.occurrenceKey=occurrenceKey;rec.excludedItem=true;out.excludedRecords.push(rec);if(opts.excludedOut)opts.excludedOut.push(rec);}
      else out.records.push(rec);
      if(isSaleKind){
        if(!ticketMap.has(tk))ticketMap.set(tk,{vat:0,hasVat:false,rows:[]});
        /* 제외된 행도 부가세 배분에는 포함해야 남은 행 합계가 '장끼 총액 − 제외 행 금액'과 1원도 어긋나지 않는다. */
        ticketMap.get(tk).rows.push(rec);
      }
    }
    /* 장끼 부가세 행 금액을 품목 행에 배분.
       실제 장끼에서는 행별 10% 반올림 합이 장끼 부가세 행과 정확히 같다(1216 매장 검증).
       다른 데이터에서 반올림 차이가 나면 가장 큰 행에 차액을 몰아 장끼 합계와 1원도 어긋나지 않게 한다. */
    for(const t of ticketMap.values()){
      if(!t.hasVat||!t.rows.length)continue;
      for(const r of t.rows){r.vat=roundAway(r.amt*0.1);r.vatApplies=true;}
      const sumVat=t.rows.reduce((s,r)=>s+r.vat,0);
      const diff=t.vat-sumVat;
      if(diff!==0){
        let big=t.rows[0];
        for(const r of t.rows){if(Math.abs(r.amt)>Math.abs(big.amt))big=r;}
        big.vat+=diff;
      }
    }
  }
  return out;
}
/* 패널용 집계: invAggregateSalesByKey 와 같은 키로 합치되 금액(공급가액)·부가세도 함께 합산하고,
   수량이 0이어도 금액·부가세가 남는 행은 버리지 않는다(합계 일치). 수량 차감에는 qty 그대로 쓰인다. */
function invAdjAggregateRecords(records){
  const map=new Map();
  for(const r of records){
    const k=`${r.d}|${r.loc}|${invNormText(r.name)}|${invNormColor(r.color)}|${invNormSize(r.size)}|${invNormText(r.cust)}`;
    if(!map.has(k))map.set(k,{d:r.d,loc:r.loc,name:norm(r.name),color:norm(r.color),size:norm(r.size),qty:0,cust:norm(r.cust),amt:0,vat:0,vatApplies:false});
    const row=map.get(k);
    row.qty+=Number(r.qty||0);
    row.amt+=Number(r.amt||0);
    row.vat+=Number(r.vat||0);
    if(r.vatApplies)row.vatApplies=true;
  }
  return [...map.values()].filter(x=>x.qty!==0||Number(x.amt||0)!==0||Number(x.vat||0)!==0);
}
/* ── 반영제외(itemOneTimeExclusions) 공통 도우미 ──
   · occurrenceKey = safeId(`itemrow|${keyTicket(loc,date,no,cust)}|${품목행 순번}|${원본 상품명}`) — js/10-sales-convert.js buildSales 와 같은 규칙.
   · 반영제외된 행은 판매입력 엑셀(buildSales)뿐 아니라 매출 내역 패널·재고 판매(−)·위쪽 최종매출/판매액/반품액에서도 빠진다.
   · 금액(gross) = 공급가액 + 부가세. 판매 행은 +, 반품 행(qty<0)은 − 부호 → 일별정산의 판매액/반품액(양수 크기)과 같은 단위로 맞춘다. */
function invAdjRowGross(r){return Number(r&&r.amt||0)+Number(r&&r.vat||0);}
function invAdjExclusionBucket(r){
  const gross=invAdjRowGross(r);const ret=Number(r&&r.qty||0)<0;
  const cust=String(r&&r.cust||'');const sp=typeof isSampleCustomer==='function'&&isSampleCustomer(cust);
  const field=sp?(ret?'spReturns':'spSales'):(ret?'returns':'sales');
  const val=ret?-gross:gross;
  const shinsang=(r&&r.loc==='store'&&cust.startsWith('신상마켓'))?gross:0;
  return {field,val,shinsang,gross,ret,sp};
}
function invAdjSumContrib(rows){
  const acc={sales:0,returns:0,spSales:0,spReturns:0,shinsang:0};
  for(const r of rows||[]){const b=invAdjExclusionBucket(r);acc[b.field]+=b.val;acc.shinsang+=b.shinsang;}
  return acc;
}
function invAdjExclusionNet(rows){ /* 최종매출에서 빠지는 순액(양수 = 최종매출 감소) */
  const a=invAdjSumContrib(rows);return a.sales-a.returns-a.spSales+a.spReturns;
}
function invAdjBuildExclusionSummary(records){
  /* processAll 에서 반영제외된 행 목록 → { 'YYYYMMDD|loc': {count,saleGross,returnGross,spSaleGross,spReturnGross,shinsangGross,grossTotal} } */
  const out={};
  for(const r of records||[]){
    if(!r||!r.d)continue;
    const loc=r.loc==='store'?'store':'warehouse';
    const k=`${r.d}|${loc}`;
    if(!out[k])out[k]={date:r.d,loc,count:0,saleGross:0,returnGross:0,spSaleGross:0,spReturnGross:0,shinsangGross:0,grossTotal:0};
    const o=out[k],b=invAdjExclusionBucket({...r,loc});
    o.count++;o.grossTotal+=b.gross;
    if(b.sp){if(b.ret)o.spReturnGross+=b.val;else o.spSaleGross+=b.val;}
    else{if(b.ret)o.returnGross+=b.val;else o.saleGross+=b.val;}
    if(b.shinsang)o.shinsangGross+=b.shinsang;
  }
  return out;
}
/* 매출변환 세부금액 상단 카드용: 원본 일별정산(raw) − 반영제외 − 재고 보정(수정·추가·삭제) 델타 계산.
   · 아래 매출 내역 패널과 같은 행 목록(반영제외 적용 + 보정 적용)에서 델타를 구해 최종매출을 0원 일치로 맞춘다.
   · 보정·반영제외가 0건인 날짜는 원본 숫자를 그대로 돌려준다(0원 오차). */
function invAdjJobCardNumbers(entry,rRaw,dateYmd,loc){
  const raw=rRaw||{};
  const baseDisplay={
    sales:Number(raw.sales||0),returns:Number(raw.returns||0),
    spSales:Number(raw.spSales||0),spReturns:Number(raw.spReturns||0),
    shinsangMarketAmount:raw.shinsangMarketAmount===undefined?undefined:Number(raw.shinsangMarketAmount||0),
    finalTotal:Number(raw.finalTotal||0)
  };
  const out={ready:false,display:baseDisplay,raw,excludedCount:0,excludedNet:0,adjustedCount:0,changed:false};
  if(!entry||entry.status!=='ready'||!(entry.rows||[]).length)return out;
  const isSpCust=c=>typeof isSampleCustomer==='function'&&isSampleCustomer(c);
  const adjs=(typeof invState!=='undefined'&&invState&&invState.salesAdjustments)||[];
  const relevantAdjs=adjs.filter(a=>a&&invDashToYmd(a.date)===dateYmd&&(!loc||((a.channel==='store'?'store':'warehouse')===loc)));
  const excl=(entry.excluded||[]);
  const exclCount=Number(entry.excludedCount||0)||excl.length;
  const ex=invAdjSumContrib(excl);
  const baseRows=(entry.rows||[]).filter(r=>r&&r.d===dateYmd&&(!loc||r.loc===loc));
  let adjRows=baseRows;
  try{adjRows=InvCalc.applySalesAdjustments(baseRows,adjs).filter(r=>r&&r.d===dateYmd&&(!loc||r.loc===loc));}catch(e){adjRows=baseRows;}
  const baseAcc=invAdjSumContrib(baseRows),adjAcc=invAdjSumContrib(adjRows);
  const dSales=adjAcc.sales-baseAcc.sales,dReturns=adjAcc.returns-baseAcc.returns,dSpSales=adjAcc.spSales-baseAcc.spSales,dSpReturns=adjAcc.spReturns-baseAcc.spReturns;
  const dShin=adjAcc.shinsang-baseAcc.shinsang;
  /* 보정·반영제외가 실제로 이 날짜·채널의 숫자를 바꾸지 않으면(0건 포함) 원본 숫자를 그대로 돌려준다(0원 오차). */
  if(!exclCount&&!dSales&&!dReturns&&!dSpSales&&!dSpReturns&&!dShin){out.ready=true;out.adjustedCount=relevantAdjs.length;return out;}
  const d={
    sales:baseDisplay.sales-ex.sales+dSales,
    returns:baseDisplay.returns-ex.returns+dReturns,
    spSales:baseDisplay.spSales-ex.spSales+dSpSales,
    spReturns:baseDisplay.spReturns-ex.spReturns+dSpReturns,
    finalTotal:0
  };
  if(baseDisplay.shinsangMarketAmount!==undefined)d.shinsangMarketAmount=baseDisplay.shinsangMarketAmount-ex.shinsang+dShin;
  const panelTotal=adjRows.filter(r=>!isSpCust(r.cust||'')).reduce((s,r)=>s+invAdjRowGross(r),0);
  d.finalTotal=panelTotal; /* 아래 매출 내역 합계(공급가액+부가세, S/P 제외)와 같은 값 */
  out.ready=true;out.display=d;
  out.excludedCount=exclCount;out.excludedNet=invAdjExclusionNet(excl);out.adjustedCount=relevantAdjs.length;
  out.changed=exclCount>0||relevantAdjs.length>0||panelTotal!==baseDisplay.finalTotal;
  return out;
}
async function invAdjParseJangkiFiles(items,opts={}){
  const records=[];
  const exclusions=(opts&&opts.exclusions)||null;
  const excludedOut=(opts&&opts.excludedOut)||null;
  for(const it of items||[]){
    const f=it&&it.file?it.file:it;
    const name=(it&&it.name)||(f&&f.name)||'';
    if(!f)continue;
    try{
      const buf=await f.arrayBuffer();
      const wb=XLSX.read(new Uint8Array(buf),{type:'array'});
      const parsed=invAdjParseSalesWorkbookWithVat(wb,{fileName:name,exclusions});
      records.push(...(parsed.records||[]));
      if(excludedOut&&parsed.excludedRecords&&parsed.excludedRecords.length)excludedOut.push(...parsed.excludedRecords);
    }catch(e){console.warn('매출변환 원본 파일 파싱 실패',name,e);}
  }
  return records;
}
async function invAdjLoadJobSalesRows(jobId,dateYmd,loc){
  let records=[],agg=[],excluded=[];
  /* 1) 이 브라우저 IndexedDB의 매출변환 작업 — invSyncSalesFromJobs 와 같은 우선순위 */
  let localJob=null;
  try{
    if(typeof localGetAllJobs==='function'){
      const all=await localGetAllJobs();
      localJob=(all||[]).find(j=>j&&String(j.id)===String(jobId))||null;
    }
  }catch(e){console.warn('로컬 매출변환 작업 조회 실패',e);}
  if(localJob){
    const files=[...(localJob.files&&localJob.files.jangki||[])];
    const exclusions=(localJob.itemOneTimeExclusions||(localJob.state&&localJob.state.itemOneTimeExclusions)||{});
    if(files.length)records=await invAdjParseJangkiFiles(files,{exclusions,excludedOut:excluded});
    else records=invAdjRecordsFromStoredSalesRows((localJob.state&&localJob.state.salesRows)||[],(localJob.state&&localJob.state.salesRowMeta)||[],dateYmd,loc);
    if(records.length)agg=invAdjAggregateRecords(records);
  }
  /* 2) 지금 열려 있는(활성) 매출변환 작업의 현재 변환 결과 — buildSales 가 이미 반영제외를 적용한 판매행 */
  if(!agg.length&&typeof activeJobId!=='undefined'&&String(activeJobId)===String(jobId)&&typeof state!=='undefined'&&Array.isArray(state.salesRows)&&state.salesRows.length){
    records=invAdjRecordsFromStoredSalesRows(state.salesRows,state.salesRowMeta||[],dateYmd,loc);
    if(records.length)agg=invAdjAggregateRecords(records);
  }
  /* 3) Firebase 작업 원본(jangki)을 내려받아 파싱 — invSyncSalesFromJobs 클라우드 경로와 동일 */
  if(!agg.length){
    let j=null;
    try{j=(typeof jobCache!=='undefined'?jobCache:[]).find(x=>x&&String(x.id)===String(jobId))||null;}catch(e){}
    if(!j&&typeof getCloudJob==='function'){try{j=await getCloudJob(jobId);}catch(e){}}
    const refs=((j&&j.fileRefs)||[]).filter(r=>r&&r.kind==='jangki');
    const exclusions=(j&&j.itemOneTimeExclusions)||{};
    if(refs.length&&typeof downloadJobFile==='function'){
      const items=[];
      for(const ref of refs){
        try{
          const f=await downloadJobFile(jobId,ref);
          if(f)items.push({file:f,name:ref.name||f.name||''});
        }catch(e){console.warn('Firebase 매출변환 파일 내려받기 실패',jobId,ref.name,e);}
      }
      if(items.length){records=await invAdjParseJangkiFiles(items,{exclusions,excludedOut:excluded});if(records.length)agg=invAdjAggregateRecords(records);}
    }
  }
  const exForDate=excluded.filter(r=>r&&r.d===dateYmd&&(!loc||r.loc===loc));
  return {
    rows:agg.filter(r=>r&&r.d===dateYmd&&(!loc||r.loc===loc)),
    excluded:exForDate.length?invAdjAggregateRecords(exForDate):[],
    excludedCount:exForDate.length
  };
}
function invAdjEnsureJobSalesRows(jobId,dateYmd,loc){
  const jid=String(jobId||'');
  if(!jid||!dateYmd)return null;
  const key=invAdjJobSalesKey(jid,dateYmd,loc);
  const stamp=invAdjJobStamp(jid);
  const uid=(typeof invState!=='undefined'&&invState)?(invState.uid||''):'';
  const cur=invAdjJobSalesCache.get(key);
  if(cur&&cur.stamp===stamp&&cur.uid===uid)return cur;
  const entry={status:'loading',rows:[],excluded:[],excludedCount:0,error:'',stamp,uid,date:dateYmd,loc:loc||''};
  invAdjJobSalesCache.set(key,entry);
  invAdjLoadJobSalesRows(jid,dateYmd,loc).then(res=>{
    if(invAdjJobSalesCache.get(key)!==entry)return;
    entry.status='ready';entry.rows=(res&&res.rows)||[];entry.excluded=(res&&res.excluded)||[];entry.excludedCount=Number(res&&res.excludedCount||0);entry.error='';
    try{invRefreshSalesAdjustUI();}catch(e){}
  }).catch(e=>{
    if(invAdjJobSalesCache.get(key)!==entry)return;
    entry.status='error';entry.rows=[];entry.excluded=[];entry.excludedCount=0;entry.error=(e&&e.message)||String(e||'');
    try{invRefreshSalesAdjustUI();}catch(e2){}
  });
  return entry;
}
function invAdjDerivedJobSalesRows(baseRows){
  /* 패널에서 읽어 둔 매출변환 작업 판매행 — 재고관리 판매(inventorySales)에 아직 없는 날짜·채널만 */
  const out=[];
  if(!invAdjJobSalesCache.size)return out;
  const covered=new Set();
  const uid=(typeof invState!=='undefined'&&invState)?(invState.uid||''):'';
  for(const r of (baseRows||[])){
    if(!r)continue;
    const d=invDashToYmd(r.d||r.date||'');
    if(!d)continue;
    covered.add(`${d}|${r.loc==='store'?'store':'warehouse'}`);
  }
  for(const entry of invAdjJobSalesCache.values()){
    if(!entry||entry.status!=='ready'||!(entry.rows||[]).length)continue;
    if((entry.uid||'')!==uid)continue;
    if(covered.has(`${entry.date}|${entry.loc||'warehouse'}`))continue;
    out.push(...entry.rows);
  }
  return out;
}
function invAdjAllSalesRowsForAdjust(){
  /* 재고관리 판매행(inventorySales) + 아직 불러오지 않은 날짜의 매출변환 작업 판매행(읽기 전용) */
  const base=(typeof invState!=='undefined'&&invState&&invState.salesRows)||[];
  const extra=invAdjDerivedJobSalesRows(base);
  return extra.length?base.concat(extra):base;
}
/* 품목코드(품목) 드롭다운 후보: 재고 SKU만 쓰면 기초재고·패킹리스트·발주가 비어 있을 때 목록이 텅 빈다.
   → ① 재고 SKU(InvCalc.buildCatalog) ② 매출변환 판매행(invAdjAllSalesRowsForAdjust) ③ 규칙관리에서 불러온 이카운트 품목리스트(cloud.items·cloud.aliases)
   세 곳을 합쳐 중복 제거·정렬한다. (값 = 품목코드, 라벨 = 이카운트 품목명 — 목록에 없는 코드를 직접 입력해도 그대로 저장된다) */
function invAdjStyleChoices(catalog){
  const map=new Map(); /* 품목코드 -> 품목명(라벨, 없으면 '') */
  const add=(code,label)=>{
    const c=norm(code);if(!c)return;
    const lb=norm(label||'');
    if(!map.has(c)||(!map.get(c)&&lb))map.set(c,lb);
  };
  try{for(const s of catalog.styles.keys())add(s,'');}catch(e){}
  try{for(const r of (invAdjAllSalesRowsForAdjust()||[]))add(r&&r.name,'');}catch(e){}
  try{
    if(typeof cloud!=='undefined'&&cloud){
      for(const it of (cloud.items||[]))add(it&&it.code,it&&it.name);
      if(cloud.aliases&&typeof cloud.aliases.forEach==='function'){
        for(const a of cloud.aliases.values())if(a&&!a.disabled)add(a.itemCode,a.itemName);
      }
    }
  }catch(e){}
  return [...map.entries()].sort((a,b)=>String(a[0]).localeCompare(String(b[0]),'ko',{numeric:true}));
}
function invAdjDatalistsHtml(){
  let html='';
  try{
    const catalog=InvCalc.buildCatalog(invStateLikeFromGlobal());
    const styles=invAdjStyleChoices(catalog);
    const colors=[...new Set([...(catalog.colorsAll||[])])].sort((a,b)=>String(a).localeCompare(String(b),'ko'));
    const sizes=[...new Set([...(catalog.sizesAll||[])])].sort((a,b)=>invSizeOrder(a)-invSizeOrder(b));
    const custs=[...new Set((invAdjAllSalesRowsForAdjust()||[]).map(r=>norm(r.cust)).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ko'));
    html+=`<datalist id="invAdjStyleList">${styles.map(([v,lb])=>`<option value="${invEscAttr(v)}"${lb?` label="${invEscAttr(lb)}"`:''}></option>`).join('')}</datalist>`;
    html+=`<datalist id="invAdjColorList">${colors.map(v=>`<option value="${invEscAttr(v)}"></option>`).join('')}</datalist>`;
    html+=`<datalist id="invAdjSizeList">${sizes.map(v=>`<option value="${invEscAttr(v)}"></option>`).join('')}</datalist>`;
    html+=`<datalist id="invAdjCustList">${custs.map(v=>`<option value="${invEscAttr(v)}"></option>`).join('')}</datalist>`;
  }catch(e){}
  return html;
}
/* ── 매출 수동 추가: 품목 줄 목록(거래처 1장 · 여러 품목 줄) ──
   · 첫 줄 입력칸은 기존 DOM id(invAdjAddStyle/Color/Size/Qty/Amount)를 그대로 유지한다.
   · 줄을 추가/삭제하면 첫 줄로 올라온 줄에만 id를 다시 붙이고(인덱스 0), 나머지 줄은 data-inv-row-field 로만 읽는다. */
function invAdjAddRowHtml(withIds){
  const id=f=>withIds?` id="${f}"`:'';
  return `<div class="inv-adj-add-row" data-inv-row="0">
    <div class="inv-adj-add-row-head"><span class="inv-adj-row-no">품목 <b>1</b></span><button type="button" class="btn danger inv-btn-sm inv-adj-row-del" data-inv-row-del onclick="invSalesAdjRemoveRow(this)" hidden>삭제</button></div>
    <div class="inv-adj-row-grid">
      <label class="inv-filter-field"><small>품목코드(품목)</small><input${id('invAdjAddStyle')} data-inv-row-field="style" type="text" list="invAdjStyleList" placeholder="예: B-S1" oninput="invSalesAdjUpdateAddPreview()"></label>
      <label class="inv-filter-field"><small>컬러</small><input${id('invAdjAddColor')} data-inv-row-field="color" type="text" list="invAdjColorList" placeholder="예: BLACK"></label>
      <label class="inv-filter-field"><small>사이즈</small><input${id('invAdjAddSize')} data-inv-row-field="size" type="text" list="invAdjSizeList" placeholder="예: S / 32"></label>
      <label class="inv-filter-field"><small>수량</small><input${id('invAdjAddQty')} data-inv-row-field="qty" type="number" step="1" placeholder="0" oninput="invSalesAdjUpdateAddPreview()"></label>
      <label class="inv-filter-field"><small>단가(공급가액)</small><input${id('invAdjAddAmount')} data-inv-row-field="unit" type="number" step="1" placeholder="0" oninput="invSalesAdjUpdateAddPreview()"></label>
      <div class="inv-adj-row-subtotal" data-inv-row-subtotal>소계 <b>0원</b></div>
    </div>
    <div class="inv-adj-row-err" data-inv-row-err role="alert"></div>
  </div>`;
}
function invAdjAddRows(){
  try{return [...document.querySelectorAll('#invAdjAddRows .inv-adj-add-row')];}catch(e){return [];}
}
function invAdjReindexAddRows(){
  const rows=invAdjAddRows();
  const ids={style:'invAdjAddStyle',color:'invAdjAddColor',size:'invAdjAddSize',qty:'invAdjAddQty',unit:'invAdjAddAmount'};
  rows.forEach((row,i)=>{
    row.dataset.invRow=String(i);
    const no=row.querySelector('.inv-adj-row-no b');if(no)no.textContent=String(i+1);
    const del=row.querySelector('[data-inv-row-del]');if(del)del.hidden=rows.length<2;
    for(const f of Object.keys(ids)){
      const inp=row.querySelector(`[data-inv-row-field="${f}"]`);if(!inp)continue;
      if(i===0){if(inp.id!==ids[f])inp.id=ids[f];}
      else if(inp.id)inp.removeAttribute('id');
    }
  });
  return rows;
}
function invSalesAdjAddRow(){
  const box=document.getElementById('invAdjAddRows');
  if(!box)return;
  const wrap=document.createElement('div');
  wrap.innerHTML=invAdjAddRowHtml(false);
  const row=wrap.firstElementChild;
  if(!row)return;
  box.appendChild(row);
  invAdjReindexAddRows();
  invSalesAdjUpdateAddPreview();
  const first=row.querySelector('[data-inv-row-field="style"]');
  if(first)try{first.focus();}catch(e){}
}
function invSalesAdjRemoveRow(btn){
  const row=btn&&btn.closest?btn.closest('.inv-adj-add-row'):null;
  if(!row)return;
  const box=document.getElementById('invAdjAddRows');
  if(!box||invAdjAddRows().length<=1)return; /* 마지막 1줄은 삭제하지 않는다 */
  row.remove();
  invAdjReindexAddRows();
  invSalesAdjUpdateAddPreview();
}
function invAdjAddRowValues(row){
  const get=f=>{const el=row?row.querySelector(`[data-inv-row-field="${f}"]`):null;return el?el.value:'';};
  const style=norm(get('style')).toUpperCase().replace(/\s+/g,'');
  const color=norm(get('color')).toUpperCase().replace(/\s+/g,' ');
  const size=norm(get('size')).toUpperCase().replace(/\s+/g,'');
  const qty=invAdjNumText(get('qty')); /* 빈칸·글자 = NaN → 검증에서 걸러진다 */
  const unit=invAdjNumText(get('unit')); /* 단가(공급가액) — 줄 소계(총 공급가액) = 수량 × 단가 */
  const amount=roundAway((Number.isFinite(qty)?qty:0)*(Number.isFinite(unit)?unit:0));
  return {style,color,size,qty,unit,amount};
}
/* ── 매출 수동 추가 '적요'(inventorySalesAdjustments.summary) ↔ 기존 '판매 적요' 연결 ──
   · 원본 jobs·state.salesRows·state.cashReceiptRows는 DB에 다시 저장하지 않는다(원본 불변).
   · 화면 표시·엑셀 내보내기용 복사본(state.salesRows → 판매입력 엑셀 17번째 칸 r[16] / cashReceiptRows → 현금영수증 '원 적요')에만
     같은 날짜·채널·거래처의 add 보정 summary를 appendMemoText(중복 방지)로 합친다. 금액·수량은 절대 건드리지 않는다.
   · 같은 전표(batchId)의 여러 품목 줄은 적요를 한 번만 붙인다. */
function invAdjSummaryKey(dateYmd,channel,customer){
  const ch=channel==='store'?'store':'warehouse';
  return `${invDashToYmd(dateYmd)}|${ch}|${norm(customer).toUpperCase()}`;
}
function invAdjSummaryVoucherMap(){
  const map=new Map();
  const list=(typeof invState!=='undefined'&&invState&&Array.isArray(invState.salesAdjustments))?invState.salesAdjustments:[];
  /* 매출 수동 추가(add)와 수정(edit) 보정 레코드의 summary(적요)를 모두 모은다 — 수정 폼에서 적요를 넣어 저장해도
     같은 규칙으로 판매 적요(r[16])·현금영수증 원 적요에 연결된다. */
  const sumList=list.filter(a=>a&&(a.action==='add'||a.action==='edit')&&norm(a.summary))
    .slice().sort((a,b)=>Number(a.createdAtMs||0)-Number(b.createdAtMs||0)||String(a.id||'').localeCompare(String(b.id||'')));
  const seen=new Set();
  /* 같은 행(같은 targetKey)에 적요가 여러 번 붙었으면(수동 추가 뒤 수정 등) 가장 최근 적요 하나만 쓴다 —
     적요를 고쳐 저장했을 때 예전 적요와 새 적요가 같이 붙지 않게 한다. */
  const latestByTarget=new Map();
  for(const a of sumList){
    const tk=String(a.targetKey||a.id||'');
    const prev=latestByTarget.get(tk);
    if(!prev||Number(a.createdAtMs||0)>=Number(prev.createdAtMs||0))latestByTarget.set(tk,a);
  }
  for(const a of latestByTarget.values()){
    const date=invDashToYmd(a.date);
    if(!date)continue;
    const ch=a.channel==='store'?'store':'warehouse';
    const k=invAdjSummaryKey(date,ch,a.customer);
    const bk=k+'|'+(a.batchId||a.id);
    if(seen.has(bk))continue; /* 한 전표(batchId)의 여러 품목 줄 → 적요를 한 번만 (edit 레코드는 id 단위) */
    seen.add(bk);
    if(!map.has(k))map.set(k,[]);
    map.get(k).push({batchId:a.batchId||'',summary:norm(a.summary),customer:norm(a.customer),date,channel:ch});
  }
  return map;
}
function invAdjSummariesForRows(dateYmd,channel,customers,mapArg){
  const map=mapArg||invAdjSummaryVoucherMap();
  if(!map.size||!invDashToYmd(dateYmd))return [];
  const out=[],seen=new Set();
  for(const c of customers||[]){
    const k=invAdjSummaryKey(dateYmd,channel,c);
    for(const v of (map.get(k)||[])){
      const id=v.batchId||v.summary;
      if(seen.has(id))continue;
      seen.add(id);out.push(v);
    }
  }
  return out;
}
function invAdjCustomerAliasesForSalesRow(row,meta){
  const out=[],seen=new Set();
  const add=v=>{const s=norm(v);if(!s)return;const u=s.toUpperCase();if(seen.has(u))return;seen.add(u);out.push(s);};
  try{add(row&&row[3]);}catch(e){}
  try{add(row&&row[2]);}catch(e){}
  try{add(meta&&meta.cust);}catch(e){}
  try{
    const code=norm(row&&row[2]||'');
    const cs=(typeof cloud!=='undefined'&&cloud&&cloud.runtimeCustomers)||[];
    const c=cs.find(x=>x&&norm(x.code)===code);
    if(c){add(c.name);add(c.jangkiName);}
    if(typeof cloud!=='undefined'&&cloud&&cloud.customerAliases&&typeof cloud.customerAliases.get==='function'){
      const raw=norm((meta&&meta.cust)||(row&&row[3])||'');
      const al=raw?cloud.customerAliases.get(raw):null;
      if(al){add(al.targetName);add(al.targetJangkiName);add(al.manualCode);}
    }
  }catch(e){}
  return out;
}
function invAdjApplySummariesToSalesRows(){
  /* state.salesRows의 기존 판매 적요(r[16])에 매출 수동 추가의 적요를 같은 규칙(장끼 첫 품목행)으로 합친다.
     applyAllSalesMemos()가 baseSalesRows에서 state.salesRows를 새로 만든 직후에 불린다. */
  try{
    if(typeof state==='undefined'||!state||!(state.salesRows||[]).length)return {applied:0};
    const rows=state.salesRows,meta=state.salesRowMeta||[],map=invAdjSummaryVoucherMap();
    if(!map.size)return {applied:0};
    let applied=0;
    for(let i=0;i<rows.length;i++){
      const row=rows[i],m=meta[i]||{};
      if(!row||!m.first)continue; /* 기존 장끼 적요와 같이 전표 첫 품목행에만 */
      const date=invDashToYmd(row[0]||m.date||'');
      const ch=m.loc==='store'?'store':'warehouse';
      const list=invAdjSummariesForRows(date,ch,invAdjCustomerAliasesForSalesRow(row,m),map);
      if(!list.length)continue;
      const before=norm(row[16]||'');
      let next=before;
      for(const v of list)next=appendMemoText(next,v.summary)||'';
      if(next!==before){row[16]=next;applied++;}
    }
    return {applied};
  }catch(e){console.warn('매출 수동 추가 적요 → 판매 적요 연결 오류',e);return {applied:0};}
}
function invAdjReceiptMemoText(r){
  /* 현금영수증 발급대상 행의 '원 적요'(r.memo) — 원본 memo 뒤에 같은 날짜·매장·거래처의 매출 수동 추가 적요를 합쳐 보여 준다. */
  let memo=norm(r&&r.memo||'');
  try{
    const date=invDashToYmd(r&&r.date||'');
    if(!date)return memo;
    const cust=norm((r&&r.customer)||'일반거래처');
    const list=invAdjSummariesForRows(date,'store',[cust]);
    for(const v of list)memo=appendMemoText(memo,v.summary)||'';
  }catch(e){}
  return memo;
}
function invAdjRefreshSalesSummaryLink(){
  try{if(typeof applyAllSalesMemos==='function')applyAllSalesMemos();}catch(e){}
  try{if(typeof renderReceiptSummary==='function'&&typeof state!=='undefined'&&state&&(state.cashReceiptRows||[]).length)renderReceiptSummary(state.cashReceiptRows||[],state.receiptWarnings||[]);}catch(e){}
}
/* 보정 레코드의 선택 필드 summary(적요 — 현금영수증 적요 등) 조회.
   · 추가(action:'add') 레코드와 수정(action:'edit') 레코드에 summary가 있을 수 있다(비어 있으면 필드 자체를 저장하지 않음 — 기존 레코드 스키마 그대로)
   · addId/adjustIds로 연결된 레코드 중 가장 최근(createdAtMs) summary를 내역 화면·수정 폼 초기값에 보여 준다. */
function invAdjRowSummary(r,adjs){
  if(!r)return '';
  const list=adjs||(typeof invState!=='undefined'&&invState&&invState.salesAdjustments)||[];
  const ids=[];
  if(r.addId)ids.push(r.addId);
  for(const id of (r.adjustIds||[])){if(id&&!ids.some(x=>String(x)===String(id)))ids.push(id);}
  let best=null;
  for(const id of ids){
    const a=list.find(x=>x&&String(x.id)===String(id)&&norm(x.summary));
    if(a&&(!best||Number(a.createdAtMs||0)>=Number(best.createdAtMs||0)))best=a;
  }
  return best?String(best.summary||''):'';
}
function invAdjLastMemo(targetKey){
  const list=(invState.salesAdjustments||[]).filter(a=>String(a.targetKey||'')===String(targetKey||'')&&a.memo);
  if(!list.length)return '';
  return String(list[list.length-1].memo||'');
}
function invAdjResolveMatchRow(row,catalog){
  if(!catalog||!row)return {matched:false};
  try{return InvCalc.resolveSaleMatch({name:row.name,color:row.color,size:row.size},catalog,invState.matchRules||[]);}catch(e){return {matched:false};}
}
function invAdjDisplayColor(row,m){return row.color||(m&&m.matched&&m.color?m.color:'');}
function invAdjDisplaySize(row,m){return row.size||(m&&m.matched&&m.size?m.size:'');}
function invAdjMatchLabel(catalog,row,m){
  if(!catalog||!catalog.styles||!catalog.styles.size)return ''; /* 재고 SKU(기초·입고·발주 등)가 아예 없으면 매칭 경고를 띄우지 않는다 */
  try{
    m=m||invAdjResolveMatchRow(row,catalog);
    if(!m.matched)return '<span class="inv-neg">⚠ 매칭 안 됨(재고 미반영)</span>';
    const baseDate=invDashToYmd(invState.settings.baseDate);
    const deducted=!baseDate||row.d>=baseDate;
    return `→ 재고 ${invEsc(invKeyLabel(m.key))}${deducted?'':' <span class="inv-muted">(기준일 이전·미차감)</span>'}`;
  }catch(e){return '';}
}
function invAdjHistoryHtml(adjs){
  if(!(adjs||[]).length)return `<div class="inv-subbox inv-adj-history"><h4>수정 기록 (0건)</h4><div class="inv-empty">이 날짜에 저장된 보정(수정·추가·삭제) 기록이 없습니다.</div><div class="inv-hint inv-small">행을 수정·삭제하거나 <b>+ 매출 수동 추가</b>를 하면 여기에 원본 vs 수정 후 값·변경 시각·적요·메모가 쌓입니다.</div></div>`;
  let h=`<div class="inv-subbox inv-adj-history"><h4>수정 기록 (${adjs.length}건) <span class="inv-muted inv-small">최신 순 · [보정 취소]를 누르면 그 보정만 빼고 원본 기준으로 다시 계산합니다.</span></h4>`;
  h+=`<div class="inv-table-wrap"><table class="inv-table inv-small-table inv-adj-history-table"><thead><tr><th>변경 시각</th><th>구분</th><th>거래처</th><th>구분(창고/매장)</th><th>원본 (품목·컬러·사이즈 · 수량 · 금액)</th><th>수정 후 (품목·컬러·사이즈 · 수량 · 금액)</th><th>적요</th><th>메모</th><th>관리</th></tr></thead><tbody>`;
  for(const a of adjs){
    const act=a.action==='edit'?'<span class="inv-badge warn">수정</span>':(a.action==='add'?'<span class="inv-badge info">추가</span>':'<span class="inv-badge bad">삭제</span>');
    const before=invAdjSnapHtml(a.before,a.action==='add'?'— (신규 추가)':'—');
    const after=invAdjSnapHtml(a.after,a.action==='delete'?'삭제됨':'—');
    h+=`<tr><td>${invEsc(invAdjTimeText(a.createdAtMs))}</td><td>${act}</td><td>${invEsc(a.customer||'—')}</td><td>${a.channel==='store'?'매장':(a.channel==='warehouse'?'창고':'—')}</td><td>${before}</td><td>${after}</td><td>${invEsc(a.summary||'')}</td><td>${invEsc(a.memo||'')}</td><td><button type="button" class="btn danger inv-btn-sm" data-inv-key="${invEscAttr(a.id)}" onclick="invCancelSalesAdjustment(this.dataset.invKey)">보정 취소</button></td></tr>`;
  }
  h+=`</tbody></table></div><div class="inv-hint inv-small">보정 기록은 <b>inventorySalesAdjustments</b>(원본 + 보정 오버레이)에만 저장되며, 매출변환 원본 작업(jobs)과 원본 정산 금액은 그대로 보존됩니다.</div></div>`;
  return h;
}
function invSalesDatePanelInnerHtml(dateArg,locArg,mountId,closable,jobId){
  const dateYmd=invDashToYmd(dateArg);
  if(!dateYmd)return '';
  if(!invState.loaded)return '<div class="inv-empty">재고관리 자료 불러오는 중…</div>';
  const dateDash=invYmdToDash(dateYmd);
  const loc=locArg==='store'?'store':(locArg==='warehouse'?'warehouse':'');
  const jid=String(jobId||'');
  const ui=invState.ui||{};
  /* 매출변환 작업 패널: 그 작업(job)의 장끼 상세(판매/반품·부가세 행)를 읽어 공급가액·부가세·합계를 표시한다(읽기 전용 캐시 · 원본 job 불변).
     · 작업에서 읽은 행이 있으면 그것 우선(부가세까지 정확) — 재고관리 판매(inventorySales)에 같은 날짜·채널이 있어도 작업 원본 기준으로 맞춘다.
     · 작업에 원본이 없어 읽은 행이 없거나 실패하면 기존처럼 재고관리 판매(inventorySales) 행으로 표시한다(중복 없음). */
  let baseRows=null,jobEntry=null,jobSource=false;
  const jobRequested=!!jid;
  if(jobRequested)jobEntry=invAdjEnsureJobSalesRows(jid,dateYmd,loc);
  const jobRowsReady=!!(jobRequested&&jobEntry&&jobEntry.status==='ready'&&(jobEntry.rows||[]).length);
  const hasInvRows=jobRequested?invAdjHasInventorySalesRows(dateYmd,loc):false;
  if(jobRowsReady){baseRows=jobEntry.rows||[];jobSource=true;}
  else if(hasInvRows||!jobRequested){baseRows=invState.salesRows||[];}
  const jobLoading=jobRequested&&!jobRowsReady&&!hasInvRows&&(!jobEntry||jobEntry.status==='loading');
  const jobError=jobRequested&&!jobRowsReady&&!hasInvRows&&!!jobEntry&&jobEntry.status==='error';
  const jobEmpty=jobRequested&&!jobRowsReady&&!hasInvRows&&!!jobEntry&&jobEntry.status==='ready';
  let allRows=[];
  if(baseRows){
    try{allRows=InvCalc.applySalesAdjustments(baseRows,invState.salesAdjustments||[]);}catch(e){console.warn('매출 보정 계산 오류',e);}
  }
  const dayRows=allRows.filter(r=>r.d===dateYmd);
  const rows=dayRows.filter(r=>!loc||r.loc===loc);
  /* 보정 기록·『보정됨 N건』은 이 패널의 날짜 + 창고/매장(loc)에 해당하는 보정만 센다(다른 채널 보정이 섞이지 않게). loc===''이면 전체. */
  const adjs=(invState.salesAdjustments||[]).filter(a=>invDashToYmd(a.date)===dateYmd&&(!loc||((a.channel==='store'?'store':'warehouse')===loc)))
    .slice().sort((a,b)=>Number(b.createdAtMs||0)-Number(a.createdAtMs||0)||String(b.id||'').localeCompare(String(a.id||'')));
  const mountKey=String(mountId||'');
  const activeMount=!ui.salesAdjMountId||ui.salesAdjMountId===mountKey;
  const editKey=activeMount?(ui.salesAdjEditKey||''):'';
  const addOpen=activeMount&&!!ui.salesAdjAddOpen&&ui.salesAdjAddDate===dateYmd&&(ui.salesAdjAddLoc||'')===loc;
  const historyOpen=!!ui.salesAdjHistoryOpen;
  const sum=(list,k)=>list.reduce((s,x)=>s+Number(x[k]||0),0);
  const isSpCust=c=>typeof isSampleCustomer==='function'&&isSampleCustomer(c);
  const rowTotal=r=>Number(r.amt||0)+Number(r.vat||0);
  const qty=sum(rows,'qty'),supplyAll=sum(rows,'amt'),vatAll=sum(rows,'vat');
  /* 매출변환 상단 정산 최종매출 = 판매액 − 반품액 − S/P 판매액 + S/P 반품액.
     → 패널 합계도 S/P 거래처(샘플)를 빼고 공급가액·부가세를 합산해 최종매출과 같은 기준으로 맞춘다. */
  const spRows=rows.filter(r=>isSpCust(r.cust||''));
  const spSupply=sum(spRows,'amt'),spVat=sum(spRows,'vat'),spTotal=spSupply+spVat;
  const finalSupply=supplyAll-spSupply,finalVat=vatAll-spVat,finalTotal=finalSupply+finalVat;
  /* 반영제외(itemOneTimeExclusions) — 매출변환 작업 패널에서 읽은 제외 행(판매입력·최종매출·재고 판매(−)에서 빠진다) */
  const exclRows=(jobSource&&jobEntry&&jobEntry.excluded)||[];
  const exclCount=jobSource?Number(jobEntry&&jobEntry.excludedCount||0):0;
  const exclNet=exclCount?invAdjExclusionNet(exclRows):0;
  const wTotal=rows.filter(r=>r.loc==='warehouse'&&!isSpCust(r.cust||'')).reduce((s,x)=>s+rowTotal(x),0);
  const stTotal=rows.filter(r=>r.loc==='store'&&!isSpCust(r.cust||'')).reduce((s,x)=>s+rowTotal(x),0);
  const baseDate=invDashToYmd(invState.settings.baseDate);
  const beforeBase=!!(baseDate&&dateYmd<baseDate);
  let catalog=null;try{catalog=InvCalc.buildCatalog(invStateLikeFromGlobal());}catch(e){}
  const custMap=new Map();
  for(const r of rows){
    const c=r.cust||'(거래처 미상)';
    if(!custMap.has(c))custMap.set(c,[]);
    custMap.get(c).push(r);
  }
  const custEntries=[...custMap.entries()].map(([c,g])=>{const ga=sum(g,'amt'),gv=sum(g,'vat');return {c,g,ga,gv,gt:ga+gv,sp:isSpCust(c),absAmt:g.reduce((s,x)=>s+Math.abs(rowTotal(x)),0)};})
    .sort((a,b)=>b.absAmt-a.absAmt||String(a.c).localeCompare(String(b.c),'ko'));
  for(const e of custEntries)e.g.sort((a,b)=>String(a.loc).localeCompare(String(b.loc))||invCompareSku(invSkuKey(a.name,a.color,a.size),invSkuKey(b.name,b.color,b.size))||String(a.name).localeCompare(String(b.name),'ko',{numeric:true}));

  let html='';
  const headStats=jobLoading
    ?`<span class="inv-chip">불러오는 중…</span>`
    :`<span class="inv-chip">${invFmtNum(rows.length)}행 · 수량 ${invFmtNum(qty)}</span>
      <span class="inv-chip">공급가액 ${invFmtNum(finalSupply)}원</span>
      <span class="inv-chip">부가세 ${invFmtNum(finalVat)}원</span>
      <span class="inv-chip inv-adj-amt">합계 ${invFmtNum(finalTotal)}원</span>
      ${exclCount?`<span class="inv-badge info" title="반영제외된 품목행은 판매입력 엑셀·최종매출·재고 판매(−)에서 모두 빠집니다.">반영제외 ${invFmtNum(exclCount)}건 · 최종매출 ${exclNet>=0?'−':'+'}${invFmtNum(Math.abs(exclNet))}원</span>`:''}
      ${spRows.length?`<span class="inv-muted inv-small">S/P 제외 ${invFmtNum(new Set(spRows.map(r=>r.cust||'')).size)}곳 · 공급가액 ${invFmtNum(spSupply)}원 · 부가세 ${invFmtNum(spVat)}원 · 합계 ${invFmtNum(spTotal)}원</span>`:''}
      ${loc===''?`<span class="inv-muted inv-small">창고 ${invFmtNum(wTotal)}원 · 매장 ${invFmtNum(stTotal)}원</span>`:''}
      ${adjs.length?`<span class="inv-badge warn">보정됨 ${adjs.length}건</span>`:(exclCount?'':`<span class="inv-badge ok">원본 그대로</span>`)}`;
  const adjNote=jobSource
    ?'매출변환 작업의 장끼 상세(판매·반품·부가세 행)를 자동으로 읽어 <b>공급가액 · 부가세 · 합계</b>로 표시합니다. 합계는 위쪽 정산 <b>최종매출</b>(판매액 − 반품액, S/P 제외)과 같은 기준이고, <b>반영제외</b>한 품목행은 합계에서 빠집니다. 부가세 행은 재고 수량 차감에 섞지 않습니다. 기본 표시는 <b>수정 후 값</b>이고, 수정·추가·삭제(<b>inventorySalesAdjustments</b>)와 반영제외는 <b>위쪽 최종매출·재고 판매(−)·현재고·분석</b>에 모두 함께 반영됩니다(읽기 전용 · 원본 작업·일별정산 불변).'
    :'거래처별 매출 목록 — <b>공급가액 · 부가세 · 합계</b>로 표시하고, 기본 표시는 <b>수정 후 값(원본 + 보정 적용)</b>입니다. 재고의 판매(−)·현재고·분석에 즉시 반영되고, 원본 매출변환 데이터는 바뀌지 않습니다.';
  html+=`<div class="inv-adj-head">
    <div class="inv-adj-title">
      <b>📅 ${invEsc(dateDash)} 매출 내역${loc?` · ${loc==='store'?'매장':'창고'}`:''}</b>
      ${headStats}
    </div>
    <div class="inv-adj-actions">
      ${rows.length?`<button type="button" class="btn light inv-btn-sm" id="invAdjExpandAllBtn" onclick="invSalesAdjSetAllCusts(this,true)">모두 펼치기</button>
      <button type="button" class="btn light inv-btn-sm" id="invAdjCollapseAllBtn" onclick="invSalesAdjSetAllCusts(this,false)">모두 접기</button>`:''}
      <button type="button" class="btn inv-btn-sm" id="invAdjAddBtn" onclick="invSalesAdjOpenAdd('${invEscAttr(dateYmd)}','${invEscAttr(loc)}',this.closest('[data-inv-adj-mount]').id)">+ 매출 수동 추가</button>
      <button type="button" class="btn light inv-btn-sm" id="invAdjHistoryBtn" onclick="invSalesAdjToggleHistory()">수정 기록 (${adjs.length}) ${historyOpen?'▴':'▾'}</button>
      ${closable?`<button type="button" class="btn light inv-btn-sm" onclick="invCloseSalesDatePanel()">닫기</button>`:''}
    </div>
  </div>
  <div class="inv-muted inv-small inv-adj-note">${adjNote}</div>
  ${exclCount?`<details class="inv-subbox inv-small inv-excl-box"><summary><b>반영제외 ${invFmtNum(exclCount)}건</b> <span class="inv-muted">— 판매입력 엑셀·최종매출·재고 판매(−)에서 제외된 품목행</span></summary><div class="inv-table-wrap"><table class="inv-table inv-small-table"><thead><tr><th>거래처</th><th>품목</th><th>컬러</th><th>사이즈</th><th class="inv-num">수량</th><th class="inv-num">금액(공급가+부가세)</th></tr></thead><tbody>${exclRows.map(r=>`<tr><td>${invEsc(r.cust||'—')}</td><td>${invEsc(r.name||'—')}</td><td>${invEsc(r.color||'')}</td><td>${invEsc(r.size||'')}</td><td class="inv-num">${r.qty<0?invFmtSigned(r.qty):invFmtNum(r.qty)}</td><td class="inv-num">${invFmtNum(invAdjRowGross(r))}원</td></tr>`).join('')}</tbody></table></div></details>`:''}
  <div class="inv-inline-status inv-adj-status ${ui.salesAdjStatus?'':'hidden'}">${invEsc(ui.salesAdjStatus||'')}</div>
  ${beforeBase?`<div class="inv-alert info inv-small">기초재고 기준일(${invEsc(invYmdToDash(baseDate))}) 이전 날짜라 현재고 차감에는 반영되지 않습니다. (보정 기록은 저장됩니다)</div>`:''}`;
  html+=invAdjDatalistsHtml();

  if(addOpen){
    const defCh=loc==='store'?'store':'warehouse';
    html+=`<div class="inv-adj-form inv-adj-add-form">
      <div class="inv-adj-form-title"><b>+ 매출 수동 추가</b> <span class="inv-muted inv-small">${invEsc(dateDash)}${loc?` · ${loc==='store'?'매장':'창고'}`:''} · 거래처 1장(전표) 단위로 입력 — 위쪽 공통(거래처·창고/매장·적요·메모)은 한 번만, 아래 품목 줄마다 품목·컬러·사이즈·수량·단가를 입력하세요</span></div>
      <div class="inv-adj-add-header">
        <label class="inv-filter-field"><small>거래처</small><input id="invAdjAddCust" type="text" list="invAdjCustList" placeholder="예: 대전바코드"></label>
        <label class="inv-filter-field"><small>창고/매장</small><select id="invAdjAddChannel"><option value="warehouse" ${defCh==='warehouse'?'selected':''}>창고</option><option value="store" ${defCh==='store'?'selected':''}>매장</option></select></label>
        <label class="inv-filter-field"><small>적요(현금영수증 등)</small><input id="invAdjAddSummary" type="text" placeholder="선택 입력 · 예: 현금영수증 010-1234-5678"></label>
        <label class="inv-filter-field"><small>메모</small><input id="invAdjAddMemo" type="text" placeholder="예: 이카운트 추가분"></label>
      </div>
      <div class="inv-muted inv-small inv-adj-add-summary-note">적요는 새 칸이 아니라 기존 <b>판매 적요</b>(판매입력 엑셀 17번째 칸) · 현금영수증 <b>원 적요</b>와 같은 적요로 연결됩니다 — 같은 날짜·채널·거래처의 기존 판매행이 있으면 그 행에 같은 적요로 표시·내보내기됩니다.</div>
      <div class="inv-adj-add-items" id="invAdjAddRows">${invAdjAddRowHtml(true)}</div>
      <div class="inv-adj-add-items-bar">
        <button type="button" class="btn light inv-btn-sm" id="invAdjAddRowBtn" onclick="invSalesAdjAddRow()">+ 품목 줄 추가</button>
        <span class="inv-muted inv-small">품목이 여러 개면 줄을 추가하세요. 한 번에 저장하면 같은 전표(batchId)로 묶이고, 2줄 이상일 때 각 줄 [삭제] 버튼이 보입니다.</span>
      </div>
      <div class="inv-adj-add-total" id="invAdjAddTotalPreview" aria-live="polite">→ <b>1줄</b> · 총 수량 <b>0</b> · 총 공급가액 <b>0원</b></div>
      <div class="inv-actions">
        <button type="button" class="btn inv-btn-sm" id="invAdjAddSaveBtn" data-inv-date="${invEscAttr(dateYmd)}" data-inv-loc="${invEscAttr(loc)}" onclick="invSalesAdjSaveAdd(this.dataset.invDate,this.dataset.invLoc)">추가 저장</button>
        <button type="button" class="btn light inv-btn-sm" onclick="invSalesAdjCloseAdd()">취소</button>
        <span class="inv-muted inv-small">각 줄 <b>소계 = 수량 × 단가</b>, <b>총 공급가액 = 줄별 소계 합</b>으로 계산해 줄마다 {action:'add'}로 저장합니다. 부가세는 그 거래처 기준(부가세 적용 거래처는 공급가액의 10%, 부가세 없는 거래처는 0원)으로 자동 계산됩니다.</span>
      </div>
    </div>`;
  }

  if(!rows.length){
    if(jobLoading){
      html+=`<div class="inv-empty">매출변환 작업에서 ${invEsc(dateDash)} 판매 행을 불러오는 중…</div>`;
    }else if(jobError){
      html+=`<div class="inv-empty">매출변환 작업의 판매 행을 불러오지 못했습니다.${jobEntry&&jobEntry.error?` <span class="inv-muted inv-small">(${invEsc(jobEntry.error)})</span>`:''} <b>+ 매출 수동 추가</b>로 직접 매출을 더할 수 있습니다.</div>`;
    }else if(!dayRows.length&&adjs.some(a=>a.action==='delete')){
      html+=`<div class="inv-empty">이 날짜의 매출이 모두 삭제(보정)되어 표시할 행이 없습니다. [수정 기록]에서 보정을 취소하면 되돌아옵니다.</div>`;
    }else if(dayRows.length){
      html+=`<div class="inv-empty">이 날짜${loc?`(${loc==='store'?'매장':'창고'})`:''}에 표시할 매출 행이 없습니다. <b>+ 매출 수동 추가</b>로 직접 매출을 더할 수 있습니다.</div>`;
    }else if(jobSource||jobEmpty){
      html+=`<div class="inv-empty">이 날짜에 변환된 매출 내역이 없습니다. <b>+ 매출 수동 추가</b>로 직접 매출을 더할 수 있습니다.</div>`;
    }else{
      const noneMsg=(invState.salesRows&&invState.salesRows.length)?'':' 재고관리 판매 데이터가 아직 비어 있어요 — <b>기초재고 · 매칭규칙</b> 탭에서 “매출변환 판매 불러오기”나 판매 엑셀 업로드로 먼저 불러와 주세요.';
      html+=`<div class="inv-empty">이 날짜${loc?`(${loc==='store'?'매장':'창고'})`:''}에 변환된 매출 내역이 없습니다.${noneMsg} <b>+ 매출 수동 추가</b>로 직접 매출을 더할 수 있습니다.</div>`;
    }
  }else{
    const openSet=invAdjOpenCustSet();
    html+=`<div class="inv-table-wrap inv-adj-wrap"><table class="inv-table inv-adj-table"><thead><tr>
      <th>구분(창고/매장)</th><th>품목</th><th>컬러</th><th>사이즈</th><th class="inv-num">수량</th><th class="inv-num">공급가액</th><th class="inv-num">부가세</th><th class="inv-num">합계</th><th>관리</th>
    </tr></thead><tbody>`;
    for(const e of custEntries){
      const g=e.g;
      const gq=sum(g,'qty'),ga=e.ga,gv=e.gv,gt=e.gt;
      const gAdj=g.some(x=>x.adjusted);
      const open=!!openSet[invAdjCustStateKey(dateYmd,loc,e.c)];
      html+=`<tr class="inv-adj-cust-row inv-adj-cust-toggle" data-inv-cust="${invEscAttr(e.c)}" role="button" tabindex="0" aria-expanded="${open?'true':'false'}" title="클릭하면 거래처 세부내역을 ${open?'접습니다':'펼칩니다'}" onclick="invSalesAdjToggleCustRow(this)" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();invSalesAdjToggleCustRow(this);}">
        <td colspan="9"><div class="inv-adj-cust-line"><span class="inv-adj-cust-arrow">${open?'▾':'▸'}</span><b class="inv-adj-cust-name">${invEsc(e.c)}</b> <span class="inv-adj-cust-meta">${invFmtNum(g.length)}행 · 수량 ${invFmtNum(gq)}</span> ${e.sp?'<span class="inv-badge">S/P 제외</span> ':''}${gAdj?'<span class="inv-badge warn">보정됨</span> ':''}<span class="inv-adj-cust-amts"><span><span class="lab">공급가액</span> <b>${invFmtNum(ga)}원</b></span> <span><span class="lab">부가세</span> <b>${invFmtNum(gv)}원</b></span> <span><span class="lab">합계</span> <b>${invFmtNum(gt)}원</b></span></span></div></td></tr>`;
      if(!open)continue;
      for(const r of g){
        const rAmt=Number(r.amt||0),rVat=Number(r.vat||0),rTotal=rAmt+rVat;
        if(editKey===r.origKey){
          const em=invAdjResolveMatchRow(r,catalog);
          const eColor=invAdjDisplayColor(r,em),eSize=invAdjDisplaySize(r,em);
          /* 기존 레코드의 r.amt 는 언제나 '총 공급가액' — 수정 폼은 단가 = roundAway(총액 ÷ 수량)로 채워 보여 준다. */
          const editQty=Number(r.qty||0),editAmt=Number(r.amt||0);
          const editUnit=invAdjEditPrefillUnit(editQty,editAmt);
          const editSummary=invAdjRowSummary(r);
          const editPreview=invAdjEditTotalPreviewHtml(editQty,editAmt,editUnit,editQty,editUnit);
          html+=`<tr class="inv-adj-edit-row" data-edit-key="${invEscAttr(r.origKey)}"><td colspan="9"><div class="inv-adj-form inv-adj-inline-form">
            <div class="inv-adj-form-title"><b>✏️ 매출 수정</b> <span class="inv-muted inv-small">${invEsc(dateDash)}${loc?` · ${loc==='store'?'매장':'창고'}`:''} · 수량과 단가(공급가액)를 입력값 그대로 불러왔습니다 — 수량이나 단가를 바꾸면 총 공급가액이 자동으로 다시 계산됩니다</span></div>
            <div class="inv-adj-form-grid">
              <label class="inv-filter-field"><small>품목코드(품목)</small><input id="invAdjEditStyle" type="text" value="${invEscAttr(r.name)}" list="invAdjStyleList"></label>
              <label class="inv-filter-field"><small>컬러</small><input id="invAdjEditColor" type="text" value="${invEscAttr(eColor)}" list="invAdjColorList" placeholder="빈칸 허용"></label>
              <label class="inv-filter-field"><small>사이즈</small><input id="invAdjEditSize" type="text" value="${invEscAttr(eSize)}" list="invAdjSizeList"></label>
              <label class="inv-filter-field"><small>수량</small><input id="invAdjEditQty" type="number" step="1" value="${invEscAttr(r.qty)}" oninput="invSalesAdjUpdateEditPreview()"></label>
              <label class="inv-filter-field"><small>단가(공급가액)</small><input id="invAdjEditAmount" type="number" step="1" value="${invEscAttr(editUnit)}" oninput="invSalesAdjUpdateEditPreview()"></label>
              <label class="inv-filter-field"><small>창고/매장</small><select id="invAdjEditChannel"><option value="warehouse" ${r.loc==='warehouse'?'selected':''}>창고</option><option value="store" ${r.loc==='store'?'selected':''}>매장</option></select></label>
              <label class="inv-filter-field inv-filter-keyword"><small>거래처</small><input id="invAdjEditCust" type="text" value="${invEscAttr(r.cust)}" list="invAdjCustList"></label>
              <label class="inv-filter-field inv-filter-keyword"><small>적요(현금영수증 등)</small><input id="invAdjEditSummary" type="text" placeholder="선택 입력 · 예: 현금영수증 010-1234-5678" value="${invEscAttr(editSummary)}"></label>
              <label class="inv-filter-field inv-filter-keyword"><small>메모</small><input id="invAdjEditMemo" type="text" placeholder="수정 사유 (예: 이카운트 수정 반영)" value="${invEscAttr(invAdjLastMemo(r.origKey))}"></label>
            </div>
            <div class="inv-adj-add-total inv-adj-edit-total" id="invAdjEditTotalPreview" data-orig-qty="${invEscAttr(r.qty)}" data-orig-amt="${invEscAttr(editAmt)}" data-orig-unit="${invEscAttr(editUnit)}" aria-live="polite">${editPreview}</div>
            <div class="inv-actions">
              <button type="button" class="btn inv-btn-sm" data-inv-key="${invEscAttr(r.origKey)}" onclick="invSalesAdjSaveEdit(this.dataset.invKey)">수정 저장</button>
              <button type="button" class="btn light inv-btn-sm" onclick="invSalesAdjCancelEdit()">취소</button>
              <span class="inv-muted inv-small">저장하면 이 날짜의 매출·재고 판매(−)·현재고에 바로 반영됩니다. · <b>총 공급가액 = 수량 × 단가</b>로 계산해 저장하고, 수량·단가를 바꾸지 않으면 <b>기존 저장 총액</b>을 그대로 유지합니다(1원 오차 방지). · 금액이 바뀌면 부가세도 10%로 다시 계산됩니다(부가세 적용 거래처 기준). · 적요는 기존 <b>판매 적요</b>·현금영수증 <b>원 적요</b>에도 함께 표시됩니다.</span>
            </div>
          </div></td></tr>`;
          continue;
        }
        const badge=(r.adjusted?' <span class="inv-badge warn">보정됨</span>':'')+(r.addId?' <span class="inv-badge info">추가됨</span>':'');
        const mrow=invAdjResolveMatchRow(r,catalog);
        const matchTxt=invAdjMatchLabel(catalog,r,mrow);
        const dispColor=invAdjDisplayColor(r,mrow),dispSize=invAdjDisplaySize(r,mrow);
        const rowSummary=invAdjRowSummary(r);
        html+=`<tr class="${r.adjusted?'inv-row-warn':''}" data-orig-key="${invEscAttr(r.origKey)}">
          <td>${r.loc==='store'?'<span class="inv-badge warn">매장</span>':'<span class="inv-badge info">창고</span>'}</td>
          <td><b>${invEsc(r.name||'—')}</b>${badge} <span class="inv-muted inv-small">${matchTxt}</span>${rowSummary?`<div class="inv-adj-summary-text">적요: ${invEsc(rowSummary)}</div>`:''}</td>
          <td>${invEsc(dispColor)}</td>
          <td>${invEsc(dispSize)}</td>
          <td class="inv-num">${r.qty<0?invFmtSigned(r.qty):invFmtNum(r.qty)}</td>
          <td class="inv-num">${invFmtNum(rAmt)}원</td>
          <td class="inv-num">${invFmtNum(rVat)}원</td>
          <td class="inv-num"><b>${invFmtNum(rTotal)}원</b></td>
          <td><div class="inv-adj-cell-actions">
            <button type="button" class="btn light inv-btn-sm" data-inv-key="${invEscAttr(r.origKey)}" onclick="invSalesAdjStartEdit(this.dataset.invKey,this.closest('[data-inv-adj-mount]').id)">수정</button>
            <button type="button" class="btn danger inv-btn-sm" data-inv-key="${invEscAttr(r.origKey)}" onclick="invSalesAdjDeleteRow(this.dataset.invKey)">삭제</button>
          </div></td>
        </tr>`;
      }
    }
    html+=`</tbody><tfoot><tr><td colspan="4">합계${spRows.length?' (S/P 제외)':''} · ${invFmtNum(rows.length)}행 · 거래처 ${invFmtNum(custEntries.length)}곳</td><td class="inv-num"><b>${invFmtNum(qty)}</b></td><td class="inv-num"><b>${invFmtNum(finalSupply)}원</b></td><td class="inv-num"><b>${invFmtNum(finalVat)}원</b></td><td class="inv-num"><b>${invFmtNum(finalTotal)}원</b></td><td></td></tr></tfoot></table></div>`;
  }
  if(historyOpen)html+=invAdjHistoryHtml(adjs);
  return html;
}
function invSalesDatePanelHtml(date,loc,mountId,closable,jobId){
  const d=invDashToYmd(date);
  if(!d)return '';
  const locKey=loc==='store'?'store':(loc==='warehouse'?'warehouse':'');
  const jid=String(jobId||'');
  invEnsureInventoryLoadedForAdjust();
  return `<div class="inv-sales-adj-card"${mountId?` id="${invEscAttr(mountId)}"`:''} data-inv-adj-mount="1" data-inv-adj-date="${invEscAttr(d)}" data-inv-adj-loc="${invEscAttr(locKey)}" data-inv-adj-close="${closable?'1':'0'}"${jid?` data-inv-adj-job="${invEscAttr(jid)}"`:''}><div class="inv-adj-inner">${invSalesDatePanelInnerHtml(d,locKey,mountId||'',!!closable,jid)}</div></div>`;
}
let invAdjLoadPromise=null;
function invEnsureInventoryLoadedForAdjust(){
  if(invState.loaded||invAdjLoadPromise)return;
  if(typeof invLoadAll!=='function')return;
  invAdjLoadPromise=invLoadAll().then(()=>{invAdjLoadPromise=null;try{invAdjRefreshSalesSummaryLink();}catch(e){}try{invRenderAdjMounts();}catch(e){}try{if(typeof refreshJobListSalesAmounts==='function')refreshJobListSalesAmounts();}catch(e){}}).catch(e=>{invAdjLoadPromise=null;});
}
function invRenderAdjMounts(){
  const mounts=document.querySelectorAll('[data-inv-adj-mount]');
  for(const el of mounts){
    const date=el.dataset.invAdjDate||'';
    const loc=el.dataset.invAdjLoc||'';
    const closable=el.dataset.invAdjClose==='1';
    const jobId=el.dataset.invAdjJob||'';
    const inner=el.querySelector('.inv-adj-inner');
    if(!inner)continue;
    inner.innerHTML=invSalesDatePanelInnerHtml(date,loc,el.id||'',closable,jobId);
  }
  /* 매출변환 세부금액 패널: 데이터 로드·보정 저장이 끝나면 위쪽 최종매출 카드도 같은 값으로 다시 그린다. */
  try{if(typeof jobSalesDetailRefreshCard==='function')jobSalesDetailRefreshCard();}catch(e){}
}
function invRefreshSalesAdjustUI(){
  try{
    if(typeof invRenderCurrentTable==='function'&&invState.ui.viewMode==='sales'&&document.getElementById('invCurrentTableHost'))invRenderCurrentTable();
  }catch(e){}
  invRenderAdjMounts();
  /* 재고관리 보정 저장·매출변환 원본 로드가 끝나면 작업 목록의 매출액도 세부금액 카드와 같은 값으로 다시 그린다. */
  try{if(typeof refreshJobListSalesAmounts==='function')refreshJobListSalesAmounts();}catch(e){}
}
function invSalesAdjSetStatus(msg){
  invState.ui.salesAdjStatus=msg||'';
  document.querySelectorAll('.inv-adj-status').forEach(el=>{
    el.textContent=msg||'';
    el.classList.toggle('hidden',!msg);
  });
}
/* ── 거래처 세부내역 접힘/펼침(아코디언) ──
   기본은 모두 접힘 · 거래처 요약 줄을 누르면 펼침/접힘 · 수정·삭제·수동추가 후 다시 그려도 펼침 상태 유지 */
function invAdjOpenCustSet(){
  if(!invState.ui)invState.ui={};
  if(!invState.ui.salesAdjOpenCusts||typeof invState.ui.salesAdjOpenCusts!=='object')invState.ui.salesAdjOpenCusts={};
  return invState.ui.salesAdjOpenCusts;
}
function invAdjCustStateKey(dateYmd,loc,cust){return `${dateYmd}|${cust||''}`;}
function invSalesAdjResetOpen(){if(invState&&invState.ui)invState.ui.salesAdjOpenCusts={};}
function invSalesAdjToggleCustRow(tr){
  if(!tr)return;
  const mount=tr.closest?tr.closest('[data-inv-adj-mount]'):null;
  const date=(mount&&mount.dataset.invAdjDate)||'';
  const loc=(mount&&mount.dataset.invAdjLoc)||'';
  const cust=(tr.dataset&&tr.dataset.invCust)||'';
  if(!date)return;
  const set=invAdjOpenCustSet();const k=invAdjCustStateKey(date,loc,cust);
  if(set[k])delete set[k];else set[k]=true;
  invRenderAdjMounts();
}
function invSalesAdjSetAllCusts(btn,open){
  const mount=btn&&btn.closest?btn.closest('[data-inv-adj-mount]'):null;
  if(!mount)return;
  const date=mount.dataset.invAdjDate||'',loc=mount.dataset.invAdjLoc||'';
  const set=invAdjOpenCustSet();
  for(const tr of mount.querySelectorAll('tr.inv-adj-cust-row[data-inv-cust]')){
    const k=invAdjCustStateKey(date,loc,tr.dataset.invCust||'');
    if(open)set[k]=true;else delete set[k];
  }
  invRenderAdjMounts();
}
function invSalesAdjOpenCust(dateYmd,loc,cust){
  const set=invAdjOpenCustSet();
  if(dateYmd&&cust)set[invAdjCustStateKey(dateYmd,loc||'',cust)]=true;
}
/* ── 재고관리 판매 내역: 날짜 클릭으로 패널 열기/닫기 ── */
function invToggleSalesDatePanel(date){
  const d=invDashToYmd(date);
  if(!d)return;
  if(invState.ui.salesPanelDate===d){
    invState.ui.salesPanelDate='';
  }else{
    invState.ui.salesPanelDate=d;
    invState.ui.salesAdjMountId='';
    invState.ui.salesAdjEditKey='';
    invState.ui.salesAdjAddOpen=false;
    invState.ui.salesAdjHistoryOpen=false;
    invState.ui.salesAdjStatus='';
    invSalesAdjResetOpen();
  }
  if(typeof invRenderCurrentTable==='function')invRenderCurrentTable();
}
function invCloseSalesDatePanel(){
  invState.ui.salesPanelDate='';
  invState.ui.salesAdjMountId='';
  invState.ui.salesAdjEditKey='';
  invState.ui.salesAdjAddOpen=false;
  invState.ui.salesAdjHistoryOpen=false;
  invState.ui.salesAdjStatus='';
  invSalesAdjResetOpen();
  if(typeof invRenderCurrentTable==='function')invRenderCurrentTable();
}
/* ── 매출 수정·삭제·추가 ── */
function invSalesAdjStartEdit(targetKey,mountId){
  invState.ui.salesAdjMountId=String(mountId||'');
  invState.ui.salesAdjEditKey=String(targetKey||'');
  invState.ui.salesAdjAddOpen=false;
  invSalesAdjSetStatus('');
  invRefreshSalesAdjustUI();
}
function invSalesAdjCancelEdit(){
  invState.ui.salesAdjEditKey='';
  invRefreshSalesAdjustUI();
}
function invSalesAdjOpenAdd(date,loc,mountId){
  invState.ui.salesAdjMountId=String(mountId||'');
  invState.ui.salesAdjAddOpen=true;
  invState.ui.salesAdjAddDate=invDashToYmd(date)||'';
  invState.ui.salesAdjAddLoc=loc==='store'?'store':(loc==='warehouse'?'warehouse':'');
  invState.ui.salesAdjEditKey='';
  invSalesAdjSetStatus('');
  invRefreshSalesAdjustUI();
}
function invSalesAdjCloseAdd(){
  invState.ui.salesAdjAddOpen=false;
  invRefreshSalesAdjustUI();
}
function invSalesAdjToggleHistory(){
  invState.ui.salesAdjHistoryOpen=!invState.ui.salesAdjHistoryOpen;
  invRenderAdjMounts();
}
async function invSalesAdjSaveEdit(targetKey){
  const key=String(targetKey||'');
  let cur=null;
  try{cur=InvCalc.applySalesAdjustments(invAdjAllSalesRowsForAdjust(),invState.salesAdjustments||[]).find(r=>r.origKey===key);}catch(e){}
  if(!cur){invSalesAdjSetStatus('⚠ 수정할 행을 찾지 못했습니다. 패널을 다시 열어 주세요.');invRefreshSalesAdjustUI();return;}
  const val=id=>{const el=document.getElementById(id);return el?el.value:'';};
  const style=norm(val('invAdjEditStyle')).toUpperCase().replace(/\s+/g,'');
  const color=norm(val('invAdjEditColor')).toUpperCase().replace(/\s+/g,' ');
  const size=norm(val('invAdjEditSize')).toUpperCase().replace(/\s+/g,'');
  const qty=invAdjNumText(val('invAdjEditQty')); /* 빈칸·글자 = NaN → 검증에서 걸러진다 (반품 음수 허용) */
  const unit=invAdjNumText(val('invAdjEditAmount')); /* 단가(공급가액) — 총 공급가액 = 수량 × 단가 */
  const channel=val('invAdjEditChannel')==='store'?'store':'warehouse';
  const customer=norm(val('invAdjEditCust'))||'(거래처 미상)';
  const summary=norm(val('invAdjEditSummary')); /* 선택 입력: 적요(현금영수증 등) — 비어 있으면 필드를 넣지 않는다 */
  const memo=norm(val('invAdjEditMemo'));
  if(!style){invSalesAdjSetStatus('⚠ 품목코드를 입력해 주세요.');try{document.getElementById('invAdjEditStyle').focus();}catch(e){}return;}
  if(!Number.isFinite(qty)||qty===0){invSalesAdjSetStatus('⚠ 수량을 0이 아닌 숫자로 입력해 주세요.');try{document.getElementById('invAdjEditQty').focus();}catch(e){}return;}
  if(!Number.isFinite(unit)){invSalesAdjSetStatus('⚠ 단가(공급가액)를 숫자로 입력해 주세요.');try{document.getElementById('invAdjEditAmount').focus();}catch(e){}return;}
  const curQty=Number(cur.qty||0),curAmt=Number(cur.amt||0);
  const curUnit=invAdjEditPrefillUnit(curQty,curAmt);
  /* 수량·단가를 그대로 두고 저장하면 기존 저장 총액(curAmt)을 1원도 바꾸지 않고 보존한다
     (12,727 ÷ 2 = 6,363.5 → 단가 6,364처럼 나눠떨어지지 않는 과거 금액 보호).
     수량이나 단가를 바꾸면 총 공급가액 = roundAway(수량 × 단가). */
  const untouched=(qty===curQty&&unit===curUnit);
  const amount=untouched?curAmt:roundAway(qty*unit);
  const existingSummary=invAdjRowSummary(cur);
  const summaryChanged=!!summary&&summary!==existingSummary;
  const beforeSnap=invAdjRowSnap(cur);
  try{
    if(!beforeSnap.color||!beforeSnap.size){
      const catalog=InvCalc.buildCatalog(invStateLikeFromGlobal());
      const m=invAdjResolveMatchRow(cur,catalog);
      if(!beforeSnap.color&&m.matched&&m.color)beforeSnap.color=m.color;
      if(!beforeSnap.size&&m.matched&&m.size)beforeSnap.size=m.size;
    }
  }catch(e){}
  if(style===(beforeSnap.style||'')&&color===(beforeSnap.color||'')&&size===(beforeSnap.size||'')&&qty===Number(beforeSnap.qty)&&amount===Number(beforeSnap.amount)&&channel===cur.loc&&customer===(cur.cust||'(거래처 미상)')&&!summaryChanged){
    invState.ui.salesAdjEditKey='';
    invSalesAdjSetStatus('변경된 내용이 없어 저장하지 않았습니다.');
    invRefreshSalesAdjustUI();
    return;
  }
  const adj={
    id:invAdjNewId(),date:cur.d,action:'edit',targetKey:cur.origKey,
    channel,customer,
    before:beforeSnap,
    after:{style,color,size,qty,amount},
    ...(summary?{summary}:{}),
    memo,createdAtMs:Date.now()
  };
  invState.salesAdjustments.push(adj);
  try{
    await invPersistSalesAdjustment(adj);
    invState.ui.salesAdjEditKey='';
    invSalesAdjOpenCust(cur.d,channel,customer);
    let msg=`✓ 수정 보정 저장 — ${invYmdToDash(cur.d)} ${cur.name||''} ${cur.color||''} ${cur.size||''} × ${cur.qty} → ${style} ${color} ${size} × ${qty} · 총 공급가액 ${invFmtNum(amount)}원 (단가 ${invFmtNum(unit)} × 수량 ${invFmtNum(qty)})`;
    if(summary)msg+=` · 적요 ${summary}`;
    invSalesAdjSetStatus(msg+' (재고 즉시 반영)');
  }catch(e){
    invState.salesAdjustments=invState.salesAdjustments.filter(x=>x.id!==adj.id);
    invSalesAdjSetStatus('⚠ 저장 실패: '+(e.message||e));
  }
  invAdjRefreshSalesSummaryLink();
  invRefreshSalesAdjustUI();
}
async function invSalesAdjDeleteRow(targetKey){
  const key=String(targetKey||'');
  let cur=null;
  try{cur=InvCalc.applySalesAdjustments(invAdjAllSalesRowsForAdjust(),invState.salesAdjustments||[]).find(r=>r.origKey===key);}catch(e){}
  if(!cur){invSalesAdjSetStatus('⚠ 삭제할 행을 찾지 못했습니다. 패널을 다시 열어 주세요.');invRefreshSalesAdjustUI();return;}
  const label=`${invYmdToDash(cur.d)} · ${cur.loc==='store'?'매장':'창고'} · ${cur.cust||'(거래처 미상)'} · ${cur.name} ${cur.color} ${cur.size} × ${invFmtNum(cur.qty)} · ${invFmtNum(cur.amt)}원`;
  if(typeof confirm==='function'&&!confirm(`이 매출 행을 삭제(보정)할까요?\n${label}\n\n재고 판매(−)에서도 빠지고 현재고는 그만큼 되돌아갑니다.\n원본 데이터는 그대로 보존되고 [수정 기록]에서 취소할 수 있습니다.`))return;
  const beforeSnap=invAdjRowSnap(cur);
  try{
    if(!beforeSnap.color||!beforeSnap.size){
      const catalog=InvCalc.buildCatalog(invStateLikeFromGlobal());
      const m=invAdjResolveMatchRow(cur,catalog);
      if(!beforeSnap.color&&m.matched&&m.color)beforeSnap.color=m.color;
      if(!beforeSnap.size&&m.matched&&m.size)beforeSnap.size=m.size;
    }
  }catch(e){}
  const adj={
    id:invAdjNewId(),date:cur.d,action:'delete',targetKey:cur.origKey,
    channel:cur.loc,customer:cur.cust,
    before:beforeSnap,after:invAdjEmptySnap(),
    memo:'',createdAtMs:Date.now()
  };
  invState.salesAdjustments.push(adj);
  try{
    await invPersistSalesAdjustment(adj);
    invState.ui.salesAdjEditKey='';
    invSalesAdjSetStatus(`✓ 삭제 보정 저장 — ${label} (현재고 즉시 반영 · 수정 기록에서 취소 가능)`);
  }catch(e){
    invState.salesAdjustments=invState.salesAdjustments.filter(x=>x.id!==adj.id);
    invSalesAdjSetStatus('⚠ 저장 실패: '+(e.message||e));
  }
  invRefreshSalesAdjustUI();
}
/* 매출 수동 추가 — 거래처 1장(전표) 단위 + 여러 품목 줄.
   · 기존에 저장된 보정 레코드(inventorySalesAdjustments)의 after.amount는 언제나 '총 공급가액'이라 스키마·InvCalc 계산식은 그대로 둔다.
   · 줄마다 단가를 받아 여기서 소계(수량 × 단가)를 미리 보여 주고, 저장할 때도 수량 × 단가를 amount에 넣는다.
   · 저장 시 모든 줄을 검증하고, 한 줄이라도 잘못되면 해당 줄에 포커스 + 안내 문구를 표시하고 아무것도 저장하지 않는다(부분 저장 방지).
   · 한 번에 저장한 줄들은 같은 batchId로 묶고, 적요(summary)는 그 전표의 모든 줄에 같은 값으로 들어간다.
   · 수정(edit) 폼도 단가(공급가액) × 수량 = 총 공급가액으로 계산하되, 수량·단가를 건드리지 않고 저장하면
     기존 저장 총액을 그대로 보존한다(1원 오차 방지). 적요(summary)도 수정 폼에서 넣을 수 있다. */
function invAdjNumText(raw){
  const s=String(raw==null?'':raw).trim().replace(/,/g,'');
  if(s==='')return NaN;
  const n=Number(s);
  return Number.isFinite(n)?n:NaN;
}
/* ── 수정(edit) 폼: 단가(공급가액) × 수량 = 총 공급가액 미리보기 ──
   · 기존 레코드의 after.amount / 원본 r.amt 는 언제나 '총 공급가액'이다.
   · 수정 창을 열 때 단가 = roundAway(총 공급가액 ÷ 수량)로 채운다(반품 음수 수량도 부호가 맞도록 r.amt ÷ r.qty 부호 그대로).
   · 수량·단가를 건드리지 않고 저장하면 기존 저장 총액(r.amt)을 그대로 유지한다 — 12,727 ÷ 2 = 6,363.5처럼
     나눠떨어지지 않는 과거 금액에서 1원도 바뀌지 않게 하기 위해서다.
   · 수량이나 단가를 바꾸면 총 공급가액 = roundAway(수량 × 단가) 로 계산해 저장한다. */
function invAdjEditPrefillUnit(qty,amt){
  const q=Number(qty||0);
  return q?roundAway(Number(amt||0)/q):0;
}
function invAdjEditTotalPreviewHtml(origQty,origAmt,origUnit,qty,unit){
  const amt0=Number(origAmt||0);
  if(!Number.isFinite(qty)||!Number.isFinite(unit))return `→ <b>총 공급가액</b> <span class="inv-muted">수량·단가를 숫자로 입력하면 계산됩니다</span> · 기존 저장 총액 <b>${invFmtNum(amt0)}원</b>`;
  const computed=roundAway(qty*unit);
  const unchanged=(qty===Number(origQty)&&unit===Number(origUnit));
  const applied=unchanged?amt0:computed;
  const cls=applied<0?'inv-neg':(applied>0?'inv-pos':'');
  let txt=`→ 총 공급가액 <b class="${cls}">${invFmtNum(applied)}원</b> <span class="inv-muted">(수량 ${invFmtNum(qty)} × 단가 ${invFmtNum(unit)})</span>`;
  if(unchanged){
    if(computed!==amt0)txt+=` <span class="inv-muted">· 기존 저장 총액 ${invFmtNum(amt0)}원 그대로 유지 — 수량·단가를 바꾸지 않으면 1원도 바뀌지 않습니다 (수량 × 단가 = ${invFmtNum(computed)}원은 나눗셈 반올림 차이)</span>`;
    else txt+=` <span class="inv-muted">· 기존 저장 총액 ${invFmtNum(amt0)}원 (그대로 저장됨)</span>`;
  }else{
    txt+=` <span class="inv-muted">· 기존 저장 총액 ${invFmtNum(amt0)}원${computed!==amt0?' → 변경 저장':''}</span>`;
  }
  return txt;
}
function invSalesAdjUpdateEditPreview(){
  const el=document.getElementById('invAdjEditTotalPreview');
  const qEl=document.getElementById('invAdjEditQty'),uEl=document.getElementById('invAdjEditAmount');
  if(!el||!qEl||!uEl)return;
  el.innerHTML=invAdjEditTotalPreviewHtml(Number(el.dataset.origQty||0),Number(el.dataset.origAmt||0),Number(el.dataset.origUnit||0),invAdjNumText(qEl.value),invAdjNumText(uEl.value));
}
function invSalesAdjUpdateAddPreview(){
  const rows=invAdjAddRows();
  let totQty=0,totAmt=0;
  for(const row of rows){
    const v=invAdjAddRowValues(row);
    const sub=row.querySelector('[data-inv-row-subtotal]');
    if(sub){
      const cls=v.amount<0?'inv-neg':(v.amount>0?'inv-pos':'');
      sub.innerHTML=`소계 <b class="${cls}">${invFmtNum(v.amount)}원</b>`;
    }
    totQty+=Number.isFinite(v.qty)?v.qty:0;
    totAmt+=Number(v.amount)||0;
  }
  const el=document.getElementById('invAdjAddTotalPreview');
  if(!el)return;
  const cls=totAmt<0?'inv-neg':(totAmt>0?'inv-pos':'');
  el.innerHTML=`→ <b>${invFmtNum(rows.length)}줄</b> · 총 수량 <b>${invFmtNum(totQty)}</b> · 총 공급가액 <b class="${cls}">${invFmtNum(totAmt)}원</b>`;
}
async function invSalesAdjSaveAdd(dateArg,locArg){
  const dateYmd=invDashToYmd(dateArg);
  if(!dateYmd){invSalesAdjSetStatus('⚠ 날짜를 찾지 못했습니다.');return;}
  const val=id=>{const el=document.getElementById(id);return el?el.value:'';};
  const channel=val('invAdjAddChannel')==='store'?'store':'warehouse';
  const customer=norm(val('invAdjAddCust'))||'(거래처 미상)';
  const memo=norm(val('invAdjAddMemo'));
  const summary=norm(val('invAdjAddSummary')); /* 선택 입력: 적요(현금영수증 적요 등) — 전표 공통 1개. 비어 있으면 레코드에 필드를 넣지 않는다 */
  const rows=invAdjAddRows();
  if(!rows.length){invSalesAdjSetStatus('⚠ 품목 줄이 없습니다. [+ 품목 줄 추가]로 품목 줄을 추가해 주세요.');return;}
  /* 1) 모든 줄 검증 — 잘못된 줄을 전부 표시하고 첫 번째 잘못된 칸에 포커스. 한 줄이라도 잘못되면 저장하지 않는다. */
  const parsed=[],bad=[];
  rows.forEach((row,i)=>{
    const errEl=row.querySelector('[data-inv-row-err]');
    row.classList.remove('has-err');
    if(errEl)errEl.textContent='';
    const v=invAdjAddRowValues(row);
    let err='',field='';
    if(!v.style){err='품목코드를 입력해 주세요.';field='style';}
    else if(!Number.isFinite(v.qty)||v.qty===0){err='수량을 0이 아닌 숫자로 입력해 주세요.';field='qty';}
    else if(!Number.isFinite(v.unit)){err='단가를 숫자로 입력해 주세요.';field='unit';}
    if(err){
      row.classList.add('has-err');
      if(errEl)errEl.textContent=`⚠ ${i+1}번째 줄: ${err}`;
      bad.push({i,err,field,row});
    }else{
      parsed.push({i,v});
    }
  });
  if(bad.length){
    const first=bad[0];
    const inp=first.row.querySelector(`[data-inv-row-field="${first.field}"]`);
    if(inp)try{inp.focus();}catch(e){}
    const more=bad.length>1?` 외 ${bad.length-1}줄`:"";
    invSalesAdjSetStatus(`⚠ 저장하지 않았습니다 — ${first.i+1}번째 줄: ${first.err}${more}`);
    return;
  }
  /* 2) 한 전표(batchId)로 묶어 줄마다 {action:'add'} 레코드 생성 — after.amount = 수량 × 단가(총 공급가액) */
  const batchId=invAdjNewId();
  const now=Date.now();
  const adjs=parsed.map(({i,v})=>{
    const id=invAdjNewId();
    return {
      id,date:dateYmd,action:'add',targetKey:id,
      channel,customer,
      before:invAdjEmptySnap(),
      after:{style:v.style,color:v.color,size:v.size,qty:v.qty,amount:v.amount},
      memo,...(summary?{summary}:{}),batchId,createdAtMs:now+i
    };
  });
  const totalQty=adjs.reduce((s,a)=>s+Number(a.after.qty||0),0);
  const totalAmt=adjs.reduce((s,a)=>s+Number(a.after.amount||0),0);
  for(const a of adjs)invState.salesAdjustments.push(a);
  let saved=0;
  try{
    for(const a of adjs){await invPersistSalesAdjustment(a);saved++;}
    invState.ui.salesAdjAddOpen=false;
    invSalesAdjOpenCust(dateYmd,channel,customer);
    const linesTxt=adjs.slice(0,3).map(a=>`${[a.after.style,a.after.color,a.after.size].filter(Boolean).join(' ')} × ${invFmtNum(a.after.qty)} · ${invFmtNum(a.after.amount)}원`).join(' / ')+(adjs.length>3?` 외 ${adjs.length-3}줄`:'');
    invSalesAdjSetStatus(`✓ 매출 수동 추가 저장 — ${invYmdToDash(dateYmd)} ${channel==='store'?'매장':'창고'} · ${customer} · ${adjs.length}줄 · 총 수량 ${invFmtNum(totalQty)} · 총 공급가액 ${invFmtNum(totalAmt)}원${summary?` · 적요 ${summary}`:''} (재고 즉시 반영) — ${linesTxt}`);
  }catch(e){
    /* 실패한 줄(아직 저장 못 한 줄)만 상태에서 되돌린다 — 이미 저장된 줄은 남긴다. */
    const failIds=new Set(adjs.slice(saved).map(a=>a.id));
    invState.salesAdjustments=invState.salesAdjustments.filter(x=>!failIds.has(x.id));
    invSalesAdjSetStatus(`⚠ 저장 실패: ${(e&&e.message)||e}${saved?` (${saved}/${adjs.length}줄만 저장됨)`:''}`);
  }
  invAdjRefreshSalesSummaryLink();
  invRefreshSalesAdjustUI();
}
async function invCancelSalesAdjustment(id){
  const adj=(invState.salesAdjustments||[]).find(a=>a&&a.id===String(id||''));
  if(!adj){invSalesAdjSetStatus('⚠ 취소할 보정 기록을 찾지 못했습니다.');invRefreshSalesAdjustUI();return;}
  const act=adj.action==='edit'?'수정':(adj.action==='add'?'추가':'삭제');
  if(typeof confirm==='function'&&!confirm(`이 보정을 취소하고 원본대로 되돌릴까요?\n${act} · ${invYmdToDash(adj.date)} · ${adj.customer||''} · ${invAdjTimeText(adj.createdAtMs)}\n\n취소하면 원본 판매 + 나머지 보정만으로 다시 계산되어 재고에 즉시 반영됩니다.`))return;
  const backup=invDeepClone(adj);
  try{
    await invDeleteSalesAdjustment(adj.id);
    invSalesAdjSetStatus(`✓ 보정 취소 완료 — ${act} ${invYmdToDash(adj.date)} ${adj.customer||''} 원본 기준으로 되돌렸습니다.`);
  }catch(e){
    invState.salesAdjustments.push(backup);
    invSalesAdjSetStatus('⚠ 보정 취소 실패: '+(e.message||e));
  }
  invAdjRefreshSalesSummaryLink();
  invRefreshSalesAdjustUI();
}
window.invSalesDatePanelHtml=invSalesDatePanelHtml;
window.invToggleSalesDatePanel=invToggleSalesDatePanel;
window.invRenderAdjMounts=invRenderAdjMounts;
window.invSalesAdjStartEdit=invSalesAdjStartEdit;
window.invSalesAdjSaveEdit=invSalesAdjSaveEdit;
window.invSalesAdjDeleteRow=invSalesAdjDeleteRow;
window.invSalesAdjSaveAdd=invSalesAdjSaveAdd;
window.invSalesAdjUpdateAddPreview=invSalesAdjUpdateAddPreview;
window.invSalesAdjUpdateEditPreview=invSalesAdjUpdateEditPreview;
window.invSalesAdjAddRow=invSalesAdjAddRow;
window.invSalesAdjRemoveRow=invSalesAdjRemoveRow;
window.invAdjApplySummariesToSalesRows=invAdjApplySummariesToSalesRows;
window.invAdjReceiptMemoText=invAdjReceiptMemoText;
window.invAdjRefreshSalesSummaryLink=invAdjRefreshSalesSummaryLink;
window.invCancelSalesAdjustment=invCancelSalesAdjustment;
window.invSalesAdjToggleCustRow=invSalesAdjToggleCustRow;
window.invSalesAdjSetAllCusts=invSalesAdjSetAllCusts;
window.invSalesAdjResetOpen=invSalesAdjResetOpen;
