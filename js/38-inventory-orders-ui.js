/* js/38-inventory-orders-ui.js — 발주·생산중(발주 추천 · 발주서 · 외부 발주서 · 시즌 설정) + 과거판매·분석 */
function invOrderStatusBadge(status){
  const map={pending:['입고 대기','warn'],partial:['부분 입고','info'],received:['입고 완료','ok'],cancelled:['취소','muted']};
  const [label,kind]=map[status]||[status||'—','muted'];
  return invBadge(label,kind);
}
function invNextOrderNo(prefix='PO'){
  const today=invTodayYmd();
  const base=`${prefix}-${today.slice(0,4)}${today.slice(4)}`;
  let seq=1;
  while((invState.orders||[]).some(o=>invNormText(o.orderNo)===invNormText(`${base}-${String(seq).padStart(2,'0')}`)))seq++;
  return `${base}-${String(seq).padStart(2,'0')}`;
}
function invSaveOrderSettings(){
  try{
    const get=id=>document.getElementById(id);
    const lead=num(get('invSetLeadDays')?.value);
    const safety=num(get('invSetSafetyPct')?.value);
    const conc=num(get('invSetConcPct')?.value);
    const avgM=num(get('invSetAvgMonths')?.value);
    if(!(lead>0))throw new Error('리드타임은 1일 이상이어야 합니다.');
    const parseMonths=(v)=>{
      const arr=String(v||'').split(/[^0-9]+/).map(Number).filter(m=>m>=1&&m<=12);
      return [...new Set(arr)];
    };
    const seasons={};
    for(const k of INV_SEASON_KEYS){
      const months=parseMonths(get('invSetSeason_'+k)?.value);
      if(!months.length)throw new Error(`${INV_DEFAULT_SEASONS[k].label} 판매 기간(월)을 1~12 사이로 하나 이상 입력해 주세요.`);
      seasons[k]={label:INV_DEFAULT_SEASONS[k].label,months};
    }
    invState.settings.leadDays=Math.round(lead);
    invState.settings.safetyPct=safety;
    invState.settings.concentrationPct=conc;
    invState.settings.avgMonths=Math.max(1,Math.round(avgM||3));
    invState.settings.seasons=seasons;
    invSaveSettings().then(()=>{
      invState.ui.settingsStatus='✓ 발주 설정 저장 완료';
      invClearBanner();
      if(invIsInventoryTabActive())invRenderActivePanel();
    }).catch(e=>{invSetBanner('발주 설정 저장 실패: '+(e.message||e),'bad');});
  }catch(e){
    invState.ui.settingsStatus='';
    invSetBanner('발주 설정 저장 실패: '+(e.message||e),'bad');
    invRenderOrderPanel();
  }
}
function invRenderOrderPanel(){
  const host=document.getElementById('invPanelOrder');
  if(!host)return;
  const computed=invGetComputed();
  const rec=computed.rec;
  const settings=computed.settings;
  const counts=rec.counts;
  const activeOrders=(invState.orders||[]).filter(o=>o.status!=='cancelled'&&o.status!=='received');
  const inProdTotal=(invState.orders||[]).filter(o=>o.status!=='cancelled').reduce((s,o)=>s+(o.lines||[]).reduce((x,l)=>x+Math.max(0,Number(l.qty||0)-Number(l.receivedQty||0)),0),0);
  let html='';
  html+=`<div class="inv-kpi-grid inv-kpi-grid-5">
    ${invKpiCard('계절 발주 임박/필요',invFmtNum(counts.seasonalDue),`계절상품 ${counts.seasonal} SKU`,counts.seasonalDue?'bad':'')}
    ${invKpiCard('사계절 지금 발주 필요',invFmtNum(counts.orderNow),`사계절 ${counts.allSeason} SKU`,counts.orderNow?'bad':'')}
    ${invKpiCard('거래처 쏠림 경고',invFmtNum(counts.concentrationWarnings),`임계값 ${invFmtPct(settings.concentrationPct,0)} 이상`,counts.concentrationWarnings?'warn':'')}
    ${invKpiCard('생산 중 수량',invFmtNum(inProdTotal),`진행 발주서 ${activeOrders.length}건`)}
    ${invKpiCard('리드타임',settings.leadDays+'일',`약 ${(settings.leadDays/30).toFixed(1)}개월 · 오늘 ${invYmdToDash(computed.asOf)}`)}
  </div>`;
  /* 설정 */
  html+=`<details class="inv-card inv-details-card" ${invState.ui.openSettings?'open':''} ontoggle="invState.ui.openSettings=this.open">
    <summary><h3 class="inv-summary-title">발주 · 시즌 설정</h3><span class="inv-chip">리드타임 · 안전여유 · 쏠림 임계값 · 시즌 기간</span></summary>
    <div class="inv-settings-grid">
      <label class="inv-field"><small>리드타임(일)</small><input id="invSetLeadDays" type="number" min="1" step="1" value="${Number(settings.leadDays)}"></label>
      <label class="inv-field"><small>안전 여유분(%)</small><input id="invSetSafetyPct" type="number" min="0" step="1" value="${Number(settings.safetyPct)}"></label>
      <label class="inv-field"><small>거래처 쏠림 임계값(%)</small><input id="invSetConcPct" type="number" min="0" step="1" value="${Number(settings.concentrationPct)}"></label>
      <label class="inv-field"><small>최근 월평균 기간(개월)</small><input id="invSetAvgMonths" type="number" min="1" step="1" value="${Number(settings.avgMonths)}"></label>
    </div>
    <div class="inv-settings-grid inv-seasons-grid">
      ${INV_SEASON_KEYS.map(k=>{const s=invSeasonInfo(k,settings);return `<label class="inv-field"><small>${invEsc(s.label)} 판매 월 (첫 월이 시즌 시작)</small><input id="invSetSeason_${k}" type="text" value="${invEscAttr(s.months.join(','))}" placeholder="예: 11,12,1,2"></label>`;}).join('')}
    </div>
    <div class="inv-hint inv-small">계절 상품: <b>발주 권장일 = 시즌 시작일 − 리드타임</b> (예: 겨울 11~2월 → 11/1 − 120일 = 7월 초). 사계절 상품: <b>현재고 + 생산 중 ≤ 최근 월평균 × (리드타임/30) + 안전재고</b>이면 “지금 발주 필요”. 거래처 쏠림: 기준 기간 한 거래처 비중이 임계값 이상이면 경고하고, 그 거래처를 뺀 기준 추천 수량을 나란히 보여 줍니다.</div>
    <div class="inv-actions"><button type="button" class="btn inv-btn-sm" onclick="invSaveOrderSettings()">발주 설정 저장</button>${invState.ui.settingsStatus?`<span class="inv-inline-status">${invEsc(invState.ui.settingsStatus)}</span>`:''}</div>
  </details>`;
  /* 계절 추천 */
  html+=`<div class="inv-card"><div class="inv-card-head"><h3>계절 상품 발주 추천</h3><span class="inv-chip">${rec.seasonal.length} SKU</span></div>
    <p class="inv-hint inv-small">추천 수량 = 과거 동시즌 판매량(품목·컬러·사이즈별, 최근 연도) − 현재고 − 생산 중 수량 (+ 안전 여유분 ${invFmtPct(settings.safetyPct,0)}). 쏠림 경고가 있으면 <b>전체 기준 추천</b>과 <b>해당 거래처 제외 추천</b>을 나란히 비교하세요.</p>`;
  if(!rec.seasonal.length)html+=`<div class="inv-empty">계절상품으로 분류된 SKU가 없습니다. 아래 “품목 시즌 설정”에서 계절상품으로 지정하거나, 과거 판매 데이터를 올리면 판매 집중도로 자동 분류됩니다.</div>`;
  else{
    html+=`<div class="inv-table-wrap inv-rec-wrap"><table class="inv-table inv-rec-table"><thead><tr>
      <th>품목코드</th><th>컬러</th><th>사이즈</th><th>시즌</th><th>발주 권장일</th><th>상태</th>
      <th class="inv-num">과거 시즌 판매</th><th class="inv-num">현재고</th><th class="inv-num">생산중</th><th class="inv-num">안전여유</th>
      <th class="inv-num">전체 기준 추천</th><th>거래처 쏠림</th><th class="inv-num">거래처 제외 추천</th>
      <th class="inv-center">선택</th><th class="inv-num">발주 수량</th>
    </tr></thead><tbody>`;
    for(const r of rec.seasonal){
      const c=r.rec||{};
      const statusHtml=c.urgency==='due'?invBadge('발주 시기 지남','bad'):(c.urgency==='soon'?invBadge(`발주 임박 D-${c.dday}`,'bad'):invBadge(`예정 D-${c.dday}`,(c.dday!=null&&c.dday<=60)?'warn':'muted'));
      const conc=c.warnConcentration?invBadge(`쏠림 ${invFmtPct(c.sharePct,0)} · ${c.topVendor}`,'warn'):`<span class="inv-muted">${c.topVendor?`최대 ${c.topVendor} ${invFmtPct(c.sharePct,0)}`:'—'}</span>`;
      html+=`<tr class="inv-order-row ${c.warnConcentration?'inv-row-warn':''}" data-key="${invEscAttr(r.key)}" data-kind="seasonal">
        <td><b>${invEsc(r.style)}</b></td><td>${invEsc(r.color)}</td><td>${invEsc(r.size)}</td>
        <td>${invEsc(c.seasonLabel)}</td>
        <td><b>${c.orderYmd?invEsc(invYmdToDash(c.orderYmd)):'—'}</b><div class="inv-muted inv-small">시즌 시작 ${invEsc(invYmdToDash(c.seasonStartYmd)||'')}</div></td>
        <td>${statusHtml}</td>
        <td class="inv-num">${invFmtNum(c.histQty)}<div class="inv-muted inv-small">${invEsc(c.basisLabel||'')}</div></td>
        <td class="inv-num">${invFmtNum(r.current)}</td>
        <td class="inv-num">${invFmtNum(r.inProduction)}</td>
        <td class="inv-num">${invFmtNum(c.safetyQtyAdded||0)}</td>
        <td class="inv-num"><b>${invFmtNum(c.recommendAll||0)}</b></td>
        <td>${conc}</td>
        <td class="inv-num ${c.warnConcentration?'':'inv-muted'}"><b>${invFmtNum(c.recommendExcl||0)}</b></td>
        <td class="inv-center"><input type="checkbox" class="inv-order-pick"></td>
        <td class="inv-num"><input class="inv-num-input inv-order-qty" type="number" min="0" step="1" value="${Number(c.recommendAll||0)}"></td>
      </tr>`;
    }
    html+=`</tbody></table></div>`;
  }
  html+=`</div>`;
  /* 사계절 추천 */
  html+=`<div class="inv-card"><div class="inv-card-head"><h3>사계절(상시) 상품 발주 추천</h3><span class="inv-chip">${rec.allSeason.length} SKU</span></div>
    <p class="inv-hint inv-small">현재고 + 생산 중 수량 ≤ 최근 월평균 판매 × ${(Number(settings.leadDays)/30).toFixed(1)}개월 + 안전재고이면 <b>“지금 발주 필요”</b>. 소진 예상 개월 수와 권장 발주 수량을 함께 보여 줍니다.</p>`;
  const allShown=rec.allSeason.filter(r=>{const c=r.rec||{};return c.orderNow||c.warnConcentration||(Number(c.avgMonthly)||0)>0||(Number(c.recommendAll)||0)>0;});
  if(!allShown.length)html+=`<div class="inv-empty">표시할 사계절 상품이 없습니다. 기초재고나 패킹리스트 입고, 판매 데이터를 넣으면 여기에 추천이 나타납니다.</div>`;
  else{
    html+=`<div class="inv-table-wrap inv-rec-wrap"><table class="inv-table inv-rec-table"><thead><tr>
      <th>품목코드</th><th>컬러</th><th>사이즈</th><th>상태</th>
      <th class="inv-num">최근 월평균</th><th class="inv-num">현재고+생산중</th><th class="inv-num">발주 기준선</th><th class="inv-num">소진 예상</th>
      <th class="inv-num">전체 기준 추천</th><th>거래처 쏠림</th><th class="inv-num">거래처 제외 추천</th>
      <th class="inv-center">선택</th><th class="inv-num">발주 수량</th>
    </tr></thead><tbody>`;
    for(const r of allShown){
      const c=r.rec||{};
      const cover=c.coverMonths==null?'—':(c.coverMonths===0?'즉시 소진':`약 ${c.coverMonths.toFixed(1)}개월`);
      const conc=c.warnConcentration?invBadge(`쏠림 ${invFmtPct(c.sharePct,0)} · ${c.topVendor}`,'warn'):`<span class="inv-muted">${c.topVendor?`최대 ${c.topVendor} ${invFmtPct(c.sharePct,0)}`:'—'}</span>`;
      html+=`<tr class="inv-order-row ${c.warnConcentration?'inv-row-warn':(c.orderNow?'inv-row-bad':'')}" data-key="${invEscAttr(r.key)}" data-kind="all">
        <td><b>${invEsc(r.style)}</b></td><td>${invEsc(r.color)}</td><td>${invEsc(r.size)}</td>
        <td>${c.orderNow?invBadge('지금 발주 필요','bad'):invBadge('여유','ok')}</td>
        <td class="inv-num">${(Number(c.avgMonthly)||0).toFixed(1)}<div class="inv-muted inv-small">${invEsc(c.basisLabel||'')}</div></td>
        <td class="inv-num">${invFmtNum(c.stockPlus||0)}</td>
        <td class="inv-num">${invFmtNum(Math.ceil(c.threshold||0))}</td>
        <td class="inv-num">${invEsc(cover)}</td>
        <td class="inv-num"><b>${invFmtNum(c.recommendAll||0)}</b></td>
        <td>${conc}</td>
        <td class="inv-num ${c.warnConcentration?'':'inv-muted'}"><b>${invFmtNum(c.recommendExcl||0)}</b></td>
        <td class="inv-center"><input type="checkbox" class="inv-order-pick"></td>
        <td class="inv-num"><input class="inv-num-input inv-order-qty" type="number" min="0" step="1" value="${Number(c.recommendAll||0)}"></td>
      </tr>`;
    }
    html+=`</tbody></table></div>`;
    if(rec.allSeason.length>allShown.length)html+=`<div class="inv-muted inv-small">최근 판매·발주 필요·쏠림 경고가 없는 나머지 ${rec.allSeason.length-allShown.length}개 사계절 SKU는 숨겼습니다.</div>`;
  }
  /* 발주서 만들기 폼 */
  html+=`<div class="inv-subbox inv-order-create">
    <h4>선택한 품목으로 발주서 만들기</h4>
    <p class="inv-hint inv-small">위 표에서 체크한 SKU와 발주 수량으로 발주서를 만들면 <b>생산 중 수량에 자동 반영</b>되고 엑셀 파일도 내려받습니다.</p>
    <div class="inv-toolbar">
      <label class="inv-field"><small>공급처</small><input id="invOrderSupplier" type="text" value="${invEscAttr(invState.ui.orderFormSupplier||'R&K')}"></label>
      <label class="inv-field"><small>주문번호(비우면 자동)</small><input id="invOrderNo" type="text" placeholder="${invEscAttr(invNextOrderNo())}" value="${invEscAttr(invState.ui.orderFormNo||'')}"></label>
      <label class="inv-field"><small>주문일</small><input id="invOrderDate" type="date" value="${invEscAttr(invDashToYmd(invState.ui.orderFormDate)||invNowDash())}"></label>
      <label class="inv-field inv-grow"><small>메모</small><input id="invOrderMemo" type="text" placeholder="예: 겨울 2차 발주" value="${invEscAttr(invState.ui.orderFormMemo||'')}"></label>
      <button type="button" class="btn" onclick="invCreateOrderFromSelection()">발주서 만들기 (생산 중 자동 반영 + 엑셀)</button>
    </div>
    ${invState.ui.orderStatus?`<div class="inv-inline-status">${invEsc(invState.ui.orderStatus)}</div>`:''}
  </div></div>`;
  /* 품목 시즌 설정 */
  html+=`<details class="inv-card inv-details-card" ${invState.ui.openItemSettings?'open':''} ontoggle="invState.ui.openItemSettings=this.open">
    <summary><h3 class="inv-summary-title">품목 시즌 설정 (계절/사계절)</h3><span class="inv-chip">${computed.rows.length} SKU · 기본 자동</span></summary>
    <p class="inv-hint inv-small">기본 <b>자동</b>은 과거 판매가 한 시즌에 60% 이상 몰리면 그 계절, 아니면 사계절로 봅니다. 직접 바꾸면 그 설정을 우선합니다.</p>
    <div class="inv-table-wrap inv-season-wrap"><table class="inv-table"><thead><tr><th>품목코드</th><th>컬러</th><th>사이즈</th><th>구분</th><th>시즌</th><th>현재 판정</th></tr></thead><tbody>
    ${computed.rows.slice().sort((a,b)=>invCompareSku(a.key,b.key)).map(r=>{
      const it=r.item||{};
      const st=it.seasonType||'auto',season=it.season||'';
      const res=invResolveSeasonType(r,InvCalc.entriesMap(invState.items),computed.historyMatched,computed.settings);
      return `<tr><td><b>${invEsc(r.style)}</b></td><td>${invEsc(r.color)}</td><td>${invEsc(r.size)}</td>
        <td><select class="inv-season-type" data-key="${invEscAttr(r.key)}" onchange="invUpdateItemSeasonFromDom(this)">
          <option value="auto" ${st==='auto'?'selected':''}>자동</option>
          <option value="seasonal" ${st==='seasonal'?'selected':''}>계절상품</option>
          <option value="allseason" ${st==='allseason'?'selected':''}>사계절</option>
        </select></td>
        <td><select class="inv-season-key" data-key="${invEscAttr(r.key)}" onchange="invUpdateItemSeasonFromDom(this)">
          <option value="" ${!season?'selected':''}>—</option>
          ${INV_SEASON_KEYS.map(k=>`<option value="${k}" ${season===k?'selected':''}>${invEsc(invSeasonInfo(k,computed.settings).label)}</option>`).join('')}
        </select></td>
        <td>${res.type==='seasonal'?invBadge(`계절 · ${invEsc(invSeasonInfo(res.season,computed.settings).label)}`,'info'):invBadge('사계절','muted')} <span class="inv-muted inv-small">${invEsc(res.reason||'')}</span></td>
      </tr>`;
    }).join('')}
    </tbody></table></div>
    ${invState.ui.itemSeasonStatus?`<div class="inv-inline-status">${invEsc(invState.ui.itemSeasonStatus)}</div>`:''}
  </details>`;
  /* 발주서 목록 */
  const orders=(invState.orders||[]).slice().sort((a,b)=>Number(b.createdAtMs||0)-Number(a.createdAtMs||0));
  html+=`<div class="inv-card"><div class="inv-card-head"><h3>발주서 · 생산 중 수량</h3><span class="inv-chip">${orders.length}건</span></div>
    <p class="inv-hint inv-small">앱에서 만든 발주서와 따로 넣은 외부 발주서가 모두 <b>생산 중 수량</b>에 반영됩니다. 패킹리스트 입고를 확정하면 같은 품목·컬러·사이즈의 발주서에서 입고분만큼 자동 차감되고 <b>입고 대기 → 부분 입고 → 입고 완료</b>로 바뀝니다.</p>`;
  if(!orders.length)html+=`<div class="inv-empty">등록된 발주서가 없습니다.</div>`;
  else{
    html+=`<div class="inv-table-wrap"><table class="inv-table"><thead><tr><th>주문번호</th><th>공급처</th><th>주문일</th><th>상태</th><th class="inv-num">품목</th><th class="inv-num">주문</th><th class="inv-num">입고</th><th class="inv-num">생산중</th><th>입고 예정</th><th>메모</th><th>관리</th></tr></thead><tbody>`;
    for(const o of orders){
      const lines=o.lines||[];
      const total=lines.reduce((s,l)=>s+Number(l.qty||0),0);
      const received=lines.reduce((s,l)=>s+Math.min(Number(l.qty||0),Number(l.receivedQty||0)),0);
      const remaining=Math.max(0,total-received);
      const status=invOrderStatusOf(o);
      const lead=Number(o.leadDays||settings.leadDays||120);
      const eta=o.orderDate?invAddDaysYmd(invDashToYmd(o.orderDate),lead):'';
      const etaDiff=eta?invDaysDiff(invTodayYmd(),eta):null;
      html+=`<tr class="${status==='received'?'inv-row-ok':''}">
        <td><b>${invEsc(o.orderNo||o.id)}</b><div class="inv-muted inv-small">${invEsc(o.source==='external'?'외부 발주서':'앱 발주서')}</div></td>
        <td>${invEsc(o.supplier||'R&K')}</td>
        <td>${invEsc(invYmdToDash(o.orderDate)||o.orderDate||'—')}</td>
        <td>${invOrderStatusBadge(status)}</td>
        <td class="inv-num">${invFmtNum(lines.length)}</td>
        <td class="inv-num">${invFmtNum(total)}</td>
        <td class="inv-num">${invFmtNum(received)}</td>
        <td class="inv-num"><b>${invFmtNum(remaining)}</b></td>
        <td>${eta?invEsc(invYmdToDash(eta))+(status==='received'?'':(etaDiff!=null?`<div class="inv-muted inv-small">${etaDiff>=0?`D-${etaDiff}`:`${-etaDiff}일 지남`}</div>`:'')):'—'}</td>
        <td>${invEsc(o.note||'')}</td>
        <td class="inv-actions-cell">
          <button type="button" class="btn light inv-btn-sm" onclick="invDownloadOrderExcel('${invEscAttr(o.id)}')">엑셀</button>
          <button type="button" class="btn danger inv-btn-sm" onclick="invDeleteOrderConfirm('${invEscAttr(o.id)}')">삭제</button>
          <details class="inv-details inv-inline-details"><summary>라인</summary><div class="inv-table-wrap inv-small-table"><table class="inv-table"><thead><tr><th>SKU</th><th class="inv-num">주문</th><th class="inv-num">입고</th><th class="inv-num">생산중</th></tr></thead><tbody>${lines.map(l=>{const q=Number(l.qty||0),rc=Number(l.receivedQty||0);return `<tr><td>${invEsc(invKeyLabel(l.key||invSkuKey(l.style,l.color,l.size)))}</td><td class="inv-num">${invFmtNum(q)}</td><td class="inv-num">${invFmtNum(rc)}</td><td class="inv-num">${invFmtNum(Math.max(0,q-rc))}</td></tr>`;}).join('')}</tbody></table></div></details>
        </td>
      </tr>`;
    }
    html+=`</tbody></table></div>`;
  }
  html+=`</div>`;
  /* 외부 발주서 등록 */
  html+=`<div class="inv-card"><div class="inv-card-head"><h3>따로 넣은 발주서 등록</h3><span class="inv-chip">엑셀 업로드 · 직접 입력</span></div>
    <p class="inv-hint inv-small">앱에서 만들지 않은 발주서를 등록해도 <b>생산 중 수량</b>에 더해집니다. 엑셀 헤더: 주문번호 · 공급처 · 주문일 · 품목코드 · 컬러 · 사이즈 · 수량 · 메모(선택).</p>
    <div class="inv-toolbar">
      <input id="invExternalOrderFile" type="file" accept=".xlsx,.xls" onchange="invOnExternalOrderFileChange(this)">
      <button type="button" class="btn light inv-btn-sm" onclick="invDownloadOrderTemplate()">외부 발주서 양식 다운로드</button>
    </div>
    <div class="inv-subbox"><h4>직접 입력</h4>
      <div class="inv-toolbar">
        <label class="inv-field"><small>주문번호(비우면 자동)</small><input id="invExtOrderNo" type="text" placeholder="${invEscAttr(invNextOrderNo('EX'))}"></label>
        <label class="inv-field"><small>공급처</small><input id="invExtSupplier" type="text" value="R&amp;K"></label>
        <label class="inv-field"><small>주문일</small><input id="invExtOrderDate" type="date" value="${invEscAttr(invNowDash())}"></label>
        <label class="inv-field inv-grow"><small>메모</small><input id="invExtMemo" type="text" placeholder="예: 외부 발주분"></label>
      </div>
      <div class="inv-field"><small>품목 줄 (한 줄에 하나: 품목코드, 컬러, 사이즈, 수량)</small>
        <textarea id="invExtLinesText" rows="3" placeholder="B-S1, BLACK, S, 100&#10;AR-2944, CHARCOAL, 32, 50"></textarea>
      </div>
      <div class="inv-actions"><button type="button" class="btn inv-btn-sm" onclick="invRegisterExternalOrder()">외부 발주서 등록 (생산 중에 추가)</button></div>
    </div>
    ${invState.ui.orderStatus?`<div class="inv-inline-status">${invEsc(invState.ui.orderStatus)}</div>`:''}
  </div>`;
  host.innerHTML=html;
}
function invUpdateItemSeasonFromDom(el){
  const key=el&&el.dataset?el.dataset.key:'';
  if(!key)return;
  const typeSel=[...document.querySelectorAll('#invPanelOrder .inv-season-type')].find(x=>x.dataset.key===key);
  const seasonSel=[...document.querySelectorAll('#invPanelOrder .inv-season-key')].find(x=>x.dataset.key===key);
  const seasonType=typeSel?typeSel.value:'auto';
  const season=seasonSel?seasonSel.value:'';
  const p=invParseKey(key);
  const item=invEnsureItem(p.style,p.color,p.size,{seasonType,season:seasonType==='seasonal'?season:(season||'')});
  if(seasonType==='seasonal'&&!item.season)item.season='winter';
  invState.items.set(key,item);
  invPersistItems([item]).then(()=>{
    invState.ui.itemSeasonStatus=`✓ ${invKeyLabel(key)} → ${seasonType==='seasonal'?'계절상품('+(invSeasonInfo(item.season||'winter',invState.settings).label)+')':(seasonType==='allseason'?'사계절':'자동')}`;
    invClearBanner();
  }).catch(e=>invSetBanner('품목 시즌 설정 저장 실패: '+(e.message||e),'bad'));
  invInvalidateSeasonRerender();
}
let invSeasonRenderTimer=null;
function invInvalidateSeasonRerender(){
  if(invSeasonRenderTimer)clearTimeout(invSeasonRenderTimer);
  invSeasonRenderTimer=setTimeout(()=>{invSeasonRenderTimer=null;if(invIsInventoryTabActive()&&invState.ui.subTab==='order')invRenderOrderPanel();},50);
}
async function invCreateOrderFromSelection(){
  try{
    const rows=[...document.querySelectorAll('#invPanelOrder .inv-order-row')];
    const lines=[];
    for(const tr of rows){
      const pick=tr.querySelector('.inv-order-pick');
      if(!pick||!pick.checked)continue;
      const qtyInp=tr.querySelector('.inv-order-qty');
      const qty=num(qtyInp&&qtyInp.value);
      if(!(qty>0))continue;
      const key=tr.dataset.key;
      const p=invParseKey(key);
      lines.push({key,style:p.style,color:p.color,size:p.size,qty,receivedQty:0});
    }
    if(!lines.length){invState.ui.orderStatus='표에서 발주할 품목을 체크하고 수량을 입력해 주세요.';invRenderOrderPanel();return;}
    const supplier=norm(document.getElementById('invOrderSupplier')?.value)||'R&K';
    const orderDate=invDashToYmd(document.getElementById('invOrderDate')?.value)||invTodayYmd();
    let orderNo=norm(document.getElementById('invOrderNo')?.value)||invNextOrderNo();
    if(invState.orders.some(o=>invNormText(o.orderNo)===invNormText(orderNo)))throw new Error(`이미 있는 주문번호입니다: ${orderNo}`);
    const note=norm(document.getElementById('invOrderMemo')?.value);
    const doc={
      id:'ORD_'+simpleHash(orderNo+'|'+Date.now()),
      orderNo,supplier,orderDate,leadDays:Number(invState.settings.leadDays||120),note,
      status:'pending',source:'app',lines,createdAtMs:Date.now(),createdAtIso:invNowIso()
    };
    invRecalcOrderState(doc);
    invState.orders.unshift(doc);
    await invEnsureItemsForLines(lines);
    await invPersistOrders([doc]);
    invState.ui.orderStatus=`✓ 발주서 ${orderNo} 생성 — ${lines.length}개 SKU · ${invFmtNum(lines.reduce((s,l)=>s+l.qty,0))}장이 생산 중 수량에 반영됐습니다.`;
    invClearBanner();
    invRenderOrderPanel();
    try{invDownloadOrderExcel(doc.id);}catch(e){console.warn('발주서 엑셀 저장 실패',e);}
  }catch(e){invSetBanner('발주서 생성 실패: '+(e.message||e),'bad');invRenderOrderPanel();}
}
async function invDeleteOrderConfirm(id){
  const o=invState.orders.find(x=>x.id===id);
  if(!o)return;
  if(typeof confirm==='function'&&!confirm(`발주서 ${o.orderNo||id}를 삭제할까요?\n아직 입고되지 않은 생산 중 수량 ${invFmtNum((o.lines||[]).reduce((s,l)=>s+Math.max(0,Number(l.qty||0)-Number(l.receivedQty||0)),0))}장이 생산 중에서 빠집니다.`))return;
  try{
    invState.orders=invState.orders.filter(x=>x.id!==id);
    await invDeleteOrderDoc(id);
    invState.ui.orderStatus=`발주서 삭제 — ${o.orderNo||id}`;
  }catch(e){invSetBanner('발주서 삭제 실패: '+(e.message||e),'bad');}
  invRenderOrderPanel();
}
function invOrderExcelRows(order){
  const lines=order.lines||[];
  const aoa=[
    ['발주서',order.orderNo||order.id],
    ['공급처',order.supplier||'R&K'],
    ['주문일',invYmdToDash(order.orderDate)||order.orderDate||''],
    ['리드타임(일)',Number(order.leadDays||invState.settings.leadDays||120)],
    ['입고 예정일',invYmdToDash(invAddDaysYmd(invDashToYmd(order.orderDate),Number(order.leadDays||invState.settings.leadDays||120)))],
    ['상태',order.status||'pending'],
    ['메모',order.note||''],
    [],
    ['품목코드','컬러','사이즈','주문수량','입고수량','생산중']
  ];
  for(const l of lines){
    const q=Number(l.qty||0),rc=Number(l.receivedQty||0);
    aoa.push([l.style||invParseKey(l.key).style,l.color||invParseKey(l.key).color,l.size||invParseKey(l.key).size,q,rc,Math.max(0,q-rc)]);
  }
  aoa.push(['합계','','',lines.reduce((s,l)=>s+Number(l.qty||0),0),lines.reduce((s,l)=>s+Math.min(Number(l.qty||0),Number(l.receivedQty||0)),0),lines.reduce((s,l)=>s+Math.max(0,Number(l.qty||0)-Number(l.receivedQty||0)),0)]);
  return aoa;
}
function invDownloadOrderExcel(orderId){
  const o=invState.orders.find(x=>x.id===orderId);
  if(!o)throw new Error('발주서를 찾지 못했습니다.');
  const ws=XLSX.utils.aoa_to_sheet(invOrderExcelRows(o));
  ws['!cols']=[{wch:16},{wch:14},{wch:8},{wch:10},{wch:10},{wch:10}];
  const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,ws,'발주서');
  XLSX.writeFile(wb,`발주서_${String(o.orderNo||o.id).replace(/[^\w가-힣-]/g,'_')}.xlsx`);
}
function invDownloadOrderTemplate(){
  const aoa=[['주문번호','공급처','주문일','품목코드','컬러','사이즈','수량','메모'],['PO-20261219-01','R&K','2026-12-19','B-S1','BLACK','S',100,'예시']];
  const ws=XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols']=[{wch:18},{wch:12},{wch:12},{wch:14},{wch:12},{wch:8},{wch:8},{wch:20}];
  const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,ws,'발주서');
  XLSX.writeFile(wb,'재고관리_외부발주서_양식.xlsx');
}
function invParseExternalOrdersWorkbook(wb){
  const out={orders:[],errors:[]};
  if(!wb||!Array.isArray(wb.SheetNames)){out.errors.push('엑셀 시트를 찾지 못했습니다.');return out;}
  const groups=new Map();
  for(const sh of wb.SheetNames){
    const aoa=invSheetAoa(wb,sh);
    for(let hi=0;hi<Math.min(aoa.length,30);hi++){
      const row=aoa[hi]||[];
      const styleCol=invHeaderIndex(row,['품목코드','STYLE','스타일','코드','CODE','품목명','품목']);
      const qtyCol=invHeaderIndex(row,['수량','QTY','QUANTITY','발주수량']);
      if(styleCol<0||qtyCol<0||qtyCol===styleCol)continue;
      const noCol=invHeaderIndex(row,['주문번호','PO','발주번호','주문No'],false);
      const supCol=invHeaderIndex(row,['공급처','거래처','매입처','SUPPLIER'],false);
      const dateCol=invHeaderIndex(row,['주문일','발주일','DATE'],false);
      const colorCol=invHeaderIndex(row,['컬러','COLOR','색상']);
      const sizeCol=invHeaderIndex(row,['사이즈','SIZE','규격']);
      const memoCol=invHeaderIndex(row,['메모','비고','REMARK'],false);
      for(let i=hi+1;i<aoa.length;i++){
        const r=aoa[i]||[];
        const style=norm(r[styleCol]),size=norm(r[sizeCol]),qty=num(r[qtyCol]);
        if(!style&&!size)continue;
        if(!style||!size||!(qty>0))continue;
        const color=colorCol>=0?norm(r[colorCol]):'';
        const no=(noCol>=0?norm(r[noCol]):'')||invNextOrderNo('EX');
        const key=invSkuKey(style,color,size);
        if(!groups.has(no))groups.set(no,{orderNo:no,supplier:(supCol>=0?norm(r[supCol]):'')||'R&K',orderDate:invDashToYmd(dateCol>=0?r[dateCol]:'')||invTodayYmd(),note:(memoCol>=0?norm(r[memoCol]):''),lines:[]});
        const g=groups.get(no);
        g.lines.push({key,style:invNormStyle(style),color:invNormColor(color),size:invNormSize(size),qty,receivedQty:0});
      }
      break;
    }
  }
  if(!groups.size)out.errors.push('외부 발주서 헤더(품목코드·사이즈·수량)를 찾지 못했습니다.');
  out.orders=[...groups.values()];
  return out;
}
async function invOnExternalOrderFileChange(input){
  const f=input&&input.files&&input.files[0];
  if(!f)return;
  try{
    const buf=await f.arrayBuffer();
    const wb=XLSX.read(new Uint8Array(buf),{type:'array'});
    const parsed=invParseExternalOrdersWorkbook(wb);
    if(!parsed.orders.length)throw new Error(parsed.errors.join(' / ')||'발주서 행을 찾지 못했습니다.');
    const docs=[];
    for(const g of parsed.orders){
      let no=norm(g.orderNo)||invNextOrderNo('EX');
      if(invState.orders.some(o=>invNormText(o.orderNo)===invNormText(no)))no=`${no}-${simpleHash(f.name+String(Date.now())).slice(0,4)}`;
      const doc={id:'ORD_'+simpleHash(no+'|'+Date.now()+'|'+Math.random()),orderNo:no,supplier:g.supplier||'R&K',orderDate:g.orderDate,leadDays:Number(invState.settings.leadDays||120),note:g.note||'',status:'pending',source:'external',lines:g.lines,createdAtMs:Date.now(),createdAtIso:invNowIso()};
      invRecalcOrderState(doc);
      docs.push(doc);
    }
    for(const doc of docs)invState.orders.unshift(doc);
    await invPersistOrders(docs);
    for(const doc of docs)await invEnsureItemsForLines(doc.lines);
    invState.ui.orderStatus=`✓ 외부 발주서 ${docs.length}건 등록 — ${invFmtNum(docs.reduce((s,d)=>s+d.lines.length,0))}개 SKU가 생산 중 수량에 반영됐습니다.`;
    invClearBanner();
  }catch(e){invState.ui.orderStatus='';invSetBanner('외부 발주서 엑셀을 읽지 못했습니다: '+(e.message||e),'bad');}
  invRenderOrderPanel();
}
async function invRegisterExternalOrder(){
  try{
    const orderNo=norm(document.getElementById('invExtOrderNo')?.value)||invNextOrderNo('EX');
    if(invState.orders.some(o=>invNormText(o.orderNo)===invNormText(orderNo)))throw new Error(`이미 있는 주문번호입니다: ${orderNo}`);
    const supplier=norm(document.getElementById('invExtSupplier')?.value)||'R&K';
    const orderDate=invDashToYmd(document.getElementById('invExtOrderDate')?.value)||invTodayYmd();
    const note=norm(document.getElementById('invExtMemo')?.value);
    const text=String(document.getElementById('invExtLinesText')?.value||'');
    const lines=[];const bad=[];
    for(const raw of text.split(/\r?\n/)){
      const line=raw.trim();if(!line)continue;
      const parts=line.split(/[,\t;]+/).map(x=>x.trim()).filter(x=>x!=='');
      let style='',color='',size='',qty=0;
      if(parts.length>=4){style=parts[0];color=parts[1];size=parts[2];qty=num(parts[3]);}
      else if(parts.length===3){style=parts[0];size=parts[1];qty=num(parts[2]);}
      else{bad.push(line);continue;}
      if(!style||!size||!(qty>0)){bad.push(line);continue;}
      lines.push({key:invSkuKey(style,color,size),style:invNormStyle(style),color:invNormColor(color),size:invNormSize(size),qty,receivedQty:0});
    }
    if(!lines.length)throw new Error('품목 줄을 "품목코드, 컬러, 사이즈, 수량" 형식으로 하나 이상 입력해 주세요.');
    const doc={id:'ORD_'+simpleHash(orderNo+'|'+Date.now()+'|'+Math.random()),orderNo,supplier,orderDate,leadDays:Number(invState.settings.leadDays||120),note,status:'pending',source:'external',lines,createdAtMs:Date.now(),createdAtIso:invNowIso()};
    invRecalcOrderState(doc);
    invState.orders.unshift(doc);
    await invEnsureItemsForLines(lines);
    await invPersistOrders([doc]);
    invState.ui.orderStatus=`✓ 외부 발주서 ${orderNo} 등록 — ${lines.length}개 SKU · ${invFmtNum(lines.reduce((s,l)=>s+l.qty,0))}장 생산 중 반영`+(bad.length?` · 형식 오류 ${bad.length}줄 건너뜀`:'');
    invClearBanner();
  }catch(e){invSetBanner('외부 발주서 등록 실패: '+(e.message||e),'bad');}
  invRenderOrderPanel();
}

/* ── 과거판매 · 분석 화면 ── */
function invAggregateHistoryRows(records){
  const map=new Map();
  for(const r of records){
    const ym=invYmdToYm(r.d);
    if(!ym)continue;
    const name=norm(r.name);
    if(!name)continue;
    const key=`${ym}|${invNormText(name)}|${invNormColor(r.color)}|${invNormSize(r.size)}|${invNormText(r.cust)}|${r.loc||''}`;
    if(!map.has(key))map.set(key,{ym,ymd:r.d,name,color:norm(r.color),size:norm(r.size),qty:0,cust:norm(r.cust),loc:r.loc||''});
    map.get(key).qty+=Number(r.qty||0);
  }
  return [...map.values()].filter(x=>x.qty!==0).map(x=>{const y=x.ymd;delete x.ymd;return x;});
}
async function invOnHistoryFilesChange(input){
  const files=[...(input&&input.files||[])];
  if(!files.length)return;
  const labelInput=document.getElementById('invHistoryLabel');
  let labelBase=norm(labelInput&&labelInput.value);
  invState.ui.historyBusy=true;
  invState.ui.historyStatus=`과거 판매 엑셀 ${files.length}개 읽는 중… (현재고와는 별도 보관)`;
  invRenderAnalysisPanel();
  await new Promise(r=>setTimeout(r,30));
  try{
    const added=[];const skipped=[];
    for(const f of files){
      const buf=await f.arrayBuffer();
      const wb=XLSX.read(new Uint8Array(buf),{type:'array'});
      const parsed=invParseSalesWorkbook(wb,{fileName:f.name});
      if(!parsed.records.length){skipped.push(`${f.name}: ${parsed.errors.join(', ')||'판매 행 없음'}`);continue;}
      const dates=parsed.records.map(r=>r.d).filter(Boolean).sort();
      const aggregated=invAggregateHistoryRows(parsed.records);
      const years=[...new Set(dates.map(d=>Number(d.slice(0,4))).filter(Boolean))].sort();
      const id='hist_'+simpleHash(`${f.name}|${f.size}|${f.lastModified}`);
      const meta={
        id,label:labelBase?`${labelBase} (${f.name})`:f.name,fileName:f.name,
        periodStart:dates[0]||'',periodEnd:dates[dates.length-1]||'',years,
        rowCount:aggregated.length,sourceRowCount:parsed.records.length,
        totalQty:parsed.records.reduce((s,r)=>s+r.qty,0),
        uploadedAtMs:Date.now(),source:'과거판매 엑셀'
      };
      /* 같은 파일 재업로드는 교체 */
      invState.historyMetas=invState.historyMetas.filter(x=>x.id!==id);
      invState.historyRowsByUpload.set(id,aggregated);
      invState.historyMetas.unshift(meta);
      invRebuildHistoryFlat();invState.historyRowsLoaded=true;
      await invSaveHistoryUpload(meta,aggregated);
      added.push(`${f.name} ${invFmtNum(parsed.records.length)}행 → ${aggregated.length}집계`);
    }
    if(labelInput)labelInput.value='';
    invState.ui.historyStatus=`✓ 과거 판매 업로드 완료 — ${added.join(' · ')||'없음'}${skipped.length?` · 건너뜀: ${skipped.join(' / ')}`:''} (현재고에는 0% 반영)`;
    invClearBanner();
  }catch(e){
    invState.ui.historyStatus='';
    invSetBanner('과거 판매 엑셀을 읽지 못했습니다: '+(e.message||e),'bad');
  }finally{invState.ui.historyBusy=false;invRenderAnalysisPanel();}
}
async function invDeleteHistoryUploadConfirm(id){
  const h=invState.historyMetas.find(x=>x.id===id);
  if(!h)return;
  if(typeof confirm==='function'&&!confirm(`과거 판매 자료 "${h.label||h.fileName||id}"을 삭제할까요?\n현재고에는 애초에 반영되지 않은 별도 자료입니다.`))return;
  try{
    invState.historyMetas=invState.historyMetas.filter(x=>x.id!==id);
    invState.historyRowsByUpload.delete(id);
    invState.historyRowsLoaded=true;
    invRebuildHistoryFlat();
    await invDeleteHistoryUpload(id);
    invState.ui.historyStatus=`과거 판매 자료 삭제 — ${h.label||h.fileName||id}`;
  }catch(e){invSetBanner('과거 판매 자료 삭제 실패: '+(e.message||e),'bad');}
  invRenderAnalysisPanel();
}
function invAnalysisRecords(computed){
  const src=invState.ui.analysisSource||'all';
  if(src==='history')return computed.records.filter(r=>r.source==='history');
  if(src==='current')return computed.records.filter(r=>r.source==='current');
  return computed.records;
}
function invAnalysisPeriods(A,B){
  return {A:{start:norm(A&&A.start),end:norm(A&&A.end)},B:{start:norm(B&&B.start),end:norm(B&&B.end)}};
}
function invSetAnalysisField(field,value){
  if(field==='source')invState.ui.analysisSource=value||'all';
  invState.ui.analysisRowKey='';
  invRenderAnalysisPanel();
}
function invSetAnalysisPeriod(field,value){
  const v=norm(value);
  if(field==='aStart')invState.ui.analysisAStart=v;
  else if(field==='aEnd')invState.ui.analysisAEnd=v;
  else if(field==='bStart')invState.ui.analysisBStart=v;
  else if(field==='bEnd')invState.ui.analysisBEnd=v;
  invState.ui.analysisRowKey='';
  invRenderAnalysisPanel();
}
function invApplyAnalysisPreset(preset){
  const computed=invGetComputed();
  const recs=invAnalysisRecords(computed);
  const p=InvCalc.presetPeriods(recs,computed.asOf,preset,computed.settings);
  invState.ui.analysisAStart=p.A.start;invState.ui.analysisAEnd=p.A.end;
  invState.ui.analysisBStart=p.B.start;invState.ui.analysisBEnd=p.B.end;
  invState.ui.analysisRowKey='';
  invState.ui.analysisStatus=`기간 적용 — ${p.label||preset}: A ${p.A.start}~${p.A.end} vs B ${p.B.start}~${p.B.end}`;
  invRenderAnalysisPanel();
}
function invSelectAnalysisRow(key){
  invState.ui.analysisRowKey=invState.ui.analysisRowKey===key?'':key;
  invRenderAnalysisPanel();
}
function invRenderAnalysisPanel(){
  const host=document.getElementById('invPanelAnalysis');
  if(!host)return;
  const computed=invGetComputed();
  const recs=invAnalysisRecords(computed);
  /* 기간 기본값: 연도 비교 */
  if(!invState.ui.analysisAStart&&!invState.ui.analysisAEnd&&!invState.ui.analysisBStart&&!invState.ui.analysisBEnd&&recs.length){
    const p=InvCalc.presetPeriods(recs,computed.asOf,'yoy',computed.settings);
    invState.ui.analysisAStart=p.A.start;invState.ui.analysisAEnd=p.A.end;
    invState.ui.analysisBStart=p.B.start;invState.ui.analysisBEnd=p.B.end;
  }
  const period=invAnalysisPeriods({start:invState.ui.analysisAStart,end:invState.ui.analysisAEnd},{start:invState.ui.analysisBStart,end:invState.ui.analysisBEnd});
  const hasPeriod=period.A.start&&period.A.end&&period.B.start&&period.B.end;
  const cmp=hasPeriod?InvCalc.comparePeriods(recs,period.A,period.B):{rows:[],totals:{A:0,B:0,diff:0,AWarehouse:0,AStore:0,BWarehouse:0,BStore:0}};
  const historyList=invState.historyMetas||[];
  let html='';
  /* 과거 시즌 판매 업로드 */
  html+=`<div class="inv-card"><div class="inv-card-head"><h3>과거 시즌 판매 데이터 <span class="inv-chip">별도 업로드</span></h3><span class="inv-chip">${historyList.length}건</span></div>
    <div class="inv-alert info"><b>현재고에 절대 미혼합</b> — 과거 판매 데이터는 현재고 숫자에 0% 섞이지 않습니다. <b>시즌 비교 · 거래처 원인 분석 · 내년 발주 추천</b>에만 사용합니다.</div>
    <p class="inv-hint">알자나 판매 엑셀(일자·상품명/품목명·수량, 있으면 컬러·치수/규격·거래처·구분) 또는 이카운트 판매입력 파일을 그대로 올려 주세요. 월별로 합쳐 가볍게 보관합니다.</p>
    <div class="inv-toolbar">
      <input id="invHistoryLabel" type="text" placeholder="라벨(선택, 예: 2026년 1~12월)" style="width:220px">
      <input id="invHistoryFile" type="file" accept=".xlsx,.xls" multiple onchange="invOnHistoryFilesChange(this)">
      <span class="inv-muted inv-small">현재고 반영: <b>0건</b> (별도 inventoryHistorySales 보관)</span>
    </div>
    ${invState.ui.historyStatus?`<div class="inv-inline-status ${invState.ui.historyBusy?'busy':''}">${invEsc(invState.ui.historyStatus)}</div>`:''}
    ${historyList.length?`<div class="inv-table-wrap inv-small-table"><table class="inv-table"><thead><tr><th>라벨</th><th>파일명</th><th>기간</th><th class="inv-num">행(집계)</th><th class="inv-num">수량 합</th><th>업로드</th><th>관리</th></tr></thead><tbody>
      ${historyList.map(h=>`<tr><td><b>${invEsc(h.label||h.fileName||h.id)}</b></td><td>${invEsc(h.fileName||'')}</td><td>${invEsc(invYmdToDash(h.periodStart)||'—')} ~ ${invEsc(invYmdToDash(h.periodEnd)||'—')}</td><td class="inv-num">${invFmtNum(h.rowCount)}</td><td class="inv-num">${invFmtNum(h.totalQty)}</td><td>${h.uploadedAtMs?invEsc(new Date(h.uploadedAtMs).toLocaleString('ko-KR')):'—'}</td><td><button type="button" class="btn danger inv-btn-sm" onclick="invDeleteHistoryUploadConfirm('${invEscAttr(h.id)}')">삭제</button></td></tr>`).join('')}
    </tbody></table></div>`:`<div class="inv-empty">아직 올린 과거 판매 자료가 없습니다. 올해(1~12월) 알자나 판매 엑셀을 한 번 올려 두면 내년 발주 추천과 시즌 비교에 쓰입니다.</div>`}
  </div>`;
  /* 기간/시즌 비교 */
  html+=`<div class="inv-card"><div class="inv-card-head"><h3>기간 · 시즌별 판매량 비교</h3><span class="inv-chip">창고/매장 분리</span></div>
    <div class="inv-toolbar">
      <label class="inv-field"><small>데이터</small><select onchange="invSetAnalysisField('source',this.value)">
        <option value="all" ${invState.ui.analysisSource==='all'?'selected':''}>과거 + 현재 판매</option>
        <option value="history" ${invState.ui.analysisSource==='history'?'selected':''}>과거 판매만</option>
        <option value="current" ${invState.ui.analysisSource==='current'?'selected':''}>현재 판매만</option>
      </select></label>
      <span class="inv-preset-btns">
        <button type="button" class="btn light inv-btn-sm" onclick="invApplyAnalysisPreset('yoy')">연도 비교</button>
        <button type="button" class="inv-btn-sm btn light" onclick="invApplyAnalysisPreset('recent3')">최근 3개월 vs 이전 3개월</button>
        ${INV_SEASON_KEYS.map(k=>`<button type="button" class="btn light inv-btn-sm" onclick="invApplyAnalysisPreset('${k}')">${invEsc(invSeasonInfo(k,computed.settings).label)} 시즌 비교</button>`).join('')}
      </span>
    </div>
    <div class="inv-toolbar inv-period-row">
      <span class="inv-period-tag bad">A</span>
      <label class="inv-field"><small>A 시작</small><input type="month" value="${invEscAttr(invState.ui.analysisAStart)}" onchange="invSetAnalysisPeriod('aStart',this.value)"></label>
      <label class="inv-field"><small>A 끝</small><input type="month" value="${invEscAttr(invState.ui.analysisAEnd)}" onchange="invSetAnalysisPeriod('aEnd',this.value)"></label>
      <span class="inv-arrow">vs</span>
      <span class="inv-period-tag">B</span>
      <label class="inv-field"><small>B 시작</small><input type="month" value="${invEscAttr(invState.ui.analysisBStart)}" onchange="invSetAnalysisPeriod('bStart',this.value)"></label>
      <label class="inv-field"><small>B 끝</small><input type="month" value="${invEscAttr(invState.ui.analysisBEnd)}" onchange="invSetAnalysisPeriod('bEnd',this.value)"></label>
      ${invState.ui.analysisStatus?`<span class="inv-muted inv-small">${invEsc(invState.ui.analysisStatus)}</span>`:''}
    </div>
    <div class="inv-kpi-grid inv-kpi-grid-4">
      ${invKpiCard('A 판매 합계',invFmtNum(cmp.totals.A)+'장',`창고 ${invFmtNum(cmp.totals.AWarehouse)} · 매장 ${invFmtNum(cmp.totals.AStore)}`)}
      ${invKpiCard('B 판매 합계',invFmtNum(cmp.totals.B)+'장',`창고 ${invFmtNum(cmp.totals.BWarehouse)} · 매장 ${invFmtNum(cmp.totals.BStore)}`)}
      ${invKpiCard('증감 (A−B)',invFmtSigned(cmp.totals.diff)+'장',cmp.totals.B?invFmtPct(cmp.totals.diff/Math.abs(cmp.totals.B)*100):'—',cmp.totals.diff>0?'ok':(cmp.totals.diff<0?'bad':''))}
      ${invKpiCard('비교 SKU',invFmtNum(cmp.rows.length),`과거 ${invFmtNum(recs.filter(r=>r.source==='history').length)}행 · 현재 ${invFmtNum(recs.filter(r=>r.source==='current').length)}행`)}
    </div>
    <p class="inv-hint inv-small">표의 <b>품목(컬러·사이즈)</b> 줄을 누르면 그 품목의 <b>거래처별 증감</b>이 아래에 펼쳐집니다. 과거 파일에 창고/매장 구분이 없으면 합계에만 잡히고 창고·매장 칸에는 빠집니다.</p>`;
  if(!cmp.rows.length)html+=`<div class="inv-empty">${hasPeriod?'선택한 기간에 비교할 판매 데이터가 없습니다. 과거 판매를 올리거나 기간을 바꿔 보세요.':'기간을 설정하면 판매량 비교가 나타납니다.'}</div>`;
  else{
    html+=`<div class="inv-table-wrap inv-compare-wrap"><table class="inv-table inv-compare-table"><thead><tr>
      <th>품목코드</th><th>컬러</th><th>사이즈</th>
      <th class="inv-num">A 합계</th><th class="inv-num">A 창고</th><th class="inv-num">A 매장</th>
      <th class="inv-num">B 합계</th><th class="inv-num">B 창고</th><th class="inv-num">B 매장</th>
      <th class="inv-num">증감</th><th class="inv-num">증감률</th><th>주요 증감 거래처</th>
    </tr></thead><tbody>`;
    for(const r of cmp.rows.slice(0,300)){
      const sel=invState.ui.analysisRowKey===r.key;
      const up=r.topUpVendor?`<span class="inv-pos">▲ ${invEsc(r.topUpVendor.cust)} ${invFmtSigned(r.topUpVendor.diff)}</span>`:'';
      const down=r.topDownVendor?`<span class="inv-neg">▼ ${invEsc(r.topDownVendor.cust)} ${invFmtSigned(r.topDownVendor.diff)}</span>`:'';
      const pct=r.pct==null?'—':`${r.pct>0?'+':''}${r.pct.toFixed(1)}%`;
      html+=`<tr class="inv-click-row ${sel?'inv-row-selected':''}" data-key="${invEscAttr(r.key)}" onclick="invSelectAnalysisRow(this.dataset.key)">
        <td><b>${invEsc(r.style)}</b></td><td>${invEsc(r.color)}</td><td>${invEsc(r.size)}</td>
        <td class="inv-num">${invFmtNum(r.A.total)}</td><td class="inv-num">${invFmtNum(r.A.warehouse)}</td><td class="inv-num">${invFmtNum(r.A.store)}</td>
        <td class="inv-num">${invFmtNum(r.B.total)}</td><td class="inv-num">${invFmtNum(r.B.warehouse)}</td><td class="inv-num">${invFmtNum(r.B.store)}</td>
        <td class="inv-num ${r.diff>0?'inv-pos':(r.diff<0?'inv-neg':'')}"><b>${invFmtSigned(r.diff)}</b></td>
        <td class="inv-num ${r.diff>0?'inv-pos':(r.diff<0?'inv-neg':'')}">${pct}</td>
        <td class="inv-vendor-sum">${[up,down].filter(Boolean).join(' · ')||'<span class="inv-muted">—</span>'}</td>
      </tr>`;
    }
    html+=`</tbody></table></div>`;
    if(cmp.rows.length>300)html+=`<div class="inv-muted inv-small">상위 300개 SKU만 표시 (전체 ${cmp.rows.length}개, |증감| 큰 순)</div>`;
  }
  /* 선택 SKU 거래처 증감 상세 */
  if(invState.ui.analysisRowKey&&hasPeriod&&typeof invCanView==='function'&&invCanView('vendorAnalysis')){
    const key=invState.ui.analysisRowKey;
    const delta=InvCalc.vendorDeltaFor(recs,key,period.A,period.B);
    const parts=invParseKey(key);
    html+=`<div class="inv-subbox inv-vendor-detail"><h4>품목 클릭 — 거래처별 판매 증감 분석: <span class="inv-key-strong">${invEsc(parts.style)} | ${invEsc(parts.color)} | ${invEsc(parts.size)}</span></h4>
      <div class="inv-muted inv-small">A ${invEsc(period.A.start)} ~ ${invEsc(period.A.end)} vs B ${invEsc(period.B.start)} ~ ${invEsc(period.B.end)} · 거래처별 A·B 판매량과 증감을 |증감| 큰 순으로 보여 줍니다.</div>
      ${delta.length?`<div class="inv-table-wrap"><table class="inv-table"><thead><tr><th>거래처</th><th class="inv-num">A 판매</th><th class="inv-num">B 판매</th><th class="inv-num">증감</th><th class="inv-num">A 비중</th><th>방향</th></tr></thead><tbody>
      ${delta.map(d=>{const aTot=delta.reduce((s,x)=>s+Math.max(0,x.qtyA),0);const share=aTot>0?Math.max(0,d.qtyA)/aTot*100:0;return `<tr><td><b>${invEsc(d.cust)}</b></td><td class="inv-num">${invFmtNum(d.qtyA)}</td><td class="inv-num">${invFmtNum(d.qtyB)}</td><td class="inv-num ${d.diff>0?'inv-pos':(d.diff<0?'inv-neg':'')}"><b>${invFmtSigned(d.diff)}</b></td><td class="inv-num">${share?invFmtPct(share,1):'—'}</td><td>${d.diff>0?invBadge('증가','ok'):(d.diff<0?invBadge('감소','bad'):invBadge('변동 없음','muted'))}</td></tr>`;}).join('')}
      </tbody></table></div>`:`<div class="inv-empty">이 품목은 선택한 기간에 판매 기록이 없습니다.</div>`}
    </div>`;
  }
  html+=`</div>`;
  host.innerHTML=html;
}
