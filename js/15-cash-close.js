/* js/15-cash-close.js — 매장 현금 월마감 · 사입비 정산
   구 index.html 인라인 스크립트 L4395~L4802 (실행 순서 유지용 파일) */
// ===== 월 현금수금/사입비 =====
function cashCloseRowsTotal(rows){return (rows||[]).reduce((s,r)=>s+Number(r.amount||0),0)}
function cashCloseMonthDocId(month){return safeId(String(month||'').replace(/[^0-9-]/g,''))}
function cashCloseHistoryUpsert(doc){const month=doc?.month;if(!month)return;const arr=cashCloseState.history||[],i=arr.findIndex(x=>x.month===month);if(i>=0)arr[i]={...arr[i],...doc};else arr.push(doc);cashCloseState.history=arr.sort((a,b)=>String(a.month).localeCompare(String(b.month)))}
async function saveCashCloseMonth(patch={}){if(!user)return;const month=$('cashCloseMonth')?.value||'';if(!/^\d{4}-\d{2}$/.test(month))return;const payload={month,...patch,updatedAt:firebase.firestore.FieldValue.serverTimestamp(),updatedAtMs:Date.now()};await userCol('cashCloseMonths').doc(cashCloseMonthDocId(month)).set(payload,{merge:true});cashCloseHistoryUpsert({...payload,updatedAt:null});if(typeof noteAutoSaveSuccess==='function')noteAutoSaveSuccess();renderCashCloseMonthlyVendor()}
async function loadCashCloseHistory(){if(!user)return;try{const snap=await userCol('cashCloseMonths').get();cashCloseState.history=snap.docs.map(d=>({id:d.id,...(d.data()||{})})).sort((a,b)=>String(a.month||'').localeCompare(String(b.month||'')));cashCloseState.historyLoaded=true;await loadCashCloseMonthState($('cashCloseMonth')?.value||'',{restoreRows:false});renderCashCloseMonthlyVendor()}catch(e){console.warn('월 현금마감 이력 불러오기 실패',e)}}
async function loadCashCloseMonthState(month,{restoreRows=true}={}){const doc=(cashCloseState.history||[]).find(x=>x.month===month);cashCloseState.bankAdjustments=Array.isArray(doc?.bankAdjustments)?doc.bankAdjustments:[];cashCloseState.cashFloatDelta=Number.isFinite(Number(doc?.cashFloatDelta))?Number(doc.cashFloatDelta||0):0;if($('cashFloatDelta'))$('cashFloatDelta').value=cashCloseState.cashFloatDelta||'';if(restoreRows&&doc){cashCloseState.purchaseRows=Array.isArray(doc.cashPurchaseRows)?doc.cashPurchaseRows:[];cashCloseState.purchaseBankRows=Array.isArray(doc.bankPurchaseRows)?doc.bankPurchaseRows:[];cashCloseState.purchaseMiscRows=Array.isArray(doc.miscCashRows)?doc.miscCashRows:[];cashCloseState.collectionRows=Array.isArray(doc.collectionRows)?doc.collectionRows:[];cashCloseState.collectionTotalOverride=doc.collectionTotalOverride==null?null:Number(doc.collectionTotalOverride);if($('bankDepositTotal')&&Number.isFinite(Number(doc.bankDepositTotal)))$('bankDepositTotal').value=Number(doc.bankDepositTotal||0)}renderCashAdjustments();if(restoreRows)recalcCashClose();}
async function loadPurchaseExpense(file){try{const parsed=await parsePurchaseExpenseFile(file);cashCloseState.purchase={name:file.name};cashCloseState.purchaseRows=parsed.cashRows||parsed.rows||[];cashCloseState.purchaseBankRows=parsed.bankRows||[];cashCloseState.purchaseMiscRows=parsed.miscRows||[];if(parsed.yearMonth&&$('cashCloseMonth')){$('cashCloseMonth').value=parsed.yearMonth;await loadCashCloseMonthState(parsed.yearMonth,{restoreRows:false});}const c=cashCloseRowsTotal(cashCloseState.purchaseRows),b=cashCloseRowsTotal(cashCloseState.purchaseBankRows),m=cashCloseRowsTotal(cashCloseState.purchaseMiscRows);$('purchaseFileStatus').textContent=`${file.name} · ${parsed.mode} · 현금사입 ${c.toLocaleString()}원 · 현금사입외 ${m.toLocaleString()}원 · 계좌이체 ${b.toLocaleString()}원`;await saveCashCloseMonth({cashPurchaseRows:cashCloseState.purchaseRows,bankPurchaseRows:cashCloseState.purchaseBankRows,miscCashRows:cashCloseState.purchaseMiscRows,purchaseFileName:file.name});recalcCashClose()}catch(e){$('purchaseFileStatus').textContent='오류: '+(e.message||e)}}
async function loadCashCollection(file){try{const parsed=await parseCashCollectionFile(file),rows=parsed.rows;cashCloseState.collection={name:file.name};cashCloseState.collectionRows=rows;cashCloseState.collectionTotalOverride=parsed.totalOverride;$('cashCollectionFileStatus').textContent=`${file.name}${parsed.totalOverride!=null?` · 합계 ${Number(parsed.totalOverride).toLocaleString()}원`:` · ${rows.length}행`}`;await saveCashCloseMonth({collectionRows:rows,collectionTotalOverride:parsed.totalOverride,collectionFileName:file.name});recalcCashClose()}catch(e){cashCloseState.collectionTotalOverride=null;$('cashCollectionFileStatus').textContent='오류: '+(e.message||e)}}
function cashCloseAdjustNet(){return (cashCloseState.bankAdjustments||[]).reduce((s,x)=>s+(x.type==='out'?1:-1)*Number(x.amount||0),0)}
function cashCloseDateDisplay(v){const s=String(v||'').replace(/-/g,'');return s.length===8?`${s.slice(4,6)}/${s.slice(6,8)}`:String(v||'')}
function cashCloseTable(rows,heads,widthClass=''){return `<table class="${widthClass}"><thead><tr>${heads.map(h=>`<th>${esc(h.label)}</th>`).join('')}</tr></thead><tbody>${rows.length?rows.map(r=>`<tr>${heads.map(h=>`<td>${h.render?h.render(r):esc(r[h.key]??'')}</td>`).join('')}</tr>`).join(''):`<tr><td colspan="${heads.length}" class="small">자료 없음</td></tr>`}</tbody></table>`}
function cashCloseBreakdownRows(kind){
  const cashRows=[...(cashCloseState.purchaseRows||[]),...(cashCloseState.purchaseMiscRows||[])];
  if(kind==='cash')return [...sumRows(cashCloseState.purchaseRows||[],r=>r.name||r.code).entries()].sort((a,b)=>String(a[0]).localeCompare(String(b[0]))).map(([name,amount])=>({name,amount:Number(amount||0)}));
  if(kind==='bank')return [...sumRows(cashCloseState.purchaseBankRows||[],r=>r.name||r.code).entries()].sort((a,b)=>String(a[0]).localeCompare(String(b[0]))).map(([name,amount])=>({name,amount:Number(amount||0)}));
  if(kind==='misc')return [...sumRows(cashCloseState.purchaseMiscRows||[],r=>r.category||r.name).entries()].sort((a,b)=>String(a[0]).localeCompare(String(b[0]))).map(([name,amount])=>({name,amount:Number(amount||0)}));
  if(kind==='date'){
    const dayKeys=[...new Set(cashRows.map(r=>r.date).filter(Boolean))].sort();
    return dayKeys.map(date=>{const cashPurchase=(cashCloseState.purchaseRows||[]).filter(r=>r.date===date).reduce((s,r)=>s+Number(r.amount||0),0),misc=(cashCloseState.purchaseMiscRows||[]).filter(r=>r.date===date).reduce((s,r)=>s+Number(r.amount||0),0);return {date,cashPurchase,misc,total:cashPurchase+misc}});
  }
  return [];
}
function cashCloseBreakdownExcelSpec(kind){
  if(kind==='cash')return {title:'현금지출 사입비 · 거래처별',file:'현금지출_사입비_거래처별',headers:['거래처','현금지출 사입비'],rows:cashCloseBreakdownRows(kind).map(r=>[r.name,r.amount]),widths:[34,18]};
  if(kind==='date')return {title:'현금지출 · 일자별',file:'현금지출_일자별',headers:['날짜','현금지출 사입비','현금지출 사입비외','현금지출 합계'],rows:cashCloseBreakdownRows(kind).map(r=>[cashCloseDateDisplay(r.date),r.cashPurchase,r.misc,r.total]),widths:[14,18,20,18]};
  if(kind==='bank')return {title:'계좌이체 사입비 · 거래처별',file:'계좌이체_사입비_거래처별',headers:['거래처','계좌이체 사입비'],rows:cashCloseBreakdownRows(kind).map(r=>[r.name,r.amount]),widths:[34,18]};
  if(kind==='misc')return {title:'현금지출 사입비외 · 항목별',file:'현금지출_사입비외_항목별',headers:['항목','현금지출 사입비외'],rows:cashCloseBreakdownRows(kind).map(r=>[r.name,r.amount]),widths:[34,20]};
  return null;
}
window.downloadCashCloseBreakdownExcel=function(kind){
  try{
    recalcCashClose();
    const spec=cashCloseBreakdownExcelSpec(kind);if(!spec)throw new Error('저장할 표를 찾지 못했습니다.');if(!spec.rows.length)throw new Error('저장할 자료가 없습니다.');
    const month=$('cashCloseMonth')?.value||'',tag=month.replace('-','')||'월정산';
    const aoa=[[spec.title],spec.headers,...spec.rows];
    const totalRow=aoa.length;
    if(kind==='date')aoa.push(['합계',cashCloseState.cashPurchaseTotal||0,cashCloseState.miscCashTotal||0,cashCloseState.purchaseTotal||0]);
    else aoa.push(['합계',spec.rows.reduce((s,r)=>s+Number(r[1]||0),0)]);
    const ws=XLSX.utils.aoa_to_sheet(aoa);ws['!merges']=[{s:{r:0,c:0},e:{r:0,c:spec.headers.length-1}}];ws['!cols']=spec.widths.map(wch=>({wch}));ws['!freeze']={xSplit:0,ySplit:2,topLeftCell:'A3',activePane:'bottomLeft',state:'frozen'};
    const titleStyle={fill:{fgColor:{rgb:'FFF2F2F2'}},font:{bold:true,sz:14},alignment:{horizontal:'center',vertical:'center'}},headStyle={fill:{fgColor:{rgb:'FFEDEDED'}},font:{bold:true},alignment:{horizontal:'center',vertical:'center'}},totalStyle={fill:{fgColor:{rgb:'FFF8FAFC'}},font:{bold:true}};
    cashCloseStyleCell(ws,'A1',titleStyle);for(let c=0;c<spec.headers.length;c++)cashCloseStyleCell(ws,XLSX.utils.encode_cell({r:1,c}),headStyle);for(let c=0;c<spec.headers.length;c++)cashCloseStyleCell(ws,XLSX.utils.encode_cell({r:totalRow,c}),totalStyle);
    for(let r=2;r<=totalRow;r++)for(let c=1;c<spec.headers.length;c++){const a=XLSX.utils.encode_cell({r,c});if(ws[a]&&typeof ws[a].v==='number')ws[a].z='#,##0';}
    cashCloseSetRangeBorder(ws,1,0,totalRow,spec.headers.length-1);ws['!autofilter']={ref:`A2:${XLSX.utils.encode_col(spec.headers.length-1)}${totalRow+1}`};
    const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,spec.title.replace(/[\\/?*\[\]:]/g,' ').slice(0,31));XLSX.writeFile(wb,`${spec.file}_${tag}.xlsx`,{cellStyles:true});
  }catch(e){alert(e.message||e)}
}
function renderCashAdjustments(){const rows=cashCloseState.bankAdjustments||[],out=rows.filter(x=>x.type==='out').reduce((s,x)=>s+Number(x.amount||0),0),inn=rows.filter(x=>x.type==='in').reduce((s,x)=>s+Number(x.amount||0),0),net=out-inn;if($('cashAdjustSummary'))$('cashAdjustSummary').innerHTML=`통장출금 ${out.toLocaleString()}원 · 통장입금 ${inn.toLocaleString()}원 · <b>순조정 ${net.toLocaleString()}원</b>`;if($('cashAdjustList'))$('cashAdjustList').innerHTML=cashCloseTable(rows,[{label:'일자',render:r=>esc(cashCloseDateDisplay(r.date))},{label:'구분',render:r=>esc(r.type==='out'?'통장출금':'통장입금')},{label:'거래처',key:'customer'},{label:'금액',render:r=>Number(r.amount||0).toLocaleString()},{label:'메모',key:'memo'},{label:'',render:r=>`<button class="btn light" type="button" onclick="deleteCashAdjustment('${escAttr(r.id)}')">삭제</button>`}]);}
window.deleteCashAdjustment=async function(id){cashCloseState.bankAdjustments=(cashCloseState.bankAdjustments||[]).filter(x=>x.id!==id);await saveCashCloseMonth({bankAdjustments:cashCloseState.bankAdjustments});renderCashAdjustments();recalcCashClose()}
async function addCashAdjustment(){const date=($('cashAdjustDate')?.value||'').replace(/-/g,''),type=$('cashAdjustType')?.value||'out',customer=norm($('cashAdjustCustomer')?.value),amount=Math.abs(num($('cashAdjustAmount')?.value)),memo=norm($('cashAdjustMemo')?.value);if(!date||!customer||amount<=0)throw new Error('일자, 거래처, 금액을 입력해 주세요.');cashCloseState.bankAdjustments.push({id:'adj_'+Date.now()+'_'+Math.random().toString(36).slice(2,7),date,type,customer,amount,memo});await saveCashCloseMonth({bankAdjustments:cashCloseState.bankAdjustments});$('cashAdjustCustomer').value='';$('cashAdjustAmount').value='';$('cashAdjustMemo').value='';renderCashAdjustments();recalcCashClose()}
function recalcCashClose(){const cashPurchaseTotal=cashCloseRowsTotal(cashCloseState.purchaseRows),miscCashTotal=cashCloseRowsTotal(cashCloseState.purchaseMiscRows),bankPurchaseTotal=cashCloseRowsTotal(cashCloseState.purchaseBankRows),purchaseTotal=cashPurchaseTotal+miscCashTotal,collectionTotal=Number.isFinite(cashCloseState.collectionTotalOverride)?cashCloseState.collectionTotalOverride:cashCloseState.collectionRows.reduce((s,r)=>s+r.amount,0),bank=num($('bankDepositTotal')?.value),floatDelta=num($('cashFloatDelta')?.value),adj=cashCloseAdjustNet();cashCloseState.cashPurchaseTotal=cashPurchaseTotal;cashCloseState.miscCashTotal=miscCashTotal;cashCloseState.bankPurchaseTotal=bankPurchaseTotal;cashCloseState.purchaseTotal=purchaseTotal;cashCloseState.collectionTotal=collectionTotal;cashCloseState.cashFloatDelta=floatDelta;const cashRows=[...(cashCloseState.purchaseRows||[]),...(cashCloseState.purchaseMiscRows||[])];cashCloseState.purchaseDates=[...new Set(cashRows.filter(r=>r.amount!==0).map(r=>r.date).filter(Boolean))].sort();const calc=bank+purchaseTotal+floatDelta+adj,diff=collectionTotal-calc,summary=$('cashCloseSummary');if(summary){const floatText=floatDelta?` + 시제증감 ${floatDelta.toLocaleString()}`:'';summary.innerHTML=`<div class="cashCloseEquation ${diff===0&&collectionTotal!==0?'ok':diff!==0?'bad':''}">통장입금 ${bank.toLocaleString()} + 현금지출 ${(purchaseTotal).toLocaleString()}${floatText}${adj?` + 통장상계조정 ${adj.toLocaleString()}`:''} = ${calc.toLocaleString()}원 / 월 현금수금 ${collectionTotal.toLocaleString()}원<br>${diff===0&&collectionTotal!==0?'✓ 정산 일치':`차액 ${diff.toLocaleString()}원`}</div>`;}if($('cashCloseKpis'))$('cashCloseKpis').innerHTML=`<div class="cashCloseKpi"><div class="label">현금지출 사입비</div><div class="value">${cashPurchaseTotal.toLocaleString()}원</div></div><div class="cashCloseKpi"><div class="label">현금지출 사입비외</div><div class="value">${miscCashTotal.toLocaleString()}원</div></div><div class="cashCloseKpi"><div class="label">현금지출 합계</div><div class="value">${purchaseTotal.toLocaleString()}원</div></div><div class="cashCloseKpi"><div class="label">월초·월말 시제차이</div><div class="value">${floatDelta.toLocaleString()}원</div></div><div class="cashCloseKpi"><div class="label">계좌이체 사입비</div><div class="value">${bankPurchaseTotal.toLocaleString()}원</div></div>`;
  const cashByCust=cashCloseBreakdownRows('cash');
  const bankByCust=cashCloseBreakdownRows('bank');
  const miscByCat=cashCloseBreakdownRows('misc');
  const dayRows=cashCloseBreakdownRows('date');
  if($('purchaseByCustomer'))$('purchaseByCustomer').innerHTML=cashCloseTable(cashByCust,[{label:'거래처',key:'name'},{label:'현금사입',render:r=>Number(r.amount).toLocaleString()}]);
  if($('purchaseBankByCustomer'))$('purchaseBankByCustomer').innerHTML=cashCloseTable(bankByCust,[{label:'거래처',key:'name'},{label:'계좌이체',render:r=>Number(r.amount).toLocaleString()}]);
  if($('purchaseMiscByCategory'))$('purchaseMiscByCategory').innerHTML=cashCloseTable(miscByCat,[{label:'항목',key:'name'},{label:'현금지출',render:r=>Number(r.amount).toLocaleString()}]);
  if($('purchaseByDate'))$('purchaseByDate').innerHTML=cashCloseTable(dayRows,[{label:'날짜',render:r=>esc(cashCloseDateDisplay(r.date))},{label:'사입비',render:r=>Number(r.cashPurchase).toLocaleString()},{label:'사입비외',render:r=>Number(r.misc).toLocaleString()},{label:'합계',render:r=>Number(r.total).toLocaleString()}]);renderCashAdjustments();renderCashCloseMonthlyVendor();renderCombo()}
function cashCloseHistoryRows(doc,type){if(type==='cash')return doc.cashPurchaseRows||[];if(type==='bank')return doc.bankPurchaseRows||[];return doc.miscCashRows||[]}
function cashCloseTypeText(type){return type==='cash'?'현금사입':type==='bank'?'계좌이체':'사입비외'}
function renderCashCloseMonthlyVendor(){const host=$('cashCloseMonthlyVendor');if(!host)return;const all=(cashCloseState.history||[]).filter(x=>/^\d{4}-\d{2}$/.test(x.month||'')),selected=$('cashCloseMonth')?.value||'',year=/^\d{4}-/.test(selected)?selected.slice(0,4):(all.length?String(all[all.length-1].month).slice(0,4):String(new Date().getFullYear())),months=Array.from({length:12},(_,i)=>`${year}-${pad2(i+1)}`),hist=all.filter(x=>String(x.month||'').startsWith(year+'-')),map=new Map();for(const d of hist){for(const type of ['cash','bank','misc'])for(const r of cashCloseHistoryRows(d,type)){const name=norm(type==='misc'?(r.category||r.name):(r.name||r.code));if(!name)continue;const k=type+'|'+name;if(!map.has(k))map.set(k,{type,name,months:{}});const row=map.get(k);row.months[d.month]=(row.months[d.month]||0)+Number(r.amount||0)}}const rows=[...map.values()].sort((a,b)=>cashCloseTypeText(a.type).localeCompare(cashCloseTypeText(b.type))||a.name.localeCompare(b.name));host.innerHTML=`<table><thead><tr><th>구분</th><th>거래처/항목</th>${months.map((m,i)=>`<th>${i+1}월</th>`).join('')}</tr></thead><tbody>${rows.length?rows.map(r=>`<tr><td><span class="cashCloseTypeBadge ${r.type}">${cashCloseTypeText(r.type)}</span></td><td>${esc(r.name)}</td>${months.map(m=>{const v=r.months[m]||0;return `<td>${v?`<button type="button" class="cashCloseMonthAmtBtn" onclick="cashCloseShowVendorMonth('${escAttr(r.type)}','${escAttr(r.name)}','${escAttr(m)}')">${Number(v).toLocaleString()}</button>`:'-'}</td>`}).join('')}</tr>`).join(''):`<tr><td colspan="14" class="small">${esc(year)}년 저장자료가 없습니다. 월 자료를 등록하면 해당 월 칸에 누적됩니다.</td></tr>`}</tbody></table>`}
window.cashCloseShowVendorMonth=function(type,name,month){const doc=(cashCloseState.history||[]).find(x=>x.month===month);if(!doc)return;const src=cashCloseHistoryRows(doc,type).filter(r=>norm(type==='misc'?(r.category||r.name):(r.name||r.code))===norm(name)),m=sumRows(src,r=>r.date),rows=[...m.entries()].sort((a,b)=>String(a[0]).localeCompare(String(b[0]))).map(([date,amount])=>({date,amount}));$('cashCloseMonthlyDetail').innerHTML=`<div class="cashCloseDetailBox"><b>${esc(month.replace('-','/'))} · ${esc(cashCloseTypeText(type))} · ${esc(name)}</b><button type="button" class="btn light" style="float:right" onclick="document.getElementById('cashCloseMonthlyDetail').innerHTML=''">닫기</button><div class="miniList cashCloseCompact dateTable" style="margin-top:8px">${cashCloseTable(rows,[{label:'날짜',render:r=>esc(cashCloseDateDisplay(r.date))},{label:'금액',render:r=>Number(r.amount).toLocaleString()}])}</div></div>`}
function cashCloseStyleCell(ws,addr,style){if(ws[addr])ws[addr].s={...(ws[addr].s||{}),...style}}
function cashCloseSetRangeBorder(ws,r1,c1,r2,c2){const border={style:'thin',color:{rgb:'FFB7B7B7'}};for(let r=r1;r<=r2;r++)for(let c=c1;c<=c2;c++){const a=XLSX.utils.encode_cell({r,c});if(ws[a])ws[a].s={...(ws[a].s||{}),border:{top:border,bottom:border,left:border,right:border}}}}
function buildCashCloseFinalWorkbook(){
  const month=$('cashCloseMonth')?.value||'',m=/^(\d{4})-(\d{2})$/.exec(month);
  if(!m)throw new Error('대상월을 먼저 선택해 주세요.');

  const year=Number(m[1]),mon=Number(m[2]),monText=`${mon}월`;
  // v4.69: 최종 월정산 엑셀에 표시할 거래처에서 금액 0원만 제외한다.
  // 원본 수금이력/월마감 합계는 변경하지 않으며, 음수 금액과 160건 초과 추가 시트는 유지한다.
  const rows=(cashCloseState.collectionRows||[])
    .filter(r=>norm(r.name||r.code)&&Number.isFinite(Number(r.amount))&&Number(r.amount)!==0);

  const collectionTotal=Number.isFinite(cashCloseState.collectionTotalOverride)
    ?Number(cashCloseState.collectionTotalOverride)
    :rows.reduce((sum,r)=>sum+Number(r.amount||0),0);

  const bank=num($('bankDepositTotal')?.value);
  const cashUse=Number(cashCloseState.cashPurchaseTotal||0)+Number(cashCloseState.miscCashTotal||0);
  const floatDelta=num($('cashFloatDelta')?.value);
  const bankPurchase=Number(cashCloseState.bankPurchaseTotal||0);
  const adjRows=cashCloseState.bankAdjustments||[];
  const adj=cashCloseAdjustNet();
  const calc=bank+cashUse+floatDelta+adj;
  const diff=collectionTotal-calc;

  // 지정 최종양식은 기본 77행. 하단 상계내역이 길면 필요한 만큼만 연장.
  const minRows=77;
  const detailStart=61; // 0-based = Excel 62행
  const detailRows=Math.max(0,adjRows.length);
  const aoa=Array.from(
    {length:Math.max(minRows,detailStart+3+detailRows)},
    ()=>Array(9).fill(null)
  );

  // ===== 상단 거래처별 월 현금수금 =====
  aoa[0][0]=`${monText} 현금`;                // A1:C1 병합
  aoa[1][1]='거래처';                         // B2
  aoa[1][2]='차변';                           // C2
  aoa[2][1]='합계';                           // B3
  aoa[2][2]=collectionTotal;                  // C3

  // 사용자 최종양식과 동일한 고정 분할
  // 1~52 : A4:C55 / 53~106 : D2:F55 / 107~160 : G2:I55
  // 최종양식 A:I 3개 블록에는 160건을 담고, 초과분은 같은 파일의 추가 시트로 내보낸다.
  // 원본 A1:I69 인쇄양식과 월 정산합계 위치를 옮기지 않기 위해 첫 시트의 행 배치는 유지한다.
  rows.slice(0,160).forEach((r,idx)=>{
    let rr=0,c=0;
    if(idx<52){rr=3+idx;c=0}
    else if(idx<106){rr=1+(idx-52);c=3}
    else{rr=1+(idx-106);c=6}
    aoa[rr][c]=idx+1;
    aoa[rr][c+1]=r.name||r.code;
    aoa[rr][c+2]=Number(r.amount||0);
  });

  // ===== 정산 합계: 사용자가 준 최종양식과 동일한 위치 =====
  // F58:G60 위치는 움직이지 않는다.
  aoa[57][5]=`${monText} 현금입금액`;          // F58
  aoa[57][6]=bank;                            // G58
  aoa[58][3]='+';                             // D59
  aoa[58][5]=`${monText} 현금사용액`;          // F59
  aoa[58][6]=cashUse;                         // G59
  aoa[59][6]=calc;                            // G60 최종 계산합계

  // v4.57 이후 추가된 항목은 합계 위치를 밀지 않고 우측 빈칸에 표시.
  if(floatDelta!==0){
    aoa[57][7]='시제차이';                    // H58
    aoa[57][8]=floatDelta;                    // I58
  }
  if(adj!==0){
    aoa[58][7]='통장상계';                    // H59
    aoa[58][8]=adj;                           // I59
  }
  if(bankPurchase!==0){
    aoa[59][7]='계좌이체 사입비';             // H60
    aoa[59][8]=bankPurchase;                  // I60
  }
  if(diff!==0){
    aoa[60][7]='차액';                        // H61
    aoa[60][8]=diff;                          // I61
  }

  // ===== 하단 상세: 양식의 시작 위치(E62:I)를 유지 =====
  aoa[61][4]='통장 입출금 상계';              // E62
  aoa[62][4]='구분';                          // E63
  aoa[62][5]='거래처';                        // F63
  aoa[62][6]='금액';                          // G63
  aoa[62][7]='일자';                          // H63
  aoa[62][8]='메모';                          // I63
  adjRows.forEach((r,i)=>{
    const rr=63+i;
    aoa[rr][4]=r.type==='out'?'통장출금':'통장입금';
    aoa[rr][5]=r.customer;
    aoa[rr][6]=(r.type==='out'?1:-1)*Number(r.amount||0);
    aoa[rr][7]=cashCloseDateDisplay(r.date);
    aoa[rr][8]=r.memo||'';
  });

  const ws=XLSX.utils.aoa_to_sheet(aoa);

  // ===== 사용자가 준 엑셀최종양식의 크기/위치 =====
  ws['!merges']=[{s:{r:0,c:0},e:{r:0,c:2}}]; // A1:C1
  ws['!cols']=[
    {wch:3.25},   // A
    {wch:19.25},  // B
    {wch:10.25},  // C
    {wch:4.125},  // D
    {wch:21.125}, // E
    {wch:13},     // F
    {wch:11.625}, // G
    {wch:11.75},  // H
    {wch:11.375}  // I
  ];
  ws['!rows']=Array.from({length:aoa.length},()=>({hpt:15.95}));

  const thinBlack={style:'thin',color:{rgb:'FF000000'}};
  const allBlack={top:thinBlack,bottom:thinBlack,left:thinBlack,right:thinBlack};
  const bottomBlack={bottom:thinBlack};
  const baseFont={name:'맑은 고딕',sz:10,color:{rgb:'FF000000'}};
  const center={horizontal:'center',vertical:'center'};
  const left={horizontal:'left',vertical:'center'};
  const right={horizontal:'right',vertical:'center'};
  const moneyFmt='#,##0';

  // 제목 A1:C1
  cashCloseStyleCell(ws,'A1',{
    font:{name:'맑은 고딕',sz:11,bold:true,color:{rgb:'FF000000'}},
    alignment:center
  });

  // B2:C2 헤더 + B3:C3 합계
  for(const a of ['B2','C2','B3']){
    cashCloseStyleCell(ws,a,{font:{...baseFont,bold:true},border:allBlack,alignment:center});
  }
  cashCloseStyleCell(ws,'C3',{font:{...baseFont,bold:true},border:allBlack,alignment:right});
  if(ws['C3'])ws['C3'].z=moneyFmt;

  // 상단 3개 거래처 블록 스타일.
  // 실제 값이 있는 셀까지만 선을 그어 원본양식처럼 빈 영역은 비워 둔다.
  const styleVendorRow=(rr,c)=>{
    const a1=XLSX.utils.encode_cell({r:rr,c});
    const a2=XLSX.utils.encode_cell({r:rr,c:c+1});
    const a3=XLSX.utils.encode_cell({r:rr,c:c+2});
    if(ws[a1])cashCloseStyleCell(ws,a1,{font:baseFont,border:allBlack,alignment:{vertical:'center'}});
    if(ws[a2])cashCloseStyleCell(ws,a2,{font:baseFont,border:allBlack,alignment:left});
    if(ws[a3]){cashCloseStyleCell(ws,a3,{font:baseFont,border:allBlack,alignment:right});ws[a3].z=moneyFmt}
  };
  rows.slice(0,160).forEach((r,idx)=>{
    let rr=0,c=0;
    if(idx<52){rr=3+idx;c=0}
    else if(idx<106){rr=1+(idx-52);c=3}
    else{rr=1+(idx-106);c=6}
    styleVendorRow(rr,c);
  });

  // 원본양식은 D/E/F, G/H/I 블록에 별도 머리글이 없다.
  // 따라서 해당 블록 첫 행도 일반 데이터 스타일만 적용된다.

  // ===== F58:G60 합계 위치/모양 =====
  for(const a of ['F58','G58']){
    cashCloseStyleCell(ws,a,{font:baseFont,alignment:a==='F58'?center:{vertical:'center'}});
  }
  if(ws['G58'])ws['G58'].z=moneyFmt;

  for(const a of ['D59','E59','F59','G59']){
    if(ws[a])cashCloseStyleCell(ws,a,{font:baseFont,border:bottomBlack,alignment:a==='F59'?center:(a==='D59'?right:{vertical:'center'})});
  }
  if(ws['G59'])ws['G59'].z=moneyFmt;

  if(ws['G60']){
    cashCloseStyleCell(ws,'G60',{
      fill:{fgColor:{rgb:'FFDDEBF7'}},
      font:{...baseFont,bold:true},
      alignment:{vertical:'center'}
    });
    ws['G60'].z=moneyFmt;
  }

  // 우측 보조항목은 합계 위치를 건드리지 않고 작은 정보로만 표시.
  for(const rr of [57,58,59,60]){
    const label=XLSX.utils.encode_cell({r:rr,c:7});
    const val=XLSX.utils.encode_cell({r:rr,c:8});
    if(ws[label])cashCloseStyleCell(ws,label,{font:{...baseFont,sz:9},alignment:right});
    if(ws[val]){
      cashCloseStyleCell(ws,val,{font:{...baseFont,sz:9,bold:rr===60&&diff!==0},alignment:right});
      if(typeof ws[val].v==='number')ws[val].z=moneyFmt;
    }
  }

  // ===== 하단 E62:I 상세표 =====
  // 시작 위치와 행높이는 원본 최종양식과 동일하게 유지하되
  // 현재 프로그램의 통장 입출금 상계 기능은 그대로 보존한다.
  for(let c=4;c<=8;c++){
    const a=XLSX.utils.encode_cell({r:61,c});
    // 제목 행을 원본처럼 얇은 검정선으로 한 줄 박스 처리
    if(!ws[a])ws[a]={t:'s',v:''};
    cashCloseStyleCell(ws,a,{font:{...baseFont,bold:c===4},border:allBlack,alignment:center});
  }
  for(let c=4;c<=8;c++){
    const a=XLSX.utils.encode_cell({r:62,c});
    if(!ws[a])ws[a]={t:'s',v:''};
    cashCloseStyleCell(ws,a,{font:{...baseFont,bold:true},border:allBlack,alignment:center});
  }
  for(let i=0;i<Math.max(1,adjRows.length);i++){
    const rr=63+i;
    for(let c=4;c<=8;c++){
      const a=XLSX.utils.encode_cell({r:rr,c});
      if(!ws[a])ws[a]={t:'s',v:''};
      cashCloseStyleCell(ws,a,{
        font:baseFont,
        border:allBlack,
        alignment:c===5?left:(c===6?right:center)
      });
      if(c===6&&ws[a]&&typeof ws[a].v==='number')ws[a].z=moneyFmt;
    }
  }

  // 원본양식과 같은 시트 시작 화면/인쇄 범위 성격
  ws['!freeze']=undefined;
  ws['!margins']={
    left:0,right:0,top:0.1968503937,bottom:0,
    header:0.3149606299,footer:0.3149606299
  };
  ws['!pageSetup']={paperSize:9,scale:70,orientation:'portrait'};

  const wb=XLSX.utils.book_new();
  const sheetName=`${monText}_${year}`.slice(0,31);
  XLSX.utils.book_append_sheet(wb,ws,sheetName);

  // 사용자 최종양식의 인쇄영역 A1:I69를 기본으로 유지.
  // 상계 상세가 69행을 넘는 경우에만 필요한 만큼 아래로 늘림.
  const printEnd=Math.max(69,63+Math.max(1,adjRows.length));
  wb.Workbook=wb.Workbook||{};
  wb.Workbook.Names=[{
    Name:'_xlnm.Print_Area',
    Sheet:0,
    Ref:`'${sheetName.replace(/'/g,"''")}'!$A$1:$I$${printEnd}`
  }];

  // 거래처 161번째부터는 160건씩 같은 파일의 별도 시트에 저장한다.
  // 첫 시트 C3 및 G58:G60의 월 정산 합계는 전체 거래처 기준으로 유지하고,
  // 추가 시트 C3에는 해당 시트의 거래처 금액 소계만 표시한다(중복 합산 방지).
  for(let start=160;start<rows.length;start+=160){
    const extraRows=rows.slice(start,start+160);
    const extraAoa=Array.from({length:55},()=>Array(9).fill(null));
    extraAoa[0][0]=`${monText} 현금 · 추가 거래처 ${start+1}~${start+extraRows.length}`;
    extraAoa[1][1]='거래처';
    extraAoa[1][2]='차변';
    extraAoa[2][1]='이 장 소계';
    extraAoa[2][2]=extraRows.reduce((s,r)=>s+Number(r.amount||0),0);
    extraRows.forEach((r,idx)=>{
      let rr=0,c=0;
      if(idx<52){rr=3+idx;c=0}
      else if(idx<106){rr=1+(idx-52);c=3}
      else{rr=1+(idx-106);c=6}
      extraAoa[rr][c]=start+idx+1;
      extraAoa[rr][c+1]=r.name||r.code;
      extraAoa[rr][c+2]=Number(r.amount||0);
    });
    const extraWs=XLSX.utils.aoa_to_sheet(extraAoa);
    extraWs['!merges']=[{s:{r:0,c:0},e:{r:0,c:2}}];
    extraWs['!cols']=ws['!cols'].map(col=>({...col}));
    extraWs['!rows']=Array.from({length:extraAoa.length},()=>({hpt:15.95}));
    cashCloseStyleCell(extraWs,'A1',{font:{...baseFont,sz:11,bold:true},alignment:center});
    for(const a of ['B2','C2','B3'])
      cashCloseStyleCell(extraWs,a,{font:{...baseFont,bold:true},border:allBlack,alignment:center});
    cashCloseStyleCell(extraWs,'C3',{font:{...baseFont,bold:true},border:allBlack,alignment:right});
    if(extraWs['C3'])extraWs['C3'].z=moneyFmt;
    extraRows.forEach((r,idx)=>{
      let rr=0,c=0;
      if(idx<52){rr=3+idx;c=0}
      else if(idx<106){rr=1+(idx-52);c=3}
      else{rr=1+(idx-106);c=6}
      for(let offset=0;offset<3;offset++){
        const addr=XLSX.utils.encode_cell({r:rr,c:c+offset});
        const cell=extraWs[addr];if(!cell)continue;
        cashCloseStyleCell(extraWs,addr,{
          font:baseFont,border:allBlack,
          alignment:offset===0?{vertical:'center'}:(offset===1?left:right)
        });
        if(offset===2)cell.z=moneyFmt;
      }
    });
    extraWs['!margins']={...ws['!margins']};
    extraWs['!pageSetup']={...ws['!pageSetup']};
    const extraSheetName=`추가거래처_${Math.floor(start/160)}`;
    XLSX.utils.book_append_sheet(wb,extraWs,extraSheetName);
    wb.Workbook.Names.push({
      Name:'_xlnm.Print_Area',
      Sheet:wb.SheetNames.length-1,
      Ref:`'${extraSheetName}'!$A$1:$I$55`
    });
  }

  return wb;
}
function downloadCashCloseFinalExcel(){try{const m=$('cashCloseMonth')?.value||'';if(!(cashCloseState.collectionRows||[]).length&&cashCloseState.collectionTotalOverride==null)throw new Error('거래처별 월 현금수금 엑셀을 먼저 넣어 주세요.');recalcCashClose();const wb=buildCashCloseFinalWorkbook(),tag=m.replace('-','');XLSX.writeFile(wb,`매장현금_월마감_최종_${tag}.xlsx`,{cellStyles:true})}catch(e){alert(e.message||e)}}

function cashCloseMonthlyVendorExportData(){
  const all=(cashCloseState.history||[]).filter(x=>/^\d{4}-\d{2}$/.test(x.month||'')),selected=$('cashCloseMonth')?.value||'',year=/^\d{4}-/.test(selected)?selected.slice(0,4):(all.length?String(all[all.length-1].month).slice(0,4):String(new Date().getFullYear())),months=Array.from({length:12},(_,i)=>`${year}-${pad2(i+1)}`),hist=all.filter(x=>String(x.month||'').startsWith(year+'-')),map=new Map();
  for(const d of hist){for(const type of ['cash','bank','misc'])for(const r of cashCloseHistoryRows(d,type)){const name=norm(type==='misc'?(r.category||r.name):(r.name||r.code));if(!name)continue;const k=type+'|'+name;if(!map.has(k))map.set(k,{type,name,months:{}});const row=map.get(k);row.months[d.month]=(row.months[d.month]||0)+Number(r.amount||0)}}
  const rows=[...map.values()].sort((a,b)=>cashCloseTypeText(a.type).localeCompare(cashCloseTypeText(b.type))||a.name.localeCompare(b.name));
  return {year,months,hist,rows};
}
window.downloadCashCloseMonthlyVendorExcel=function(){
  try{
    const {year,months,hist,rows}=cashCloseMonthlyVendorExportData();if(!rows.length)throw new Error(`${year}년 저장된 월 누적 자료가 없습니다.`);
    const headers=['구분','거래처/항목',...months.map((m,i)=>`${i+1}월`),'연간합계'];
    const body=rows.map(r=>{const vals=months.map(m=>Number(r.months[m]||0));return [cashCloseTypeText(r.type),r.name,...vals,vals.reduce((s,v)=>s+v,0)]});
    const totals=months.map((m,mi)=>body.reduce((s,r)=>s+Number(r[mi+2]||0),0)),grand=totals.reduce((s,v)=>s+v,0);
    const aoa=[[`${year}년 거래처별 월 누적`],headers,...body,['합계','',...totals,grand]];
    const ws=XLSX.utils.aoa_to_sheet(aoa);ws['!merges']=[{s:{r:0,c:0},e:{r:0,c:headers.length-1}}];ws['!cols']=[{wch:13},{wch:32},...months.map(()=>({wch:13})),{wch:15}];ws['!freeze']={xSplit:2,ySplit:2,topLeftCell:'C3',activePane:'bottomRight',state:'frozen'};ws['!autofilter']={ref:`A2:${XLSX.utils.encode_col(headers.length-1)}${aoa.length}`};
    const titleStyle={fill:{fgColor:{rgb:'FFF2F2F2'}},font:{bold:true,sz:14},alignment:{horizontal:'center',vertical:'center'}},headStyle={fill:{fgColor:{rgb:'FFEDEDED'}},font:{bold:true},alignment:{horizontal:'center',vertical:'center'}},totalStyle={fill:{fgColor:{rgb:'FFF8FAFC'}},font:{bold:true}};
    cashCloseStyleCell(ws,'A1',titleStyle);for(let c=0;c<headers.length;c++)cashCloseStyleCell(ws,XLSX.utils.encode_cell({r:1,c}),headStyle);for(let c=0;c<headers.length;c++)cashCloseStyleCell(ws,XLSX.utils.encode_cell({r:aoa.length-1,c}),totalStyle);
    for(let r=2;r<aoa.length;r++)for(let c=2;c<headers.length;c++){const a=XLSX.utils.encode_cell({r,c});if(ws[a]&&typeof ws[a].v==='number')ws[a].z='#,##0';}
    cashCloseSetRangeBorder(ws,1,0,aoa.length-1,headers.length-1);
    const detail=[['월','구분','거래처/항목','날짜','금액']];
    for(const d of hist){for(const type of ['cash','bank','misc'])for(const r of cashCloseHistoryRows(d,type)){const name=norm(type==='misc'?(r.category||r.name):(r.name||r.code));if(!name)continue;detail.push([d.month,cashCloseTypeText(type),name,cashCloseDateDisplay(r.date),Number(r.amount||0)])}}
    const ws2=XLSX.utils.aoa_to_sheet(detail);ws2['!cols']=[{wch:11},{wch:13},{wch:32},{wch:12},{wch:15}];ws2['!freeze']={xSplit:0,ySplit:1,topLeftCell:'A2',activePane:'bottomLeft',state:'frozen'};ws2['!autofilter']={ref:`A1:E${detail.length}`};for(let c=0;c<5;c++)cashCloseStyleCell(ws2,XLSX.utils.encode_cell({r:0,c}),headStyle);for(let r=1;r<detail.length;r++){const a=XLSX.utils.encode_cell({r,c:4});if(ws2[a])ws2[a].z='#,##0'}cashCloseSetRangeBorder(ws2,0,0,Math.max(0,detail.length-1),4);
    const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'월 누적');XLSX.utils.book_append_sheet(wb,ws2,'일자별 상세');XLSX.writeFile(wb,`거래처별_월누적_${year}.xlsx`,{cellStyles:true});
  }catch(e){alert(e.message||e)}
}
window.downloadCashAdjustmentsExcel=function(){
  try{
    const month=$('cashCloseMonth')?.value||'',rows=cashCloseState.bankAdjustments||[];if(!rows.length)throw new Error('저장할 통장 입출금 상계 내역이 없습니다.');
    const out=rows.filter(x=>x.type==='out').reduce((s,x)=>s+Number(x.amount||0),0),inn=rows.filter(x=>x.type==='in').reduce((s,x)=>s+Number(x.amount||0),0),net=out-inn;
    const headers=['일자','구분','거래처','금액','순조정 반영','메모'];const body=rows.slice().sort((a,b)=>String(a.date||'').localeCompare(String(b.date||''))).map(r=>[cashCloseDateDisplay(r.date),r.type==='out'?'통장출금':'통장입금',r.customer,Number(r.amount||0),(r.type==='out'?1:-1)*Number(r.amount||0),r.memo||'']);
    const aoa=[[`${month||''} 통장 입출금 상계`],headers,...body,[],['통장출금 합계','',out],['통장입금 합계','',inn],['순조정','',net]];const ws=XLSX.utils.aoa_to_sheet(aoa);ws['!merges']=[{s:{r:0,c:0},e:{r:0,c:headers.length-1}}];ws['!cols']=[{wch:12},{wch:13},{wch:28},{wch:15},{wch:15},{wch:32}];ws['!freeze']={xSplit:0,ySplit:2,topLeftCell:'A3',activePane:'bottomLeft',state:'frozen'};ws['!autofilter']={ref:`A2:F${body.length+2}`};
    const titleStyle={fill:{fgColor:{rgb:'FFF2F2F2'}},font:{bold:true,sz:14},alignment:{horizontal:'center'}},headStyle={fill:{fgColor:{rgb:'FFEDEDED'}},font:{bold:true},alignment:{horizontal:'center'}},sumStyle={fill:{fgColor:{rgb:'FFF8FAFC'}},font:{bold:true}};cashCloseStyleCell(ws,'A1',titleStyle);for(let c=0;c<headers.length;c++)cashCloseStyleCell(ws,XLSX.utils.encode_cell({r:1,c}),headStyle);for(let r=body.length+3;r<=body.length+5;r++)for(let c=0;c<3;c++)cashCloseStyleCell(ws,XLSX.utils.encode_cell({r,c}),sumStyle);for(let r=2;r<2+body.length;r++)for(const c of [3,4]){const a=XLSX.utils.encode_cell({r,c});if(ws[a])ws[a].z='#,##0'}for(let r=body.length+3;r<=body.length+5;r++){const a=XLSX.utils.encode_cell({r,c:2});if(ws[a])ws[a].z='#,##0'}cashCloseSetRangeBorder(ws,1,0,1+body.length,headers.length-1);
    const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'통장 입출금 상계');XLSX.writeFile(wb,`통장입출금_상계_${month.replace('-','')||'월정산'}.xlsx`,{cellStyles:true});
  }catch(e){alert(e.message||e)}
}
window.downloadCashComboExcel=function(){
  try{
    const month=$('cashCloseMonth')?.value||'',target=Math.abs(num($('comboTarget')?.value)),units=(cashCloseState.comboUnits||[]).map(u=>({label:u.label||'',amount:Number(u.amount||0),qty:Number(u.qty||0),subtotal:Number(u.amount||0)*Number(u.qty||0)}));if(!units.length)throw new Error('저장할 금액 조합이 없습니다.');
    const sumv=units.reduce((s,u)=>s+u.subtotal,0),diff=target-sumv,dates=cashCloseState.purchaseDates||[],suggestions=[];let idx=0;for(const u of units)for(let q=0;q<u.qty;q++){suggestions.push({date:dates.length?dates[idx++%dates.length]:'',label:u.label,amount:u.amount})}
    const aoa=[['금액 조합 계산기'],['대상월',month],['목표금액',target],['현재합계',sumv],[diff>=0?'남은금액':'초과금액',Math.abs(diff)],[],['금액단위','단가','수량','소계'],...units.map(u=>[u.label,u.amount,u.qty,u.subtotal]),[],['추천일자','금액단위','금액'],...suggestions.map(x=>[cashCloseDateDisplay(x.date),x.label,x.amount])];
    const ws=XLSX.utils.aoa_to_sheet(aoa);ws['!merges']=[{s:{r:0,c:0},e:{r:0,c:3}}];ws['!cols']=[{wch:24},{wch:15},{wch:10},{wch:16}];const titleStyle={fill:{fgColor:{rgb:'FFF2F2F2'}},font:{bold:true,sz:14},alignment:{horizontal:'center'}},headStyle={fill:{fgColor:{rgb:'FFEDEDED'}},font:{bold:true},alignment:{horizontal:'center'}},sumStyle={font:{bold:true}};cashCloseStyleCell(ws,'A1',titleStyle);for(let r=1;r<=4;r++){cashCloseStyleCell(ws,XLSX.utils.encode_cell({r,c:0}),sumStyle);const a=XLSX.utils.encode_cell({r,c:1});if(ws[a]&&typeof ws[a].v==='number')ws[a].z='#,##0'}const unitHeadRow=6;for(let c=0;c<4;c++)cashCloseStyleCell(ws,XLSX.utils.encode_cell({r:unitHeadRow,c}),headStyle);for(let r=unitHeadRow+1;r<unitHeadRow+1+units.length;r++)for(const c of [1,3]){const a=XLSX.utils.encode_cell({r,c});if(ws[a])ws[a].z='#,##0'}const sugHeadRow=unitHeadRow+1+units.length+1;for(let c=0;c<3;c++)cashCloseStyleCell(ws,XLSX.utils.encode_cell({r:sugHeadRow,c}),headStyle);for(let r=sugHeadRow+1;r<aoa.length;r++){const a=XLSX.utils.encode_cell({r,c:2});if(ws[a])ws[a].z='#,##0'}cashCloseSetRangeBorder(ws,unitHeadRow,0,unitHeadRow+Math.max(1,units.length),3);if(suggestions.length)cashCloseSetRangeBorder(ws,sugHeadRow,0,sugHeadRow+suggestions.length,2);
    const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'금액 조합');XLSX.writeFile(wb,`금액조합_계산기_${month.replace('-','')||'월정산'}.xlsx`,{cellStyles:true});
  }catch(e){alert(e.message||e)}
}

function renderCombo(){const box=$('comboUnits');if(!box)return;box.innerHTML=cashCloseState.comboUnits.map((u,i)=>`<div class="comboLine"><input value="${escAttr(u.label)}" onchange="cashCloseState.comboUnits[${i}].label=this.value;renderCombo()"><input type="number" value="${u.amount}" onchange="cashCloseState.comboUnits[${i}].amount=num(this.value);renderCombo()"><input type="number" min="0" value="${u.qty}" onchange="cashCloseState.comboUnits[${i}].qty=Math.max(0,Math.floor(num(this.value)));renderCombo()"><button type="button" class="btn light" onclick="cashCloseState.comboUnits[${i}].qty++;renderCombo()">+</button><button type="button" class="btn light" onclick="cashCloseState.comboUnits[${i}].qty=Math.max(0,cashCloseState.comboUnits[${i}].qty-1);renderCombo()">−</button></div>`).join('');const target=num($('comboTarget')?.value),sumv=cashCloseState.comboUnits.reduce((s,u)=>s+u.amount*u.qty,0),diff=target-sumv;$('comboSummary').innerHTML=`<p><b>현재합계 ${sumv.toLocaleString()}원</b> · ${diff>=0?'남은금액':'초과금액'} ${Math.abs(diff).toLocaleString()}원</p>`;const dates=cashCloseState.purchaseDates||[],items=[];let idx=0;for(const u of cashCloseState.comboUnits)for(let q=0;q<u.qty;q++){if(dates.length)items.push({date:dates[idx++%dates.length],amount:u.amount,label:u.label})}$('comboDateSuggestions').innerHTML=items.length?items.map(x=>`<span class="dateChip">${esc(x.date)} · ${Number(x.amount).toLocaleString()}원</span>`).join(''):'<span class="small">조합 수량을 정하면 실제 사입비 지출일 안에서 날짜를 분산 추천합니다.</span>'}
function autoCombo(){const target=Math.abs(num($('comboTarget').value)),units=cashCloseState.comboUnits.filter(u=>u.amount>0);if(!target||!units.length)return;let best={diff:Infinity,qtys:[]};const max0=Math.min(300,Math.ceil(target/units[0].amount)+10);function dfs(i,left,qtys,total){if(i===units.length-1){const q=Math.max(0,Math.round(left/units[i].amount));const sum=total+q*units[i].amount,d=Math.abs(target-sum);if(d<best.diff){best={diff:d,qtys:[...qtys,q]}}return}const max=Math.min(200,Math.ceil(Math.max(0,left)/units[i].amount)+5);for(let q=0;q<=max;q++)dfs(i+1,left-q*units[i].amount,[...qtys,q],total+q*units[i].amount)}dfs(0,target,[],0);let j=0;for(const u of cashCloseState.comboUnits){if(u.amount>0)u.qty=best.qtys[j++]||0;}renderCombo()}

