/* js/08-settlement-receipt.js — 정산 계산 + 현금영수증 검증
   구 index.html 인라인 스크립트 L1936~L2164 (실행 순서 유지용 파일) */
function calcReceiptTax(total){
  // 홈택스 현금영수증 일괄발급 양식 기준:
  // 공급가액은 총거래금액 ÷ 1.1을 원단위 올림,
  // 부가가치세는 총거래금액 - 공급가액으로 계산한다.
  const supply=Math.ceil((Number(total)*10)/11 - 1e-9);
  return {supply,tax:Number(total)-supply};
}

function analyzeSettlements(settlements,issues){
  const summaries=[],receiptRows=[],receiptWarnings=[];
  const byDate=new Map(),generalMap=new Map(),receiptExpectedMap=new Map();

  for(const f of settlements){
    const date=dateFromFilename(f.file.name);
    if(!date||!f.loc)continue;

    const objs=objectsFromRows(f.a,f.header);
    let sales=0,returns=0,spSales=0,spReturns=0,shinsangMarketAmount=0;

    for(const o of objs){
      const cust=norm(o['판매처']);
      if(!cust)continue;

      const s=num(o['판매액']);
      const r=num(o['반품액']);
      sales+=s;
      returns+=r;

      if(isSampleCustomer(cust)){
        spSales+=s;
        spReturns+=r;
      }

      if(f.loc==='store' && cust.startsWith('신상마켓')){
        shinsangMarketAmount+=(s-r);
      }

      if(cust.startsWith('일반-')){
        const ident=generalCustomerIdentity(cust),gid=keyTicket(f.loc,date,o['No.'],cust),amount=s-r;
        if(!generalMap.has(gid))generalMap.set(gid,{id:gid,ticketKey:gid,date,no:Number(o['No.'])||0,loc:f.loc,cust:ident.cust||cust,custCode:ident.code||'',custCodeSource:ident.code?'resolved':'',sourceCustomerName:cust,amount:0});
        generalMap.get(gid).amount+=amount;
      }

      // 일반거래처(정확히 '일반거래처') 현금영수증 금액은 일별정산의 판매액-반품액과 독립적으로 교차검증한다.
      // 판매내역 장끼 계산식이 잘못되더라도 동일 계산식끼리 비교하는 오류를 피하기 위한 별도 기준값이다.
      if(f.loc==='store' && cust==='일반거래처'){
        const rid=keyTicket(f.loc,date,o['No.'],cust),amount=s-r;
        if(!receiptExpectedMap.has(rid))receiptExpectedMap.set(rid,{key:rid,date,no:Number(o['No.'])||0,loc:f.loc,cust,amount:0,fileName:f.file.name});
        receiptExpectedMap.get(rid).amount+=amount;
      }

      // 일반거래처 현금영수증은 수금/입금이 아니라 판매내역의 일반거래처 판매 장끼를 기준으로 생성한다.
      // 따라서 일별정산의 현금액, 입금시점, 이월잔액은 현금영수증 발급대상 계산에 사용하지 않는다.
    }

    const finalTotal=sales-returns-spSales+spReturns;
    const row={
      date,
      loc:f.loc,
      fileName:f.file.name,
      sales,
      returns,
      spSales,
      spReturns,
      shinsangMarketAmount,
      finalTotal
    };
    summaries.push(row);

    if(!byDate.has(date)){
      byDate.set(date,{date,sales:0,returns:0,spSales:0,spReturns:0,finalTotal:0});
    }
    const d=byDate.get(date);
    d.sales+=sales;
    d.returns+=returns;
    d.spSales+=spSales;
    d.spReturns+=spReturns;
    d.finalTotal+=finalTotal;
  }

  summaries.sort((a,b)=>a.date.localeCompare(b.date)||((a.loc==='store'?0:1)-(b.loc==='store'?0:1))||a.fileName.localeCompare(b.fileName));
  const dayTotals=[...byDate.values()].sort((a,b)=>a.date.localeCompare(b.date));
  receiptRows.sort((a,b)=>a.date.localeCompare(b.date)||a.no-b.no);

  return {summaries,dayTotals,receiptRows,receiptWarnings,generalRows:[...generalMap.values()],receiptExpectedRows:[...receiptExpectedMap.values()]};
}

/* v5.02: 반영제외(itemOneTimeExclusions)된 품목행 금액을 일별정산 요약(판매액·반품액·S/P·신상마켓·최종매출)에서 차감한
   표시·집계용 요약 복사본을 만든다. 원본 일별정산 파일과 analyzeSettlements 원본 결과는 그대로 보존한다.
   ex = invAdjBuildExclusionSummary() 결과의 한 칸 {saleGross,returnGross,spSaleGross,spReturnGross,shinsangGross,count,grossTotal} */
function settlementSummaryWithExclusion(r,ex){
  if(!ex)return {...r};
  const sales=Number(r.sales||0)-Number(ex.saleGross||0);
  const returns=Number(r.returns||0)-Number(ex.returnGross||0);
  const spSales=Number(r.spSales||0)-Number(ex.spSaleGross||0);
  const spReturns=Number(r.spReturns||0)-Number(ex.spReturnGross||0);
  const out={...r,sales,returns,spSales,spReturns,
    finalTotal:sales-returns-spSales+spReturns,
    excludedCount:Number(ex.count||0),excludedGross:Number(ex.grossTotal||0)};
  if(r.shinsangMarketAmount!==undefined)out.shinsangMarketAmount=Number(r.shinsangMarketAmount||0)-Number(ex.shinsangGross||0);
  return out;
}
function aggregateSettlementDayTotals(summaries){
  const byDate=new Map();
  for(const r of summaries||[]){
    if(!byDate.has(r.date))byDate.set(r.date,{date:r.date,sales:0,returns:0,spSales:0,spReturns:0,finalTotal:0,excludedCount:0,excludedGross:0});
    const d=byDate.get(r.date);
    d.sales+=Number(r.sales||0);d.returns+=Number(r.returns||0);d.spSales+=Number(r.spSales||0);d.spReturns+=Number(r.spReturns||0);d.finalTotal+=Number(r.finalTotal||0);
    if(r.excludedCount)d.excludedCount+=Number(r.excludedCount||0);
    if(r.excludedGross)d.excludedGross+=Number(r.excludedGross||0);
  }
  return [...byDate.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

function ymdDayDiff(a,b){
  const pa=String(a||''),pb=String(b||'');
  if(!/^\d{8}$/.test(pa)||!/^\d{8}$/.test(pb))return 9999;
  const da=Date.UTC(Number(pa.slice(0,4)),Number(pa.slice(4,6))-1,Number(pa.slice(6,8)));
  const db=Date.UTC(Number(pb.slice(0,4)),Number(pb.slice(4,6))-1,Number(pb.slice(6,8)));
  return Math.round((db-da)/86400000);
}
function receiptTicketGross(t){
  let total=0;
  for(const o of t.rows||[]){
    const kind=norm(o['구분']);
    if(!['판매','반품'].includes(kind))continue;
    // 금액의 원래 부호를 보존한다. 예: 할인 -500원은 -500원 그대로 반영.
    // '부가세' 행도 실제 결제 총액의 일부이므로 현금영수증 총거래금액에 포함한다.
    const amt=num(o['금액']);
    if(kind==='판매')total+=amt;
    else if(kind==='반품')total-=amt;
  }
  return Math.round(total);
}
function receiptMemoFingerprint(v){return norm(v).toLowerCase().replace(/20\d{6}\/자진발급.*$/,'').replace(/[()]/g,' ').replace(/[^0-9a-z가-힣]+/gi,'').replace(/대납|택배|결제완료건/g,'')}
function buildReceiptRowsFromSales(tickets,memoMap){
  const rows=[],warnings=[];
  const sales=[...tickets.values()]
    .filter(t=>t.loc==='store'&&norm(t.cust)==='일반거래처')
    .map(t=>({
      key:t.key,
      date:t.date,
      no:Number(t.no)||0,
      customer:'일반거래처',
      total:receiptTicketGross(t),
      memo:normalizeMemo((memoMap&&memoMap.get(t.key))||'')
    }))
    .sort((a,b)=>String(a.date).localeCompare(String(b.date))||a.no-b.no);
  for(const x of sales){
    if(Number(x.total)>0){
      const tax=calcReceiptTax(x.total);
      rows.push({
        id:x.key+'|'+Math.round(Number(x.total)),
        ticketKey:x.key,
        date:x.date,
        no:x.no,
        customer:x.customer,
        memo:x.memo,
        total:Math.round(Number(x.total)),
        supply:tax.supply,
        tax:tax.tax,
        salesDate:x.date,
        salesNo:x.no,
        linkMethod:'일반거래처 판매'
      });
    }else if(Number(x.total)<0){
      warnings.push(`${formatDisplayDate(x.date)} No.${x.no} 일반거래처 반품/음수판매 ${Number(x.total).toLocaleString('ko-KR')}원 — 신규 현금영수증 발급대상에서는 제외`);
    }
  }
  const total=rows.reduce((sum,x)=>sum+Number(x.total||0),0);
  return {rows,warnings,meta:{receiptBasis:'sales',receiptSalesCount:rows.length,receiptSalesTotal:total}};
}

function validateCashReceiptAmounts(tickets,expectedRows,receiptRows){
  const detailMap=new Map(),expectedMap=new Map(),receiptMap=new Map();
  for(const t of (tickets?.values?.()||[])){
    if(t.loc!=='store'||norm(t.cust)!=='일반거래처')continue;
    detailMap.set(t.key,{key:t.key,date:t.date,no:Number(t.no)||0,amount:receiptTicketGross(t)});
  }
  for(const r of expectedRows||[]){
    const key=r.key||keyTicket(r.loc||'store',r.date,r.no,r.cust||'일반거래처');
    expectedMap.set(key,{...r,key,amount:Math.round(Number(r.amount||0))});
  }
  for(const r of receiptRows||[]){
    const key=r.ticketKey||r.key;
    if(!key)continue;
    receiptMap.set(key,{...r,amount:Math.round(Number(r.total||0))});
  }

  const keys=new Set([...detailMap.keys(),...expectedMap.keys(),...receiptMap.keys()]),mismatches=[];
  let expectedPositiveCount=0,expectedPositiveTotal=0,receiptTotal=0;
  for(const e of expectedMap.values()){
    if(Number(e.amount)>0){expectedPositiveCount++;expectedPositiveTotal+=Number(e.amount||0)}
  }
  for(const r of receiptMap.values())receiptTotal+=Number(r.amount||0);

  for(const key of keys){
    const d=detailMap.get(key),e=expectedMap.get(key),r=receiptMap.get(key);
    const detailAmount=d?Math.round(Number(d.amount||0)):null;
    const expectedAmount=e?Math.round(Number(e.amount||0)):null;
    const receiptAmount=r?Math.round(Number(r.amount||0)):0;
    // v4.70: 일별정산에만 남은 0원 장끼는 실매출/발급금액이 없어 검증 대상이 아니다.
    // 단, 판매내역 또는 발급내역이 존재하면 기존 검증을 계속 적용한다.
    if(e&&expectedAmount===0&&!d&&!r)continue;
    const reasons=[];
    if(!d)reasons.push('판매내역 장끼 없음');
    if(!e)reasons.push('일별정산 장끼 없음');
    if(d&&e&&detailAmount!==expectedAmount)reasons.push('판매내역 장끼합계 ≠ 일별정산 판매금액');
    if(e&&expectedAmount>0&&receiptAmount!==expectedAmount)reasons.push('현금영수증 생성금액 ≠ 일별정산 판매금액');
    if(e&&expectedAmount<=0&&receiptAmount!==0)reasons.push('0원/반품 장끼가 발급대상에 포함됨');
    if(!e&&d&&detailAmount>0&&receiptAmount!==detailAmount)reasons.push('현금영수증 생성금액 ≠ 판매내역 장끼합계');
    if(reasons.length){
      const base=e||d||r||{};
      mismatches.push({
        key,date:base.date||'',no:Number(base.no)||0,
        expectedAmount,detailAmount,receiptAmount,
        diff:(expectedAmount==null?null:receiptAmount-expectedAmount),
        reason:reasons.join(' · ')
      });
    }
  }
  mismatches.sort((a,b)=>String(a.date).localeCompare(String(b.date))||Number(a.no)-Number(b.no));
  return {
    ok:mismatches.length===0,
    mismatches,
    expectedCount:expectedPositiveCount,
    expectedTotal:Math.round(expectedPositiveTotal),
    receiptCount:receiptMap.size,
    receiptTotal:Math.round(receiptTotal)
  };
}
// v4.70: 기존 저장작업에도 남아 있는 0원 전용 오탐을 정리한다.
// 검증상 0원, 판매 장끼 없음, 발급행 없음 세 조건이 모두 충족되어야만 제외한다.
function normalizeReceiptValidationV470(v){
  if(!v||!Array.isArray(v.mismatches))return v;
  const mismatches=v.mismatches.filter(x=>!(
    x.expectedAmount!=null&&Number(x.expectedAmount)===0&&
    x.detailAmount==null&&Number(x.receiptAmount||0)===0&&
    String(x.reason||'').trim()==='판매내역 장끼 없음'
  ));
  if(mismatches.length===v.mismatches.length)return v;
  return {...v,mismatches,ok:mismatches.length===0};
}
function assertCashReceiptValidation(){
  const rows=state.cashReceiptRows||[];
  if(!rows.length)return;
  const v=state.receiptValidation=normalizeReceiptValidationV470(state.receiptValidation);
  if(v&&v.ok===true)return;
  const details=(v?.mismatches||[]).slice(0,8).map(x=>{
    const src=x.expectedAmount==null?'-':Number(x.expectedAmount).toLocaleString('ko-KR')+'원';
    const gen=Number(x.receiptAmount||0).toLocaleString('ko-KR')+'원';
    return `${formatDisplayDate(x.date)} No.${x.no} · 원판매 ${src} · 생성 ${gen} · ${x.reason}`;
  });
  throw new Error(`현금영수증 금액 교차검증에 실패해 일괄발급 파일 다운로드를 중단했습니다.${details.length?'\n\n'+details.join('\n'):''}`);
}

