/* js/37-inventory-ui-core.js — 재고관리 화면 공통 + 현재고 · 기초재고/매칭규칙/판매연동 · 실재고조사 */
let invSetupDone=false;
function invSafeText(v){return invEsc(v==null?'':v);}
function invBadge(text,kind){return `<span class="inv-badge ${kind||''}">${invEsc(text)}</span>`;}
function invKpiCard(label,value,sub,kind){
  return `<div class="inv-kpi ${kind||''}"><small>${invEsc(label)}</small><b>${invEsc(value)}</b>${sub?`<span>${invEsc(sub)}</span>`:''}</div>`;
}
function invNowDash(){return invYmdToDash(invTodayYmd());}

/* ── 초기화 · 탭 · 패널 전환 ── */
function setupInventoryUI(){
  if(invSetupDone)return;
  invSetupDone=true;
  try{
    const saved=localStorage.getItem(INV_SUB_TAB_KEY);
    if(INV_SUB_TABS.some(t=>t.id===saved))invState.ui.subTab=saved;
  }catch(e){}
  if(!invState.ui.countDate)invState.ui.countDate=invNowDash();
  if(!invState.ui.orderFormDate)invState.ui.orderFormDate=invNowDash();
  /* 인증 상태 변화를 관찰만 한다(기존 인증 로직은 unchanged) */
  try{
    if(window.firebase&&firebase.auth&&typeof firebase.auth==='function'){
      firebase.auth().onAuthStateChanged(u=>{try{invHandleAuth(u);}catch(e){console.warn('재고관리 인증 반응 오류',e);}});
    }
  }catch(e){console.warn('재고관리 인증 관찰 연결 실패',e);}
  const initialUser=(typeof user!=='undefined'&&user)?user:null;
  invHandleAuth(initialUser);
}
function invRenderInventoryTab(){
  invRenderSubTabs();
  invRenderStorageBadge();
  invRenderActivePanel();
}
function invRenderSubTabs(){
  const host=document.getElementById('invSubTabs');
  if(!host)return;
  host.querySelectorAll('[data-inv-sub]').forEach(btn=>{
    btn.classList.toggle('active',btn.dataset.invSub===invState.ui.subTab);
  });
  INV_SUB_TABS.forEach(t=>{
    const panel=document.getElementById('invPanel'+t.id.charAt(0).toUpperCase()+t.id.slice(1));
    if(panel)panel.classList.toggle('workTabHidden',t.id!==invState.ui.subTab);
  });
}
function invSwitchSubTab(sub){
  if(!INV_SUB_TABS.some(t=>t.id===sub))sub='current';
  invState.ui.subTab=sub;
  try{localStorage.setItem(INV_SUB_TAB_KEY,sub);}catch(e){}
  invRenderSubTabs();
  invRenderActivePanel();
  const area=document.getElementById('inventoryWorkArea');
  if(area&&typeof area.scrollIntoView==='function'){try{area.scrollIntoView({behavior:'smooth',block:'start'});}catch(e){}}
}
function invRenderActivePanel(){
  invRenderStorageBadge();
  const sub=invState.ui.subTab;
  try{
    if(sub==='current')invRenderCurrentPanel();
    else if(sub==='base')invRenderBasePanel();
    else if(sub==='packing')invRenderPackingPanel();
    else if(sub==='count')invRenderCountPanel();
    else if(sub==='order')invRenderOrderPanel();
    else if(sub==='analysis')invRenderAnalysisPanel();
  }catch(e){
    console.error('재고관리 화면 렌더링 오류',e);
    invSetBanner('재고관리 화면을 그리다 오류가 났습니다: '+(e.message||e),'bad');
  }
}
function invRenderStorageBadge(){
  const el=document.getElementById('invStorageBadge');
  if(el){
    if(invState.storageMode==='cloud'){
      el.textContent='Firebase 저장'+(invState.uid?' · 로그인됨':'');
      el.className='inv-badge ok';
      el.title='재고관리 전용 inventory* 컬렉션에 저장합니다.';
    }else{
      el.textContent='로컬 미리보기 저장';
      el.className='inv-badge warn';
      el.title='로그인 전에는 이 브라우저(localStorage)에만 저장됩니다. 로그인하면 users/{uid}/inventory* 컬렉션에 저장됩니다.';
    }
  }
  const sync=document.getElementById('invLastSync');
  if(sync){
    const err=invState.cloudError;
    sync.textContent=err?('⚠ '+err):(invState.loaded?'최신 상태':'불러오는 중…');
    sync.className='inv-muted'+(err?' inv-neg':'');
  }
}
function invOnBaseDataChanged(){invRenderActivePanel();}

/* ── 현재고 화면 ── */
function invGetFilteredRows(computed){
  const q=invNormText(invState.ui.search);
  const filter=invState.ui.filter||'all';
  return computed.rows.filter(r=>{
    if(q){
      const hay=`${r.style} ${r.color} ${r.size} ${(r.item&&r.item.name)||''} ${invKeyLabel(r.key)}`.toUpperCase();
      if(!hay.includes(q))return false;
    }
    if(filter==='all')return true;
    const rec=r.rec||{};
    if(filter==='order')return rec.type==='allseason'?!!rec.orderNow:(rec.urgency==='due'||rec.urgency==='soon');
    if(filter==='concentration')return !!rec.warnConcentration;
    if(filter==='negative')return r.current<0;
    if(filter==='zero')return r.current===0;
    if(filter==='seasonal')return rec.type==='seasonal';
    if(filter==='allseason')return rec.type==='allseason';
    if(filter==='activity')return !!(r.base||r.inbound||r.sales||r.adjust||r.inProduction);
    return true;
  }).sort((a,b)=>invCompareSku(a.key,b.key));
}
function invRenderCurrentPanel(){
  const host=document.getElementById('invPanelCurrent');
  if(!host)return;
  const computed=invGetComputed();
  const {stock,rec}=computed;
  const t=stock.totals;
  const rows=invGetFilteredRows(computed);
  const baseDate=invDashToYmd(computed.settings.baseDate);
  const salesSummary=(stock.matchedSales||[]).filter(x=>x.deducted!==false);
  const sW=salesSummary.filter(x=>x.loc==='warehouse').reduce((s,x)=>s+x.qty,0);
  const sS=salesSummary.filter(x=>x.loc==='store').reduce((s,x)=>s+x.qty,0);
  let html='';
  html+=`<div class="inv-kpi-grid">
    ${invKpiCard('기초재고 기준일',baseDate?invYmdToDash(baseDate):'미설정',baseDate?'이 날짜(당일 포함) 이후 판매만 차감':'기초재고 · 매칭규칙에서 설정',baseDate?'':'warn')}
    ${invKpiCard('SKU 수',invFmtNum(t.skuCount),`음수 ${invFmtNum(t.negativeCount)} · 품절 ${invFmtNum(t.zeroCount)}`)}
    ${invKpiCard('현재고 합계',invFmtNum(t.current)+'장','창고+매장 합산',t.negativeCount?'warn':'')}
    ${invKpiCard('기초',invFmtNum(t.base),'기초재고 합계')}
    ${invKpiCard('입고(+)',invFmtNum(t.inbound),`패킹리스트 ${invFmtNum((invState.packingLists||[]).length)}건`,'ok')}
    ${invKpiCard('판매(−)',invFmtNum(t.sales),`창고 ${invFmtNum(sW)} · 매장 ${invFmtNum(sS)}`,'bad')}
    ${invKpiCard('실사조정',invFmtSigned(t.adjust),`실사 ${invFmtNum((invState.counts||[]).length)}건`)}
    ${invKpiCard('생산 중',invFmtNum(t.inProduction),`발주서 ${invFmtNum((invState.orders||[]).filter(o=>o.status!=='cancelled'&&o.status!=='received').length)}건`)}
    ${invKpiCard('발주 필요/임박',invFmtNum(rec.counts.orderNow)+' / '+invFmtNum(rec.counts.seasonalDue),`사계절 지금 발주 ${rec.counts.orderNow} · 계절 임박 ${rec.counts.seasonalDue}`,(rec.counts.orderNow+rec.counts.seasonalDue)?'bad':'')}
    ${invKpiCard('거래처 쏠림 경고',invFmtNum(rec.counts.concentrationWarnings),`임계값 ${invFmtPct(computed.settings.concentrationPct,0)} 이상`,rec.counts.concentrationWarnings?'warn':'')}
  </div>`;
  html+=`<div class="inv-card inv-current-controls">
    <div class="inv-toolbar">
      <input id="invCurrentSearch" class="inv-search" type="text" placeholder="품목코드 · 컬러 · 사이즈 · 품목명 검색" value="${invEscAttr(invState.ui.search)}" oninput="invOnCurrentSearch(this.value)">
      <select id="invCurrentFilter" onchange="invOnCurrentFilter(this.value)">
        ${[['all','전체'],['order','발주 필요·임박'],['concentration','쏠림 경고'],['negative','재고 음수'],['zero','품절(0)'],['seasonal','계절상품'],['allseason','사계절상품'],['activity','기초·입고·판매 있는 SKU']].map(([v,l])=>`<option value="${v}" ${invState.ui.filter===v?'selected':''}>${l}</option>`).join('')}
      </select>
      <button type="button" class="btn light inv-btn-sm" onclick="invExportCurrentStock()">현재고 엑셀 저장</button>
      <button type="button" class="btn light inv-btn-sm" onclick="invSwitchSubTab('packing')">패킹리스트(+)</button>
      <button type="button" class="btn light inv-btn-sm" onclick="invSwitchSubTab('base')">기초·매칭</button>
    </div>
    <div class="inv-muted inv-small">기준일 이후 판매 반영 <b>${invFmtNum(stock.filteredSalesCount)}행</b> (창고 ${invFmtNum(sW)}장 · 매장 ${invFmtNum(sS)}장) · 기준일 이전 제외 ${invFmtNum(stock.skippedBeforeBase)}행 · 매칭 안 됨 ${invFmtNum((stock.unmatched||[]).length)}종${(stock.unmatched||[]).length?` — <a href="javascript:void(0)" onclick="invSwitchSubTab('base')">매칭규칙에서 연결</a>`:''}</div>
    <div class="inv-hint inv-small">재고 수량은 <b>창고+매장 합산</b>, 판매량은 <b>창고 / 매장을 따로</b> 집계합니다. 현재고 = 기초 + 입고(+) − 판매(−) + 실사조정. 과거 시즌 판매 데이터는 이 계산에 전혀 섞이지 않습니다.</div>
  </div>
  <div id="invCurrentTableHost"></div>`;
  host.innerHTML=html;
  invRenderCurrentTable();
}
function invRenderCurrentTable(){
  const host=document.getElementById('invCurrentTableHost');
  if(!host)return;
  const computed=invGetComputed();
  const all=invGetFilteredRows(computed);
  const limit=Math.max(50,Number(invState.ui.rowLimit||400));
  const shown=all.slice(0,limit);
  let html='';
  if(!all.length){
    html=`<div class="inv-empty">조건에 맞는 재고 품목이 없습니다. <b>기초재고 · 매칭규칙</b>에서 기초재고를 넣거나 <b>패킹리스트(+)</b>에서 입고를 올려 보세요.</div>`;
  }else{
    html+=`<div class="inv-table-wrap inv-stock-wrap"><table class="inv-table inv-stock-table"><thead><tr>
      <th>품목코드</th><th>컬러</th><th>사이즈</th>
      <th class="inv-num">기초</th><th class="inv-num">입고(+)</th><th class="inv-num">판매(−)</th>
      <th class="inv-num">창고 판매</th><th class="inv-num">매장 판매</th>
      <th class="inv-num">실사조정</th><th class="inv-num">생산중</th><th class="inv-num">현재고</th><th>상태 · 발주</th>
    </tr></thead><tbody>`;
    for(const r of shown){
      const rec=r.rec||{};
      const badges=[];
      if(r.current<0)badges.push(invBadge('재고 음수','bad'));
      else if(r.current===0&&(r.base||r.inbound||r.sales||r.adjust||r.inProduction))badges.push(invBadge('품절','muted'));
      if(rec.type==='seasonal'){
        if(rec.urgency==='due')badges.push(invBadge(`${rec.seasonLabel} 발주 시기 지남`,'bad'));
        else if(rec.urgency==='soon')badges.push(invBadge(`${rec.seasonLabel} 발주 임박 D-${rec.dday}`,'bad'));
        else badges.push(invBadge(`${rec.seasonLabel} 발주 ${rec.orderYmd?invYmdToDash(rec.orderYmd):''}`,'muted'));
      }else if(rec.type==='allseason'&&rec.orderNow){
        badges.push(invBadge('지금 발주 필요','bad'));
      }
      if(rec.warnConcentration)badges.push(invBadge(`쏠림 ${invFmtPct(rec.sharePct,0)} · ${rec.topVendor}`,'warn'));
      if(r.inProduction>0)badges.push(invBadge(`생산중 ${invFmtNum(r.inProduction)}`,'info'));
      html+=`<tr class="${r.current<0?'inv-row-bad':''}">
        <td><b>${invEsc(r.style)}</b></td><td>${invEsc(r.color)}</td><td>${invEsc(r.size)}</td>
        <td class="inv-num">${invFmtNum(r.base)}</td>
        <td class="inv-num inv-pos">${r.inbound?invFmtNum(r.inbound):''}</td>
        <td class="inv-num inv-neg">${r.sales?invFmtNum(r.sales):''}</td>
        <td class="inv-num">${r.salesWarehouse?invFmtNum(r.salesWarehouse):''}</td>
        <td class="inv-num">${r.salesStore?invFmtNum(r.salesStore):''}</td>
        <td class="inv-num ${r.adjust<0?'inv-neg':(r.adjust>0?'inv-pos':'')}">${r.adjust?invFmtSigned(r.adjust):''}</td>
        <td class="inv-num">${r.inProduction?invFmtNum(r.inProduction):''}</td>
        <td class="inv-num inv-current-cell"><b>${invFmtNum(r.current)}</b></td>
        <td class="inv-status-cell">${badges.join(' ')||'<span class="inv-muted">—</span>'}</td>
      </tr>`;
    }
    html+=`</tbody></table></div>`;
    if(all.length>limit)html+=`<div class="inv-more"><span class="inv-muted">${invFmtNum(shown.length)} / ${invFmtNum(all.length)}개 표시</span> <button type="button" class="btn light inv-btn-sm" onclick="invCurrentShowMore()">더 보기 (+200)</button></div>`;
    html+=`<div class="inv-muted inv-small inv-table-note">총 ${invFmtNum(all.length)}개 SKU 표시 중 · 현재고 합계 ${invFmtNum(all.reduce((s,r)=>s+r.current,0))}장</div>`;
  }
  host.innerHTML=html;
}
let invSearchTimer=null;
function invOnCurrentSearch(v){
  invState.ui.search=v||'';
  invState.ui.rowLimit=400;
  if(invSearchTimer)clearTimeout(invSearchTimer);
  invSearchTimer=setTimeout(()=>{invSearchTimer=null;invRenderCurrentTable();},120);
}
function invOnCurrentFilter(v){
  invState.ui.filter=v||'all';
  invState.ui.rowLimit=400;
  invRenderCurrentTable();
}
function invCurrentShowMore(){
  invState.ui.rowLimit=Number(invState.ui.rowLimit||400)+200;
  invRenderCurrentTable();
}
function invExportCurrentStock(){
  try{
    const computed=invGetComputed();
    const rows=[[ '품목코드','컬러','사이즈','기초','입고(+)','판매(-)','창고 판매','매장 판매','실사조정','생산중','현재고','구분','발주 권장일/상태','추천수량(전체)','주요거래처','쏠림%','제외 추천수량' ]];
    for(const r of computed.rows.slice().sort((a,b)=>invCompareSku(a.key,b.key))){
      const rec=r.rec||{};
      rows.push([r.style,r.color,r.size,r.base,r.inbound,r.sales,r.salesWarehouse,r.salesStore,r.adjust,r.inProduction,r.current,
        rec.type==='seasonal'?`계절(${rec.seasonLabel})`:(rec.type==='allseason'?'사계절':''),
        rec.type==='seasonal'?`${rec.orderYmd||''} ${rec.urgency||''}`:(rec.orderNow?'지금 발주 필요':''),
        rec.recommendAll==null?'':rec.recommendAll,rec.topVendor||'',rec.sharePct?Number(rec.sharePct.toFixed(1)):'',rec.recommendExcl==null?'':rec.recommendExcl]);
    }
    const ws=XLSX.utils.aoa_to_sheet(rows);
    ws['!cols']=[{wch:12},{wch:12},{wch:7},{wch:8},{wch:9},{wch:9},{wch:9},{wch:9},{wch:9},{wch:8},{wch:9},{wch:12},{wch:20},{wch:12},{wch:16},{wch:8},{wch:12}];
    const wb=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb,ws,'현재고');
    XLSX.writeFile(wb,`재고관리_현재고_${invTodayYmd()}.xlsx`);
  }catch(e){invSetBanner('현재고 엑셀 저장 실패: '+(e.message||e),'bad');}
}

/* ── 기초재고 · 매칭규칙 · 판매연동 화면 ── */
function invHeaderIndex(row,aliases,containsOk=true){
  const texts=(row||[]).map(c=>invNormText(c).replace(/\s+/g,''));
  for(const a of aliases){const target=invNormText(a).replace(/\s+/g,'');const i=texts.findIndex(t=>t===target);if(i>=0)return i;}
  if(containsOk)for(const a of aliases){const target=invNormText(a).replace(/\s+/g,'');if(target.length<2)continue;const i=texts.findIndex(t=>t.includes(target));if(i>=0)return i;}
  return -1;
}
function invParseBaseWorkbook(wb){
  const out={rows:[],errors:[],sheetName:''};
  if(!wb||!Array.isArray(wb.SheetNames)){out.errors.push('엑셀 시트를 찾지 못했습니다.');return out;}
  for(const sh of wb.SheetNames){
    const aoa=invSheetAoa(wb,sh);
    for(let hi=0;hi<Math.min(aoa.length,30);hi++){
      const row=aoa[hi]||[];
      const styleCol=invHeaderIndex(row,['품목코드','STYLE','스타일','코드','CODE','품목명','품목']);
      const qtyCol=invHeaderIndex(row,['기초수량','기초재고','수량','QTY','기초']);
      const sizeCol=invHeaderIndex(row,['사이즈','SIZE','규격']);
      const colorCol=invHeaderIndex(row,['컬러','COLOR','색상']);
      if(styleCol<0||qtyCol<0||sizeCol<0||qtyCol===styleCol)continue;
      out.sheetName=sh;
      for(let i=hi+1;i<aoa.length;i++){
        const r=aoa[i]||[];
        const style=norm(r[styleCol]),sizeRaw=norm(r[sizeCol]);
        if(!style&&!sizeRaw)continue;
        const color=colorCol>=0?norm(r[colorCol]):'';
        const qty=num(r[qtyCol]);
        if(!style||!sizeRaw){out.errors.push(`${i+1}행: 품목코드/사이즈가 비어 있어 건너뜀 (${style||'?'} / ${sizeRaw||'?'})`);continue;}
        if(!Number.isFinite(qty)){out.errors.push(`${i+1}행: 수량이 숫자가 아님`);continue;}
        out.rows.push({key:invSkuKey(style,color,sizeRaw),style:invNormStyle(style),color:invNormColor(color),size:invNormSize(sizeRaw),qty});
      }
      return out;
    }
  }
  out.errors.push('헤더(품목코드 / 컬러 / 사이즈 / 기초수량)를 찾지 못했습니다.');
  return out;
}
function invOnBaseFileChange(input){
  const f=input&&input.files&&input.files[0];
  if(!f)return;
  invState.ui.baseStatus='기초재고 엑셀 읽는 중…';
  invRenderBasePanel();
  setTimeout(async()=>{
    try{
      const buf=await f.arrayBuffer();
      const wb=XLSX.read(new Uint8Array(buf),{type:'array'});
      const parsed=invParseBaseWorkbook(wb);
      parsed.fileName=f.name;
      invState.ui.basePreview=parsed.rows.length?parsed:null;
      invState.ui.baseStatus=`${f.name}: ${parsed.rows.length}개 행 · 합계 ${invFmtNum(parsed.rows.reduce((s,r)=>s+r.qty,0))}장`+(parsed.errors.length?` · 경고 ${parsed.errors.length}건`:'');
    }catch(e){
      invState.ui.basePreview=null;
      invState.ui.baseStatus='';
      invSetBanner('기초재고 엑셀을 읽지 못했습니다: '+(e.message||e),'bad');
    }
    invRenderBasePanel();
  },30);
}
async function invApplyBasePreview(){
  const pv=invState.ui.basePreview;
  if(!pv||!pv.rows.length)return;
  try{
    const replaceAll=!!(document.getElementById('invBaseReplaceAll')&&document.getElementById('invBaseReplaceAll').checked);
    const rows=pv.rows.slice();
    const changedItems=[];
    if(replaceAll){
      invState.base=new Map();
    }
    const entries=[];
    for(const r of rows){
      if(r.qty===0&&!replaceAll){
        invState.base.delete(r.key);
        entries.push({key:r.key,qty:0});
      }else if(r.qty===0){
        /* 교체 모드에서 0은 없는 것으로 */
      }else{
        const entry={key:r.key,qty:r.qty,updatedAtMs:Date.now()};
        invState.base.set(r.key,entry);
        entries.push(entry);
      }
      if(!invState.items.has(r.key)){
        const item=invMakeItem(r.style,r.color,r.size);
        invState.items.set(r.key,item);changedItems.push(item);
      }
    }
    await invPersistBaseEntries(entries,[]);
    if(changedItems.length)await invPersistItems(changedItems);
    invState.ui.basePreview=null;
    invState.ui.baseStatus=`✓ 기초재고 ${rows.length}개 항목 반영 완료 (합계 ${invFmtNum(rows.reduce((s,r)=>s+r.qty,0))}장)`;
    invClearBanner();
  }catch(e){invSetBanner('기초재고 반영 실패: '+(e.message||e),'bad');}
  invRenderBasePanel();
}
function invDownloadBaseTemplate(){
  const rows=[['품목코드','컬러','사이즈','기초수량'],['B-S1','BLACK','S',0],['AR-2944','CHARCOAL','32',0]];
  const ws=XLSX.utils.aoa_to_sheet(rows);
  ws['!cols']=[{wch:14},{wch:14},{wch:8},{wch:10}];
  const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,ws,'기초재고');
  XLSX.writeFile(wb,'재고관리_기초재고_양식.xlsx');
}
async function invSetBaseDate(v){
  invState.settings.baseDate=norm(v);
  try{await invSaveSettings();invState.ui.baseStatus=`기준일 저장 완료 — ${v||'미설정'}`;invClearBanner();}
  catch(e){invSetBanner('기준일 저장 실패: '+(e.message||e),'bad');}
  invRenderBasePanel();
}
async function invSaveBaseEdits(){
  const inputs=[...document.querySelectorAll('[data-inv-base-key]')];
  if(!inputs.length)return;
  const entries=[];const newItems=[];
  for(const inp of inputs){
    const key=inp.dataset.invBaseKey;
    const qty=num(inp.value);
    const old=invState.base.get(key);
    const oldQty=old?Number(old.qty||0):0;
    if(qty===oldQty&&!(qty===0&&!old))continue;
    if(qty>0){
      const p=invParseKey(key);
      invState.base.set(key,{key,qty,updatedAtMs:Date.now()});
      entries.push({key,qty});
      if(!invState.items.has(key)){const item=invMakeItem(p.style,p.color,p.size);invState.items.set(key,item);newItems.push(item);}
    }else{
      invState.base.delete(key);
      entries.push({key,qty:0});
    }
  }
  if(!entries.length){invState.ui.baseStatus='변경된 기초수량이 없습니다.';invRenderBasePanel();return;}
  try{
    await invPersistBaseEntries(entries,[]);
    if(newItems.length)await invPersistItems(newItems);
    invState.ui.baseStatus=`✓ 기초수량 ${entries.length}건 저장 완료`;
    invClearBanner();
  }catch(e){invSetBanner('기초수량 저장 실패: '+(e.message||e),'bad');}
  invRenderBasePanel();
}
async function invAddBaseRow(){
  const style=norm(document.getElementById('invAddBaseStyle')?.value);
  const color=norm(document.getElementById('invAddBaseColor')?.value);
  const size=norm(document.getElementById('invAddBaseSize')?.value);
  const qty=num(document.getElementById('invAddBaseQty')?.value);
  if(!style||!size){invState.ui.baseStatus='품목코드와 사이즈를 입력해 주세요.';invRenderBasePanel();return;}
  const key=invSkuKey(style,color,size);
  try{
    invState.base.set(key,{key,qty,updatedAtMs:Date.now()});
    const entries=[{key,qty}];
    let itemChanged=false;
    if(!invState.items.has(key)){const item=invMakeItem(style,color,size);invState.items.set(key,item);await invPersistItems([item]);itemChanged=true;}
    await invPersistBaseEntries(entries,[]);
    invState.ui.baseStatus=`✓ ${invKeyLabel(key)} 기초수량 ${invFmtNum(qty)}장 저장 완료`;
    invClearBanner();
  }catch(e){invSetBanner('기초 품목 추가 실패: '+(e.message||e),'bad');}
  invRenderBasePanel();
}
async function invDeleteBaseRow(key){
  if(!key)return;
  try{
    invState.base.delete(key);
    await invPersistBaseEntries([], [key]);
    invState.ui.baseStatus=`${invKeyLabel(key)} 기초재고를 0으로 지웠습니다.`;
  }catch(e){invSetBanner('기초재고 삭제 실패: '+(e.message||e),'bad');}
  invRenderBasePanel();
}
async function invSaveMatchRuleFromForm(){
  const name=norm(document.getElementById('invRuleName')?.value);
  const saleColor=norm(document.getElementById('invRuleSaleColor')?.value);
  const saleSize=norm(document.getElementById('invRuleSaleSize')?.value);
  const style=norm(document.getElementById('invRuleStyle')?.value);
  const color=norm(document.getElementById('invRuleColor')?.value);
  const size=norm(document.getElementById('invRuleSize')?.value);
  if(!name||!style){invState.ui.ruleStatus='판매 품목명과 대상 품목코드는 꼭 입력해 주세요.';invRenderBasePanel();return;}
  await invSaveMatchRuleObject({saleItemName:name,saleColor,saleSize,targetStyle:style,targetColor:color,targetSize:size,note:'직접 등록'});
  const inputs=['invRuleName','invRuleSaleColor','invRuleSaleSize','invRuleStyle','invRuleColor','invRuleSize'];
  for(const id of inputs){const el=document.getElementById(id);if(el)el.value='';}
}
async function invSaveMatchRuleObject(obj){
  try{
    const id='MR_'+simpleHash(`${invNormText(obj.saleItemName)}|${obj.saleColor||''}|${obj.saleSize||''}|${obj.targetStyle}|${obj.targetColor||''}|${obj.targetSize||''}`);
    const rule={id,saleItemName:norm(obj.saleItemName),saleColor:norm(obj.saleColor||'').toUpperCase(),saleSize:norm(obj.saleSize||'').toUpperCase(),targetStyle:invNormStyle(obj.targetStyle),targetColor:invNormColor(obj.targetColor||''),targetSize:invNormSize(obj.targetSize||''),note:obj.note||'',createdAtMs:Date.now()};
    const i=invState.matchRules.findIndex(r=>r.id===id);
    if(i>=0)invState.matchRules[i]=rule;else invState.matchRules.unshift(rule);
    await invPersistMatchRule(rule);
    /* 규칙이 새 품목을 가리키면 품목 마스터에 등록해 둔다 */
    if(rule.targetStyle&&rule.targetColor&&rule.targetSize&&!invState.items.has(invSkuKey(rule.targetStyle,rule.targetColor,rule.targetSize))){
      const item=invMakeItem(rule.targetStyle,rule.targetColor,rule.targetSize);
      invState.items.set(item.key,item);await invPersistItems([item]);
    }
    invState.ui.ruleStatus=`✓ 매칭 규칙 저장 — "${rule.saleItemName}" → ${invKeyLabel(invSkuKey(rule.targetStyle,rule.targetColor||'?',rule.targetSize||'?'))}`;
    invClearBanner();
  }catch(e){invSetBanner('매칭 규칙 저장 실패: '+(e.message||e),'bad');}
  invRenderBasePanel();
}
async function invDeleteMatchRuleById(id){
  const rule=invState.matchRules.find(r=>r.id===id);
  if(!rule)return;
  try{
    invState.matchRules=invState.matchRules.filter(r=>r.id!==id);
    await invDeleteMatchRule(id);
    invState.ui.ruleStatus=`매칭 규칙 삭제 — "${rule.saleItemName}"`;
  }catch(e){invSetBanner('매칭 규칙 삭제 실패: '+(e.message||e),'bad');}
  invRenderBasePanel();
}
function invRenderBasePanel(){
  const host=document.getElementById('invPanelBase');
  if(!host)return;
  const computed=invGetComputed();
  const baseDate=invDashToYmd(invState.settings.baseDate);
  const pv=invState.ui.basePreview;
  const catalogStyles=invCatalogStyles();
  let html='';
  /* 기준일 */
  html+=`<div class="inv-card"><div class="inv-card-head"><h3>기초재고 기준일</h3><span class="inv-chip">기초재고가 시작되는 날</span></div>
    <p class="inv-hint">이 기준일(당일 포함) 이후 날짜의 판매 데이터만 재고에서 차감합니다. 기초재고 수량은 기준일 시점의 창고+매장 합산 실물입니다.</p>
    <div class="inv-toolbar"><label class="inv-field"><small>기준일</small><input type="date" id="invBaseDate" value="${invEscAttr(invYmdToDash(baseDate))}" onchange="invSetBaseDate(this.value)"></label>
    <span class="inv-muted inv-small">${baseDate?`현재 기준: ${invYmdToDash(baseDate)} 이후 판매 차감`:'기준일을 정하면 기준일 이전 판매는 자동 제외됩니다.'}</span></div>
    ${invState.ui.baseStatus?`<div class="inv-inline-status">${invEsc(invState.ui.baseStatus)}</div>`:''}
  </div>`;
  /* 엑셀 업로드 */
  html+=`<div class="inv-card"><div class="inv-card-head"><h3>기초재고 엑셀 일괄 업로드</h3><span class="inv-chip">품목코드 · 컬러 · 사이즈 · 기초수량</span></div>
    <p class="inv-hint">엑셀 첫 시트에서 헤더(품목코드/STYLE, 컬러, 사이즈, 기초수량/수량)를 찾아 읽습니다. 업로드 후 미리보기를 확인하고 반영하세요.</p>
    <div class="inv-toolbar">
      <input id="invBaseFile" type="file" accept=".xlsx,.xls" onchange="invOnBaseFileChange(this)">
      <button type="button" class="btn light inv-btn-sm" onclick="invDownloadBaseTemplate()">기초재고 양식 다운로드</button>
      <label class="inv-check"><input type="checkbox" id="invBaseReplaceAll"> 기존 기초재고 전체 교체</label>
    </div>`;
  if(pv){
    html+=`<div class="inv-subbox"><h4>업로드 미리보기 — ${pv.rows.length}개 항목 · 합계 ${invFmtNum(pv.rows.reduce((s,r)=>s+r.qty,0))}장</h4>
      ${pv.errors.length?`<div class="inv-alert warn">${invEsc(pv.errors.slice(0,10).join(' / '))}${pv.errors.length>10?` 외 ${pv.errors.length-10}건`:''}</div>`:''}
      <div class="inv-table-wrap inv-small-table"><table class="inv-table"><thead><tr><th>품목코드</th><th>컬러</th><th>사이즈</th><th class="inv-num">기초수량</th></tr></thead><tbody>
      ${pv.rows.slice(0,80).map(r=>`<tr><td><b>${invEsc(r.style)}</b></td><td>${invEsc(r.color)}</td><td>${invEsc(r.size)}</td><td class="inv-num">${invFmtNum(r.qty)}</td></tr>`).join('')}
      </tbody></table></div>${pv.rows.length>80?`<div class="inv-muted inv-small">앞 80개만 표시 (전체 ${pv.rows.length}개)</div>`:''}
      <div class="inv-actions"><button type="button" class="btn" onclick="invApplyBasePreview()">기초재고에 반영</button>
      <button type="button" class="btn light" onclick="invState.ui.basePreview=null;invRenderBasePanel()">미리보기 닫기</button></div></div>`;
  }
  html+=`</div>`;
  /* 직접 입력/수정 */
  const baseRows=[...invState.base.values()].slice().sort((a,b)=>invCompareSku(a.key,b.key));
  html+=`<div class="inv-card"><div class="inv-card-head"><h3>기초재고 직접 입력 · 수정</h3><span class="inv-chip">${baseRows.length}개 품목</span></div>
    <div class="inv-table-wrap inv-base-wrap"><table class="inv-table"><thead><tr><th>품목코드</th><th>컬러</th><th>사이즈</th><th class="inv-num">기초수량</th><th>관리</th></tr></thead><tbody>
    ${baseRows.length?baseRows.map(b=>{const p=invParseKey(b.key);return `<tr><td><b>${invEsc(p.style)}</b></td><td>${invEsc(p.color)}</td><td>${invEsc(p.size)}</td><td class="inv-num"><input class="inv-num-input" type="number" min="0" step="1" value="${Number(b.qty||0)}" data-inv-base-key="${invEscAttr(b.key)}"></td><td><button type="button" class="btn danger inv-btn-sm" onclick="this.closest('tr');invDeleteBaseRowByBtn(this)" data-inv-base-del="${invEscAttr(b.key)}">0으로 지우기</button></td></tr>`;}).join(''):`<tr><td colspan="5" class="inv-empty-cell">아직 기초재고가 없습니다. 아래에서 품목을 추가하거나 엑셀로 올려 보세요.</td></tr>`}
    </tbody></table></div>
    <div class="inv-toolbar inv-add-row">
      <input id="invAddBaseStyle" type="text" placeholder="품목코드 (예: B-S1)" list="invStyleList">
      <input id="invAddBaseColor" type="text" placeholder="컬러 (예: BLACK)">
      <input id="invAddBaseSize" type="text" placeholder="사이즈 (예: S / 52)">
      <input id="invAddBaseQty" type="number" min="0" step="1" placeholder="기초수량" style="width:110px">
      <button type="button" class="btn inv-btn-sm" onclick="invAddBaseRow()">기초 품목 추가</button>
      <button type="button" class="btn light inv-btn-sm" onclick="invSaveBaseEdits()">변경된 기초수량 저장</button>
    </div>
    <datalist id="invStyleList">${catalogStyles.map(s=>`<option value="${invEscAttr(s)}"></option>`).join('')}</datalist>
  </div>`;
  /* 매칭 규칙 */
  html+=`<div class="inv-card"><div class="inv-card-head"><h3>품목 매칭 규칙 <span class="inv-chip">예외용</span></h3><span class="inv-chip">${invState.matchRules.length}개</span></div>
    <p class="inv-hint">기본은 <b>동일 품목명 자동 연결</b>입니다. 판매 품목명이 패킹리스트 코드와 다를 때만 여기에 묶어 주세요. (패킹리스트 코드/이름 ↔ 판매 품목명)</p>
    <div class="inv-toolbar inv-rule-form">
      <input id="invRuleName" type="text" placeholder="판매 품목명 (예: 비니블랙)">
      <input id="invRuleSaleColor" type="text" placeholder="판매 컬러(선택)" style="width:120px">
      <input id="invRuleSaleSize" type="text" placeholder="판매 사이즈(선택)" style="width:120px">
      <span class="inv-arrow">→</span>
      <input id="invRuleStyle" type="text" placeholder="대상 품목코드 (예: B-S1)" list="invStyleList">
      <input id="invRuleColor" type="text" placeholder="대상 컬러 (예: BLACK)" style="width:140px">
      <input id="invRuleSize" type="text" placeholder="대상 사이즈(비우면 판매 사이즈)" style="width:190px">
      <button type="button" class="btn inv-btn-sm" onclick="invSaveMatchRuleFromForm()">규칙 저장</button>
    </div>
    ${invState.ui.ruleStatus?`<div class="inv-inline-status">${invEsc(invState.ui.ruleStatus)}</div>`:''}
    <div class="inv-table-wrap inv-small-table"><table class="inv-table"><thead><tr><th>판매 품목명</th><th>판매 컬러</th><th>판매 사이즈</th><th></th><th>대상 품목코드</th><th>대상 컬러</th><th>대상 사이즈</th><th>메모</th><th>관리</th></tr></thead><tbody>
    ${invState.matchRules.length?invState.matchRules.map(r=>`<tr><td><b>${invEsc(r.saleItemName)}</b></td><td>${invEsc(r.saleColor||'')}</td><td>${invEsc(r.saleSize||'')}</td><td>→</td><td><b>${invEsc(r.targetStyle)}</b></td><td>${invEsc(r.targetColor||'')}</td><td>${invEsc(r.targetSize||'')||'(유지)'}</td><td>${invEsc(r.note||'')}</td><td><button type="button" class="btn danger inv-btn-sm" onclick="invDeleteMatchRuleById('${invEscAttr(r.id)}')">삭제</button></td></tr>`).join(''):`<tr><td colspan="9" class="inv-empty-cell">저장된 예외 매칭 규칙이 없습니다. 동일 품목명은 자동으로 연결됩니다.</td></tr>`}
    </tbody></table></div>
  </div>`;
  /* 판매 데이터 연동 */
  const batches=invState.salesBatches||[];
  const unmatched=computed.stock.unmatched||[];
  invState.ui._unmatchedCache=unmatched;
  const salesMatched=(computed.stock.matchedSales||[]).filter(x=>x.deducted!==false);
  const smW=salesMatched.filter(x=>x.loc==='warehouse').reduce((s,x)=>s+x.qty,0);
  const smS=salesMatched.filter(x=>x.loc==='store').reduce((s,x)=>s+x.qty,0);
  html+=`<div class="inv-card"><div class="inv-card-head"><h3>현재 판매 데이터 연동 <span class="inv-plus">(−)</span></h3><span class="inv-chip">기준일 이후만 차감</span></div>
    <p class="inv-hint">기존 <b>매출변환</b>에서 올린 판매 데이터를 불러와 <b>기준일 이후</b> 날짜만 품목·컬러·사이즈별로 재고에서 차감합니다. 판매량은 창고/매장을 따로 집계합니다. 알자나 판매내역 엑셀(또는 이카운트 판매입력 파일)을 직접 올려도 됩니다.</p>
    <div class="inv-toolbar">
      <button type="button" class="btn inv-btn-sm" onclick="invSyncSalesFromJobs()" ${invState.ui.salesSyncBusy?'disabled':''}>매출변환 판매 불러오기</button>
      <label class="btn light inv-btn-sm inv-file-label">판매 엑셀 직접 업로드<input id="invSalesFile" type="file" accept=".xlsx,.xls" multiple onchange="invOnSalesFilesChange(this)"></label>
      <span class="inv-muted inv-small">불러온 판매 ${invFmtNum(salesMatched.length)}행 · 창고 ${invFmtNum(smW)}장 · 매장 ${invFmtNum(smS)}장 · 기준일 이전 제외 ${invFmtNum(computed.stock.skippedBeforeBase)}행</span>
    </div>
    ${invState.ui.salesSyncStatus?`<div class="inv-inline-status ${invState.ui.salesSyncBusy?'busy':''}">${invEsc(invState.ui.salesSyncStatus)}</div>`:''}
    <div class="inv-subbox"><h4>불러온 판매 배치 (${batches.length}건)</h4>
    ${batches.length?`<div class="inv-table-wrap inv-small-table"><table class="inv-table"><thead><tr><th>출처</th><th>파일/작업</th><th>기간</th><th class="inv-num">행</th><th class="inv-num">수량 합</th><th>불러온 시각</th><th>관리</th></tr></thead><tbody>
      ${batches.map(b=>`<tr><td>${invEsc(b.source||'')}</td><td>${invEsc(b.fileName||b.jobName||'')}</td><td>${invEsc(invYmdToDash(b.periodStart)||'—')} ~ ${invEsc(invYmdToDash(b.periodEnd)||'—')}</td><td class="inv-num">${invFmtNum(b.rowCount)}</td><td class="inv-num">${invFmtNum(b.totalQty)}</td><td>${b.importedAtMs?invEsc(new Date(b.importedAtMs).toLocaleString('ko-KR')):'—'}</td><td><button type="button" class="btn danger inv-btn-sm" onclick="invDeleteSalesBatchConfirm('${invEscAttr(b.id)}')">삭제</button></td></tr>`).join('')}
    </tbody></table></div>`:`<div class="inv-empty">아직 불러온 판매 데이터가 없습니다. “매출변환 판매 불러오기”를 누르거나 판매 엑셀을 올려 보세요.</div>`}
    </div>
    <div class="inv-subbox"><h4>매칭 안 된 판매 품목 (${unmatched.length}종)</h4>
    <p class="inv-hint inv-small">판매 품목명이 재고 SKU와 자동으로 이어지지 않은 줄입니다. 아래에서 대상 품목·컬러·사이즈를 지정해 규칙으로 저장하면 바로 재고 차감에 반영됩니다.</p>
    ${unmatched.length?`<div class="inv-table-wrap inv-small-table"><table class="inv-table"><thead><tr><th>판매 품목명</th><th>판매 컬러</th><th>판매 사이즈</th><th class="inv-num">수량</th><th class="inv-num">창고</th><th class="inv-num">매장</th><th>대상 품목코드</th><th>대상 컬러</th><th>대상 사이즈</th><th>관리</th></tr></thead><tbody>
      ${unmatched.map((u,i)=>`<tr><td><b>${invEsc(u.name)}</b></td><td>${invEsc(u.color)}</td><td>${invEsc(u.size)}</td><td class="inv-num">${invFmtNum(u.qty)}</td><td class="inv-num">${invFmtNum(u.qtyWarehouse)}</td><td class="inv-num">${invFmtNum(u.qtyStore)}</td>
        <td><input id="invUnmStyle_${i}" type="text" list="invStyleList" placeholder="예: B-S1"></td>
        <td><input id="invUnmColor_${i}" type="text" placeholder="컬러" value="${invEscAttr(u.color||'')}"></td>
        <td><input id="invUnmSize_${i}" type="text" placeholder="사이즈" value="${invEscAttr(u.size||'')}"></td>
        <td><button type="button" class="btn inv-btn-sm" onclick="invCreateRuleFromUnmatched(${i})">규칙 저장</button></td></tr>`).join('')}
    </tbody></table></div>`:`<div class="inv-empty">매칭 안 된 판매 품목이 없습니다.</div>`}
    </div>
  </div>`;
  host.innerHTML=html;
}
function invDeleteBaseRowByBtn(btn){
  const key=btn&&btn.dataset?btn.dataset.invBaseDel:'';
  if(key)invDeleteBaseRow(key);
}
function invCreateRuleFromUnmatched(idx){
  const u=(invState.ui._unmatchedCache||[])[idx];
  if(!u){return;}
  const style=norm(document.getElementById(`invUnmStyle_${idx}`)?.value);
  const color=norm(document.getElementById(`invUnmColor_${idx}`)?.value);
  const size=norm(document.getElementById(`invUnmSize_${idx}`)?.value);
  if(!style){invState.ui.ruleStatus='대상 품목코드를 입력해 주세요.';invRenderBasePanel();return;}
  invSaveMatchRuleObject({saleItemName:u.name,saleColor:u.color||'',saleSize:u.size||'',targetStyle:style,targetColor:color||u.color||'',targetSize:size||u.size||'',note:'매칭 안 된 판매에서 등록'});
}

/* 현재 판매 데이터(매출변환 · 파일 업로드) 파싱 */
function invIsSalesHeader(row){
  const texts=(row||[]).map(c=>invNormText(c).replace(/\s+/g,''));
  const hasDate=texts.some(t=>t==='일자'||t==='날짜'||t==='판매일'||t==='DATE'||t==='일자(YMD)');
  const hasItem=texts.some(t=>t==='상품명'||t==='품목명'||t==='품목코드'||t==='STYLE'||t==='품목');
  const hasQty=texts.some(t=>t==='수량'||t==='QTY'||t==='QUANTITY');
  return hasDate&&hasItem&&hasQty;
}
function invFindSalesHeaderRow(aoa){
  for(let i=0;i<Math.min(aoa.length,40);i++){
    if(invIsSalesHeader(aoa[i]))return i;
  }
  return -1;
}
function invSalesColsFromHeader(row){
  const texts=(row||[]).map(c=>invNormText(c).replace(/\s+/g,''));
  const find=(aliases,contains=true)=>{
    for(const a of aliases){const t=invNormText(a).replace(/\s+/g,'');const i=texts.findIndex(x=>x===t);if(i>=0)return i;}
    if(contains)for(const a of aliases){const t=invNormText(a).replace(/\s+/g,'');const i=texts.findIndex(x=>x.includes(t));if(i>=0)return i;}
    return -1;
  };
  return {
    date:find(['일자','판매일','날짜','DATE']),
    kind:find(['구분','거래유형'],false),
    name:find(['상품명','품목명','품목코드','STYLE','품목']),
    color:find(['컬러','색상','COLOR']),
    size:find(['치수','규격','사이즈','SIZE']),
    qty:find(['수량','QTY','QUANTITY']),
    cust:find(['거래처명','거래처','판매처','받는곳','고객']),
    custCode:find(['거래처코드'],false),
    loc:find(['출하창고','창고/매장','매장/창고'],false),
    giver:find(['주는곳','주는처','출고처'],false)
  };
}
function invSalesRowLoc(row,cols,opts){
  const locText=cols.loc>=0?norm(row[cols.loc]):'';
  if(/매장|store/i.test(locText))return 'store';
  if(/창고|warehouse/i.test(locText))return 'warehouse';
  const giver=cols.giver>=0?norm(row[cols.giver]):'';
  if(giver.includes('아도라진')||giver.includes('매장'))return 'store';
  if(giver.includes('아도라블')||giver.includes('창고'))return 'warehouse';
  const hint=norm(opts&&opts.locHint||'');
  if(hint==='store'||hint==='warehouse')return hint;
  const fname=norm(opts&&opts.fileName||'');
  if(fname.includes('매장'))return 'store';
  if(fname.includes('창고'))return 'warehouse';
  return 'warehouse';
}
function invParseSalesWorkbook(wb,opts={}){
  const out={records:[],errors:[],usedSheets:[]};
  if(!wb||!Array.isArray(wb.SheetNames)){out.errors.push('엑셀 시트를 찾지 못했습니다.');return out;}
  for(const sh of wb.SheetNames){
    const aoa=invSheetAoa(wb,sh);
    if(!aoa.length)continue;
    const hi=invFindSalesHeaderRow(aoa);
    if(hi<0)continue;
    const cols=invSalesColsFromHeader(aoa[hi]);
    if(cols.date<0||cols.name<0||cols.qty<0)continue;
    /* 파일명/시트명 힌트: 시트명에 매장/창고가 있으면 locHint로 */
    const sheetHint=/매장|store/i.test(sh)?'store':(/창고|warehouse/i.test(sh)?'warehouse':'');
    let count=0;
    for(let i=hi+1;i<aoa.length;i++){
      const row=aoa[i]||[];
      const name=norm(row[cols.name]);
      if(!name)continue;
      const d=invParseDateCell(row[cols.date]);
      if(!d)continue;
      const qtyRaw=num(row[cols.qty]);
      if(!qtyRaw)continue;
      const kind=cols.kind>=0?norm(row[cols.kind]):'';
      let qty=qtyRaw;
      if(/반품|취소|반출/.test(kind))qty=-Math.abs(qty);
      else if(/판매|출고/.test(kind))qty=Math.abs(qty);
      if(name==='부가세')continue;
      const loc=invSalesRowLoc(row,cols,{fileName:opts.fileName,sheetName:sh,locHint:sheetHint});
      let cust='';
      if(cols.cust>=0)cust=norm(row[cols.cust]);
      if(!cust&&cols.custCode>=0)cust=norm(row[cols.custCode]);
      const color=cols.color>=0?norm(row[cols.color]):'';
      const size=cols.size>=0?norm(row[cols.size]):'';
      out.records.push({d,loc,name,color,size,qty,cust:norm(cust)});
      count++;
    }
    if(count)out.usedSheets.push(`${sh}(${count}행)`);
  }
  if(!out.records.length)out.errors.push('판매 데이터 헤더(일자·상품명/품목명·수량)를 찾지 못했습니다.');
  return out;
}
function invAggregateSalesByKey(records){
  const map=new Map();
  for(const r of records){
    const k=`${r.d}|${r.loc}|${invNormText(r.name)}|${invNormColor(r.color)}|${invNormSize(r.size)}|${invNormText(r.cust)}`;
    if(!map.has(k))map.set(k,{d:r.d,loc:r.loc,name:norm(r.name),color:norm(r.color),size:norm(r.size),qty:0,cust:norm(r.cust)});
    map.get(k).qty+=Number(r.qty||0);
  }
  return [...map.values()].filter(x=>x.qty!==0);
}
function invBuildSalesBatchMeta(id,source,fileName,records,extra={}){
  const dates=records.map(r=>r.d).filter(Boolean).sort();
  return {
    id,source,fileName:fileName||'',jobName:extra.jobName||'',jobId:extra.jobId||'',
    importedAtMs:Date.now(),periodStart:dates[0]||'',periodEnd:dates[dates.length-1]||'',
    rowCount:records.length,totalQty:records.reduce((s,r)=>s+Number(r.qty||0),0),
    ...extra
  };
}
async function invOnSalesFilesChange(input){
  const files=[...(input&&input.files||[])];
  if(!files.length)return;
  invState.ui.salesSyncBusy=true;
  invState.ui.salesSyncStatus=`판매 엑셀 ${files.length}개 읽는 중…`;
  invRenderBasePanel();
  try{
    const added=[];const skipped=[];
    for(const f of files){
      const buf=await f.arrayBuffer();
      const wb=XLSX.read(new Uint8Array(buf),{type:'array'});
      const parsed=invParseSalesWorkbook(wb,{fileName:f.name});
      if(!parsed.records.length){skipped.push(`${f.name}: ${parsed.errors.join(', ')||'판매 행 없음'}`);continue;}
      const records=invAggregateSalesByKey(parsed.records);
      const id='sales_file_'+simpleHash(`${f.name}|${f.size}|${f.lastModified}`);
      const meta=invBuildSalesBatchMeta(id,'manual',f.name,records,{});
      const old=i=>invState.salesBatches.find(x=>x.id===id);
      if(old(id)){
        invState.salesBatches=invState.salesBatches.filter(x=>x.id!==id);
        invState.salesRowsByBatch.delete(id);
      }
      invState.salesBatches.unshift(meta);invState.salesRowsByBatch.set(id,records);
      invRebuildSalesFlat();invState.salesRowsLoaded=true;
      await invSaveSalesBatch(meta,records);
      added.push(`${f.name} ${records.length}행`);
    }
    invState.ui.salesSyncStatus=`✓ 판매 엑셀 반영 — ${added.join(' · ')||'없음'}${skipped.length?` · 건너뜀: ${skipped.join(' / ')}`:''}`;
    invClearBanner();
  }catch(e){
    invState.ui.salesSyncStatus='';
    invSetBanner('판매 엑셀을 읽지 못했습니다: '+(e.message||e),'bad');
  }finally{invState.ui.salesSyncBusy=false;invRenderBasePanel();}
}
async function invSyncSalesFromJobs(){
  if(invState.ui.salesSyncBusy)return;
  invState.ui.salesSyncBusy=true;
  invState.ui.salesSyncStatus='매출변환 판매 데이터 불러오는 중…';
  invRenderBasePanel();
  try{
    const baseDate=invDashToYmd(invState.settings.baseDate);
    const batches=[];
    /* 1) 이 브라우저에 저장된 매출변환 작업(IndexedDB) — 원본 장끼 파일이 있으면 그대로 파싱 */
    let localJobs=[];
    try{if(typeof localGetAllJobs==='function')localJobs=await localGetAllJobs();}catch(e){console.warn('로컬 매출변환 작업 조회 실패',e);}
    for(const job of localJobs){
      if(!job||!job.id)continue;
      const meta=job.state&&job.state.meta||{};
      const summary=(job.state&&job.state.salesSummary)||job.salesSummary||[];
      if(baseDate&&summary.length&&summary.every(s=>invDashToYmd(s.date)&&invDashToYmd(s.date)<baseDate))continue;
      const files=[...(job.files&&job.files.jangki||[])];
      let records=[];
      let sourceLabel='매출변환(로컬 원본)';
      if(files.length){
        for(const f of files){
          try{
            const buf=await f.arrayBuffer();
            const wb=XLSX.read(new Uint8Array(buf),{type:'array'});
            const parsed=invParseSalesWorkbook(wb,{fileName:f.name||''});
            records.push(...parsed.records);
          }catch(e){console.warn('매출변환 원본 파일 파싱 실패',f.name,e);}
        }
      }else{
        sourceLabel='매출변환(저장된 판매행)';
        const rows=(job.state&&job.state.salesRows)||[];
        const rowMeta=(job.state&&job.state.salesRowMeta)||[];
        for(let i=0;i<rows.length;i++){
          const r=rows[i]||[];const m=rowMeta[i]||{};
          const d=invParseDateCell(r[0]);
          if(!d)continue;
          const qty=Number(r[11]||0);if(!qty)continue;
          records.push({d,loc:m.loc==='store'?'store':'warehouse',name:norm(r[8]),color:'',size:norm(r[10]),qty,cust:norm(m.cust||r[2])});
        }
      }
      if(!records.length)continue;
      const agg=invAggregateSalesByKey(records);
      const id='sales_localjob_'+simpleHash(String(job.id));
      const bmeta=invBuildSalesBatchMeta(id,sourceLabel,job.name||meta.customerFileName||job.id,agg,{jobId:job.id,jobName:job.name||''});
      batches.push({meta:bmeta,rows:agg});
    }
    /* 2) Firebase에 저장된 매출변환 작업 — 로컬에 없는 작업은 원본 장끼 파일을 내려받아 파싱 */
    if(typeof user!=='undefined'&&user&&typeof getAllCloudJobs==='function'){
      try{
        const cloudJobs=await getAllCloudJobs();
        const localIds=new Set(batches.map(b=>b.meta.jobId).filter(Boolean));
        for(const job of cloudJobs){
          if(!job||!job.id||localIds.has(job.id))continue;
          const summary=job.salesSummary||[];
          if(baseDate&&summary.length&&summary.every(s=>invDashToYmd(s.date)&&invDashToYmd(s.date)<baseDate))continue;
          const refs=(job.fileRefs||[]).filter(r=>r.kind==='jangki');
          if(!refs.length)continue;
          invState.ui.salesSyncStatus=`Firebase 작업 "${job.name||job.id}" 원본 불러오는 중…`;
          const records=[];
          for(const ref of refs){
            try{
              const f=await downloadJobFile(job.id,ref);
              const buf=await f.arrayBuffer();
              const wb=XLSX.read(new Uint8Array(buf),{type:'array'});
              const parsed=invParseSalesWorkbook(wb,{fileName:ref.name||f.name||''});
              records.push(...parsed.records);
            }catch(e){console.warn('Firebase 매출변환 파일 파싱 실패',job.id,ref.name,e);}
          }
          if(!records.length)continue;
          const agg=invAggregateSalesByKey(records);
          const id='sales_cloudjob_'+simpleHash(String(job.id));
          const bmeta=invBuildSalesBatchMeta(id,'매출변환(Firebase 원본)',job.name||job.id,agg,{jobId:job.id,jobName:job.name||''});
          batches.push({meta:bmeta,rows:agg});
        }
      }catch(e){console.warn('Firebase 매출변환 작업 조회 실패',e);}
    }
    /* 저장(같은 작업 id는 교체) */
    for(const b of batches){
      if(invState.salesBatches.some(x=>x.id===b.meta.id)){
        invState.salesBatches=invState.salesBatches.filter(x=>x.id!==b.meta.id);
        invState.salesRowsByBatch.delete(b.meta.id);
      }
      invState.salesBatches.unshift(b.meta);invState.salesRowsByBatch.set(b.meta.id,b.rows);
      invRebuildSalesFlat();invState.salesRowsLoaded=true;
      await invSaveSalesBatch(b.meta,b.rows);
    }
    const totalRows=batches.reduce((s,b)=>s+b.rows.length,0);
    const totalQty=batches.reduce((s,b)=>s+b.meta.totalQty,0);
    invState.ui.salesSyncStatus=batches.length?`✓ 매출변환 판매 불러오기 완료 — 작업 ${batches.length}건 · ${invFmtNum(totalRows)}행 · ${invFmtNum(totalQty)}장`:'불러올 매출변환 판매 작업을 찾지 못했습니다. (로그인 전에는 이 PC에 저장된 작업만 보입니다)';
    invClearBanner();
  }catch(e){
    invState.ui.salesSyncStatus='';
    invSetBanner('매출변환 판매 불러오기 실패: '+(e.message||e),'bad');
  }finally{invState.ui.salesSyncBusy=false;invRenderBasePanel();}
}
async function invDeleteSalesBatchConfirm(id){
  const b=invState.salesBatches.find(x=>x.id===id);
  if(!b)return;
  if(typeof confirm==='function'&&!confirm(`판매 배치 "${b.fileName||b.id}"를 삭제할까요?\n이 배치의 판매 수량은 재고 차감에서 빠집니다.`))return;
  try{
    await invDeleteSalesBatch(id);
    invState.ui.salesSyncStatus=`판매 배치 삭제 완료 — ${b.fileName||b.id}`;
  }catch(e){invSetBanner('판매 배치 삭제 실패: '+(e.message||e),'bad');}
  invRenderBasePanel();
}

/* ── 실재고조사 화면 ── */
function invStartCountDraft(){
  const computed=invGetComputed();
  const draft=computed.rows.slice().sort((a,b)=>invCompareSku(a.key,b.key)).map(r=>({key:r.key,style:r.style,color:r.color,size:r.size,book:r.current,actual:''}));
  invState.ui.countDraft=draft;
  if(!invState.ui.countDate)invState.ui.countDate=invNowDash();
  invState.ui.countStatus=`현재 전산재고 ${draft.length}개 SKU를 불러왔습니다. 실재고 수량을 입력하세요.`;
  invRenderCountPanel();
}
function invClearCountDraft(){
  invState.ui.countDraft=null;
  invState.ui.countStatus='';
  invRenderCountPanel();
}
function invOnCountActualInput(idx,val){
  const draft=invState.ui.countDraft;
  if(!draft||!draft[idx])return;
  draft[idx].actual=val;
  const row=draft[idx];
  const cell=document.getElementById(`invCountDiff_${idx}`);
  const statusCell=document.getElementById(`invCountState_${idx}`);
  if(String(val).trim()===''){
    if(cell){cell.textContent='—';cell.className='inv-num';}
    if(statusCell){statusCell.innerHTML='<span class="inv-muted">미입력</span>';}
  }else{
    const diff=num(val)-Number(row.book||0);
    if(cell){cell.textContent=invFmtSigned(diff);cell.className='inv-num '+(diff>0?'inv-pos':(diff<0?'inv-neg':''));}
    if(statusCell){statusCell.innerHTML=diff===0?'<span class="inv-badge ok">일치</span>':(diff>0?'<span class="inv-badge warn">과잉</span>':'<span class="inv-badge bad">부족</span>');}
  }
  invUpdateCountSummary();
}
function invCountDraftStats(){
  const draft=invState.ui.countDraft||[];
  let entered=0,same=0,diffCount=0,totalDiff=0;
  for(const d of draft){
    if(String(d.actual).trim()==='')continue;
    entered++;
    const diff=num(d.actual)-Number(d.book||0);
    if(diff===0)same++;else diffCount++;
    totalDiff+=diff;
  }
  return {entered,same,diffCount,totalDiff,total:draft.length};
}
function invUpdateCountSummary(){
  const el=document.getElementById('invCountSummary');
  if(!el)return;
  const s=invCountDraftStats();
  el.innerHTML=`입력 <b>${invFmtNum(s.entered)}</b> / ${invFmtNum(s.total)} SKU · 일치 <b>${invFmtNum(s.same)}</b> · 과부족 <b>${invFmtNum(s.diffCount)}</b> · 차이 합계 <b class="${s.totalDiff>0?'inv-pos':(s.totalDiff<0?'inv-neg':'')}">${invFmtSigned(s.totalDiff)}</b>`;
}
function invOnCountFileChange(input){
  const f=input&&input.files&&input.files[0];
  if(!f)return;
  setTimeout(async()=>{
    try{
      const buf=await f.arrayBuffer();
      const wb=XLSX.read(new Uint8Array(buf),{type:'array'});
      const parsed=invParseCountWorkbook(wb);
      if(!parsed.rows.length)throw new Error(parsed.errors.join(' / ')||'실사 수량 헤더(품목코드·컬러·사이즈·실재고)를 찾지 못했습니다.');
      if(!invState.ui.countDraft)invStartCountDraft();
      const computed=invGetComputed();
      const bookByKey=new Map(computed.rows.map(r=>[r.key,r.current]));
      let filled=0;
      for(const u of parsed.rows){
        let d=invState.ui.countDraft.find(x=>x.key===u.key);
        if(!d){
          const p=invParseKey(u.key);
          d={key:u.key,style:p.style,color:p.color,size:p.size,book:bookByKey.has(u.key)?bookByKey.get(u.key):0,actual:''};
          invState.ui.countDraft.push(d);
        }
        d.actual=String(u.actualQty);
        filled++;
      }
      invState.ui.countDraft.sort((a,b)=>invCompareSku(a.key,b.key));
      invState.ui.countStatus=`실사 엑셀 ${f.name} — ${filled}개 SKU 실물 수량을 채웠습니다.`;
      invRenderCountPanel();
    }catch(e){
      invState.ui.countStatus='';
      invSetBanner('실사 엑셀을 읽지 못했습니다: '+(e.message||e),'bad');
      invRenderCountPanel();
    }
  },30);
}
function invParseCountWorkbook(wb){
  const out={rows:[],errors:[]};
  if(!wb||!Array.isArray(wb.SheetNames)){out.errors.push('엑셀 시트를 찾지 못했습니다.');return out;}
  for(const sh of wb.SheetNames){
    const aoa=invSheetAoa(wb,sh);
    for(let hi=0;hi<Math.min(aoa.length,30);hi++){
      const row=aoa[hi]||[];
      const styleCol=invHeaderIndex(row,['품목코드','STYLE','스타일','코드','CODE','품목명','품목']);
      const sizeCol=invHeaderIndex(row,['사이즈','SIZE','규격']);
      const actualCol=invHeaderIndex(row,['실재고','실사수량','실물수량','실수량','실재고수량','수량','QTY']);
      const colorCol=invHeaderIndex(row,['컬러','COLOR','색상']);
      if(styleCol<0||sizeCol<0||actualCol<0||actualCol===styleCol)continue;
      for(let i=hi+1;i<aoa.length;i++){
        const r=aoa[i]||[];
        const style=norm(r[styleCol]),size=norm(r[sizeCol]);
        if(!style||!size)continue;
        if(String(r[actualCol]).trim()==='')continue;
        const color=colorCol>=0?norm(r[colorCol]):'';
        out.rows.push({key:invSkuKey(style,color,size),style:invNormStyle(style),color:invNormColor(color),size:invNormSize(size),actualQty:num(r[actualCol])});
      }
      return out;
    }
  }
  out.errors.push('실사 헤더를 찾지 못했습니다.');
  return out;
}
async function invConfirmStocktake(){
  const draft=invState.ui.countDraft||[];
  const stats=invCountDraftStats();
  if(!stats.entered){invState.ui.countStatus='실재고 수량을 하나 이상 입력해 주세요.';invRenderCountPanel();return;}
  const countDate=invDashToYmd(invState.ui.countDate)||invNowDash();
  if(typeof confirm==='function'&&!confirm(`실재고조사를 확정할까요?\n조사일 ${countDate} · 입력 ${stats.entered} SKU · 차이 합계 ${invFmtSigned(stats.totalDiff)}장\n확정하면 현재고를 실재고 기준으로 조정하고 실사 이력을 보존합니다.`))return;
  try{
    const lines=[];let diffCount=0,totalDiff=0;
    for(const d of draft){
      if(String(d.actual).trim()==='')continue;
      const actual=num(d.actual),book=Number(d.book||0),diff=actual-book;
      lines.push({key:d.key,style:d.style,color:d.color,size:d.size,bookQty:book,actualQty:actual,diff,adjustQty:diff});
      if(diff!==0)diffCount++;
      totalDiff+=diff;
    }
    const doc={
      id:'CNT_'+countDate+'_'+simpleHash(JSON.stringify(lines)),
      countDate,status:'confirmed',confirmedAtMs:Date.now(),
      lines,totalDiff,enteredCount:lines.length,diffCount
    };
    invState.counts.unshift(doc);
    await invPersistCountDoc(doc);
    invState.ui.countDraft=null;
    invState.ui.countStatus=`✓ 실사 확정 — ${countDate} · ${lines.length}개 SKU · 과부족 ${diffCount}건 · 차이 합계 ${invFmtSigned(totalDiff)}장을 현재고에 반영했습니다.`;
    invClearBanner();
  }catch(e){invSetBanner('실사 확정 저장 실패: '+(e.message||e),'bad');}
  invRenderCountPanel();
}
async function invDeleteCountHistory(id){
  const c=invState.counts.find(x=>x.id===id);
  if(!c)return;
  if(typeof confirm==='function'&&!confirm(`실사 이력(${invYmdToDash(c.countDate)||c.countDate})을 삭제하고 조정을 취소할까요?\n이 실사로 조정된 수량 ${invFmtSigned(c.totalDiff||0)}장이 현재고에서 되돌아갑니다.`))return;
  try{
    invState.counts=invState.counts.filter(x=>x.id!==id);
    await invDeleteCountDoc(id);
    invState.ui.countStatus=`실사 이력 삭제 — ${invYmdToDash(c.countDate)||c.countDate}`;
  }catch(e){invSetBanner('실사 이력 삭제 실패: '+(e.message||e),'bad');}
  invRenderCountPanel();
}
function invRenderCountPanel(){
  const host=document.getElementById('invPanelCount');
  if(!host)return;
  const draft=invState.ui.countDraft;
  let html='';
  html+=`<div class="inv-card"><div class="inv-card-head"><h3>실재고조사</h3><span class="inv-chip">차이 = 실재고 − 전산재고</span></div>
    <p class="inv-hint">창고·매장에서 센 실물 수량을 표에 직접 입력하거나 엑셀로 올리세요. <b>차이 = 실재고 − 전산재고</b>(+/−)를 바로 보여 주고, 확정하면 실사 이력을 보존한 채 현재고를 실재고 기준으로 조정합니다.</p>
    <div class="inv-toolbar">
      <label class="inv-field"><small>조사일</small><input type="date" id="invCountDate" value="${invEscAttr(invDashToYmd(invState.ui.countDate)||invNowDash())}" onchange="invState.ui.countDate=this.value"></label>
      <button type="button" class="btn inv-btn-sm" onclick="invStartCountDraft()">현재 전산재고 표로 조사 시작</button>
      <label class="btn light inv-btn-sm inv-file-label">실사 엑셀 업로드<input id="invCountFile" type="file" accept=".xlsx,.xls" onchange="invOnCountFileChange(this)"></label>
      ${draft?`<button type="button" class="btn light inv-btn-sm" onclick="invClearCountDraft()">초안 비우기</button>`:''}
    </div>
    ${invState.ui.countStatus?`<div class="inv-inline-status">${invEsc(invState.ui.countStatus)}</div>`:''}
  </div>`;
  if(draft){
    const stats=invCountDraftStats();
    html+=`<div class="inv-card"><div class="inv-card-head"><h3>실사 입력 표</h3><span class="inv-chip">${invFmtNum(draft.length)} SKU</span></div>
      <div id="invCountSummary" class="inv-inline-status">입력 <b>${invFmtNum(stats.entered)}</b> / ${invFmtNum(stats.total)} SKU · 일치 <b>${invFmtNum(stats.same)}</b> · 과부족 <b>${invFmtNum(stats.diffCount)}</b> · 차이 합계 <b class="${stats.totalDiff>0?'inv-pos':(stats.totalDiff<0?'inv-neg':'')}">${invFmtSigned(stats.totalDiff)}</b></div>
      <div class="inv-table-wrap inv-count-wrap"><table class="inv-table"><thead><tr><th>품목코드</th><th>컬러</th><th>사이즈</th><th class="inv-num">전산재고</th><th class="inv-num">실재고</th><th class="inv-num">차이</th><th>상태</th></tr></thead><tbody>
      ${draft.map((d,i)=>{
        const has=String(d.actual).trim()!=='';
        const diff=has?num(d.actual)-Number(d.book||0):0;
        return `<tr><td><b>${invEsc(d.style)}</b></td><td>${invEsc(d.color)}</td><td>${invEsc(d.size)}</td><td class="inv-num">${invFmtNum(d.book)}</td>
          <td class="inv-num"><input class="inv-num-input" type="number" step="1" value="${invEscAttr(d.actual)}" oninput="invOnCountActualInput(${i},this.value)"></td>
          <td class="inv-num ${has?(diff>0?'inv-pos':(diff<0?'inv-neg':'')):''}" id="invCountDiff_${i}">${has?invFmtSigned(diff):'—'}</td>
          <td id="invCountState_${i}">${has?(diff===0?'<span class="inv-badge ok">일치</span>':(diff>0?'<span class="inv-badge warn">과잉</span>':'<span class="inv-badge bad">부족</span>')):'<span class="inv-muted">미입력</span>'}</td></tr>`;
      }).join('')}
      </tbody></table></div>
      <div class="inv-actions"><button type="button" class="btn" onclick="invConfirmStocktake()">실사 확정 — 현재고를 실재고 기준으로 조정</button></div>
    </div>`;
  }
  const counts=invState.counts||[];
  html+=`<div class="inv-card"><div class="inv-card-head"><h3>실사 이력</h3><span class="inv-chip">${counts.length}건</span></div>`;
  if(!counts.length)html+=`<div class="inv-empty">아직 확정된 실사 이력이 없습니다.</div>`;
  else{
    html+=`<div class="inv-table-wrap"><table class="inv-table"><thead><tr><th>조사일</th><th class="inv-num">입력 SKU</th><th class="inv-num">과부족 건</th><th class="inv-num">차이 합계</th><th>확정 시각</th><th>관리</th></tr></thead><tbody>`;
    for(const c of counts){
      html+=`<tr><td><b>${invEsc(invYmdToDash(c.countDate)||c.countDate||'—')}</b></td><td class="inv-num">${invFmtNum(c.enteredCount||(c.lines||[]).length)}</td><td class="inv-num">${invFmtNum(c.diffCount||0)}</td><td class="inv-num ${(c.totalDiff||0)<0?'inv-neg':((c.totalDiff||0)>0?'inv-pos':'')}"><b>${invFmtSigned(c.totalDiff||0)}</b></td><td>${c.confirmedAtMs?invEsc(new Date(c.confirmedAtMs).toLocaleString('ko-KR')):'—'}</td>
        <td><details class="inv-details inv-inline-details"><summary>내역</summary><div class="inv-table-wrap inv-small-table"><table class="inv-table"><thead><tr><th>SKU</th><th class="inv-num">전산</th><th class="inv-num">실재고</th><th class="inv-num">차이</th></tr></thead><tbody>${(c.lines||[]).map(l=>`<tr><td>${invEsc(invKeyLabel(l.key||invSkuKey(l.style,l.color,l.size)))}</td><td class="inv-num">${invFmtNum(l.bookQty)}</td><td class="inv-num">${invFmtNum(l.actualQty)}</td><td class="inv-num ${l.diff<0?'inv-neg':(l.diff>0?'inv-pos':'')}">${invFmtSigned(l.diff)}</td></tr>`).join('')}</tbody></table></div></details></td>
        <td><button type="button" class="btn danger inv-btn-sm" onclick="invDeleteCountHistory('${invEscAttr(c.id)}')">삭제</button></td></tr>`;
    }
    html+=`</tbody></table></div>`;
  }
  html+=`</div>`;
  host.innerHTML=html;
}
