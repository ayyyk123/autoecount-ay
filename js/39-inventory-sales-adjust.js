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
  const out={records:[]};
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
    for(let i=hi+1;i<aoa.length;i++){
      const row=aoa[i]||[];
      const d=invParseDateCell(row[cols.date]);
      if(!d)continue;
      const name=norm(row[cols.name]);
      const kind=cols.kind>=0?norm(row[cols.kind]):'';
      const cust=norm((cols.cust>=0?norm(row[cols.cust]):'')||(cols.custCode>=0?norm(row[cols.custCode]):''));
      const loc=invSalesRowLoc(row,cols,{fileName:opts.fileName,sheetName:sh,locHint:sheetHint});
      const noVal=noCol>=0?String(row[noCol]??'').trim():'';
      const tk=`${loc}|${d}|${noVal}|${invNormText(cust)}`;
      if(name==='부가세'){
        if(!ticketMap.has(tk))ticketMap.set(tk,{vat:0,hasVat:true,rows:[]});
        const t=ticketMap.get(tk);
        let va=cols.amt>=0?num(row[cols.amt]):0;
        if((/반품|취소|반출/.test(kind)||num(row[cols.qty])<0)&&va>0)va=-va;
        t.vat+=va;t.hasVat=true;
        continue;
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
      const isSaleKind=['판매','반품'].includes(kind);
      const rec={d,loc,name,color,size,qty,cust,amt,vat:0,vatApplies:false};
      out.records.push(rec);
      if(isSaleKind){
        if(!ticketMap.has(tk))ticketMap.set(tk,{vat:0,hasVat:false,rows:[]});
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
async function invAdjParseJangkiFiles(items){
  const records=[];
  for(const it of items||[]){
    const f=it&&it.file?it.file:it;
    const name=(it&&it.name)||(f&&f.name)||'';
    if(!f)continue;
    try{
      const buf=await f.arrayBuffer();
      const wb=XLSX.read(new Uint8Array(buf),{type:'array'});
      const parsed=invAdjParseSalesWorkbookWithVat(wb,{fileName:name});
      records.push(...parsed.records);
    }catch(e){console.warn('매출변환 원본 파일 파싱 실패',name,e);}
  }
  return records;
}
async function invAdjLoadJobSalesRows(jobId,dateYmd,loc){
  let records=[],agg=[];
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
    if(files.length)records=await invAdjParseJangkiFiles(files);
    else records=invAdjRecordsFromStoredSalesRows((localJob.state&&localJob.state.salesRows)||[],(localJob.state&&localJob.state.salesRowMeta)||[],dateYmd,loc);
    if(records.length)agg=invAdjAggregateRecords(records);
  }
  /* 2) 지금 열려 있는(활성) 매출변환 작업의 현재 변환 결과 */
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
    if(refs.length&&typeof downloadJobFile==='function'){
      const items=[];
      for(const ref of refs){
        try{
          const f=await downloadJobFile(jobId,ref);
          if(f)items.push({file:f,name:ref.name||f.name||''});
        }catch(e){console.warn('Firebase 매출변환 파일 내려받기 실패',jobId,ref.name,e);}
      }
      if(items.length){records=await invAdjParseJangkiFiles(items);if(records.length)agg=invAdjAggregateRecords(records);}
    }
  }
  return agg.filter(r=>r&&r.d===dateYmd&&(!loc||r.loc===loc));
}
function invAdjEnsureJobSalesRows(jobId,dateYmd,loc){
  const jid=String(jobId||'');
  if(!jid||!dateYmd)return null;
  const key=invAdjJobSalesKey(jid,dateYmd,loc);
  const stamp=invAdjJobStamp(jid);
  const uid=(typeof invState!=='undefined'&&invState)?(invState.uid||''):'';
  const cur=invAdjJobSalesCache.get(key);
  if(cur&&cur.stamp===stamp&&cur.uid===uid)return cur;
  const entry={status:'loading',rows:[],error:'',stamp,uid,date:dateYmd,loc:loc||''};
  invAdjJobSalesCache.set(key,entry);
  invAdjLoadJobSalesRows(jid,dateYmd,loc).then(rows=>{
    if(invAdjJobSalesCache.get(key)!==entry)return;
    entry.status='ready';entry.rows=rows||[];entry.error='';
    try{invRefreshSalesAdjustUI();}catch(e){}
  }).catch(e=>{
    if(invAdjJobSalesCache.get(key)!==entry)return;
    entry.status='error';entry.rows=[];entry.error=(e&&e.message)||String(e||'');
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
function invAdjDatalistsHtml(){
  let html='';
  try{
    const catalog=InvCalc.buildCatalog(invStateLikeFromGlobal());
    const styles=[...catalog.styles.keys()].sort((a,b)=>String(a).localeCompare(String(b),'ko',{numeric:true}));
    const colors=[...new Set([...(catalog.colorsAll||[])])].sort((a,b)=>String(a).localeCompare(String(b),'ko'));
    const sizes=[...new Set([...(catalog.sizesAll||[])])].sort((a,b)=>invSizeOrder(a)-invSizeOrder(b));
    const custs=[...new Set((invAdjAllSalesRowsForAdjust()||[]).map(r=>norm(r.cust)).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ko'));
    html+=`<datalist id="invAdjStyleList">${styles.map(v=>`<option value="${invEscAttr(v)}"></option>`).join('')}</datalist>`;
    html+=`<datalist id="invAdjColorList">${colors.map(v=>`<option value="${invEscAttr(v)}"></option>`).join('')}</datalist>`;
    html+=`<datalist id="invAdjSizeList">${sizes.map(v=>`<option value="${invEscAttr(v)}"></option>`).join('')}</datalist>`;
    html+=`<datalist id="invAdjCustList">${custs.map(v=>`<option value="${invEscAttr(v)}"></option>`).join('')}</datalist>`;
  }catch(e){}
  return html;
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
  if(!(adjs||[]).length)return `<div class="inv-subbox inv-adj-history"><h4>수정 기록 (0건)</h4><div class="inv-empty">이 날짜에 저장된 보정(수정·추가·삭제) 기록이 없습니다.</div><div class="inv-hint inv-small">행을 수정·삭제하거나 <b>+ 매출 수동 추가</b>를 하면 여기에 원본 vs 수정 후 값·변경 시각·메모가 쌓입니다.</div></div>`;
  let h=`<div class="inv-subbox inv-adj-history"><h4>수정 기록 (${adjs.length}건) <span class="inv-muted inv-small">최신 순 · [보정 취소]를 누르면 그 보정만 빼고 원본 기준으로 다시 계산합니다.</span></h4>`;
  h+=`<div class="inv-table-wrap"><table class="inv-table inv-small-table inv-adj-history-table"><thead><tr><th>변경 시각</th><th>구분</th><th>거래처</th><th>구분(창고/매장)</th><th>원본 (품목·컬러·사이즈 · 수량 · 금액)</th><th>수정 후 (품목·컬러·사이즈 · 수량 · 금액)</th><th>메모</th><th>관리</th></tr></thead><tbody>`;
  for(const a of adjs){
    const act=a.action==='edit'?'<span class="inv-badge warn">수정</span>':(a.action==='add'?'<span class="inv-badge info">추가</span>':'<span class="inv-badge bad">삭제</span>');
    const before=invAdjSnapHtml(a.before,a.action==='add'?'— (신규 추가)':'—');
    const after=invAdjSnapHtml(a.after,a.action==='delete'?'삭제됨':'—');
    h+=`<tr><td>${invEsc(invAdjTimeText(a.createdAtMs))}</td><td>${act}</td><td>${invEsc(a.customer||'—')}</td><td>${a.channel==='store'?'매장':(a.channel==='warehouse'?'창고':'—')}</td><td>${before}</td><td>${after}</td><td>${invEsc(a.memo||'')}</td><td><button type="button" class="btn danger inv-btn-sm" data-inv-key="${invEscAttr(a.id)}" onclick="invCancelSalesAdjustment(this.dataset.invKey)">보정 취소</button></td></tr>`;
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
  const adjs=(invState.salesAdjustments||[]).filter(a=>invDashToYmd(a.date)===dateYmd)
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
      ${spRows.length?`<span class="inv-muted inv-small">S/P 제외 ${invFmtNum(new Set(spRows.map(r=>r.cust||'')).size)}곳 · 공급가액 ${invFmtNum(spSupply)}원 · 부가세 ${invFmtNum(spVat)}원 · 합계 ${invFmtNum(spTotal)}원</span>`:''}
      ${loc===''?`<span class="inv-muted inv-small">창고 ${invFmtNum(wTotal)}원 · 매장 ${invFmtNum(stTotal)}원</span>`:''}
      ${adjs.length?`<span class="inv-badge warn">보정됨 ${adjs.length}건</span>`:'<span class="inv-badge ok">원본 그대로</span>'}`;
  const adjNote=jobSource
    ?'매출변환 작업의 장끼 상세(판매·반품·부가세 행)를 자동으로 읽어 <b>공급가액 · 부가세 · 합계</b>로 표시합니다. 합계는 위쪽 정산 <b>최종매출</b>(판매액 − 반품액, S/P 제외)과 같은 기준이고, 부가세 행은 재고 수량 차감에 섞지 않습니다(읽기 전용 · 원본 작업 불변). 기본 표시는 <b>수정 후 값</b>이고, 수정·추가·삭제는 재고관리 보정(<b>inventorySalesAdjustments</b>)에만 저장되어 재고 판매(−)·현재고·분석에 바로 반영됩니다.'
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
  <div class="inv-inline-status inv-adj-status ${ui.salesAdjStatus?'':'hidden'}">${invEsc(ui.salesAdjStatus||'')}</div>
  ${beforeBase?`<div class="inv-alert info inv-small">기초재고 기준일(${invEsc(invYmdToDash(baseDate))}) 이전 날짜라 현재고 차감에는 반영되지 않습니다. (보정 기록은 저장됩니다)</div>`:''}`;
  html+=invAdjDatalistsHtml();

  if(addOpen){
    const defCh=loc==='store'?'store':'warehouse';
    html+=`<div class="inv-adj-form inv-adj-add-form">
      <div class="inv-adj-form-title"><b>+ 매출 수동 추가</b> <span class="inv-muted inv-small">${invEsc(dateDash)}${loc?` · ${loc==='store'?'매장':'창고'}`:''} · 품목·컬러·사이즈·수량·금액·창고/매장·거래처·메모를 입력하세요</span></div>
      <div class="inv-adj-form-grid">
        <label class="inv-filter-field"><small>품목코드(품목)</small><input id="invAdjAddStyle" type="text" list="invAdjStyleList" placeholder="예: B-S1"></label>
        <label class="inv-filter-field"><small>컬러</small><input id="invAdjAddColor" type="text" list="invAdjColorList" placeholder="예: BLACK"></label>
        <label class="inv-filter-field"><small>사이즈</small><input id="invAdjAddSize" type="text" list="invAdjSizeList" placeholder="예: S / 32"></label>
        <label class="inv-filter-field"><small>수량</small><input id="invAdjAddQty" type="number" step="1" placeholder="0"></label>
        <label class="inv-filter-field"><small>금액(공급가액)</small><input id="invAdjAddAmount" type="number" step="1" placeholder="0"></label>
        <label class="inv-filter-field"><small>창고/매장</small><select id="invAdjAddChannel"><option value="warehouse" ${defCh==='warehouse'?'selected':''}>창고</option><option value="store" ${defCh==='store'?'selected':''}>매장</option></select></label>
        <label class="inv-filter-field"><small>거래처</small><input id="invAdjAddCust" type="text" list="invAdjCustList" placeholder="예: 고객A"></label>
        <label class="inv-filter-field inv-filter-keyword"><small>메모</small><input id="invAdjAddMemo" type="text" placeholder="예: 이카운트 추가분"></label>
      </div>
      <div class="inv-actions">
        <button type="button" class="btn inv-btn-sm" data-inv-date="${invEscAttr(dateYmd)}" data-inv-loc="${invEscAttr(loc)}" onclick="invSalesAdjSaveAdd(this.dataset.invDate,this.dataset.invLoc)">추가 저장</button>
        <button type="button" class="btn light inv-btn-sm" onclick="invSalesAdjCloseAdd()">취소</button>
        <span class="inv-muted inv-small">추가한 매출도 같은 보정 레이어에 {action:'add'}로 기록됩니다. · 부가세는 그 거래처 기준(부가세 적용 거래처는 공급가액의 10%, 부가세 없는 거래처는 0원)으로 자동 계산됩니다.</span>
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
          html+=`<tr class="inv-adj-edit-row" data-edit-key="${invEscAttr(r.origKey)}"><td colspan="9"><div class="inv-adj-form inv-adj-inline-form">
            <div class="inv-adj-form-grid">
              <label class="inv-filter-field"><small>품목</small><input id="invAdjEditStyle" type="text" value="${invEscAttr(r.name)}" list="invAdjStyleList"></label>
              <label class="inv-filter-field"><small>컬러</small><input id="invAdjEditColor" type="text" value="${invEscAttr(eColor)}" list="invAdjColorList"></label>
              <label class="inv-filter-field"><small>사이즈</small><input id="invAdjEditSize" type="text" value="${invEscAttr(eSize)}" list="invAdjSizeList"></label>
              <label class="inv-filter-field"><small>수량</small><input id="invAdjEditQty" type="number" step="1" value="${invEscAttr(r.qty)}"></label>
              <label class="inv-filter-field"><small>금액(공급가액)</small><input id="invAdjEditAmount" type="number" step="1" value="${invEscAttr(rAmt)}"></label>
              <label class="inv-filter-field"><small>창고/매장</small><select id="invAdjEditChannel"><option value="warehouse" ${r.loc==='warehouse'?'selected':''}>창고</option><option value="store" ${r.loc==='store'?'selected':''}>매장</option></select></label>
              <label class="inv-filter-field"><small>거래처</small><input id="invAdjEditCust" type="text" value="${invEscAttr(r.cust)}" list="invAdjCustList"></label>
              <label class="inv-filter-field inv-filter-keyword"><small>메모</small><input id="invAdjEditMemo" type="text" placeholder="수정 사유 (예: 이카운트 수정 반영)" value="${invEscAttr(invAdjLastMemo(r.origKey))}"></label>
            </div>
            <div class="inv-actions">
              <button type="button" class="btn inv-btn-sm" data-inv-key="${invEscAttr(r.origKey)}" onclick="invSalesAdjSaveEdit(this.dataset.invKey)">수정 저장</button>
              <button type="button" class="btn light inv-btn-sm" onclick="invSalesAdjCancelEdit()">취소</button>
              <span class="inv-muted inv-small">저장하면 이 날짜의 매출·재고 판매(−)·현재고에 바로 반영됩니다. · 공급가액을 바꾸면 부가세도 10%로 다시 계산됩니다(부가세 적용 거래처 기준).</span>
            </div>
          </div></td></tr>`;
          continue;
        }
        const badge=(r.adjusted?' <span class="inv-badge warn">보정됨</span>':'')+(r.addId?' <span class="inv-badge info">추가됨</span>':'');
        const mrow=invAdjResolveMatchRow(r,catalog);
        const matchTxt=invAdjMatchLabel(catalog,r,mrow);
        const dispColor=invAdjDisplayColor(r,mrow),dispSize=invAdjDisplaySize(r,mrow);
        html+=`<tr class="${r.adjusted?'inv-row-warn':''}" data-orig-key="${invEscAttr(r.origKey)}">
          <td>${r.loc==='store'?'<span class="inv-badge warn">매장</span>':'<span class="inv-badge info">창고</span>'}</td>
          <td><b>${invEsc(r.name||'—')}</b>${badge} <span class="inv-muted inv-small">${matchTxt}</span></td>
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
  invAdjLoadPromise=invLoadAll().then(()=>{invAdjLoadPromise=null;try{invRenderAdjMounts();}catch(e){}}).catch(e=>{invAdjLoadPromise=null;});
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
}
function invRefreshSalesAdjustUI(){
  try{
    if(typeof invRenderCurrentTable==='function'&&invState.ui.viewMode==='sales'&&document.getElementById('invCurrentTableHost'))invRenderCurrentTable();
  }catch(e){}
  invRenderAdjMounts();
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
  const qty=num(val('invAdjEditQty'));
  const amount=num(val('invAdjEditAmount'));
  const channel=val('invAdjEditChannel')==='store'?'store':'warehouse';
  const customer=norm(val('invAdjEditCust'))||'(거래처 미상)';
  const memo=norm(val('invAdjEditMemo'));
  if(!style){invSalesAdjSetStatus('⚠ 품목코드를 입력해 주세요.');try{document.getElementById('invAdjEditStyle').focus();}catch(e){}return;}
  if(!Number.isFinite(qty)||qty===0){invSalesAdjSetStatus('⚠ 수량을 0이 아닌 숫자로 입력해 주세요.');try{document.getElementById('invAdjEditQty').focus();}catch(e){}return;}
  if(!Number.isFinite(amount)){invSalesAdjSetStatus('⚠ 금액을 숫자로 입력해 주세요.');try{document.getElementById('invAdjEditAmount').focus();}catch(e){}return;}
  const beforeSnap=invAdjRowSnap(cur);
  try{
    if(!beforeSnap.color||!beforeSnap.size){
      const catalog=InvCalc.buildCatalog(invStateLikeFromGlobal());
      const m=invAdjResolveMatchRow(cur,catalog);
      if(!beforeSnap.color&&m.matched&&m.color)beforeSnap.color=m.color;
      if(!beforeSnap.size&&m.matched&&m.size)beforeSnap.size=m.size;
    }
  }catch(e){}
  if(style===(beforeSnap.style||'')&&color===(beforeSnap.color||'')&&size===(beforeSnap.size||'')&&qty===Number(beforeSnap.qty)&&amount===Number(beforeSnap.amount)&&channel===cur.loc&&customer===(cur.cust||'(거래처 미상)')){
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
    memo,createdAtMs:Date.now()
  };
  invState.salesAdjustments.push(adj);
  try{
    await invPersistSalesAdjustment(adj);
    invState.ui.salesAdjEditKey='';
    invSalesAdjOpenCust(cur.d,channel,customer);
    invSalesAdjSetStatus(`✓ 수정 보정 저장 — ${invYmdToDash(cur.d)} ${cur.name||''} ${cur.color||''} ${cur.size||''} × ${cur.qty} → ${style} ${color} ${size} × ${qty} · ${invFmtNum(amount)}원 (재고 즉시 반영)`);
  }catch(e){
    invState.salesAdjustments=invState.salesAdjustments.filter(x=>x.id!==adj.id);
    invSalesAdjSetStatus('⚠ 저장 실패: '+(e.message||e));
  }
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
async function invSalesAdjSaveAdd(dateArg,locArg){
  const dateYmd=invDashToYmd(dateArg);
  if(!dateYmd){invSalesAdjSetStatus('⚠ 날짜를 찾지 못했습니다.');return;}
  const val=id=>{const el=document.getElementById(id);return el?el.value:'';};
  const style=norm(val('invAdjAddStyle')).toUpperCase().replace(/\s+/g,'');
  const color=norm(val('invAdjAddColor')).toUpperCase().replace(/\s+/g,' ');
  const size=norm(val('invAdjAddSize')).toUpperCase().replace(/\s+/g,'');
  const qty=num(val('invAdjAddQty'));
  const amount=num(val('invAdjAddAmount'));
  const channel=val('invAdjAddChannel')==='store'?'store':'warehouse';
  const customer=norm(val('invAdjAddCust'))||'(거래처 미상)';
  const memo=norm(val('invAdjAddMemo'));
  if(!style){invSalesAdjSetStatus('⚠ 품목코드를 입력해 주세요.');try{document.getElementById('invAdjAddStyle').focus();}catch(e){}return;}
  if(!Number.isFinite(qty)||qty===0){invSalesAdjSetStatus('⚠ 수량을 0이 아닌 숫자로 입력해 주세요.');try{document.getElementById('invAdjAddQty').focus();}catch(e){}return;}
  if(!Number.isFinite(amount)){invSalesAdjSetStatus('⚠ 금액을 숫자로 입력해 주세요.');try{document.getElementById('invAdjAddAmount').focus();}catch(e){}return;}
  const id=invAdjNewId();
  const adj={
    id,date:dateYmd,action:'add',targetKey:id,
    channel,customer,
    before:invAdjEmptySnap(),
    after:{style,color,size,qty,amount},
    memo,createdAtMs:Date.now()
  };
  invState.salesAdjustments.push(adj);
  try{
    await invPersistSalesAdjustment(adj);
    invState.ui.salesAdjAddOpen=false;
    invSalesAdjOpenCust(dateYmd,channel,customer);
    invSalesAdjSetStatus(`✓ 매출 수동 추가 저장 — ${invYmdToDash(dateYmd)} ${channel==='store'?'매장':'창고'} · ${customer} · ${style} ${color} ${size} × ${qty} · ${invFmtNum(amount)}원 (재고 즉시 반영)`);
  }catch(e){
    invState.salesAdjustments=invState.salesAdjustments.filter(x=>x.id!==adj.id);
    invSalesAdjSetStatus('⚠ 저장 실패: '+(e.message||e));
  }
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
  invRefreshSalesAdjustUI();
}
window.invSalesDatePanelHtml=invSalesDatePanelHtml;
window.invToggleSalesDatePanel=invToggleSalesDatePanel;
window.invRenderAdjMounts=invRenderAdjMounts;
window.invSalesAdjStartEdit=invSalesAdjStartEdit;
window.invSalesAdjSaveEdit=invSalesAdjSaveEdit;
window.invSalesAdjDeleteRow=invSalesAdjDeleteRow;
window.invSalesAdjSaveAdd=invSalesAdjSaveAdd;
window.invCancelSalesAdjustment=invCancelSalesAdjustment;
window.invSalesAdjToggleCustRow=invSalesAdjToggleCustRow;
window.invSalesAdjSetAllCusts=invSalesAdjSetAllCusts;
window.invSalesAdjResetOpen=invSalesAdjResetOpen;
