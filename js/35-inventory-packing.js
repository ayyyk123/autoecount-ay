/* js/35-inventory-packing.js — R&K 베트남 공장 패킹리스트 파서·PKL/TOTA 대조·입고 확정 UI
   · 요약 시트 PKL / TOTA, 상세 시트는 NUMBER 헤더 + STYLE/CODE + COLOR + 사이즈 열 + TOTAL 행 패턴으로 자동 인식
   · 통관/환율 시트(TKX, BK, Con chì, tỷ giá)와 수량 0인 블록은 자동 제외
   · 상세 합계가 PKL 요약과 1개라도 다르면 경고하고 저장(입고 확정) 차단
   · 저장 전 인보이스 번호 중복 차단 */
const INV_PACKING_EXCLUDED_SHEETS = /^(?:tkx|bk)$|con\s*ch|tỷ\s*giá|ty\s*gia/i;
const INV_PACKING_STYLE_RE = /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)+$/;
const INV_PACKING_INVOICE_RE = /^[A-Za-z]{2,8}[A-Za-z0-9]*[-/][0-9A-Za-z]{2,}$/;

function invPackingStyleLike(v){
  const s=norm(v);
  if(!s||!INV_PACKING_STYLE_RE.test(s))return false;
  return true;
}
function invSheetAoa(wb, name){
  const ws=wb&&wb.Sheets?wb.Sheets[name]:null;
  if(!ws)return [];
  try{return XLSX.utils.sheet_to_json(ws,{header:1,defval:null,raw:true,blankrows:false});}catch(e){return[];}
}
function invCell(row,j){return row&&j>=0&&j<row.length?row[j]:null;}
function invCellText(v){return norm(v);}
function invNumVal(v){return num(v);}
function invRoundQty(v){const n=Number(v||0);return Number.isFinite(n)?Math.round(n):0;}

/* ── PKL 요약 시트 ── */
function invParsePklSheet(rows, excludeInvoice){
  const out={found:false,invoiceNo:'',invoiceDate:'',invoiceDateRaw:'',stylesheet:false,styles:{},totalQty:0,totalBoxes:0};
  if(!rows||!rows.length)return out;
  out.found=true;
  /* 인보이스 번호·날짜: 상단 20행 스캔 */
  for(let i=0;i<Math.min(rows.length,20);i++){
    const row=rows[i]||[];
    for(let j=0;j<row.length;j++){
      const txt=norm(row[j]);
      if(!txt)continue;
      if(!out.invoiceNo&&INV_PACKING_INVOICE_RE.test(txt)&&(!excludeInvoice||txt!==excludeInvoice)){
        out.invoiceNo=txt;
        /* 같은 줄에서 날짜 찾기 */
        for(let k=0;k<row.length;k++){
          if(k===j)continue;
          const d=invParseDateCell(row[k],true);
          if(d){out.invoiceDate=d;out.invoiceDateRaw=norm(row[k]);break;}
        }
        break;
      }
    }
    if(out.invoiceNo&&out.invoiceDate)break;
  }
  if(out.invoiceNo&&!out.invoiceDate){
    /* 인보이스 줄에 날짜가 없으면 상단에서 첫 날짜 문자열 하나 사용 */
    for(let i=0;i<Math.min(rows.length,15);i++){
      const row=rows[i]||[];
      for(const c of row){const d=invParseDateCell(c,true);if(d){out.invoiceDate=d;out.invoiceDateRaw=norm(c);break;}}
      if(out.invoiceDate)break;
    }
  }
  /* 스타일별 수량·박스 + TOTAL */
  let totalSeen=false;
  for(const row of rows){
    if(!row)continue;
    const texts=row.map(invCellText);
    const totalIdx=texts.findIndex(t=>t==='TOTAL');
    if(totalIdx>=0){
      const nums=[];
      for(let k=totalIdx+1;k<row.length;k++){
        const v=invNumVal(row[k]);
        if(Number.isFinite(v)&&v>0)nums.push(v);
      }
      if(nums.length>=2){out.totalQty=invRoundQty(nums[0]);out.totalBoxes=invRoundQty(nums[1]);}
      else if(nums.length===1)out.totalQty=invRoundQty(nums[0]);
      totalSeen=true;
      break;
    }
    const styleIdx=texts.findIndex((t,i)=>i>0&&invPackingStyleLike(t)&&(!out.invoiceNo||t.toUpperCase()!==out.invoiceNo.toUpperCase()));
    if(styleIdx<0)continue;
    const nums=[];
    for(let k=styleIdx+1;k<row.length;k++){
      const v=invNumVal(row[k]);
      if(Number.isFinite(v)&&v>0)nums.push(v);
    }
    if(!nums.length)continue;
    const style=invNormStyle(texts[styleIdx]);
    const qty=invRoundQty(nums[0]),ctn=nums.length>1?invRoundQty(nums[1]):0;
    if(qty>0){
      if(!out.styles[style])out.styles[style]={qty:0,ctn:0};
      out.styles[style].qty+=qty;
      out.styles[style].ctn+=ctn;
    }
  }
  /* 합계 행이 없으면 스타일 합으로 대체 */
  if(!totalSeen){
    out.totalQty=Object.values(out.styles).reduce((s,x)=>s+Number(x.qty||0),0);
    out.totalBoxes=Object.values(out.styles).reduce((s,x)=>s+Number(x.ctn||0),0);
  }
  return out;
}

/* ── TOTA 요약 시트 ── */
function invParseTotaSheet(rows){
  const out={found:false,rows:{},totalQty:0,totalBoxes:0};
  if(!rows||!rows.length)return out;
  let hi=-1,styleCol=-1,colorCol=-1,qtyCol=-1,ctnCol=-1;
  for(let i=0;i<Math.min(rows.length,20);i++){
    const texts=(rows[i]||[]).map(invCellText);
    if(texts.includes('STYLE')&&texts.includes('COLOR')){
      hi=i;
      styleCol=texts.indexOf('STYLE');
      colorCol=texts.indexOf('COLOR');
      qtyCol=texts.findIndex(t=>t.includes('QUANTITY'));
      ctnCol=texts.findIndex(t=>t.includes('CARTON'));
      break;
    }
  }
  if(hi<0||qtyCol<0)return out;
  out.found=true;
  if(ctnCol<0)ctnCol=qtyCol-1;
  for(let i=hi+1;i<rows.length;i++){
    const row=rows[i]||[];
    const texts=row.map(invCellText);
    if(texts.some(t=>t==='TOTAL')){
      out.totalQty=invRoundQty(row[qtyCol]);
      out.totalBoxes=invRoundQty(row[ctnCol]);
      break;
    }
    const style=invNormStyle(invCell(row,styleCol));
    if(!style)continue;
    const color=invNormColor(invCell(row,colorCol));
    const qty=invRoundQty(row[qtyCol]);
    const ctn=invRoundQty(row[ctnCol]);
    if(qty<=0)continue;
    const k=`${style}|${color}`;
    if(!out.rows[k])out.rows[k]={style,color,qty:0,ctn:0};
    out.rows[k].qty+=qty;out.rows[k].ctn+=ctn;
  }
  return out;
}

/* ── 상세 시트 한 장 파싱 ── */
function invParseDetailSheet(sheetName, rows){
  const blocks=[];
  const errors=[];
  if(!rows||!rows.length)return {blocks,errors};
  let i=0;
  while(i<rows.length){
    const row=rows[i]||[];
    const first=invCellText(row[0]);
    if(first.startsWith('G.TOTAL')||first==='G.TOTAL')break;
    if(first!=='NUMBER'){i++;continue;}
    /* 헤더 행 */
    const header=row;
    const headerTexts=header.map(t=>invCellText(t).replace(/\s+/g,' '));
    let styleCol=headerTexts.findIndex(t=>t==='STYLE'||t==='CODE');
    if(styleCol<0)styleCol=4;
    let colorCol=headerTexts.findIndex(t=>t==='COLOR');
    if(colorCol<0)colorCol=5;
    let qtyCol=-1;
    for(let j=colorCol+1;j<headerTexts.length;j++){
      const t=headerTexts[j].replace(/\s+/g,'');
      if(t==='Q,TY'||t==='QTY'||t==='QUANTITY'){qtyCol=j;break;}
    }
    if(qtyCol<0)qtyCol=Math.max(colorCol+8,15);
    const sizeCols=[];
    for(let j=colorCol+1;j<qtyCol;j++){
      const raw=invCell(header,j);
      const t=invCellText(raw);
      if(!t)continue;
      if(/^(Q,TY|QTY|N\.W|G\.W|TOTAL)/i.test(t))continue;
      sizeCols.push({col:j,label:invNormSize(raw)});
    }
    let blockColor='';
    for(let j=colorCol+1;j<header.length;j++){
      /* 헤더 오른쪽(예: 26번째 열)에 블록 컬러가 적힌 경우 */
      const t=invCellText(header[j]);
      if(t&&/^[A-Za-z][A-Za-z ]{2,}$/.test(t)&&!/^(SIZE|TỔng|TONG|SOLID)/i.test(t)&&j>qtyCol+2){blockColor=invNormColor(t);break;}
    }
    /* TOTAL 행까지 데이터 수집 */
    let curStyle='',curColor=blockColor;
    const dataRows=[];
    let totalRow=null,k=i+1;
    for(;k<rows.length;k++){
      const rr=rows[k]||[];
      const a=invCellText(rr[0]);
      if(a==='TOTAL'){totalRow=rr;break;}
      if(a.startsWith('G.TOTAL')||a==='NUMBER')break;
      if(a===''||a==='~')continue;
      const st=invCellText(invCell(rr,styleCol));
      const co=invCellText(invCell(rr,colorCol));
      if(st)curStyle=st;
      if(co)curColor=co;
      if(curStyle)dataRows.push(rr);
    }
    if(totalRow&&curStyle){
      const style=invNormStyle(curStyle);
      const color=invNormColor(curColor);
      const qty=invRoundQty(invCell(totalRow,qtyCol));
      const cartons=invRoundQty(invCell(totalRow,3));
      const sizes={};
      let sizeSum=0;
      for(const sc of sizeCols){
        const v=invNumVal(invCell(totalRow,sc.col));
        if(v){sizes[sc.label]=(sizes[sc.label]||0)+v;sizeSum+=v;}
      }
      let normalizedSizes={};
      if(Math.abs(sizeSum-qty)>0.5){
        /* TOTAL 행 사이즈 값이 비어 있거나 어긋나면 데이터 행(박스×사이즈 비율)으로 계산 */
        for(const sc of sizeCols)normalizedSizes[sc.label]=0;
        for(const rr of dataRows){
          const rowQty=invNumVal(invCell(rr,qtyCol));
          const cells={};
          let csum=0;
          for(const sc of sizeCols){const v=invNumVal(invCell(rr,sc.col));if(v>0){cells[sc.label]=v;csum+=v;}}
          if(rowQty>0&&csum>0){
            for(const [lab,v] of Object.entries(cells))normalizedSizes[lab]=(normalizedSizes[lab]||0)+rowQty*v/csum;
          }
        }
        for(const lab of Object.keys(normalizedSizes))normalizedSizes[lab]=Math.round(normalizedSizes[lab]);
      }else{
        for(const sc of sizeCols)normalizedSizes[sc.label]=Math.round(sizes[sc.label]||0);
      }
      /* 사이즈 합과 총수량 보정 */
      let nsum=Object.values(normalizedSizes).reduce((s,v)=>s+v,0);
      if(qty>0&&nsum!==qty&&Object.keys(normalizedSizes).length){
        if(nsum===0){normalizedSizes['']=(normalizedSizes['']||0)+qty;nsum=qty;}
        else{
          const keys=Object.keys(normalizedSizes).filter(k2=>normalizedSizes[k2]>0);
          if(keys.length){
            const big=keys.reduce((a,b)=>normalizedSizes[a]>=normalizedSizes[b]?a:b,keys[0]);
            normalizedSizes[big]+=qty-nsum;
          }
        }
      }
      if(style&&qty>0){
        const sizeOut={};
        for(const [lab,v] of Object.entries(normalizedSizes))if(v>0)sizeOut[lab]=v;
        blocks.push({sheet:sheetName,style,color,sizes:sizeOut,qty,cartons});
      }
    }else if(totalRow&&!curStyle){
      errors.push(`${sheetName} 시트의 한 블록에서 스타일 코드를 읽지 못했습니다.`);
    }
    if(k>=rows.length)break;
    i=k+1;
  }
  return {blocks,errors};
}

/* ── R&K 패킹리스트 전체 파싱 + PKL 대조 검증 ── */
function invParseRKWorkbook(wb, fileName){
  const result={
    ok:false,errors:[],warnings:[],fileName:fileName||'',
    invoiceNo:'',invoiceDate:'',invoiceDateRaw:'',sailingDate:'',supplier:'R&K',customer:'',
    detailSheets:[],skippedSheets:[],blocks:[],
    styleTotals:{},lines:[],sizes:[],totals:{styles:0,boxes:0,qty:0,skuCount:0},
    pkl:{found:false,invoiceNo:'',invoiceDate:'',styles:{},totalQty:0,totalBoxes:0},
    tota:{found:false,rows:{},totalQty:0,totalBoxes:0},
    validation:{ok:false,checks:[],mismatches:[],totaFound:false}
  };
  if(!wb||!Array.isArray(wb.SheetNames)||!wb.SheetNames.length){result.errors.push('엑셀 시트를 찾지 못했습니다.');return result;}
  const names=wb.SheetNames;
  const pklName=names.find(n=>/^pkl$/i.test(norm(n)))||names.find(n=>/pkl/i.test(norm(n)))||'';
  const totaName=names.find(n=>/^tota/i.test(norm(n)))||names.find(n=>/summary/i.test(norm(n))&&!/pkl/i.test(n))||'';
  const pkl=invParsePklSheet(invSheetAoa(wb,pklName), '');
  const tota=invParseTotaSheet(invSheetAoa(wb,totaName));
  result.pkl=pkl;result.tota=tota;
  result.invoiceNo=pkl.invoiceNo||'';
  result.invoiceDate=pkl.invoiceDate||'';
  result.invoiceDateRaw=pkl.invoiceDateRaw||'';
  /* 선적일(찾을 수 있으면) */
  if(pklName){
    const pRows=invSheetAoa(wb,pklName);
    for(let i=0;i<pRows.length;i++){
      const row=pRows[i]||[];
      const joined=row.map(invCellText).join(' ');
      if(/sailing/i.test(joined)){
        for(const c of row){const d=invParseDateCell(c,true);if(d){result.sailingDate=d;break;}}
        if(!result.sailingDate&&pRows[i+1])for(const c of pRows[i+1]||[]){const d=invParseDateCell(c,true);if(d){result.sailingDate=d;break;}}
        break;
      }
    }
  }
  /* 상세 시트 */
  let blockErrors=[];
  for(const sh of names){
    if(sh===pklName||sh===totaName)continue;
    if(INV_PACKING_EXCLUDED_SHEETS.test(norm(sh))){result.skippedSheets.push(sh);continue;}
    const rows=invSheetAoa(wb,sh);
    const hasNumberHeader=rows.some(r=>invCellText((r||[])[0])==='NUMBER');
    if(!hasNumberHeader){result.skippedSheets.push(sh);continue;}
    const parsed=invParseDetailSheet(sh,rows);
    if(!parsed.blocks.length){result.skippedSheets.push(sh);continue;}
    result.detailSheets.push(sh);
    for(const b of parsed.blocks)result.blocks.push(b);
    blockErrors=blockErrors.concat(parsed.errors||[]);
  }
  if(blockErrors.length)result.warnings.push(...blockErrors);
  if(!result.blocks.length)result.errors.push('상세 패킹리스트 시트(NUMBER 헤더 + STYLE/CODE + COLOR + 사이즈 + TOTAL)를 찾지 못했습니다.');
  if(!result.invoiceNo)result.warnings.push('PKL 요약 시트에서 인보이스 번호를 찾지 못했습니다.');
  /* 스타일·컬러·사이즈 합계 집계 */
  const styleTotals={},skuMap=new Map(),sizeSet=new Set();
  for(const b of result.blocks){
    if(!styleTotals[b.style])styleTotals[b.style]={qty:0,cartons:0,colors:{}};
    const st=styleTotals[b.style];
    st.qty+=b.qty;st.cartons+=b.cartons;
    if(!st.colors[b.color])st.colors[b.color]={qty:0,cartons:0,sizes:{}};
    const co=st.colors[b.color];
    co.qty+=b.qty;co.cartons+=b.cartons;
    for(const [size,qty] of Object.entries(b.sizes||{})){
      if(qty<=0)continue;
      co.sizes[size]=(co.sizes[size]||0)+qty;
      const key=invSkuKey(b.style,b.color,size);
      if(!skuMap.has(key))skuMap.set(key,{key,style:b.style,color:b.color,size:invNormSize(size),qty:0});
      skuMap.get(key).qty+=qty;
      if(size)sizeSet.add(invNormSize(size));
    }
  }
  result.styleTotals=styleTotals;
  result.lines=[...skuMap.values()].sort((a,b)=>invCompareSku(a.key,b.key));
  result.sizes=[...sizeSet].sort((a,b)=>invSizeOrder(a)-invSizeOrder(b));
  result.totals={
    styles:Object.keys(styleTotals).length,
    boxes:Object.values(styleTotals).reduce((s,x)=>s+Number(x.cartons||0),0),
    qty:result.lines.reduce((s,x)=>s+Number(x.qty||0),0),
    skuCount:result.lines.length
  };
  /* PKL / TOTA 대조 검증 */
  invValidatePackingResult(result);
  result.ok=result.errors.length===0;
  return result;
}

function invValidatePackingResult(parsed){
  const mism=[];
  const checks=[];
  const pkl=parsed.pkl||{found:false,styles:{}};
  const tota=parsed.tota||{found:false,rows:{}};
  if(!pkl.found){
    mism.push({type:'missing_pkl',label:'PKL 요약 시트 없음',detail:'',summary:'',diff:''});
  }else{
    const styles=[...new Set([...Object.keys(parsed.styleTotals||{}),...Object.keys(pkl.styles||{})])].sort();
    let okCount=0;
    for(const st of styles){
      const d=parsed.styleTotals[st]||{qty:0,cartons:0};
      const p=pkl.styles[st]||{qty:0,ctn:0};
      const dq=invRoundQty(d.qty),pq=invRoundQty(p.qty),dc=invRoundQty(d.cartons),pc=invRoundQty(p.ctn);
      const isOk=(dq===pq)&&(dc===pc);
      checks.push({style:st,detailQty:dq,pklQty:pq,diffQty:dq-pq,detailBoxes:dc,pklBoxes:pc,diffBoxes:dc-pc,ok:isOk});
      if(isOk)okCount++;
      else mism.push({type:'style',style:st,label:`스타일 ${st}`,detail:`${invFmtNum(dq)}장 · ${invFmtNum(dc)}박스`,summary:`${invFmtNum(pq)}장 · ${invFmtNum(pc)}박스`,diff:`${invFmtSigned(dq-pq)}장 · ${invFmtSigned(dc-pc)}박스`});
    }
    if(invRoundQty(parsed.totals.qty)!==invRoundQty(pkl.totalQty))mism.push({type:'grand_qty',label:'총 수량',detail:invFmtNum(parsed.totals.qty),summary:invFmtNum(pkl.totalQty),diff:invFmtSigned(parsed.totals.qty-pkl.totalQty)});
    if(invRoundQty(parsed.totals.boxes)!==invRoundQty(pkl.totalBoxes))mism.push({type:'grand_boxes',label:'총 박스',detail:invFmtNum(parsed.totals.boxes),summary:invFmtNum(pkl.totalBoxes),diff:invFmtSigned(parsed.totals.boxes-pkl.totalBoxes)});
    parsed.validation={ok:mism.length===0,checks,mismatches:mism,pklFound:true,totaFound:!!tota.found,matchedStyles:okCount};
  }
  if(tota.found){
    const rows=tota.rows||{};
    const detailPairs={};
    for(const [st,info] of Object.entries(parsed.styleTotals||{})){
      for(const [co,c] of Object.entries(info.colors||{}))detailPairs[`${st}|${co}`]={style:st,color:co,qty:invRoundQty(c.qty),ctn:invRoundQty(c.cartons)};
    }
    const pairs=[...new Set([...Object.keys(detailPairs),...Object.keys(rows)])].sort();
    for(const pk of pairs){
      const d=detailPairs[pk];
      const s=rows[pk];
      const dq=d?d.qty:0,pq=s?invRoundQty(s.qty):0,dc=d?d.ctn:0,pc=s?invRoundQty(s.ctn):0;
      if(dq!==pq||dc!==pc){
        const parts=pk.split('|');
        mism.push({type:'tota',label:`TOTA ${parts[0]} ${parts[1]||''}`,detail:`${invFmtNum(dq)}장 · ${invFmtNum(dc)}박스`,summary:`${invFmtNum(pq)}장 · ${invFmtNum(pc)}박스`,diff:`${invFmtSigned(dq-pq)}장 · ${invFmtSigned(dc-pc)}박스`});
      }
    }
    if(invRoundQty(parsed.totals.qty)!==invRoundQty(tota.totalQty)||invRoundQty(parsed.totals.boxes)!==invRoundQty(tota.totalBoxes)){
      mism.push({type:'tota_total',label:'TOTA 합계',detail:`${invFmtNum(parsed.totals.qty)}장 · ${invFmtNum(parsed.totals.boxes)}박스`,summary:`${invFmtNum(tota.totalQty)}장 · ${invFmtNum(tota.totalBoxes)}박스`,diff:`${invFmtSigned(parsed.totals.qty-tota.totalQty)}장 · ${invFmtSigned(parsed.totals.boxes-tota.totalBoxes)}박스`});
    }
  }
  if(!parsed.validation)parsed.validation={ok:false,checks,mismatches:mism,pklFound:false,totaFound:!!tota.found,matchedStyles:0};
  else parsed.validation.mismatches=mism; /* TOTA 불일치까지 포함한 최종 목록 */
  parsed.validation.ok=mism.length===0;
  parsed.validation.totaFound=!!tota.found;
  return parsed.validation;
}

function invFindPackingDuplicate(invoiceNo,excludeId){
  const inv=invNormText(invoiceNo);
  if(!inv)return null;
  return (invState.packingLists||[]).find(pl=>pl.id!==excludeId&&invNormText(pl.invoiceNo)===inv);
}

/* ── 미리보기 · 입고 확정 ── */
function invOnPackingFileChange(input){
  const f=input&&input.files&&input.files[0];
  if(!f)return;
  invSetPackingFile(f);
}
async function invSetPackingFile(file){
  invState.ui.packingBusy=true;
  invState.ui.packingPreview=null;
  invState.ui.packingParseError='';
  invState.ui.packingStatus=`패킹리스트를 읽는 중… (${file.name})`;
  if(invIsInventoryTabActive())invRenderActivePanel();
  await new Promise(r=>setTimeout(r,30));
  try{
    const buf=await file.arrayBuffer();
    if(typeof XLSX==='undefined')throw new Error('엑셀 라이브러리(XLSX)를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.');
    const wb=XLSX.read(new Uint8Array(buf),{type:'array'});
    const parsed=invParseRKWorkbook(wb,file.name);
    parsed.fileSize=file.size;
    if(!parsed.ok)throw new Error(parsed.errors.join(' / ')||'패킹리스트에서 입고 내역을 찾지 못했습니다.');
    parsed.duplicate=!!invFindPackingDuplicate(parsed.invoiceNo);
    parsed.allocPreview=invAllocatePackingToOrders(parsed.lines,invState.orders);
    invState.ui.packingPreview=parsed;
    invState.ui.packingStatus=`읽기 완료 — ${parsed.totals.styles}개 스타일 · ${invFmtNum(parsed.totals.boxes)}박스 · ${invFmtNum(parsed.totals.qty)}장`;
  }catch(e){
    invState.ui.packingParseError=e.message||String(e);
    invState.ui.packingStatus='';
  }finally{
    invState.ui.packingBusy=false;
    if(invIsInventoryTabActive())invRenderActivePanel();
    invBindDropZone();
  }
}
function invClearPackingPreview(){
  invState.ui.packingPreview=null;
  invState.ui.packingParseError='';
  invState.ui.packingStatus='';
  invRenderActivePanel();
  invBindDropZone();
}
async function invConfirmPacking(){
  const pv=invState.ui.packingPreview;
  if(!pv||invState.ui.packingBusy)return;
  if(!pv.validation||!pv.validation.ok){
    invSetBanner('PKL 요약과 일치하지 않아 입고 확정을 막았습니다. 불일치 항목을 확인해 주세요.','bad');
    return;
  }
  if(!pv.invoiceNo){
    invSetBanner('인보이스 번호를 읽지 못해 저장할 수 없습니다.','bad');
    return;
  }
  if(invFindPackingDuplicate(pv.invoiceNo)){
    invSetBanner(`이미 등록된 인보이스(${pv.invoiceNo})입니다. 중복 입고는 저장하지 않습니다.`,'bad');
    return;
  }
  invState.ui.packingBusy=true;
  invState.ui.packingStatus='입고 확정 저장 중…';
  invRenderActivePanel();
  try{
    const invNo=norm(pv.invoiceNo);
    const alloc=invAllocatePackingToOrders(pv.lines,invState.orders);
    const doc={
      id:'PL_'+invNormText(invNo).replace(/[^A-Z0-9_-]/g,'_'),
      invoiceNo:invNo,invoiceDate:pv.invoiceDate||'',sailingDate:pv.sailingDate||'',
      invoiceDateRaw:pv.invoiceDateRaw||'',supplier:'R&K',customer:pv.customer||'R&K APPAREL',
      fileName:pv.fileName||'',sheetNames:pv.detailSheets||[],skippedSheets:pv.skippedSheets||[],
      styleCount:pv.totals.styles,boxCount:pv.totals.boxes,totalQty:pv.totals.qty,skuCount:pv.lines.length,
      lines:pv.lines.map(l=>({key:l.key,style:l.style,color:l.color,size:l.size,qty:Number(l.qty||0)})),
      validation:{ok:true,mismatchCount:0},
      allocations:alloc.allocations||[],
      confirmedAtMs:Date.now(),confirmedAtIso:invNowIso()
    };
    /* 상태 먼저 갱신 후 저장(로컬 스냅샷이 현재 상태를 담도록) */
    invState.packingLists.unshift(doc);
    if(alloc.changedOrders&&alloc.changedOrders.length){
      for(const ch of alloc.changedOrders){
        const i=invState.orders.findIndex(o=>o.id===ch.id);
        if(i>=0)invState.orders[i]=ch;else invState.orders.unshift(ch);
      }
    }
    await invEnsureItemsForLines(pv.lines);
    await invPersistPackingListDoc(doc);
    if(alloc.changedOrders&&alloc.changedOrders.length)await invPersistOrders(alloc.changedOrders);
    invState.ui.packingPreview=null;invState.ui.packingParseError='';
    const allocQty=(doc.allocations||[]).reduce((s,a)=>s+Number(a.qty||0),0);
    invState.ui.packingStatus=`✓ 입고 확정 — ${invNo} · ${pv.totals.styles}개 스타일 · ${invFmtNum(pv.totals.qty)}장을 현재고에 반영했습니다.`+(allocQty?` (생산 중 ${invFmtNum(allocQty)}장 자동 차감)`:'');
    invClearBanner();
  }catch(e){
    invState.ui.packingStatus='';
    invSetBanner('입고 확정 저장 실패: '+(e.message||e),'bad');
  }finally{
    invState.ui.packingBusy=false;
    if(invIsInventoryTabActive())invRenderActivePanel();
    invBindDropZone();
  }
}
async function invCancelPackingConfirm(id){
  const doc=invState.packingLists.find(x=>x.id===id);
  if(!doc)return;
  if(typeof confirm==='function'&&!confirm(`${doc.invoiceNo||id} 입고를 취소할까요?\n입고 수량 ${invFmtNum(doc.totalQty||0)}장이 현재고에서 빠지고, 연결된 발주서 생산 중 수량이 되돌아갑니다.`))return;
  try{
    const rollback=invRollbackPackingAllocations(doc,invState.orders);
    const changed=rollback.changedOrders||[];
    invState.packingLists=invState.packingLists.filter(x=>x.id!==id);
    for(const ch of changed){const i=invState.orders.findIndex(o=>o.id===ch.id);if(i>=0)invState.orders[i]=ch;}
    await invDeletePackingListDoc(id);
    if(changed.length)await invPersistOrders(changed);
    invState.ui.packingStatus=`입고 취소 완료 — ${doc.invoiceNo||id}`;
    invClearBanner();
  }catch(e){invSetBanner('입고 취소 실패: '+(e.message||e),'bad');}
  invRenderActivePanel();invBindDropZone();
}

/* ── 패킹리스트 화면 ── */
function invBindDropZone(){
  const el=document.getElementById('invPackingDrop');
  if(!el||el.dataset.invBound==='1')return;
  el.dataset.invBound='1';
  el.addEventListener('dragover',e=>{e.preventDefault();el.classList.add('dragover');});
  el.addEventListener('dragleave',e=>{e.preventDefault();el.classList.remove('dragover');});
  el.addEventListener('drop',e=>{
    e.preventDefault();el.classList.remove('dragover');
    const f=e.dataTransfer&&e.dataTransfer.files&&e.dataTransfer.files[0];
    if(f)invSetPackingFile(f);
  });
}
function invRenderPackingPanel(){
  const host=document.getElementById('invPanelPacking');
  if(!host)return;
  const pv=invState.ui.packingPreview;
  const err=invState.ui.packingParseError;
  let html='';
  html+=`<div class="inv-card">
    <div class="inv-card-head"><h3>매입 패킹리스트 업로드 <span class="inv-plus">(+)</span></h3><span class="inv-chip">R&amp;K 베트남 공장 패킹리스트</span></div>
    <p class="inv-hint">엑셀을 끌어다 놓거나 파일을 고르세요. 요약 시트 <b>PKL</b>/<b>TOTA</b>와 상세 시트(<b>NUMBER</b> 헤더 + <b>STYLE</b>/<b>CODE</b> + <b>COLOR</b> + 사이즈 열 + <b>TOTAL</b> 행)를 자동 인식하고, 통관·환율 시트(<b>TKX</b>·<b>BK</b>·<b>Con chì</b>·<b>tỷ giá</b>)와 수량 0인 블록은 자동으로 건너뜁니다. 상세 합계가 PKL 요약과 1개라도 다르면 경고하고 저장을 막습니다.</p>
    <label id="invPackingDrop" class="inv-drop">
      <input id="invPackingFile" type="file" accept=".xlsx,.xls" onchange="invOnPackingFileChange(this)">
      <span class="inv-drop-text">＋ R&amp;K 패킹리스트 엑셀 (.xlsx) 선택 · 여기로 드래그&amp;드롭</span>
    </label>
    ${invState.ui.packingStatus?`<div class="inv-inline-status ${invState.ui.packingBusy?'busy':''}">${invEsc(invState.ui.packingStatus)}</div>`:''}
    ${err?`<div class="inv-alert bad"><b>패킹리스트를 읽지 못했습니다.</b> ${invEsc(err)}</div>`:''}
  </div>`;
  if(pv)html+=invPackingPreviewHtml(pv);
  html+=invPackingHistoryHtml();
  host.innerHTML=html;
  invBindDropZone();
}
function invPackingPreviewHtml(pv){
  const val=pv.validation||{ok:false,checks:[],mismatches:[]};
  const dup=pv.duplicate||invFindPackingDuplicate(pv.invoiceNo);
  const alloc=pv.allocPreview||{allocations:[],changedOrders:[],remainingLines:[]};
  const canConfirm=pv.ok&&val.ok&&!dup&&!invState.ui.packingBusy;
  let html=`<div class="inv-card inv-preview-card">
    <div class="inv-card-head"><h3>패킹리스트 미리보기 — ${invEsc(pv.invoiceNo||'인보이스 미확인')}</h3>
      <span class="inv-chip">${invEsc(pv.fileName||'')}</span></div>
    <div class="inv-chip-row">
      <span class="inv-kv"><small>인보이스 번호</small><b>${invEsc(pv.invoiceNo||'—')}</b></span>
      <span class="inv-kv"><small>인보이스 날짜</small><b>${invEsc(pv.invoiceDate?invYmdToDash(pv.invoiceDate):(pv.invoiceDateRaw||'—'))}</b></span>
      <span class="inv-kv"><small>선적일</small><b>${invEsc(pv.sailingDate?invYmdToDash(pv.sailingDate):'—')}</b></span>
      <span class="inv-kv"><small>매입거래처</small><b>${invEsc(pv.supplier||'R&K')}</b></span>
      <span class="inv-kv"><small>상세 시트</small><b>${(pv.detailSheets||[]).length}장 <small class="inv-muted">${invEsc((pv.detailSheets||[]).join(', '))}</small></b></span>
      <span class="inv-kv"><small>건너뛴 시트</small><b>${(pv.skippedSheets||[]).length}장 <small class="inv-muted">${invEsc((pv.skippedSheets||[]).join(', ')||'없음')}</small></b></span>
    </div>`;
  if(val.ok){
    html+=`<div class="inv-alert ok"><b>✓ PKL 대조 일치</b> — ${pv.totals.styles}개 스타일 · ${invFmtNum(pv.totals.boxes)}박스 · <b>${invFmtNum(pv.totals.qty)}장</b> (스타일별 수량·박스 모두 PKL 요약과 일치${val.totaFound?' · TOTA 스타일·컬러 합계도 일치':''})</div>`;
  }else{
    const ms=val.mismatches||[];
    html+=`<div class="inv-alert bad"><b>✗ PKL 요약과 ${ms.length}건 불일치 — 이 상태로는 입고 확정(저장)을 할 수 없습니다.</b>
      <table class="inv-table inv-mismatch-table"><thead><tr><th>구분</th><th>항목</th><th>상세 시트 합계</th><th>PKL 요약</th><th>차이</th></tr></thead><tbody>
      ${ms.map(m=>`<tr><td>${m.type==='style'?'스타일':'합계'}</td><td>${invEsc(m.label)}</td><td>${invEsc(m.detail)}</td><td>${invEsc(m.summary)}</td><td class="inv-neg">${invEsc(m.diff)}</td></tr>`).join('')}
      </tbody></table></div>`;
  }
  if(dup)html+=`<div class="inv-alert bad"><b>중복 인보이스</b> — ${invEsc(pv.invoiceNo)} 는 이미 등록되어 있습니다. 같은 인보이스는 다시 저장할 수 없습니다.</div>`;
  /* 스타일별 대조 결과 상세 */
  if((val.checks||[]).length){
    html+=`<details class="inv-details"><summary>스타일별 PKL 대조 ${val.matchedStyles||0}/${val.checks.length} 일치</summary>
      <div class="inv-table-wrap"><table class="inv-table"><thead><tr><th>스타일</th><th>상세 수량</th><th>PKL 수량</th><th>차이</th><th>상세 박스</th><th>PKL 박스</th><th>박스 차이</th><th>결과</th></tr></thead><tbody>
      ${val.checks.map(c=>`<tr class="${c.ok?'':'inv-row-bad'}"><td><b>${invEsc(c.style)}</b></td><td>${invFmtNum(c.detailQty)}</td><td>${invFmtNum(c.pklQty)}</td><td>${invFmtSigned(c.diffQty)}</td><td>${invFmtNum(c.detailBoxes)}</td><td>${invFmtNum(c.pklBoxes)}</td><td>${invFmtSigned(c.diffBoxes)}</td><td>${c.ok?'<span class="inv-badge ok">일치</span>':'<span class="inv-badge bad">불일치</span>'}</td></tr>`).join('')}
      </tbody></table></div></details>`;
  }
  /* 생산 중 차감 미리보기 */
  const allocList=alloc.allocations||[];
  const remaining=alloc.remainingLines||[];
  html+=`<div class="inv-subbox"><h4>생산 중 수량 차감 미리보기</h4>`;
  if(allocList.length){
    const byOrder=new Map();
    for(const a of allocList){
      const k=a.orderNo||a.orderId||'발주서';
      if(!byOrder.has(k))byOrder.set(k,{qty:0,lines:[]});
      byOrder.get(k).qty+=Number(a.qty||0);byOrder.get(k).lines.push(a);
    }
    html+=`<div class="inv-hint">아래 발주서의 생산 중 수량에서 입고분만큼 자동 차감됩니다.</div><table class="inv-table"><thead><tr><th>발주서</th><th>차감 수량</th><th>항목</th></tr></thead><tbody>`;
    for(const [no,info] of byOrder)html+=`<tr><td><b>${invEsc(no)}</b></td><td>${invFmtNum(info.qty)}장</td><td>${info.lines.map(l=>`${invEsc(invKeyLabel(l.key))} ${invFmtNum(l.qty)}`).join(' · ')}</td></tr>`;
    html+=`</tbody></table>`;
    if(remaining.length)html+=`<div class="inv-muted inv-small">발주서에 연결되지 않은 입고(생산 중 차감 없이 입고만 반영): ${remaining.map(l=>`${invEsc(invKeyLabel(l.key))} ${invFmtNum(l.qty)}`).join(' · ')}</div>`;
  }else{
    html+=`<div class="inv-muted inv-small">연결되는 생산 중 발주서가 없습니다. 입고 수량만 현재고에 반영됩니다.</div>`;
  }
  html+=`</div>`;
  /* 스타일·컬러·사이즈 행렬 */
  const sizes=(pv.sizes||[]).slice();
  const groupMap=new Map();
  for(const ln of pv.lines||[]){
    const k=`${ln.style}|${ln.color}`;
    if(!groupMap.has(k))groupMap.set(k,{style:ln.style,color:ln.color,sizes:{},qty:0});
    groupMap.get(k).sizes[invNormSize(ln.size)]=Number(ln.qty||0);
    groupMap.get(k).qty+=Number(ln.qty||0);
  }
  const groups=[...groupMap.values()].sort((a,b)=>String(a.style).localeCompare(String(b.style),'ko',{numeric:true})||String(a.color).localeCompare(String(b.color)));
  html+=`<div class="inv-subbox"><h4>스타일 · 컬러 · 사이즈별 합계 (${groups.length}행 · ${invFmtNum(pv.lines.length)} SKU)</h4>
    <div class="inv-table-wrap inv-matrix-wrap"><table class="inv-table inv-matrix"><thead><tr><th>스타일</th><th>컬러</th>${sizes.map(s=>`<th>${invEsc(s||'—')}</th>`).join('')}<th>합계</th></tr></thead><tbody>
    ${groups.map(g=>`<tr><td><b>${invEsc(g.style)}</b></td><td>${invEsc(g.color)}</td>${sizes.map(s=>{const v=g.sizes[s]||0;return `<td class="${v?'':'inv-zero'}">${v?invFmtNum(v):''}</td>`;}).join('')}<td><b>${invFmtNum(g.qty)}</b></td></tr>`).join('')}
    </tbody><tfoot><tr><td colspan="2"><b>합계</b></td>${sizes.map(s=>`<td><b>${invFmtNum((pv.lines||[]).filter(l=>invNormSize(l.size)===s).reduce((x,l)=>x+Number(l.qty||0),0))}</b></td>`).join('')}<td><b>${invFmtNum(pv.totals.qty)}</b></td></tr></tfoot></table></div></div>`;
  html+=`<div class="inv-actions">
    <button type="button" class="btn" onclick="invConfirmPacking()" ${canConfirm?'':'disabled'}>입고 확정 — 현재고에 +${invFmtNum(pv.totals.qty)}장 반영</button>
    <button type="button" class="btn light" onclick="invClearPackingPreview()">미리보기 닫기</button>
    ${!val.ok?'<span class="inv-warn-text">PKL 대조 불일치로 저장이 막혀 있습니다.</span>':''}
    ${dup?'<span class="inv-warn-text">이미 등록된 인보이스입니다.</span>':''}
  </div>
  </div>`;
  return html;
}
function invPackingHistoryHtml(){
  const list=invState.packingLists||[];
  let html=`<div class="inv-card"><div class="inv-card-head"><h3>입고 이력 (패킹리스트 확정)</h3><span class="inv-chip">${list.length}건</span></div>`;
  if(!list.length){html+=`<div class="inv-empty">아직 확정된 패킹리스트가 없습니다. 위에서 엑셀을 올려 미리보기 후 입고 확정을 누르면 여기에 쌓입니다.</div></div>`;return html;}
  html+=`<div class="inv-table-wrap"><table class="inv-table"><thead><tr><th>인보이스</th><th>인보이스 날짜</th><th>선적일</th><th>공급처</th><th>스타일</th><th>박스</th><th>수량</th><th>확정 시각</th><th>발주 차감</th><th>관리</th></tr></thead><tbody>`;
  for(const pl of list){
    const allocQty=(pl.allocations||[]).reduce((s,a)=>s+Number(a.qty||0),0);
    const allocNos=[...new Set((pl.allocations||[]).map(a=>a.orderNo||a.orderId).filter(Boolean))];
    html+=`<tr>
      <td><b>${invEsc(pl.invoiceNo)}</b><div class="inv-muted inv-small">${invEsc(pl.fileName||'')}</div></td>
      <td>${invEsc(pl.invoiceDate?invYmdToDash(pl.invoiceDate):'—')}</td>
      <td>${invEsc(pl.sailingDate?invYmdToDash(pl.sailingDate):'—')}</td>
      <td>${invEsc(pl.supplier||'R&K')}</td>
      <td class="inv-num">${invFmtNum(pl.styleCount)}</td>
      <td class="inv-num">${invFmtNum(pl.boxCount)}</td>
      <td class="inv-num"><b>${invFmtNum(pl.totalQty)}</b></td>
      <td>${pl.confirmedAtMs?invEsc(new Date(Number(pl.confirmedAtMs)).toLocaleString('ko-KR')):'—'}</td>
      <td>${allocQty?`${invFmtNum(allocQty)}장<div class="inv-muted inv-small">${invEsc(allocNos.join(', '))}</div>`:'—'}</td>
      <td><button type="button" class="btn danger inv-btn-sm" onclick="invCancelPackingConfirm('${invEscAttr(pl.id)}')">입고 취소</button></td>
    </tr>`;
  }
  html+=`</tbody></table></div></div>`;
  return html;
}
