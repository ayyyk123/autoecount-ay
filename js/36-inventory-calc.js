/* js/36-inventory-calc.js — 재고 calculation 순수 함수 모음(화면·저장과 분리)
   · 기초 + 입고 − 판매(창고/매장 분리) + 실사조정 = 현재고
   · 과거 시즌 판매는 현재고에 절대 섞지 않고 추천·분석에만 사용
   · 계절/사계절 발주 추천, 거래처 쏠림 경고(전체/제외 추천 비교), 기간·거래처 증감 분석
   · 대표님 계정 공유 때에도 같은 계산 함수를 그대로 쓰고 화면에서만 권한을 나눌 수 있게
     모든 계산은 stateLike(평범한 객체)만 받아 결과를 돌려주는 순수 함수로 둔다. */
const INV_COMMON_COLORS = ['LIGHT BEIGE','SKY BLUE','DARK GRAY','LIGHT GRAY','CHARCOAL','IVORY','BLACK','WHITE','NAVY','CREAM','BEIGE','GRAY','GREY','BROWN','KHAKI','OLIVE','GREEN','BLUE','DENIM','PINK','RED','WINE','BURGUNDY','MELANGE','OATMEAL','SAND','CAMEL','MINT','LAVENDER','YELLOW','ORANGE','PURPLE','APRICOT','BUTTER','CHOCOLATE','SAGE','STONE','ECRU','OFF WHITE','COFFEE'];
const INV_SIZE_TOKEN_RE=/^(?:XXXS|XXS|XS|S|M|L|XL|XXL|XXXL|2XL|3XL|4XL|FREE|F|\d{2,3})$/;

function invEntriesMap(x){
  if(x instanceof Map)return x;
  if(Array.isArray(x)){const m=new Map();for(const it of x)if(it&&it.key)m.set(it.key,it);return m;}
  if(x&&typeof x==='object'){const m=new Map();for(const [k,v] of Object.entries(x))m.set(k,v);return m;}
  return new Map();
}
function invBuildCatalog(stateLike){
  const styles=new Map(); /* style -> {colors:Set,sizes:Set,parts:Map('color|size'->key)} */
  const colorsAll=new Set(),sizesAll=new Set();
  const ensure=s=>{if(!styles.has(s))styles.set(s,{colors:new Set(),sizes:new Set(),parts:new Map()});return styles.get(s);};
  const add=(style,color,size)=>{
    const st=invNormStyle(style);if(!st)return;
    const co=invNormColor(color),sz=invNormSize(size);
    const info=ensure(st);
    if(co){info.colors.add(co);colorsAll.add(co);}
    if(sz){info.sizes.add(sz);sizesAll.add(sz);}
    if(co&&sz){const k=invSkuKey(st,co,sz);info.parts.set(`${co}|${sz}`,k);if(!info.keys)info.keys=new Set();info.keys.add(k);}
  };
  for(const k of invEntriesMap(stateLike.items).keys()){const p=invParseKey(k);add(p.style,p.color,p.size);}
  for(const k of invEntriesMap(stateLike.base).keys()){const p=invParseKey(k);add(p.style,p.color,p.size);}
  for(const pl of stateLike.packingLists||[])for(const l of pl.lines||[])add(l.style,l.color,l.size);
  for(const o of stateLike.orders||[])for(const l of o.lines||[]){if(l.qty&&invSkuKey(l.style,l.color,l.size))add(l.style,l.color,l.size);}
  for(const c of stateLike.counts||[])for(const l of c.lines||[])add(l.style,l.color,l.size);
  return {styles,colorsAll,sizesAll,
    styleList:[...styles.keys()].sort((a,b)=>b.length-a.length||a.localeCompare(b)),
    colorList:[...new Set([...colorsAll,...INV_COMMON_COLORS])].sort((a,b)=>b.length-a.length),
    sizeList:[...new Set([...sizesAll,'XXS','XS','S','M','L','XL','2XL','3XL','4XL','FREE'])]
  };
}
function invFindSizeInText(text,allowedSizes){
  const raw=invNormText(text);if(!raw)return '';
  const allowed=allowedSizes&&allowedSizes.length?allowedSizes:[];
  const normSet=new Set(allowed.map(invNormSize));
  /* 전체가 사이즈 하나인 경우 */
  const whole=invNormSize(raw);
  if(whole&&(normSet.has(whole)||INV_SIZE_TOKEN_RE.test(whole)))return whole;
  const tokens=raw.split(/[\s,/()\[\]{}:;_-]+/).filter(Boolean);
  for(const tk of tokens){
    const n=invNormSize(tk);
    if(!n)continue;
    if(normSet.has(n))return n;
  }
  /* 숫자 2~3자리 / 사이즈 토큰이 문자열 안에 붙어 있는 경우 (예: 32CHARCOAL) */
  if(allowed.length){
    const sorted=[...allowed].sort((a,b)=>b.length-a.length);
    for(const sz of sorted){
      if(!sz)continue;
      if(/^\d+$/.test(sz)){const re=new RegExp(`(?:^|[^0-9])${sz}(?:$|[^0-9])`);if(re.test(raw))return sz;}
      else{const re=new RegExp(`(?:^|[^A-Z])${sz}(?:$|[^A-Z])`);if(re.test(raw))return sz;}
    }
  }
  for(const tk of tokens){const n=invNormSize(tk);if(n&&INV_SIZE_TOKEN_RE.test(n))return n;}
  return '';
}
function invFindColorInText(text,allowedColors){
  const raw=invNormText(text);if(!raw)return '';
  const allowedSet=new Set((allowedColors||[]).map(invNormColor).filter(Boolean));
  if(allowedSet.has(invNormColor(raw)))return invNormColor(raw);
  const candidates=[...new Set([...(allowedColors||[]).map(invNormColor),...INV_COMMON_COLORS])].filter(Boolean).sort((a,b)=>b.length-a.length);
  const compact=raw.replace(/\s+/g,' ');
  for(const c of candidates){
    if(!c)continue;
    const escRe=c.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    if(new RegExp(`(?:^|[^A-Z])${escRe}(?:$|[^A-Z])`).test(compact))return c;
  }
  return '';
}
/* 판매 품목명·컬러·사이즈 → 재고 SKU 매칭(예외 규칙 우선, 없으면 동일 품목명 자동 연결) */
function invResolveSaleMatch(rec,catalog,rules){
  const name=norm(rec&&rec.name);
  const nameU=invNormText(name);
  const nameC=nameU.replace(/\s+/g,'');
  const rawColor=invNormColor(rec&&rec.color);
  const rawSizeText=norm(rec&&rec.size);
  const fail={matched:false,via:'none',key:'',style:'',color:'',size:''};
  if(!nameU&&!rawColor&&!rawSizeText)return fail;
  if(['부가세','배송비','택배비','합계','소계'].includes(nameU))return fail;
  /* 1) 예외 매칭 규칙 */
  const rl=(rules||[]).filter(r=>r&&r.saleItemName);
  const sortedRules=rl.slice().sort((a,b)=>{
    const spec=r=>(r.saleItemName?1:0)+(r.saleColor?1:0)+(r.saleSize?1:0);
    return spec(b)-spec(a)||String(b.saleItemName).length-String(a.saleItemName).length;
  });
  for(const rule of sortedRules){
    const rNameU=invNormText(rule.saleItemName),rNameC=rNameU.replace(/\s+/g,'');
    if(!rNameC)continue;
    const nameHit=(nameC===rNameC)||(nameU.includes(rNameU));
    if(!nameHit)continue;
    if(rule.saleColor&&rawColor&&invNormColor(rule.saleColor)!==rawColor&&!nameU.includes(invNormColor(rule.saleColor)))continue;
    if(rule.saleSize&&rawSizeText&&invNormSize(rule.saleSize)!==invFindSizeInText(rawSizeText,[])&&!nameU.includes(invNormSize(rule.saleSize)))continue;
    const st=invNormStyle(rule.targetStyle);
    if(!st)continue;
    let co=invNormColor(rule.targetColor)||rawColor||invFindColorInText(name,catalog.colorsAll);
    let sz=invNormSize(rule.targetSize);
    if(!sz){
      const info=catalog.styles.get(st);
      const allowed=co&&info&&info.parts?[...info.sizes]: (info?[...info.sizes]:[]);
      sz=invFindSizeInText(rawSizeText,allowed)||invFindSizeInText(name,allowed);
      if(!sz&&allowed.length===1)sz=allowed[0];
      if(!sz)sz=invNormSize(rawSizeText);
    }
    if(!co){const info=catalog.styles.get(st);if(info&&info.colors.size===1)co=[...info.colors][0];}
    if(co&&sz)return {matched:true,via:'rule',ruleId:rule.id||'',key:invSkuKey(st,co,sz),style:st,color:co,size:sz};
  }
  /* 2) 동일 품목명 자동 연결 */
  let style='';
  let styleInfo=null;
  for(const sc of catalog.styleList){
    if(nameC===sc||nameC===sc.replace(/[^A-Z0-9]/g,'')){style=sc;break;}
  }
  if(!style){
    const tokens=nameU.split(/[\s,/|]+/).map(t=>invNormStyle(t)).filter(Boolean);
    for(const sc of catalog.styleList){
      if(tokens.includes(sc)||tokens.includes(sc.replace(/[^A-Z0-9]/g,''))){style=sc;break;}
    }
  }
  if(!style){
    /* 품목명 안에 스타일 코드가 붙어 있는 경우(공백 없음) — 가장 긴 스타일 우선 */
    for(const sc of catalog.styleList){
      const compact=sc.replace(/[^A-Z0-9]/g,'');
      if(compact.length<3)continue;
      if(nameC.includes(compact)){style=sc;break;}
    }
  }
  if(!style)return fail;
  styleInfo=catalog.styles.get(style);
  const allowedColors=styleInfo?[...styleInfo.colors]:[];
  let color=rawColor||invFindColorInText(name,allowedColors)||invFindColorInText(rawSizeText,allowedColors);
  if(!color&&allowedColors.length===1)color=allowedColors[0];
  if(!color)return fail;
  const partKey=`${color}|`;
  let allowedSizes=[];
  if(styleInfo){
    allowedSizes=[];
    for(const [pk] of styleInfo.parts){if(pk.startsWith(partKey))allowedSizes.push(pk.slice(partKey.length));}
    if(!allowedSizes.length)allowedSizes=[...styleInfo.sizes];
  }
  let size=invFindSizeInText(rawSizeText,allowedSizes)||invFindSizeInText(name,allowedSizes);
  if(!size&&allowedSizes.length===1)size=allowedSizes[0];
  if(!size)size=invNormSize(rawSizeText);
  if(!size)return fail;
  return {matched:true,via:'auto',key:invSkuKey(style,color,size),style,color,size};
}

/* ── 주문(발주서) 생산 중 집계 · 패킹리스트 입고 시 자동 차감 ── */
function invOrderStatusOf(order){
  const lines=order&&order.lines||[];
  let total=0,received=0;
  for(const l of lines){total+=Number(l.qty||0);received+=Math.min(Number(l.qty||0),Number(l.receivedQty||0));}
  if(order&&order.status==='cancelled')return 'cancelled';
  if(total>0&&received>=total)return 'received';
  if(received>0)return 'partial';
  return 'pending';
}
function invRecalcOrderState(order){
  const status=invOrderStatusOf(order);
  order.status=status;
  order.updatedAtMs=Date.now();
  if(status==='received'&&!order.receivedAtMs)order.receivedAtMs=Date.now();
  if(status!=='received')order.receivedAtMs=null;
  return order;
}
function invAllocatePackingToOrders(lines,orders){
  const clones=(orders||[]).map(invDeepClone);
  const active=clones.filter(o=>o.status!=='cancelled'&&o.status!=='received').sort((a,b)=>{
    const da=invDashToYmd(a.orderDate)||'99999999',db=invDashToYmd(b.orderDate)||'99999999';
    if(da!==db)return da.localeCompare(db);
    return Number(a.createdAtMs||0)-Number(b.createdAtMs||0);
  });
  const left=(lines||[]).map(l=>({key:l.key||invSkuKey(l.style,l.color,l.size),style:l.style,color:l.color,size:l.size,qty:Number(l.qty||0),left:Number(l.qty||0)}));
  const allocations=[];
  const changedIds=new Set();
  for(const o of active){
    for(const ln of o.lines||[]){
      const key=ln.key||invSkuKey(ln.style,ln.color,ln.size);
      let rem=Math.max(0,Number(ln.qty||0)-Number(ln.receivedQty||0));
      if(rem<=0)continue;
      for(const l of left){
        if(l.left<=0||l.key!==key)continue;
        const take=Math.min(rem,l.left);
        if(take<=0)continue;
        ln.receivedQty=Number(ln.receivedQty||0)+take;
        ln.key=key;
        rem-=take;l.left-=take;
        allocations.push({orderId:o.id,orderNo:o.orderNo||o.id,key,style:l.style,color:l.color,size:l.size,qty:take});
        changedIds.add(o.id);
      }
    }
  }
  const changedOrders=[];
  for(const o of clones){
    if(!changedIds.has(o.id))continue;
    invRecalcOrderState(o);
    changedOrders.push(o);
  }
  const remainingLines=left.filter(l=>l.left>0).map(l=>({key:l.key,style:l.style,color:l.color,size:l.size,qty:l.left}));
  return {allocations,changedOrders,remainingLines};
}
function invRollbackPackingAllocations(packingDoc,orders){
  const clones=(orders||[]).map(invDeepClone);
  const byId=new Map(clones.map(o=>[o.id,o]));
  const changedIds=new Set();
  for(const a of packingDoc&&packingDoc.allocations||[]){
    const o=byId.get(a.orderId);if(!o)continue;
    for(const ln of o.lines||[]){
      const key=ln.key||invSkuKey(ln.style,ln.color,ln.size);
      if(key!==a.key)continue;
      ln.receivedQty=Math.max(0,Number(ln.receivedQty||0)-Number(a.qty||0));
      changedIds.add(o.id);
    }
  }
  const changedOrders=[];
  for(const o of clones){if(!changedIds.has(o.id))continue;invRecalcOrderState(o);changedOrders.push(o);}
  return {changedOrders};
}

/* ── 매출 보정 오버레이(원본 판매 + 수정/추가/삭제 보정) ── */
function invSalesOrigKey(row){
  if(!row)return '';
  if(row.origKey)return String(row.origKey);
  const d=invDashToYmd(row.d||row.date||'');
  const loc=row.loc==='store'?'store':'warehouse';
  return `S|${d}|${loc}|${invNormText(row.name||'')}|${invNormColor(row.color||'')}|${invNormSize(row.size||'')}|${invNormText(row.cust||'')}`;
}
/* 판매 보정(수정·추가) 시 금액(공급가액)으로부터 부가세를 다시 계산한다.
   · 원본 행은 장끼의 부가세 행에서 나온 vat 값을 그대로 유지하고, 수정으로 금액이 바뀔 때만 10% 반올림으로 다시 계산한다.
   · 부가세가 없는 거래처(부가세 행이 없던 장끼)는 vatApplies=false → 부가세 0. */
function invCalcVatForAmount(amt,applies){return applies?roundAway(Number(amt||0)*0.1):0;}
function invCalcRowVatApplies(r){
  if(r&&r.vatApplies!==undefined)return !!r.vatApplies;
  return Number(r&&r.vat||0)!==0;
}
function invApplySalesAdjustments(salesRows,adjustments){
  const list=[];
  for(const r of salesRows||[]){
    if(!r)continue;
    const qty=Number(r.qty||0);
    const baseAmt=Number(r.amt||0),baseVat=Number(r.vat||0);
    /* 수량 0 이어도 금액·부가세가 남는 행(판매와 반품이 수량만 상쇄)은 합계 일치를 위해 유지 — 재고 차감은 수량 기준이라 0장 그대로 */
    if(!qty&&!baseAmt&&!baseVat)continue;
    const d=invDashToYmd(r.d||r.date||'');
    list.push({
      d,loc:r.loc==='store'?'store':'warehouse',
      name:norm(r.name),color:norm(r.color),size:norm(r.size),qty,
      cust:norm(r.cust),amt:baseAmt,vat:baseVat,vatApplies:invCalcRowVatApplies(r),
      origKey:invSalesOrigKey(r),adjusted:false,addId:'',adjustIds:[]
    });
  }
  const adjs=(adjustments||[]).filter(Boolean).slice().sort((a,b)=>Number(a.createdAtMs||0)-Number(b.createdAtMs||0)||String(a.id||'').localeCompare(String(b.id||'')));
  for(const a of adjs){
    const action=a.action,tk=String(a.targetKey||'');
    if(action==='add'){
      const af=a.after||{};
      const d=invDashToYmd(a.date||'');
      if(!d||!tk)continue;
      const loc=a.channel==='store'?'store':'warehouse';
      const cust=norm(a.customer||'');
      const qty=Number(af.qty||0),amt=Number(af.amount||0);
      const peers=list.filter(x=>x.d===d&&x.loc===loc&&x.cust===cust);
      const anyVat=list.some(x=>x.vatApplies);
      const applies=peers.length?peers.some(x=>x.vatApplies):anyVat;
      list.push({
        d,loc,
        name:norm(af.style||af.name||''),color:norm(af.color||''),size:norm(af.size||''),
        qty,amt,vat:invCalcVatForAmount(amt,applies),vatApplies:applies,cust,
        origKey:tk,adjusted:true,addId:tk,adjustIds:[a.id]
      });
    }else if(action==='edit'){
      const i=list.findIndex(x=>x.origKey===tk);
      if(i<0)continue;
      const cur=list[i],af=a.after||{};
      const newD=invDashToYmd(a.date||cur.d)||cur.d;
      const newLoc=a.channel==='store'?'store':(a.channel==='warehouse'?'warehouse':cur.loc);
      const newAmt=Number(af.amount||0);
      const newCust=norm(a.customer||cur.cust);
      let applies=cur.vatApplies;
      if(newCust!==cur.cust){
        const peers=list.filter(x=>x!==cur&&x.d===newD&&x.loc===newLoc&&x.cust===newCust);
        if(peers.length)applies=peers.some(x=>x.vatApplies);
      }
      const keepVat=(newAmt===Number(cur.amt||0)&&newCust===cur.cust);
      const vat=keepVat?Number(cur.vat||0):invCalcVatForAmount(newAmt,applies);
      list[i]={
        ...cur,
        d:newD,
        loc:newLoc,
        name:norm(af.style||af.name||''),
        color:norm(af.color||''),
        size:norm(af.size||''),
        qty:Number(af.qty||0),
        amt:newAmt,vat,vatApplies:applies,
        cust:newCust,
        adjusted:true,
        adjustIds:[...(cur.adjustIds||[]),a.id]
      };
    }else if(action==='delete'){
      const i=list.findIndex(x=>x.origKey===tk);
      if(i>=0)list.splice(i,1);
    }
  }
  return list;
}

/* ── 현재고 계산 ── */
function invComputeStock(stateLike,opts={}){
  const settings=invMergeSettings(stateLike.settings||{});
  const baseDate=invDashToYmd(settings.baseDate);
  const items=invEntriesMap(stateLike.items);
  const base=invEntriesMap(stateLike.base);
  const packingLists=stateLike.packingLists||[];
  const orders=stateLike.orders||[];
  const counts=stateLike.counts||[];
  const matchRules=stateLike.matchRules||[];
  const salesRows=invApplySalesAdjustments(stateLike.salesRows||[],stateLike.salesAdjustments||[]);
  const catalog=invBuildCatalog(stateLike);
  const rowsMap=new Map();
  const ensure=key=>{
    if(!rowsMap.has(key)){
      const p=invParseKey(key);
      rowsMap.set(key,{key,style:p.style,color:p.color,size:p.size,base:0,inbound:0,sales:0,salesWarehouse:0,salesStore:0,adjust:0,inProduction:0,current:0,lastInboundYmd:'',lastSaleYmd:'',packingCount:0,countDiffDate:''});
    }
    return rowsMap.get(key);
  };
  for(const k of items.keys())ensure(k);
  for(const [k,b] of base){
    const qty=typeof b==='number'?b:Number(b&&b.qty||0);
    const r=ensure(k);r.base=qty;
  }
  for(const pl of packingLists){
    for(const l of pl.lines||[]){
      const key=l.key||invSkuKey(l.style,l.color,l.size);
      const r=ensure(key);
      r.inbound+=Number(l.qty||0);r.packingCount++;
      const d=invDashToYmd(pl.sailingDate||pl.invoiceDate||'');
      if(d&&d>r.lastInboundYmd)r.lastInboundYmd=d;
    }
  }
  for(const c of counts){
    if(!c||c.status==='cancelled')continue;
    for(const l of c.lines||[]){
      const key=l.key||invSkuKey(l.style,l.color,l.size);
      const adj=Number(l.adjustQty!=null?l.adjustQty:(l.diff||0));
      if(!adj)continue;
      const r=ensure(key);r.adjust+=adj;
      const d=invDashToYmd(c.countDate||'');
      if(d&&d>r.countDiffDate)r.countDiffDate=d;
    }
  }
  for(const o of orders){
    if(!o||o.status==='cancelled')continue;
    for(const l of o.lines||[]){
      const key=l.key||invSkuKey(l.style,l.color,l.size);
      const rem=Math.max(0,Number(l.qty||0)-Number(l.receivedQty||0));
      if(!rem)continue;
      ensure(key).inProduction+=rem;
    }
  }
  const matchedSales=[],unmatchedMap=new Map();
  let skippedBeforeBase=0,deductedSalesCount=0;
  for(const s of salesRows){
    const d=invDashToYmd(s.d||s.date||'');
    const qty=Number(s.qty||0);
    if(!qty)continue;
    const passBase=!(baseDate&&(!d||d<baseDate));
    if(!passBase)skippedBeforeBase++;
    const m=invResolveSaleMatch(s,catalog,matchRules);
    if(m.matched){
      if(passBase){
        const r=ensure(m.key);
        r.sales+=qty;
        if(s.loc==='store')r.salesStore+=qty;else r.salesWarehouse+=qty;
        if(d&&d>r.lastSaleYmd)r.lastSaleYmd=d;
        deductedSalesCount++;
      }
      /* 추천·분석의 최근 월평균/기간 비교에는 기준일 이전 판매도 함께 쓸 수 있게 전부 보관(deducted 로 구분) */
      matchedSales.push({d,ym:invYmdToYm(d),loc:s.loc==='store'?'store':'warehouse',key:m.key,style:m.style,color:m.color,size:m.size,qty,cust:norm(s.cust)||'(거래처 미상)',rawName:norm(s.name),via:m.via,deducted:passBase,amt:Number(s.amt||0),origKey:s.origKey||'',adjusted:!!s.adjusted});
    }else if(passBase){
      const ug=`${invNormText(s.name)}|${invNormColor(s.color)}|${invNormSize(s.size)}`;
      if(!unmatchedMap.has(ug))unmatchedMap.set(ug,{group:ug,name:norm(s.name),color:norm(s.color),size:norm(s.size),qty:0,qtyWarehouse:0,qtyStore:0,count:0,minDate:d,maxDate:d});
      const u=unmatchedMap.get(ug);
      u.qty+=qty;if(s.loc==='store')u.qtyStore+=qty;else u.qtyWarehouse+=qty;u.count++;
      if(d&&(!u.minDate||d<u.minDate))u.minDate=d;
      if(d&&d>u.maxDate)u.maxDate=d;
    }
  }
  for(const r of rowsMap.values()){
    r.current=r.base+r.inbound-r.sales+r.adjust;
    r.item=items.get(r.key)||null;
  }
  const rows=[...rowsMap.values()];
  const totals={
    skuCount:rows.length,
    base:rows.reduce((s,r)=>s+r.base,0),
    inbound:rows.reduce((s,r)=>s+r.inbound,0),
    sales:rows.reduce((s,r)=>s+r.sales,0),
    salesWarehouse:rows.reduce((s,r)=>s+r.salesWarehouse,0),
    salesStore:rows.reduce((s,r)=>s+r.salesStore,0),
    adjust:rows.reduce((s,r)=>s+r.adjust,0),
    inProduction:rows.reduce((s,r)=>s+r.inProduction,0),
    current:rows.reduce((s,r)=>s+r.current,0),
    negativeCount:rows.filter(r=>r.current<0).length,
    zeroCount:rows.filter(r=>r.current===0).length
  };
  return {rows,totals,matchedSales,unmatched:[...unmatchedMap.values()].sort((a,b)=>Math.abs(b.qty)-Math.abs(a.qty)),baseDate,allSalesCount:salesRows.length,filteredSalesCount:deductedSalesCount,skippedBeforeBase,settings};
}

/* ── 과거 판매 매칭(현재고와 별도) ── */
function invMatchHistoryRows(historyRows,catalog,rules){
  const out=[];
  for(const r of historyRows||[]){
    const ym=r.ym||invYmdToYm(r.d||r.date||'');
    if(!ym)continue;
    const m=invResolveSaleMatch({name:r.name||r.style||'',color:r.color||'',size:r.size||''},catalog,rules);
    let style,color,size,key;
    if(m.matched){style=m.style;color=m.color;size=m.size;key=m.key;}
    else{
      style=invNormStyle(r.style||r.name||'');
      color=invNormColor(r.color||'');
      size=invNormSize(r.size||'');
      key=invSkuKey(style,color,size);
    }
    const qty=Number(r.qty||0);
    if(!qty||!style)continue;
    out.push({ym,key,style,color,size,qty,cust:norm(r.cust)||'(거래처 미상)',loc:r.loc||'',source:'history'});
  }
  return out;
}
function invHistoryRowsForSku(historyMatched,row){
  const exact=historyMatched.filter(r=>r.key===row.key);
  if(exact.length)return exact;
  const fallback=historyMatched.filter(r=>r.style===row.style&&r.size===row.size&&(!r.color||r.color===row.color));
  return fallback;
}

/* ── 시즌 날짜 계산 ── */
function invSeasonInfo(seasonKey,settings){
  const s=(settings&&settings.seasons&&settings.seasons[seasonKey])||INV_DEFAULT_SEASONS[seasonKey]||INV_DEFAULT_SEASONS.winter;
  const months=(s.months||INV_DEFAULT_SEASONS[seasonKey].months).map(Number).filter(m=>m>=1&&m<=12);
  return {key:seasonKey,label:norm(s.label)||INV_DEFAULT_SEASONS[seasonKey].label,months:months.length?months:INV_DEFAULT_SEASONS[seasonKey].months};
}
function invNextSeasonStart(seasonKey,asOfYmd,settings){
  const asOf=invDashToYmd(asOfYmd)||invTodayYmd();
  const info=invSeasonInfo(seasonKey,settings);
  const startMonth=info.months[0]||1;
  const y=Number(asOf.slice(0,4));
  let start=`${y}${invPad2(startMonth)}01`;
  if(start<asOf)start=`${y+1}${invPad2(startMonth)}01`;
  return start;
}
function invSeasonalOrderPlan(seasonKey,asOfYmd,leadDays,settings){
  const asOf=invDashToYmd(asOfYmd)||invTodayYmd();
  const seasonStartYmd=invNextSeasonStart(seasonKey,asOf,settings);
  const orderYmd=invAddDaysYmd(seasonStartYmd,-Number(leadDays||0));
  const dday=invDaysDiff(asOf,orderYmd);
  return {seasonStartYmd,orderYmd,dday,seasonYear:Number(seasonStartYmd.slice(0,4))};
}
function invSeasonPeriodPair(seasonKey,asOfYmd,settings){
  const asOf=invDashToYmd(asOfYmd)||invTodayYmd();
  const info=invSeasonInfo(seasonKey,settings);
  const startMonth=info.months[0]||1,endMonth=info.months[info.months.length-1]||12;
  const m=Number(asOf.slice(4,6)),y=Number(asOf.slice(0,4));
  const startYear=m>=startMonth?y:y-1;
  const endYear=endMonth<startMonth?startYear+1:startYear;
  const mk=(sy)=>`${sy}-${invPad2(startMonth)}..${sy+(endMonth<startMonth?1:0)}-${invPad2(endMonth)}`;
  const toP=(sy)=>({start:`${sy}-${invPad2(startMonth)}`,end:`${sy+(endMonth<startMonth?1:0)}-${invPad2(endMonth)}`});
  return {A:toP(startYear),B:toP(startYear-1),label:`${info.label} ${startYear} vs ${startYear-1}`,textA:mk(startYear),textB:mk(startYear-1)};
}

/* ── 사계절 최근 월평균 · 거래처 비중 ── */
function invMonthlyAverageForKey(row,matchedSales,historyMatched,settings,asOf){
  const months=Math.max(1,Number(settings.avgMonths||3));
  const asOfYm=invYmdToYm(asOf);
  const startYm=invShiftYm(asOfYm,-(months-1));
  const cur=matchedSales.filter(r=>r.key===row.key&&r.ym>=startYm&&r.ym<=asOfYm&&(!r.d||r.d<=asOf));
  if(cur.length){
    const qty=cur.reduce((s,r)=>s+r.qty,0);
    return {avg:qty/months,qtyUsed:qty,monthsUsed:months,source:'current',window:`${startYm}~${asOfYm}`,recordCount:cur.length};
  }
  const hist=invHistoryRowsForSku(historyMatched,row);
  if(hist.length){
    let maxYm='';for(const r of hist)if(r.ym>maxYm)maxYm=r.ym;
    const start=invShiftYm(maxYm,-11);
    const rows=hist.filter(r=>r.ym>=start&&r.ym<=maxYm);
    if(rows.length){
      const qty=rows.reduce((s,r)=>s+r.qty,0);
      return {avg:qty/12,qtyUsed:qty,monthsUsed:12,source:'history',window:`${start}~${maxYm}`,recordCount:rows.length};
    }
  }
  return {avg:0,qtyUsed:0,monthsUsed:months,source:'none',window:`${startYm}~${asOfYm}`,recordCount:0};
}
function invVendorTotals(rows){
  const byVendor=new Map();
  for(const r of rows){const c=norm(r.cust)||'(거래처 미상)';byVendor.set(c,(byVendor.get(c)||0)+Number(r.qty||0));}
  const list=[...byVendor.entries()].map(([cust,qty])=>({cust,qty})).sort((a,b)=>b.qty-a.qty);
  const positiveTotal=list.reduce((s,x)=>s+Math.max(0,x.qty),0);
  return {list,byVendor,positiveTotal};
}
function invVendorConcentration(vendorRows,thresholdPct){
  const {list,positiveTotal}=invVendorTotals(vendorRows);
  const top=list[0]||null;
  const topQty=top?Math.max(0,top.qty):0;
  const sharePct=positiveTotal>0?topQty/positiveTotal*100:0;
  const warn=!!top&&positiveTotal>0&&sharePct>=Number(thresholdPct||30);
  return {topVendor:top?top.cust:'',topVendorQty:topQty,sharePct,positiveTotal,warn,vendors:list};
}

/* ── 계절 · 사계절 발주 추천 ── */
function invResolveSeasonType(row,items,historyMatched,settings){
  const item=items.get(row.key)||null;
  const t=(item&&item.seasonType)||'auto';
  const itemSeason=(item&&item.season)||'';
  if(t==='seasonal')return {type:'seasonal',season:itemSeason||'winter',reason:'품목 설정: 계절상품'};
  if(t==='allseason')return {type:'allseason',season:'',reason:'품목 설정: 사계절'};
  const keyRows=invHistoryRowsForSku(historyMatched,row);
  if(keyRows.length){
    const totals={};let all=0;
    for(const r of keyRows){
      const month=Number(String(r.ym).slice(5,7));all+=r.qty;
      for(const sk of INV_SEASON_KEYS){
        const info=invSeasonInfo(sk,settings);
        if(info.months.includes(month))totals[sk]=(totals[sk]||0)+r.qty;
      }
    }
    if(all>0){
      let best='',bestVal=0;
      for(const sk of INV_SEASON_KEYS){const v=totals[sk]||0;if(v>bestVal){bestVal=v;best=sk;}}
      if(best&&bestVal/all>=0.6)return {type:'seasonal',season:best,reason:'과거 판매 집중도로 자동 분류'};
    }
  }
  return {type:'allseason',season:'',reason:keyRows.length?'과거 판매가 사계절 분산':'과거 판매 없음(기본 사계절)'};
}
function invBuildSkuRecommendation(row,ctx){
  const {items,historyMatched,matchedSales,settings,asOf}=ctx;
  const item=items.get(row.key)||null;
  const resolved=invResolveSeasonType(row,items,historyMatched,settings);
  const leadDays=item&&item.leadDays!=null&&Number(item.leadDays)>0?Number(item.leadDays):Number(settings.leadDays||120);
  const leadMonths=leadDays/30;
  const safetyPct=item&&item.safetyPct!=null?Number(item.safetyPct):Number(settings.safetyPct||0);
  const fixedSafetyQty=Number(item&&item.safetyQty||0);
  const thresholdPct=Number(settings.concentrationPct||30);
  if(resolved.type==='seasonal'){
    const seasonKey=resolved.season||'winter';
    const season=invSeasonInfo(seasonKey,settings);
    const plan=invSeasonalOrderPlan(seasonKey,asOf,leadDays,settings);
    const keyRows=invHistoryRowsForSku(historyMatched,row);
    const seasonRows=keyRows.filter(r=>season.months.includes(Number(String(r.ym).slice(5,7))));
    let year=null;for(const r of seasonRows){const y=Number(r.ym.slice(0,4));if(year===null||y>year)year=y;}
    const rowsYear=year?seasonRows.filter(r=>Number(r.ym.slice(0,4))===year):[];
    const histQty=rowsYear.reduce((s,r)=>s+r.qty,0);
    const conc=invVendorConcentration(rowsYear,thresholdPct);
    const safety=Math.ceil(histQty*safetyPct/100)+fixedSafetyQty;
    const need=histQty+safety;
    const recommendAll=Math.max(0,Math.ceil(need-row.current-row.inProduction));
    const topQty=conc.topVendorQty;
    const histQtyEx=Math.max(0,histQty-topQty);
    const safetyEx=Math.ceil(histQtyEx*safetyPct/100)+fixedSafetyQty;
    const recommendExcl=Math.max(0,Math.ceil(histQtyEx+safetyEx-row.current-row.inProduction));
    const urgency=plan.dday==null?'planned':(plan.dday<=0?'due':(plan.dday<=30?'soon':'planned'));
    return {
      type:'seasonal',seasonKey,seasonLabel:season.label,seasonMonths:season.months,reason:resolved.reason,
      basisYear:year,basisLabel:year?`${year}년 ${season.label}(${season.months.join('/')}월)`:'과거 판매 없음',
      histQty,safetyPct,safetyQtyAdded:safety,leadDays,thresholdPct,
      current:row.current,inProduction:row.inProduction,
      orderYmd:plan.orderYmd,seasonStartYmd:plan.seasonStartYmd,dday:plan.dday,urgency,
      recommendAll,recommendExcl,
      warnConcentration:conc.warn,topVendor:conc.topVendor,topVendorQty:conc.topVendorQty,sharePct:conc.sharePct,vendors:conc.vendors
    };
  }
  /* 사계절(상시) */
  const avgInfo=invMonthlyAverageForKey(row,matchedSales,historyMatched,settings,asOf);
  const threshold=avgInfo.avg*leadMonths+Math.ceil(avgInfo.avg*safetyPct/100)+fixedSafetyQty;
  const stockPlus=row.current+row.inProduction;
  const orderNow=avgInfo.avg>0&&stockPlus<=threshold;
  const coverMonths=avgInfo.avg>0?stockPlus/avgInfo.avg:null;
  const recommendAll=Math.max(0,Math.ceil(threshold-stockPlus));
  /* 거래처 쏠림 기준: 과거 최근 12개월(없으면 현재 판매 전체) */
  let basisRows=invHistoryRowsForSku(historyMatched,row);
  let basisLabel='과거 최근 12개월';
  if(basisRows.length){
    let maxYm='';for(const r of basisRows)if(r.ym>maxYm)maxYm=r.ym;
    const start=invShiftYm(maxYm,-11);
    basisRows=basisRows.filter(r=>r.ym>=start&&r.ym<=maxYm);
  }else{
    basisRows=matchedSales.filter(r=>r.key===row.key&&(!r.d||r.d<=asOf));
    basisLabel='현재 판매 데이터';
  }
  const conc=invVendorConcentration(basisRows,thresholdPct);
  const excludeShare=conc.positiveTotal>0?conc.topVendorQty/conc.positiveTotal:0;
  const avgEx=Math.max(0,avgInfo.avg*(1-excludeShare));
  const thresholdEx=avgEx*leadMonths+Math.ceil(avgEx*safetyPct/100)+fixedSafetyQty;
  const recommendExcl=Math.max(0,Math.ceil(thresholdEx-stockPlus));
  return {
    type:'allseason',seasonKey:'',seasonLabel:'사계절',seasonMonths:[],reason:resolved.reason,
    basisYear:null,basisLabel:avgInfo.source==='current'?`최근 ${avgInfo.monthsUsed}개월(${avgInfo.window})`:avgInfo.source==='history'?`과거 최근 12개월(${avgInfo.window})`:'최근 판매 없음',
    avgMonthly:avgInfo.avg,avgQtyUsed:avgInfo.qtyUsed,avgMonthsUsed:avgInfo.monthsUsed,avgSource:avgInfo.source,
    leadDays,leadMonths,safetyPct,safetyQtyAdded:Math.ceil(avgInfo.avg*safetyPct/100)+fixedSafetyQty,thresholdPct,
    current:row.current,inProduction:row.inProduction,stockPlus,threshold,orderNow,coverMonths,
    recommendAll,recommendExcl,
    warnConcentration:conc.warn,topVendor:conc.topVendor,topVendorQty:conc.topVendorQty,sharePct:conc.sharePct,vendors:conc.vendors,vendorBasisLabel:basisLabel
  };
}
function invBuildRecommendations(stateLike,stockResult,opts={}){
  const settings=invMergeSettings(stateLike.settings||{});
  const asOf=invDashToYmd(opts.asOf)||invTodayYmd();
  const items=invEntriesMap(stateLike.items);
  const catalog=invBuildCatalog(stateLike);
  const historyMatched=invMatchHistoryRows(stateLike.historyRows||[],catalog,stateLike.matchRules||[]);
  const matchedSales=stockResult.matchedSales||[];
  const ctx={items,historyMatched,matchedSales,settings,asOf};
  const rows=(stockResult.rows||[]).map(row=>({...row,rec:invBuildSkuRecommendation(row,ctx)}));
  const seasonal=rows.filter(r=>r.rec.type==='seasonal').sort((a,b)=>{
    const da=a.rec.dday==null?99999:a.rec.dday,db=b.rec.dday==null?99999:b.rec.dday;
    return da-db||invCompareSku(a.key,b.key);
  });
  const allSeason=rows.filter(r=>r.rec.type==='allseason').sort((a,b)=>{
    const na=a.rec.orderNow?0:1,nb=b.rec.orderNow?0:1;
    return na-nb||(b.rec.recommendAll-a.rec.recommendAll)||invCompareSku(a.key,b.key);
  });
  const counts={
    seasonal:seasonal.length,allSeason:allSeason.length,
    seasonalDue:seasonal.filter(r=>r.rec.urgency==='due'||r.rec.urgency==='soon').length,
    orderNow:allSeason.filter(r=>r.rec.orderNow).length,
    concentrationWarnings:rows.filter(r=>r.rec.warnConcentration).length,
    skuCount:rows.length
  };
  return {rows,seasonal,allSeason,historyMatched,matchedSales,asOf,settings,counts};
}

/* ── 기간/시즌 비교 · 거래처 증감 분석 ── */
function invNormalizeRecordsForCompare(historyMatched,matchedSales){
  const out=[];
  for(const r of historyMatched||[])out.push({ym:r.ym,key:r.key,style:r.style,color:r.color,size:r.size,cust:r.cust,loc:r.loc||'',qty:r.qty,source:'history'});
  for(const r of matchedSales||[])out.push({ym:r.ym,key:r.key,style:r.style,color:r.color,size:r.size,cust:r.cust,loc:r.loc||'',qty:r.qty,source:'current'});
  return out;
}
function invPeriodHas(p,ym){return !!p&&!!p.start&&!!p.end&&ym>=p.start&&ym<=p.end;}
function invVendorDeltaFromMaps(mA,mB){
  const names=new Set([...mA.keys(),...mB.keys()]);
  const rows=[...names].map(cust=>{const a=mA.get(cust)||0,b=mB.get(cust)||0;return {cust,qtyA:a,qtyB:b,diff:a-b};});
  rows.sort((x,y)=>Math.abs(y.diff)-Math.abs(x.diff)||String(x.cust).localeCompare(String(y.cust),'ko'));
  return rows;
}
function invComparePeriods(records,A,B){
  const map=new Map();
  const empty=()=>({total:0,warehouse:0,store:0,unknown:0});
  for(const r of records||[]){
    const inA=invPeriodHas(A,r.ym),inB=invPeriodHas(B,r.ym);
    if(!inA&&!inB)continue;
    if(!map.has(r.key))map.set(r.key,{key:r.key,style:r.style,color:r.color,size:r.size,A:empty(),B:empty(),vendorsA:new Map(),vendorsB:new Map()});
    const row=map.get(r.key);
    if(inA){
      row.A.total+=r.qty;
      if(r.loc==='store')row.A.store+=r.qty;else if(r.loc==='warehouse')row.A.warehouse+=r.qty;else row.A.unknown+=r.qty;
      row.vendorsA.set(r.cust||'(거래처 미상)',(row.vendorsA.get(r.cust||'(거래처 미상)')||0)+r.qty);
    }
    if(inB){
      row.B.total+=r.qty;
      if(r.loc==='store')row.B.store+=r.qty;else if(r.loc==='warehouse')row.B.warehouse+=r.qty;else row.B.unknown+=r.qty;
      row.vendorsB.set(r.cust||'(거래처 미상)',(row.vendorsB.get(r.cust||'(거래처 미상)')||0)+r.qty);
    }
  }
  const rows=[...map.values()].map(r=>{
    const diff=r.A.total-r.B.total;
    const pct=r.B.total?diff/Math.abs(r.B.total)*100:null;
    const vd=invVendorDeltaFromMaps(r.vendorsA,r.vendorsB);
    const up=vd.find(x=>x.diff>0)||null;
    const down=vd.filter(x=>x.diff<0).sort((a,b)=>a.diff-b.diff)[0]||null;
    return {...r,diff,pct,topUpVendor:up,topDownVendor:down};
  }).sort((a,b)=>Math.abs(b.diff)-Math.abs(a.diff)||invCompareSku(a.key,b.key));
  const totals={
    A:rows.reduce((s,r)=>s+r.A.total,0),B:rows.reduce((s,r)=>s+r.B.total,0),
    AWarehouse:rows.reduce((s,r)=>s+r.A.warehouse,0),AStore:rows.reduce((s,r)=>s+r.A.store,0),
    BWarehouse:rows.reduce((s,r)=>s+r.B.warehouse,0),BStore:rows.reduce((s,r)=>s+r.B.store,0)
  };
  totals.diff=totals.A-totals.B;
  return {rows,totals};
}
function invVendorDeltaFor(records,key,A,B){
  const mA=new Map(),mB=new Map();
  for(const r of records||[]){
    if(r.key!==key)continue;
    const cust=r.cust||'(거래처 미상)';
    if(invPeriodHas(A,r.ym))mA.set(cust,(mA.get(cust)||0)+r.qty);
    if(invPeriodHas(B,r.ym))mB.set(cust,(mB.get(cust)||0)+r.qty);
  }
  return invVendorDeltaFromMaps(mA,mB);
}
function invPresetPeriods(records,asOfYmd,preset,settings){
  const asOf=invDashToYmd(asOfYmd)||invTodayYmd();
  const asOfYm=invYmdToYm(asOf);
  if(preset==='recent3'){
    return {A:{start:invShiftYm(asOfYm,-2),end:asOfYm},B:{start:invShiftYm(asOfYm,-5),end:invShiftYm(asOfYm,-3)},label:'최근 3개월 vs 이전 3개월'};
  }
  if(preset&&INV_SEASON_KEYS.includes(preset))return invSeasonPeriodPair(preset,asOf,settings);
  /* 연도 비교: records에서 가장 최근 연도 vs 전년 */
  let maxYear=0;for(const r of records||[]){const y=Number(String(r.ym||'').slice(0,4));if(y>maxYear)maxYear=y;}
  if(!maxYear)maxYear=Number(asOf.slice(0,4));
  return {A:{start:`${maxYear}-01`,end:`${maxYear}-12`},B:{start:`${maxYear-1}-01`,end:`${maxYear-1}-12`},label:`${maxYear}년 vs ${maxYear-1}년`};
}
function invPeriodYearOptions(records){
  const years=new Set();
  for(const r of records||[]){const y=Number(String(r.ym||'').slice(0,4));if(y>2000)years.add(y);}
  return [...years].sort((a,b)=>b-a);
}

/* ── 사계절/계절 추천에서 오늘 기준 쓸 asOf 변환 ── */
window.InvCalc={
  entriesMap:invEntriesMap,
  buildCatalog:invBuildCatalog,
  resolveSaleMatch:invResolveSaleMatch,
  allocatePackingToOrders:invAllocatePackingToOrders,
  rollbackPackingAllocations:invRollbackPackingAllocations,
  recalcOrderState:invRecalcOrderState,
  orderStatusList:['pending','partial','received','cancelled'],
  computeStock:invComputeStock,
  salesOrigKey:invSalesOrigKey,
  applySalesAdjustments:invApplySalesAdjustments,
  matchHistoryRows:invMatchHistoryRows,
  seasonInfo:invSeasonInfo,
  nextSeasonStart:invNextSeasonStart,
  seasonalOrderPlan:invSeasonalOrderPlan,
  seasonPeriodPair:invSeasonPeriodPair,
  monthlyAverageForKey:invMonthlyAverageForKey,
  vendorConcentration:invVendorConcentration,
  buildSkuRecommendation:invBuildSkuRecommendation,
  buildRecommendations:invBuildRecommendations,
  normalizeRecordsForCompare:invNormalizeRecordsForCompare,
  comparePeriods:invComparePeriods,
  vendorDeltaFor:invVendorDeltaFor,
  presetPeriods:invPresetPeriods,
  periodYearOptions:invPeriodYearOptions,
  compareSku:invCompareSku,
  skuKey:invSkuKey,
  parseKey:invParseKey,
  daysDiff:invDaysDiff,
  addDaysYmd:invAddDaysYmd,
  parseDateCell:invParseDateCell,
  normalizeSize:invNormSize,
  normalizeColor:invNormColor,
  normalizeStyle:invNormStyle
};
/* 화면용: 현재 전역 상태로 계산한 결과 한 묶음 */
function invStateLikeFromGlobal(){
  /* 판매행 = 재고관리 판매(inventorySales) + 매출변환 작업 패널에서 자동으로 읽어 둔 판매행(아직 불러오지 않은 날짜·채널만, 읽기 전용) */
  let salesRows=invState.salesRows;
  try{
    if(typeof invAdjAllSalesRowsForAdjust==='function'){
      const all=invAdjAllSalesRowsForAdjust();
      if(all&&all!==salesRows)salesRows=all;
    }
  }catch(e){}
  return {
    settings:invState.settings,items:invState.items,base:invState.base,
    packingLists:invState.packingLists,orders:invState.orders,counts:invState.counts,
    matchRules:invState.matchRules,salesRows,salesAdjustments:invState.salesAdjustments||[],historyRows:invState.historyRows
  };
}
function invGetComputed(asOf){
  const stateLike=invStateLikeFromGlobal();
  const stock=InvCalc.computeStock(stateLike,{});
  const rec=InvCalc.buildRecommendations(stateLike,stock,{asOf:asOf||invTodayYmd()});
  const records=InvCalc.normalizeRecordsForCompare(rec.historyMatched,stock.matchedSales);
  return {stateLike,stock,rec,rows:rec.rows,records,asOf:rec.asOf,settings:rec.settings,historyMatched:rec.historyMatched,matchedSales:stock.matchedSales};
}
