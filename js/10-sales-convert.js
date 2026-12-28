/* js/10-sales-convert.js — 장끼 → 매출 변환(buildSales) · 검수 이슈
   구 index.html 인라인 스크립트 L2502~L3013 (실행 순서 유지용 파일) */
async function downloadCashReceipt(jobId=activeJobId,forceAll=false){
  try{
    assertCashReceiptValidation();
    const all=state.cashReceiptRows||[],pending=all.filter(r=>!currentReceiptConfirmations[r.id]?.confirmed);
    const rows=(forceAll||!pending.length)?all:pending;
    if(!rows.length)throw new Error('현금영수증 발급대상이 없습니다.');
    const name=(forceAll||!pending.length)?'현금영수증_일괄발급_전체대상_다시받기.xlsx':'현금영수증_일괄발급_자동완성.xlsx';
    XLSX.writeFile(receiptRowsToWorkbook(rows),name,{bookType:'xlsx'});if(jobId)await recordJobDownload(jobId,'receipt');
  }catch(e){showError(e)}
}
function downloadReceiptAuditList(){
  try{
    const rows=(state.cashReceiptRows||[]).map(r=>{const c=currentReceiptConfirmations[r.id]||{};return [r.date,r.no,r.total,r.supply,r.tax,(typeof invAdjReceiptMemoText==='function'?invAdjReceiptMemoText(r):(r.memo||'')),c.confirmed?'확인완료':'미확인',c.issueDate||'',c.approvalNo||currentReceiptDraftApprovals[r.id]||''];});
    if(!rows.length)throw new Error('현금영수증 발급대상이 없습니다.');
    const wb=XLSX.utils.book_new(),ws=XLSX.utils.aoa_to_sheet([['판매일','No.','총거래금액','공급가액','부가세액','원 적요','발급확인','실제 발급일','승인번호'],...rows]);
    ws['!cols']=[{wch:12},{wch:8},{wch:14},{wch:14},{wch:12},{wch:34},{wch:12},{wch:12},{wch:18}];XLSX.utils.book_append_sheet(wb,ws,'현금영수증 발급대상');XLSX.writeFile(wb,'현금영수증_발급대상_확인목록.xlsx');
  }catch(e){showError(e)}
}
window.downloadReceiptAuditList=downloadReceiptAuditList;
function buildMemoAndCash(settlements,customerMaps,issues){const memo=new Map(),cashTmp=[]; for(const f of settlements){const date=dateFromFilename(f.file.name); if(!date){issues.push({type:'파일 날짜',value:f.file.name,detail:'파일명에서 MMDD 날짜를 읽지 못함'});continue} if(!f.loc){issues.push({type:'매장/창고 구분',value:f.file.name,detail:'파일명에 매장/창고가 없고 자동판별 실패'});continue} const objs=objectsFromRows(f.a,f.header); for(const o of objs){const cust=norm(o['판매처']),no=o['No.']; if(!cust||no==null)continue; const k=keyTicket(f.loc,date,no,cust),note=normalizeMemo(o['장기비고']||''); if(note)memo.set(k,appendMemoText(memo.get(k)||'',note)); else if(!memo.has(k))memo.set(k,''); const amt=num(o['현금액']); if(amt!==0){const cm=resolveCustomer(customerMaps,cust,date); if(!cm.ok)issues.push({
  type:'현금 거래처 '+(cm.type==='ambiguous'?'중복':'미매칭'),
  value:cust,
  source:f.loc==='store'?'매장 정산':'창고 정산',
  sourceFile:f.file.name,
  candidateCodes:cm.values?[...cm.values]:[],
  detail:(cm.detail?cm.detail+' · ':'')+(cm.staleCode?`저장된 수동매칭 코드 ${cm.staleCode}은 최신 거래처리스트에 없음 · `:(cm.values?cm.values.join(', ')+' · ':''))+date+' No.'+no
}); cashTmp.push({date,loc:f.loc,no:Number(no)||0,row:[date,null,'1019','1089',cm.ok?cm.value:'[미매칭] '+cust,null,amt,null,null]});}}} cashTmp.sort((a,b)=>a.date.localeCompare(b.date)||((a.loc==='store'?0:1)-(b.loc==='store'?0:1))||a.no-b.no); return {memo,cash:cashTmp.map(x=>x.row)};}
function groupDetails(details){const tickets=new Map(),sampleKeys=new Set(); let sampleDetectedRows=0; for(const f of details){if(!f.loc)continue; const objs=objectsFromRows(f.a,f.header); for(const o of objs){const date=ymd(o['일자']); const cust=norm(o['받는곳']); const no=o['No.']; if(!date||!cust||no==null)continue; const k=keyTicket(f.loc,date,no,cust); const sampleCustomer=isSampleCustomer(cust); if(sampleCustomer){if(['판매','반품'].includes(norm(o['구분']))&&norm(o['상품명'])!=='부가세')sampleDetectedRows++;sampleKeys.add(k);} if(!tickets.has(k))tickets.set(k,{key:k,loc:f.loc,date,no,cust,rows:[],hasVat:false,sampleCustomer}); const t=tickets.get(k);if(sampleCustomer)t.sampleCustomer=true; const item=norm(o['상품명']); if(item==='부가세')t.hasVat=true; t.rows.push(o);}} return {tickets,sampleDetectedRows,sampleDetectedTickets:sampleKeys.size,sampleTickets:[...tickets.values()].filter(t=>t.sampleCustomer)};}

function money(v){return Number(v||0).toLocaleString('ko-KR')}
function toggleVatDetail(id){
  const el=document.getElementById(id);
  if(el)el.classList.toggle('hidden');
}
window.toggleVatDetail=toggleVatDetail;

function previewVatRows(ticket){
  const rows=ticket.rows.filter(o=>['판매','반품'].includes(norm(o['구분']))&&norm(o['상품명'])!=='부가세');
  return rows.map(o=>{
    const qty=num(o['수량']),rawUnit=num(o['단가']),originalAmount=num(o['금액']);
    const incUnit=roundUnitIncluded(rawUnit);
    const incSupply=incUnit*qty;
    const incTax=originalAmount-incSupply;
    const sepSupply=rawUnit*qty;
    const sepTax=roundAway(sepSupply*0.1);
    return {item:norm(o['상품명']),spec:norm(o['치수']),qty,rawUnit,originalAmount,incUnit,incSupply,incTax,sepSupply,sepTax};
  });
}
function buildSales(tickets,memo,customerMaps,itemMap,ticketOverrides,issues){
  const out=[],rowMeta=[],pending=[],autoVatApplied=[]; let sourceProductCount=0;
  const ordered=[...tickets.values()].sort((a,b)=>((a.loc==='store'?0:1)-(b.loc==='store'?0:1))||a.date.localeCompare(b.date)||(Number(a.no)||0)-(Number(b.no)||0));

  for(const t of ordered){
    const productRows=t.rows.filter(o=>['판매','반품'].includes(norm(o['구분']))&&norm(o['상품명'])!=='부가세');
    sourceProductCount+=productRows.length;
    if(!productRows.length)continue;

    let mode='separate';
    let vatSource=null;

    // 매장: 부가세행이 없으면 학습/저장 규칙 사용, 없으면 사용자 확인
    if(t.loc==='store'&&!t.hasVat){
      if(ticketOverrides[t.key] && ticketOverrides[t.key]!=='warehouse_confirm'){
        mode=ticketOverrides[t.key];
        vatSource='이번 검수 선택';
      }else{
        const info=getVatRuleInfo(t.cust);
        mode=info.mode;
        vatSource=info.source;
      }

      if(!mode){
        pending.push({...t,pendingKind:'store'});
        continue;
      }
    }

    // 창고: 부가세행이 없으면 매번 사용자 확인. 공급가 단가는 수정하지 않음.
    if(t.loc==='warehouse'&&!t.hasVat){
      if(ticketOverrides[t.key]==='warehouse_confirm'){
        mode='separate';
        vatSource='창고 누락 확인 완료';
      }else{
        pending.push({...t,pendingKind:'warehouse'});
        continue;
      }
    }

    const cm=resolveCustomer(customerMaps,t.cust,t.date);
    if(cm.warning)issues.push({type:'판매 거래처 장끼명 불일치 경고',value:t.cust,source:t.loc==='store'?'매장 판매내역':'창고 판매내역',detail:`${t.date} No.${t.no} · ${cm.value} (${cm.customer?.name||''}) · 이카운트 장끼명: ${cm.customer?.jangkiName||''} · 사용자 저장규칙으로 연결됨`});
    if(!cm.ok)issues.push({
      type:'판매 거래처 '+(cm.type==='ambiguous'?'중복':'미매칭'),
      value:t.cust,
      source:t.loc==='store'?'매장 판매내역':'창고 판매내역',
      candidateCodes:cm.values?[...cm.values]:[],
      detail:(cm.detail?cm.detail+' · ':'')+(cm.staleCode?`저장된 수동매칭 코드 ${cm.staleCode}은 최신 거래처리스트에 없음 · `:(cm.values?cm.values.join(', ')+' · ':''))+t.date+' No.'+t.no
    });

    const ticketMemo=normalizeMemo(memo.get(t.key)||'');
    let firstProductRow=true;

    const autoDetails=[];
    let autoOriginalTotal=0,autoSupplyTotal=0,autoTaxTotal=0;

    for(const [productIndex,o] of productRows.entries()){
      const rawItem=norm(o['상품명']);
      // v4.48: '반영제외'는 같은 품목명 전체가 아니라 이 장끼의 이 한 줄만 제외한다.
      const occurrenceKey=safeId(`itemrow|${t.key}|${productIndex}|${rawItem}`);
      if(currentItemOneTimeExclusions[occurrenceKey])continue;

      const im=resolveItem(itemMap,rawItem);
      if(!im.ok)issues.push({
        type:'품목 '+(im.type==='ambiguous'?'중복':'미매칭'),
        value:rawItem,
        occurrenceKey,
        ticketKey:t.key,
        productIndex,
        detail:im.values?im.values.join(', '):t.date+' No.'+t.no
      });

      const qty=num(o['수량']),rawUnit=num(o['단가']),originalAmount=num(o['금액']);
      let unit=rawUnit,supply,tax;

      if(t.loc==='store'&&mode==='included'){
        unit=roundUnitIncluded(rawUnit);
        supply=unit*qty;
        tax=originalAmount-supply;
      }else{
        unit=rawUnit;
        supply=unit*qty;
        tax=roundAway(supply*0.1);
      }

      // 자동 적용된 매장 장끼는 상세 검수용 값 저장
      if(t.loc==='store'&&!t.hasVat && vatSource && vatSource!=='이번 검수 선택'){
        autoDetails.push({
          item:rawItem,
          spec:norm(o['치수']),
          qty,
          rawUnit,
          convertedUnit:unit,
          originalAmount,
          supply,
          tax
        });
        autoOriginalTotal+=originalAmount;
        autoSupplyTotal+=supply;
        autoTaxTotal+=tax;
      }

      const isFirst=firstProductRow;
      const note=isFirst&&ticketMemo?ticketMemo:null;
      out.push([
        t.date,t.no,
        cm.ok?cm.value:'[미매칭] '+t.cust,
        null,'100','11',null,null,
        im.ok?im.value:'[미매칭] '+rawItem,
        null,norm(o['치수']),
        qty,unit,null,supply,tax,note,null
      ]);
      rowMeta.push({ticketKey:t.key,loc:t.loc,date:t.date,no:t.no,cust:t.cust,first:isFirst});
      firstProductRow=false;
    }

    if(t.loc==='store'&&!t.hasVat && vatSource && vatSource!=='이번 검수 선택'){
      autoVatApplied.push({
        key:t.key,date:t.date,no:t.no,cust:t.cust,loc:t.loc,
        mode,source:vatSource,productCount:productRows.length,
        details:autoDetails,
        originalTotal:autoOriginalTotal,
        supplyTotal:autoSupplyTotal,
        taxTotal:autoTaxTotal
      });
    }
  }

  return {out,rowMeta,pending,autoVatApplied,sourceProductCount};
}
function attachGeneralCodesFromSalesTickets(rows,tickets,customerMaps){
  const byTicket=new Map();
  for(const t of tickets||[]){
    const raw=norm(t.cust||'');if(!raw.startsWith('일반-'))continue;
    const cm=resolveCustomer(customerMaps,raw,t.date);if(!cm?.ok)continue;
    const code=norm(cm.value);if(!code)continue;
    byTicket.set(keyTicket(t.loc,t.date,t.no,raw),code);
  }
  return (rows||[]).map(r=>{
    const raw=norm(r.sourceCustomerName||r.cust||''),code=byTicket.get(r.ticketKey||r.id)||'';
    if(code){const ident=generalCustomerIdentity(raw||r.cust,code,'sales-ticket');return {...r,cust:ident.cust||r.cust,custCode:code,custCodeSource:'sales-ticket'};}
    const ident=generalCustomerIdentity(raw||r.cust,r.custCode||'',r.custCodeSource||'');
    return {...r,cust:ident.cust||r.cust,custCode:ident.code||'',custCodeSource:ident.codeSource||r.custCodeSource||''};
  });
}
function dedupeIssues(items){
  const m=new Map();
  for(const x of items){
    const source=x.source||'';
    const k=x.type==='S/P·SP 거래처 매출 입력선택'
      ? x.type+'|'+String(x.ticketKey||x.ticketKeys?.[0]||'')
      : x.type==='품목 미매칭'&&x.occurrenceKey
        ? x.type+'|'+String(x.occurrenceKey)
        : x.type+'|'+x.value+'|'+source;
    if(!m.has(k)){
      m.set(k,{
        ...x,
        count:1,
        details:x.detail?[x.detail]:[],
        sourceFiles:x.sourceFile?[x.sourceFile]:[],
        candidateCodes:[...new Set(x.candidateCodes||[])],
        ticketKeys:[...new Set([...(x.ticketKeys||[]),...(x.ticketKey?[x.ticketKey]:[])])]
      });
    }else{
      const cur=m.get(k);
      cur.count++;
      if(x.detail&&!cur.details.includes(x.detail))cur.details.push(x.detail);
      if(x.sourceFile&&!cur.sourceFiles.includes(x.sourceFile))cur.sourceFiles.push(x.sourceFile);
      cur.candidateCodes=[...new Set([...(cur.candidateCodes||[]),...(x.candidateCodes||[])])];
      cur.ticketKeys=[...new Set([...(cur.ticketKeys||[]),...(x.ticketKeys||[]),...(x.ticketKey?[x.ticketKey]:[])])];
    }
  }
  return [...m.values()].map(x=>({
    ...x,
    detail:x.details?.length?x.details.join(' / '):(x.detail||''),
    sourceFile:x.sourceFiles?.length?x.sourceFiles.join(' / '):(x.sourceFile||'')
  }));
}
function customerCandidateByCode(code){
  const key=norm(code);
  return (cloud.runtimeCustomers||[]).find(c=>norm(c.code)===key)||null;
}
function customerCandidateLabel(code){
  const c=customerCandidateByCode(code);
  if(!c)return String(code||'');
  let label=`${c.code} · ${c.name}`;
  if(c.jangkiName)label+=` · 장끼:${c.jangkiName}`;
  return label;
}
function groupCustomerDuplicateIssues(rows){
  const map=new Map();
  for(const x of rows||[]){
    if(!(x.type?.includes('거래처')&&x.type.includes('중복')))continue;
    const key=norm(x.value);
    if(!map.has(key))map.set(key,{
      alias:x.value,
      count:0,
      candidateCodes:[],
      sources:[],
      details:[]
    });
    const g=map.get(key);
    g.count+=Number(x.count||1);
    g.candidateCodes=[...new Set([...g.candidateCodes,...(x.candidateCodes||[])])];
    const src=[x.source,x.sourceFile].filter(Boolean).join(' · ');
    if(src&&!g.sources.includes(src))g.sources.push(src);
    const detailList=x.details?.length?x.details:[x.detail];
    for(const detail of detailList.filter(Boolean)){
      const cleaned=String(detail).replace(/^[\d,\s-]+\s*·\s*/,'');
      if(cleaned&&!g.details.includes(cleaned))g.details.push(cleaned);
    }
  }
  return [...map.values()];
}
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))} function escAttr(s){return esc(s)}
function renderIssues(issues,meta){
  const d=dedupeIssues(issues),box=$('issueBox');
  d.forEach((x,i)=>x._issueIndex=i);
  if(!d.length&&!(meta.unclassifiedFiles||[]).length){
    box.innerHTML='<span class="ok">✓ 매칭/파일 오류 없음</span>';
    return;
  }

  let html='';
  if(meta.unclassifiedFiles?.length){
    html+='<p class="bad"><b>판별 못한 파일:</b> '+meta.unclassifiedFiles.map(esc).join(', ')+'</p>';
  }

  const duplicateGroups=groupCustomerDuplicateIssues(d);
  const duplicateKeys=new Set(duplicateGroups.map(g=>norm(g.alias)));
  const normalRows=d.filter(x=>!(x.type?.includes('거래처')&&x.type.includes('중복')&&duplicateKeys.has(norm(x.value))));

  if(duplicateGroups.length||normalRows.length){
    html+='<table><thead><tr><th>구분</th><th>출처</th><th>값</th><th>건수</th><th>처리/상세</th></tr></thead><tbody>';

    for(let gi=0;gi<duplicateGroups.length;gi++){
      const g=duplicateGroups[gi];
      const selectId=`customerdup_${gi}`;
      const options=(g.candidateCodes||[]).map(code=>
        `<option value="${escAttr(code)}">${esc(customerCandidateLabel(code))}</option>`
      ).join('');
      const sourceText=g.sources.length
        ? g.sources.map(x=>`<div><b>${esc(x)}</b></div>`).join('')
        : '-';
      const detailHtml=g.details.length
        ? `<details class="customerDupDetails"><summary>관련 거래 ${g.count}건 상세보기</summary><div class="customerDupMeta">${g.details.map(esc).join('<br>')}</div></details>`
        : `<div class="customerDupMeta">관련 거래 ${g.count}건</div>`;

      const action=(g.candidateCodes||[]).length
        ? `<div class="customerDupResolve">
             <select id="${selectId}">
               <option value="">이카운트 거래처 선택</option>
               ${options}
             </select>
             <button class="btn light" onclick="saveCustomerDuplicateAlias(${gi})">선택한 거래처로 영구매칭</button>
           </div>
           <div class="customerDupCandidateHint">한 번 저장하면 같은 장끼 거래처명의 판매·현금 거래에 모두 자동 적용됩니다.</div>
           ${detailHtml}`
        : `<div class="customerDupMeta">후보 거래처코드를 찾지 못했습니다. 거래처 기준정보를 확인해 주세요.</div>${detailHtml}`;

      html+=`<tr>
        <td>거래처 중복</td>
        <td>${sourceText}</td>
        <td><b>${esc(g.alias)}</b></td>
        <td>${g.count}</td>
        <td>${action}</td>
      </tr>`;
    }

    let actionSeq=0;
    for(const x of normalRows){
      const i=actionSeq++;
      const sourceText=x.source
        ? `<b>${esc(x.source)}</b>${x.sourceFile?`<div class="small">${esc(x.sourceFile)}</div>`:''}`
        : '-';

      let action=esc(x.detail||'');

      if(x.type==='품목 미매칭'){
        action=`<div class="itemmatch"><input id="itemmatch_${i}" list="itemChoices" placeholder="매칭할 품목코드 입력 (직접 코드 가능)"><button class="btn light" onclick="saveItemAliasOnce(${i},'${escAttr(x.value)}')">이번만 이 품목으로 매칭</button><button class="btn light" onclick="saveItemAlias(${i},'${escAttr(x.value)}')">앞으로 이 품목으로 매칭</button><button class="btn danger" onclick="excludeItemOnce('${escAttr(x.occurrenceKey||'')}','${escAttr(x.value)}','${escAttr(x.detail||'')}')">반영제외</button></div><div class="small">${esc(x.detail||'')} · 반영제외는 <b>이 건만</b> 판매입력·최종매출·재고 판매(−)에서 모두 뺍니다.</div>`;
      }else if(x.type.includes('거래처')&&x.type.includes('미매칭')){
        action=`<div class="customerMatch"><input id="customermatch_${i}" list="customerChoices" placeholder="거래처코드 입력 (리스트에 없어도 직접 지정 가능)"><button class="btn light" onclick="saveCustomerAlias(${i},'${escAttr(x.value)}')">앞으로 이 거래처로 매칭</button></div><div class="small">${esc(x.detail||'')}</div>`;
      }else if(x.type==='S/P·SP 거래처 매출 입력선택'){
        const decision=x.sampleDecision||'';
        const status=decision==='include'
          ? '<div class="ok"><b>현재 선택: 매출 입력</b> · 이 장끼는 판매입력에 포함됩니다.</div>'
          : decision==='exclude'
            ? '<div class="bad"><b>현재 선택: 입력 제외</b> · 이 장끼는 판매입력에서 빠집니다.</div>'
            : '<div class="warn"><b>판매입력 여부를 선택해 주세요.</b> 선택 전에는 이 장끼를 판매입력에 넣지 않습니다.</div>';
        const includeCls=decision==='include'?'btn':'btn light';
        const excludeStyle=decision==='exclude'?'background:#b91c1c;color:#fff;border-color:#b91c1c':'';
        action=`${status}<div class="small" style="margin:4px 0 7px">${esc(x.detail||'')}</div><div style="display:flex;gap:6px;flex-wrap:wrap"><button class="${includeCls}" onclick="setSampleSalesDecision(${x._issueIndex},'include')">매출 입력${decision==='include'?' ✓':''}</button><button class="btn light" style="${excludeStyle}" onclick="setSampleSalesDecision(${x._issueIndex},'exclude')">입력 제외${decision==='exclude'?' ✓':''}</button></div>`;
      }

      html+=`<tr>
        <td>${esc(x.type)}</td>
        <td>${sourceText}</td>
        <td>${esc(x.value)}</td>
        <td>${x.count}</td>
        <td>${action}</td>
      </tr>`;
    }
    html+='</tbody></table>';
  }

  box.innerHTML=html;
  window._dedupIssues=d;
  window._customerDuplicateGroups=duplicateGroups;
}
window.setSampleSalesDecision=async function(issueIndex,decision){
  try{
    if(!['include','exclude'].includes(decision))throw new Error('S/P·SP 매출 처리방식을 선택해 주세요.');
    const x=(window._dedupIssues||[])[Number(issueIndex)];
    if(!x||x.type!=='S/P·SP 거래처 매출 입력선택')throw new Error('선택할 S/P·SP 매출 항목을 찾지 못했습니다.');
    const keys=[...new Set(x.ticketKeys||[])];
    if(!keys.length)throw new Error('선택대상 장끼 정보를 찾지 못했습니다.');
    const now=Date.now();
    for(const k of keys)currentSampleConfirmations[k]={decision,decidedAtMs:now};
    const id=activeJobId||jobIdForCurrentState();
    if(user&&id)await cloudJobDoc(id).set({sampleConfirmations:{...currentSampleConfirmations},updatedAtMs:Date.now(),updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
    await processAll(state.parsed?.ticketOverrides||{});
  }catch(e){alert(e.message||e)}
};
async function saveCustomerAlias(i,alias){
  try{
    const val=norm($('customermatch_'+i).value);
    if(!val)throw new Error('매칭할 거래처코드를 입력해 주세요.');

    // 숫자 코드를 입력했다면 거래처명/장끼명이 우연히 같은 다른 고객보다
    // 정확한 코드일치를 우선한다. 같은 코드가 이력상 여러 행 있어도
    // 이것만으로 중복 오류를 내지 않는다.
    const customers=cloud.runtimeCustomers||[];
    const exactCode=customers.filter(c=>norm(c.code)===val);
    const candidates=exactCode.length?exactCode:customers.filter(c=>
      norm(c.name)===val || norm(c.jangkiName)===val
    );
    const candidateCodes=[...new Set(candidates.map(c=>norm(c.code)))];
    if(candidateCodes.length>1){
      throw new Error('여러 거래처가 검색됩니다. 거래처코드를 정확히 입력해 주세요.');
    }

    let data, message;
    if(candidates.length){
      // 같은 코드를 공유하는 이력 행이면 최신/실제 정보를 우선 표시한다.
      const target=candidates.find(c=>!customerAppliedPeriod(c.applied||'').end)||candidates[0];
      data={
        alias:norm(alias),
        targetName:target.name,
        targetJangkiName:target.jangkiName||'',
        manualCode:target.code||'',
        allowMissingCode:false,
        manualCodeExplicit:false,
        disabled:false,
        source:'salesManualMatch',
        updatedAt:firebase.firestore.FieldValue.serverTimestamp()
      };
      message=`<b>${esc(alias)}</b> → <b>${esc(target.name)}</b> 거래처 매칭을 저장했습니다. 다음 변환에서도 최신 거래처리스트의 현재 코드를 우선 확인합니다.`;
    }else{
      // 원래 기능 복원: 최신 거래처목록에 없는 코드라도 사용자가 직접 입력하면 영구매칭 가능.
      // 거래처명 오타를 코드로 잘못 저장하지 않도록 숫자/하이픈 형태만 직접코드로 허용.
      if(!/^[0-9][0-9-]*$/.test(val)){
        throw new Error('최신 거래처리스트에서 찾지 못했습니다. 목록에 없는 거래처를 수기로 매칭하려면 거래처코드를 숫자로 직접 입력해 주세요.');
      }
      data={
        alias:norm(alias),
        targetName:'',
        targetJangkiName:'',
        manualCode:val,
        allowMissingCode:true,
        manualCodeExplicit:true,
        disabled:false,
        source:'explicitManualCode',
        updatedAt:firebase.firestore.FieldValue.serverTimestamp()
      };
      message=`<b>${esc(alias)}</b> → 거래처코드 <b>${esc(val)}</b>로 수기매칭했습니다. 이 코드는 최신 거래처리스트에 없어도 사용자가 직접 지정한 코드로 계속 변환됩니다.`;
    }

    // 매출 중 신규 거래처를 사용자가 직접 매칭한 경우 그룹 미설정을 이유로 막지 않는다.
    // 향후 거래처리스트 업데이트/로그인에서 자동 정리 대상이 되지 않도록 표식을 남긴다.
    data.explicitUserMatch=true;
    const prior=cloud.customerAliases.get(norm(alias));
    // v5.02: 수기 매칭 저장일부터 이 코드를 우선한다(그 전 날짜는 기존 이력 판정 유지).
    // 같은 코드를 다시 저장할 때는 처음 수기 저장한 날을 유지한다.
    data.manualCodeFrom=(prior?.explicitUserMatch===true&&norm(prior.manualCode)===norm(data.manualCode)&&norm(prior.manualCodeFrom||''))||customerAsOf();
    const choice=await validateNewJangkiAlias(alias,data.manualCode);
    if(!choice.save){$('statusBox').innerHTML=`<p class="warn">${esc(choice.message)}</p>`;return;}
    data.sharedCodeApproved=choice.sharedCodeApproved;
    if(prior?.history)data.history=[...prior.history];
    await userCol('customerAliases').doc(safeId(alias)).set(data,{merge:true});
    cloud.customerAliases.set(norm(alias),{...prior,...data,updatedAt:null});renderCustomerRulesAfterSave();
    await processAll(state.parsed?.ticketOverrides||{});
    // '저장완료'만 띄우고 실제 판매내역에서 미매칭으로 남는 것을 막는다.
    // 날짜가 지정된 코드라면 적용일 이전 매출은 이력 규칙이 우선할 수 있다.
    const relevant=(state.parsed?.tickets instanceof Map?[...state.parsed.tickets.values()]:[])
      .filter(t=>norm(t.cust)===norm(alias));
    const unmatched=relevant.filter(t=>{
      const applied=resolveCustomer(cloud.customerMaps,alias,t.date);
      return !applied.ok||norm(applied.value)!==norm(data.manualCode);
    });
    if(unmatched.length){
      $('statusBox').innerHTML=`<p class="warn">⚠ <b>${esc(alias)}</b>의 코드는 저장됐지만, ${unmatched.length}건은 거래일자별 적용코드가 입력한 코드와 달라. 거래처리스트의 적용일/과거 연결이력을 확인해 줘.</p>`;
    }else{
      $('statusBox').innerHTML=`<p class="ok">✓ ${message}</p>`;
    }
  }catch(e){alert(e.message||e)}
}

async function saveCustomerDuplicateAlias(groupIndex){
  try{
    const g=window._customerDuplicateGroups?.[groupIndex];
    if(!g)throw new Error('중복 거래처 정보를 찾지 못했습니다. 다시 계산해 주세요.');
    const val=norm($(`customerdup_${groupIndex}`)?.value);
    if(!val)throw new Error('연결할 이카운트 거래처를 선택해 주세요.');

    const target=customerCandidateByCode(val);
    if(!target)throw new Error('최신 거래처리스트에서 선택한 거래처코드를 찾지 못했습니다.');

    const data={
      alias:norm(g.alias),
      targetName:target.name||'',
      targetJangkiName:target.jangkiName||'',
      manualCode:target.code||val,
      allowMissingCode:false,
      manualCodeExplicit:false,
      disabled:false,
      source:'salesManualMatch',
      selectedFromAmbiguous:true,
      explicitUserMatch:true,
      updatedAt:firebase.firestore.FieldValue.serverTimestamp()
    };

    data.explicitUserMatch=true;
    const prior=cloud.customerAliases.get(norm(g.alias));
    data.manualCodeFrom=(prior?.explicitUserMatch===true&&norm(prior.manualCode)===norm(data.manualCode)&&norm(prior.manualCodeFrom||''))||customerAsOf();
    const choice=await validateNewJangkiAlias(g.alias,data.manualCode);
    if(!choice.save){$('statusBox').innerHTML=`<p class="warn">${esc(choice.message)}</p>`;return;}
    data.sharedCodeApproved=choice.sharedCodeApproved;
    if(prior?.history)data.history=[...prior.history];
    await userCol('customerAliases').doc(safeId(g.alias)).set(data,{merge:true});
    cloud.customerAliases.set(norm(g.alias),{...prior,...data,updatedAt:null});renderCustomerRulesAfterSave();

    await processAll(state.parsed?.ticketOverrides||{});
    $('statusBox').innerHTML=`<p class="ok">✓ <b>${esc(g.alias)}</b> → <b>${esc(target.name)}</b> (${esc(target.code)})로 영구매칭했습니다. 같은 이름의 판매·현금 거래에 모두 적용했습니다.</p>`;
  }catch(e){alert(e.message||e)}
}
window.saveCustomerDuplicateAlias=saveCustomerDuplicateAlias;

function resolveItemTargetInput(i){
  const val=norm($('itemmatch_'+i)?.value||'');
  if(!val)throw new Error('매칭할 품목코드를 입력해 주세요.');
  let item=cloud.itemByCode.get(val);
  if(!item){const r=mapResolve(cloud.itemNameToCodes,val);if(r.ok)item=cloud.itemByCode.get(norm(r.value));}
  return {val,item,itemCode:item?item.code:val,itemName:item?item.name:'(수동 지정 코드)'};
}
async function saveItemAliasOnce(i,alias){
  try{
    if(!user)throw new Error('로그인이 필요합니다.');
    const {item,itemCode,itemName}=resolveItemTargetInput(i),key=norm(alias);
    if(!key)throw new Error('원본 품목명을 찾지 못했습니다.');
    const data={alias:key,itemCode,itemName,manualCode:!item,scope:'currentJob',updatedAtMs:Date.now()};
    currentItemOneTimeAliases[key]=data;
    const id=activeJobId||jobIdForCurrentState();
    if(id)await cloudJobDoc(id).set({itemOneTimeAliases:{...currentItemOneTimeAliases},itemOneTimeExclusions:{...currentItemOneTimeExclusions},updatedAtMs:Date.now(),updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
    await processAll(state.parsed?.ticketOverrides||{});
    $('statusBox').innerHTML=`<p class="ok">✓ <b>${esc(alias)}</b> → <b>${esc(itemCode)}</b>로 <b>이번 작업에서만</b> 매칭했습니다. 품목 영구매칭 규칙에는 저장하지 않았습니다.</p>`;
  }catch(e){alert(e.message||e)}
}
window.saveItemAliasOnce=saveItemAliasOnce;
async function excludeItemOnce(occurrenceKey,alias,detail){
  try{
    if(!user)throw new Error('로그인이 필요합니다.');
    const rowKey=norm(occurrenceKey);
    if(!rowKey)throw new Error('제외할 품목 건을 찾지 못했습니다.');
    const where=detail?`\n${detail}`:'';
    if(!confirm(`"${alias}" 품목 중 이 건만 판매입력·최종매출·재고 판매(−)에서 제외할까요?${where}\n\n같은 품목명의 다른 건은 그대로 유지됩니다.\n매출 내역·최종매출·재고 판매(−)에서도 빠지고, 원본 장끼/일별정산 파일은 그대로 보존됩니다.`))return;

    currentItemOneTimeExclusions[rowKey]={
      occurrenceKey:rowKey,
      alias:norm(alias),
      detail:detail||'',
      scope:'currentJobRow',
      excluded:true,
      updatedAtMs:Date.now()
    };

    const id=activeJobId||jobIdForCurrentState();
    if(id)await cloudJobDoc(id).set({
      itemOneTimeExclusions:{...currentItemOneTimeExclusions},
      updatedAtMs:Date.now(),
      updatedAt:firebase.firestore.FieldValue.serverTimestamp()
    },{merge:true});

    await processAll(state.parsed?.ticketOverrides||{});
    $('statusBox').innerHTML=`<p class="warn">✓ <b>${esc(alias)}</b> 중 <b>${esc(detail||'선택한 1건')}</b>만 반영제외했습니다. 같은 품목명의 다른 건은 그대로 유지됩니다. · 매출 내역·최종매출·재고 판매(−)에서도 빠졌습니다.</p>`;
  }catch(e){alert(e.message||e)}
}
window.excludeItemOnce=excludeItemOnce;
async function saveItemAlias(i,alias){try{const {item,itemCode,itemName}=resolveItemTargetInput(i);const key=norm(alias); const data={alias:key,itemCode:itemCode,itemName:itemName,manualCode:!item,updatedAt:firebase.firestore.FieldValue.serverTimestamp()}; await userCol('itemAliases').doc(safeId(alias)).set(data,{merge:true}); cloud.aliases.set(key,{...data,updatedAt:null});
// 현재 작업의 임시매칭이 있었다면 영구매칭 선택을 우선 적용하도록 제거
if(currentItemOneTimeAliases[key]){delete currentItemOneTimeAliases[key];const id=activeJobId||jobIdForCurrentState();if(id)await cloudJobDoc(id).set({itemOneTimeAliases:{...currentItemOneTimeAliases},updatedAtMs:Date.now(),updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});}
updateMasterStats(); renderItemRuleManager(); renderRulesDashboard(); await processAll(state.parsed?.ticketOverrides||{}); $('statusBox').innerHTML=`<p class="ok">✓ <b>${esc(alias)}</b> → <b>${esc(itemCode)}</b> 매칭규칙을 Firebase에 저장했습니다.${item?'':' <span class="small">기준 품목리스트에 없는 수동 지정 코드로 저장됨</span>'} 다른 PC에서도 자동 적용됩니다.</p>`;}catch(e){alert(e.message||e)}}
