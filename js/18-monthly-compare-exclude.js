/* js/18-monthly-compare-exclude.js — 월매출 비교 수동 비교제외
   구 index.html 인라인 스크립트 L5923~L6436 (실행 순서 유지용 파일) */
// ===== v4.38 월매출 비교 수동 비교제외 =====
function monthlyCompareExcludeId(r){
  if(r?._monthlyExcludeId)return r._monthlyExcludeId;
  const baseEcount=r?.autoEcount!==undefined?r.autoEcount:r?.ecount;
  const sig=[r?.loc||'',r?.key||'',r?.code||'',r?.name||'',r?.rawSource==null?'':Number(r.rawSource),baseEcount==null?'':Number(baseEcount)].join('|');
  const id='MXR_'+simpleHash(sig);if(r)r._monthlyExcludeId=id;return id;
}
async function loadMonthlyCompareExclusions(month){
  if(!user||!month)return {};
  try{const snap=await userCol('monthlySalesCompareExclusions').doc(month).get();return snap.exists?{...(snap.data()?.exclusions||{})}:{}}catch(e){console.warn('월매출 비교제외 불러오기 실패',e);return {}}
}
function monthlyCompareExclusionSnapshot(r){
  return {
    id:monthlyCompareExcludeId(r),loc:r.loc||'',key:r.key||'',name:r.name||'',code:r.code||'',
    rawSource:r.rawSource==null?null:Number(r.rawSource),autoSource:r.autoSource==null?null:Number(r.autoSource),
    source:r.source==null?null:Number(r.source),ecount:r.ecount==null?null:Number(r.ecount),diff:Number(r.diff||0),
    status:r.status||'',note:r.note||'',special:!!r.special,matchDetails:r.matchDetails||[],
    ecountName:r.ecountName||'',ecountJangki:r.ecountJangki||'',ecountCodes:r.ecountCodes||[],
    ecountCustomerGroups:r.ecountCustomerGroups||[],splitCustomerCount:Number(r.splitCustomerCount||0),splitCustomer:!!r.splitCustomer,
    originalIndex:Number(r._monthlyOriginalIndex||0),excludedAtMs:Date.now()
  };
}
async function saveMonthlyCompareExclusions(){
  if(!user||compareState.mode!=='sales')return;
  const month=$('monthlyCompareMonth')?.value||compareState.meta?.compareMonth||'';if(!/^\d{4}-\d{2}$/.test(month))return;
  const exclusions={};for(const r of compareState.manualExcluded||[])exclusions[monthlyCompareExcludeId(r)]=monthlyCompareExclusionSnapshot(r);
  await userCol('monthlySalesCompareExclusions').doc(month).set({month,matchRuleVersion:MONTHLY_COMPARE_MATCH_RULE_VERSION,exclusions,updatedAtMs:Date.now(),updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:false});
}
window.excludeMonthlyCompareRow=async function(index){
  try{
    if(compareState.mode!=='sales')return;
    const i=Number(index),r=(compareState.rows||[])[i];if(!r)return;
    if(!confirm(`'${r.name||'이 항목'}'을(를) 이번 월매출 비교대상에서 제외할까요?\n\n제외 후에도 수동 제외목록에서 다시 복원할 수 있습니다.`))return;
    compareState.rows.splice(i,1);compareState.manualExcluded=[...(compareState.manualExcluded||[]),r];
    await saveMonthlyCompareExclusions();renderCompare();
    const st=$('monthlyCompareStatus');if(st)st.textContent=`비교대상 제외 저장 완료 · ${r.name||''} · 수동 제외 ${(compareState.manualExcluded||[]).length}건`;
  }catch(e){alert(e.message||e)}
};
window.restoreMonthlyCompareExcluded=async function(id){
  try{
    if(compareState.mode!=='sales')return;
    const list=compareState.manualExcluded||[],i=list.findIndex(r=>monthlyCompareExcludeId(r)===id);if(i<0)return;
    const [r]=list.splice(i,1);compareState.manualExcluded=list;compareState.rows=[...(compareState.rows||[]),r].sort((a,b)=>Number(a._monthlyOriginalIndex||0)-Number(b._monthlyOriginalIndex||0));
    await saveMonthlyCompareExclusions();renderCompare();
    const st=$('monthlyCompareStatus');if(st)st.textContent=`비교대상 복원 완료 · ${r.name||''}`;
  }catch(e){alert(e.message||e)}
};
function monthlyManualExcludedHtml(){
  if(compareState.mode!=='sales')return '';
  const rows=compareState.manualExcluded||[];if(!rows.length)return '';
  return `<details style="margin-top:8px"><summary style="cursor:pointer;font-weight:850;color:#475569">수동 제외목록 ${rows.length}건 · 클릭해서 복원</summary><div class="miniList" style="margin-top:6px">${rows.map(r=>`<div style="display:flex;align-items:center;gap:8px;padding:5px 7px;border-bottom:1px solid #eef2f7"><span style="min-width:52px">${r.loc==='store'?'매장':r.loc==='warehouse'?'창고':'미분류'}</span><b style="flex:1">${esc(r.name||'')}</b><span>${r.source==null?'-':Number(r.source).toLocaleString()}원</span><span>${r.ecount==null?'-':Number(r.ecount).toLocaleString()}원</span><button type="button" class="btn light" onclick="restoreMonthlyCompareExcluded('${escAttr(monthlyCompareExcludeId(r))}')">복원</button></div>`).join('')}</div></details>`;
}
window.toggleCompareSpecialDetails=function(){
  compareState.specialOpen=!compareState.specialOpen;
  renderCompareSpecialDetails();
}
function renderCompareSpecialDetails(){
  const box=$('compareSpecialDetails');if(!box)return;
  if(compareState.mode!=='sales'&&compareState.mode!=='balance'){box.innerHTML='';return}
  const all=compareState.rows||[],rows=all.filter(r=>r.special);
  if(!rows.length){box.innerHTML='';return}
  const open=!!compareState.specialOpen,salesMode=compareState.mode==='sales';
  box.innerHTML=`<div class="compareSpecialBox">
    <div class="compareSpecialHead" onclick="toggleCompareSpecialDetails()">
      <b>특수/다중거래처 매칭 상세보기</b><span class="statusPill">${rows.length}건</span><span>${open?'▾':'▸'}</span>
    </div>
    ${open?`<div class="compareSpecialBody"><table>
      <thead><tr>
        <th>구분</th><th>원본 거래처</th>
        ${salesMode?'<th>엑셀금액</th><th>규칙적용금액</th><th>이카운트 합계</th>':'<th>원본금액</th><th>비교금액</th><th>이카운트 합계</th>'}
        <th>차이</th><th>상태</th><th>적용규칙</th><th>연결된 이카운트 상세</th>
        ${salesMode?'<th>관리</th>':''}
      </tr></thead>
      <tbody>${rows.map(r=>{
        const ri=all.indexOf(r);
        const manual=!!(r.manualRuleAdjusted||r.manualEcountAdjusted);
        return `<tr class="${monthlyMergePickRowId===monthlyCompareRowId(r,ri)?'monthlyMergeSelected':''}">
          <td>${r.loc==='store'?'매장':r.loc==='warehouse'?'창고':'미분류'}</td>
          <td><b>${esc(r.name||'')}</b>${r.code?`<div class="small">코드 ${esc(r.code)}</div>`:''}</td>
          ${salesMode
            ?`<td>${r.rawSource==null?'-':Number(r.rawSource).toLocaleString()}</td>
              <td>${monthlyEditableAmountCell(r,ri,'source')}</td>
              <td>${monthlyEditableAmountCell(r,ri,'ecount')}</td>`
            :`<td>${r.rawSource==null?'-':Number(r.rawSource).toLocaleString()}</td>
              <td>${r.source==null?'-':Number(r.source).toLocaleString()}</td>
              <td>${r.ecount==null?'-':Number(r.ecount).toLocaleString()}</td>`}
          <td>${Number(r.diff||0).toLocaleString()}</td>
          <td>${r.status==='일치'
            ?`<span class="statusPill ok">${manual?'✓ 확인완료':'일치'}</span>`
            :`<span class="statusPill bad">${esc(r.status||'')}</span>`}</td>
          <td><span class="compareSpecialRule">${esc(r.note||'')}</span></td>
          <td><div class="compareSpecialMatch">
            ${(r.matchDetails||[]).map((m,idx)=>`<div class="compareSpecialMatchLine">
              <b>${idx+1}. ${esc(m.name||m.jangki||'')}</b>
              ${m.jangki&&m.jangki!==m.name?` / 장끼명 ${esc(m.jangki)}`:''}
              ${m.code?` / 코드 ${esc(m.code)}`:''}
              <br>금액 <b>${Number(m.amount||0).toLocaleString()}원</b>
              ${m.reason?` · 연결근거 ${esc(m.reason)}`:''}
            </div>`).join('')||'<span class="small">연결된 이카운트 행 없음</span>'}
          </div></td>
          ${salesMode?`<td>${monthlyCompareManageButtons(r,ri)}</td>`:''}
        </tr>`;
      }).join('')}</tbody>
    </table></div>`:''}
  </div>`;
}

function compareExcelSafeName(v){
  return String(v||'').replace(/[\\/:*?"<>|]/g,'_').slice(0,31)||'Sheet';
}
function compareLocLabel(v){
  return v==='store'?'매장':v==='warehouse'?'창고':'미분류';
}
function compareRowEcountNames(r){
  const names=[...(r.matchDetails||[])].map(m=>String(m?.name||'').trim()).filter(Boolean);
  if(names.length)return [...new Set(names)].join(' / ');
  if(r.ecountName)return String(r.ecountName||'');
  if((r.status==='이카운트에만 있음'||r.status==='매칭확인 필요')&&/^이카운트:\s*/.test(String(r.note||''))){
    return String(r.note||'').replace(/^이카운트:\s*/,'').split(' / 장끼 ')[0].trim();
  }
  return '';
}
function compareRowEcountJangkiNames(r){
  const names=[...(r.matchDetails||[])].map(m=>String(m?.jangki||'').trim()).filter(Boolean);
  if(names.length)return [...new Set(names)].join(' / ');
  if(r.ecountJangki)return String(r.ecountJangki||'');
  if((r.status==='이카운트에만 있음'||r.status==='매칭확인 필요')&&String(r.note||'').includes(' / 장끼 ')){
    return String(r.note||'').split(' / 장끼 ').slice(1).join(' / 장끼 ').trim();
  }
  return '';
}
function compareRowEcountCodes(r){
  const codes=[...(r.matchDetails||[])].map(m=>String(m?.code||'').trim()).filter(Boolean);
  if(codes.length)return [...new Set(codes)].join(' / ');
  if(Array.isArray(r.ecountCodes)&&r.ecountCodes.length)return [...new Set(r.ecountCodes.filter(Boolean))].join(' / ');
  return r.code||'';
}
function compareRowSplitCount(r){
  if(Number(r.splitCustomerCount||0)>0)return Number(r.splitCustomerCount||0);
  const keys=new Set();
  for(const m of (r.matchDetails||[])){
    const code=String(m?.code||'').trim(),name=String(m?.name||'').trim();
    if(code)keys.add('C:'+code);else if(name)keys.add('N:'+monthlyCompactName(name));
  }
  return keys.size||((r.ecountName||r.code)?1:0);
}

function compareRowToExcel(r){
  const editKinds=[];
  if(r.manualRuleAdjusted)editKinds.push('규칙적용금액 수정');
  if(r.manualEcountAdjusted)editKinds.push('이카운트 합계 수정');
  const splitCount=compareRowSplitCount(r);
  return [
    compareLocLabel(r.loc),
    r.name||'',
    compareRowEcountNames(r),
    compareRowEcountJangkiNames(r),
    compareRowEcountCodes(r),
    splitCount,
    r.mergedSource?`원본 ${Number(r.mergedSourceCount||0)}거래처 합쳐비교${splitCount>=2?' + 이카운트 다중거래처':''}`:(splitCount>=2?'⚠ 다중거래처 합산':'단일거래처'),
    r.rawSource==null?'':Number(r.rawSource),
    r.source==null?'':Number(r.source),
    r.ecount==null?'':Number(r.ecount),
    editKinds.length?editKinds.join(' + '):'자동',
    Number(r.diff||0),
    r.status||'',
    r.note||'',
    (r.matchDetails||[]).map(m=>{
      const parts=[
        m.name||m.jangki||'',
        m.jangki&&m.jangki!==m.name?`장끼명:${m.jangki}`:'',
        m.code?`코드:${m.code}`:'',
        `금액:${Number(m.amount||0)}`,
        m.reason?`근거:${m.reason}`:''
      ].filter(Boolean);
      return parts.join(' / ');
    }).join(' || ')
  ];
}
function makeCompareSheet(rows){
  const data=[
    ['구분','장끼파일 거래처명','이카운트 거래처명','이카운트 장끼명','이카운트 거래처코드','합산 거래처수','합산구분','엑셀금액','규칙적용금액','이카운트 합계','수정구분','차이(이카운트-규칙적용금액)','상태','적용규칙','연결된 이카운트 상세'],
    ...rows.map(compareRowToExcel)
  ];
  const ws=XLSX.utils.aoa_to_sheet(data);
  ws['!cols']=[
    {wch:10},{wch:28},{wch:42},{wch:42},{wch:28},{wch:14},{wch:20},{wch:15},{wch:17},{wch:17},{wch:25},{wch:24},{wch:16},{wch:46},{wch:90}
  ];
  return ws;
}

function buildCompareWorkbook(){
  if(!compareState.rows?.length)throw new Error('먼저 비교를 실행해 주세요.');
  const wb=XLSX.utils.book_new();
  const all=[...(compareState.rows||[])];
  const matched=all.filter(r=>r.status==='일치');
  const mismatch=all.filter(r=>r.status!=='일치');
  const special=all.filter(r=>r.special);

  XLSX.utils.book_append_sheet(wb,makeCompareSheet(all),'전체결과');
  XLSX.utils.book_append_sheet(wb,makeCompareSheet(matched),'일치');
  XLSX.utils.book_append_sheet(wb,makeCompareSheet(mismatch),'불일치_확인');
  XLSX.utils.book_append_sheet(wb,makeCompareSheet(special),'특수매칭');

  if(compareState.mode==='sales'||compareState.mode==='balance'){
    const excluded=compareState.meta?.excluded||[],manualExcluded=compareState.mode==='sales'?(compareState.manualExcluded||[]):[];
    const exRows=[
      ['구분','거래처','금액','제외사유'],
      ...excluded.map(x=>[compareLocLabel(x.loc),x.name||'',Number(x.amount||0),x.reason||'자동 비교제외']),
      ...manualExcluded.map(x=>[compareLocLabel(x.loc),x.name||'',x.source==null?(x.ecount==null?'':Number(x.ecount)):Number(x.source),'사용자 수동 비교제외'])
    ];
    const exWs=XLSX.utils.aoa_to_sheet(exRows);
    exWs['!cols']=[{wch:10},{wch:30},{wch:16},{wch:28}];
    XLSX.utils.book_append_sheet(wb,exWs,'비교제외');

    const meta=compareState.meta||{};
    const summaryRows=compareState.mode==='sales'?[
      ['항목','값'],
      ['비교월',meta.compareMonth||$('monthlyCompareMonth')?.value||''],
      ['비교기준','이카운트 합계'],
      ['일치건수',matched.length],
      ['불일치/확인건수',mismatch.length],
      ['특수매칭건수',special.length],
      ['자동 비교제외건수',Number(meta.excludedCount||0)],
      ['수동 비교제외건수',Number((compareState.manualExcluded||[]).length)],
      ['신상마켓 VAT환산건수',Number(meta.vatAdjustedCount||0)],
      ['매장 비교대상건수',Number(meta.storeCount||0)],
      ['창고 비교대상건수',Number(meta.warehouseCount||0)],
      ['이카운트 비영(0원 제외) 행수',Number(meta.ecountCount||0)],
      ['엑셀금액 합계',(compareState.rows||[]).reduce((sum,r)=>sum+Number(r.rawSource||0),0)],
      ['규칙적용금액 최종 합계',(compareState.rows||[]).reduce((sum,r)=>sum+Number(r.source||0),0)],
      ['이카운트 합계 최종',(compareState.rows||[]).reduce((sum,r)=>sum+Number(r.ecount||0),0)],
      ['매장 원본파일',meta.sourceFiles?.store||''],
      ['창고 원본파일',meta.sourceFiles?.warehouse||''],
      ['이카운트 원본파일',meta.sourceFiles?.ecount||'']
    ]:[
      ['항목','값'],
      ['비교기준','매장/창고 최종잔액 ↔ 이카운트 잔액'],
      ['매장 기준일',meta.storeDate||''],
      ['창고 기준일',meta.warehouseDate||''],
      ['이카운트 기준일',meta.ecountDate||''],
      ['기준일 경고',meta.dateWarning||''],
      ['일치건수',matched.length],
      ['불일치/확인건수',mismatch.length],
      ['특수매칭건수',special.length],
      ['비교제외건수',Number(meta.excludedCount||0)],
      ['S/P·SP 제외건수',Number(meta.sampleExcludedCount||0)],
      ['최종잔액 0원 제외건수',Number(meta.sourceZeroCount||0)],
      ['신상마켓 별도확인 제외건수',Number(meta.shinsangExcludedCount||0)],
      ['이카운트 정리계정 제외건수',Number(meta.ecountClearingExcludedCount||0)],
      ['매장 비교대상건수',Number(meta.storeCount||0)],
      ['창고 비교대상건수',Number(meta.warehouseCount||0)],
      ['이카운트 비교대상건수',Number(meta.ecountCount||0)],
      ['원본 잔액 합계',Number(meta.sourceTotal||0)],
      ['이카운트 잔액 합계',Number(meta.ecountTotal||0)]
    ];
    const sumWs=XLSX.utils.aoa_to_sheet(summaryRows);
    sumWs['!cols']=[{wch:30},{wch:45}];
    XLSX.utils.book_append_sheet(wb,sumWs,'비교요약');
  }
  return wb;
}
function compareResultFilename(){
  const now=new Date();
  const y=now.getFullYear(),m=String(now.getMonth()+1).padStart(2,'0'),d=String(now.getDate()).padStart(2,'0');
  const prefix=compareState.mode==='sales'?'월매출비교':'잔액비교';
  const month=compareState.mode==='sales'?($('monthlyCompareMonth')?.value||compareState.meta?.compareMonth||'').replace('-',''):'';
  return `${prefix}${month?'_'+month:''}_검수결과_${y}${m}${d}.xlsx`;
}
function downloadCompareExcel(){
  try{XLSX.writeFile(buildCompareWorkbook(),compareResultFilename())}
  catch(e){alert(e.message||e)}
}

const MONTHLY_COMPARE_MONTH_KEY='autoecount-ay-monthly-compare-month-v1';

const MONTHLY_COMPARE_MATCH_RULE_VERSION=4;
async function migrateSeptember2026MonthlyCompareForJangkiPriority(){
  if(!user)return;
  const month='2026-09',ref=userCol('monthlySalesCompareHistory').doc(month);
  try{
    const snap=await ref.get();if(!snap.exists)return;
    const x=snap.data()||{};
    if(x.legacy||Number(x.matchRuleVersion||0)>=MONTHLY_COMPARE_MATCH_RULE_VERSION)return;
    if(!(x.confirmed||x.status==='confirmed'||x.recheckRequired))return;
    await ref.set({
      status:'recheck',
      confirmed:false,
      allMatched:false,
      recheckRequired:true,
      recheckReason:'다중 이카운트 거래처 합산 상세표시 규칙 적용 전 결과 · 9월 월매출 재비교 필요',
      previousCheckedAtMs:Number(x.previousCheckedAtMs||x.checkedAtMs||0),
      previousFileAvailable:!!(x.previousFileAvailable||x.fileAvailable),
      invalidatedByMatchRuleVersion:MONTHLY_COMPARE_MATCH_RULE_VERSION,
      updatedAt:firebase.firestore.FieldValue.serverTimestamp()
    },{merge:true});
  }catch(e){console.warn('9월 월매출 다중거래처 합산 규칙 재검토 표시 실패',e)}
}

const MONTHLY_COMPARE_FILE_CHUNK=650000;
function monthlyCompareHistoryByMonth(month){return (monthlyCompareHistory||[]).find(x=>x.month===month)||null}
function monthlyHistoryCheckedText(x){
  if(!x)return'';
  if(Number(x.checkedAtMs||0))return formatMasterUpdateTime(x.checkedAtMs);
  try{if(x.checkedAt?.toMillis)return formatMasterUpdateTime(x.checkedAt.toMillis())}catch(e){}
  return'';
}
async function seedAugust2026MonthlyCompareHistory(){
  if(!user)return;
  const ref=userCol('monthlySalesCompareHistory').doc('2026-08');
  const snap=await ref.get();
  if(snap.exists)return;
  const now=Date.now();
  await ref.set({
    month:'2026-08',status:'confirmed',confirmed:true,allMatched:true,legacy:true,
    note:'사용자 확인: 2026년 8월 장끼·창고·이카운트 월매출 맞춤 완료',
    checkedAtMs:now,checkedAt:firebase.firestore.FieldValue.serverTimestamp(),
    fileAvailable:false,fileName:'',fileVersion:'',fileChunkCount:0,fileBytes:0,
    matchedCount:0,mismatchCount:0,specialCount:0,storeCount:0,warehouseCount:0,ecountCount:0,
    sourceTotal:null,ecountTotal:null,updatedAt:firebase.firestore.FieldValue.serverTimestamp()
  },{merge:true});
}
async function loadMonthlySalesCompareHistory(){
  if(!user){monthlyCompareHistory=[];renderMonthlySalesCompareHistory();return}
  await seedAugust2026MonthlyCompareHistory();
  await migrateSeptember2026MonthlyCompareForJangkiPriority();
  const snap=await userCol('monthlySalesCompareHistory').get();
  monthlyCompareHistory=snap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>String(b.month||'').localeCompare(String(a.month||'')));
  renderMonthlySalesCompareHistory();
}
function renderMonthlySalesCompareHistory(){
  const box=$('monthlyCompareHistory');if(!box)return;
  const selected=$('monthlyCompareMonth')?.value||'';
  let year=Number((selected||'').slice(0,4));
  if(!year){const d=new Date();year=d.getFullYear()}
  const items=[];
  for(let m=1;m<=12;m++){
    const month=`${year}-${String(m).padStart(2,'0')}`,x=monthlyCompareHistoryByMonth(month);
    if(!x){items.push(`<div class="monthlyHistoryItem"><div class="mhTop"><b>${m}월</b><span class="statusPill">미확인</span></div><div class="mhMeta">맞춤 기록 없음</div></div>`);continue}
    if(x.recheckRequired){
      const reason=x.recheckReason||'매칭규칙 변경으로 재비교가 필요합니다.';
      items.push(`<div class="monthlyHistoryItem"><div class="mhTop"><b>${m}월</b><span class="statusPill bad">재비교 필요</span></div><div class="mhMeta">${esc(reason)}<br>기존 확인결과는 보관 중이지만 새 기준으로 다시 일치확인하기 전에는 사용하지 마세요.</div></div>`);
      continue;
    }
    const checked=monthlyHistoryCheckedText(x),matchedText=(x.matchedCount||x.mismatchCount)?`일치 ${Number(x.matchedCount||0)} · 불일치 ${Number(x.mismatchCount||0)}`:(x.legacy?'과거 확인기록':'확인완료');
    const fileBtn=x.fileAvailable?`<button class="btn light" type="button" onclick="downloadSavedMonthlyCompareFile('${month}')">결과파일 다운로드</button>`:'';
    const fileMeta=x.fileAvailable?`${esc(x.fileName||'결과파일 보관됨')} · ${Math.max(1,Math.round(Number(x.fileBytes||0)/1024)).toLocaleString()}KB`:(x.legacy?'과거 버전 확인기록 · 결과파일 미보관 (재비교 후 저장 가능)':'결과파일 없음');
    items.push(`<div class="monthlyHistoryItem ok"><div class="mhTop"><b>${m}월</b><span class="statusPill ok">✓ 일치확인</span></div><div class="mhMeta">${esc(checked||'확인일 기록')}<br>${esc(matchedText)}<br>${fileMeta}</div>${fileBtn?`<div class="mhBtns">${fileBtn}</div>`:''}</div>`);
  }
  box.innerHTML=items.join('');
}
async function deleteOldMonthlyCompareFileChunks(month,keepVersion=''){
  const snap=await userCol('monthlySalesCompareFiles').get();
  const old=snap.docs.filter(d=>{const x=d.data()||{};return x.month===month&&String(x.version||'')!==String(keepVersion||'')});
  for(let p=0;p<old.length;p+=350){const batch=db.batch();old.slice(p,p+350).forEach(d=>batch.delete(d.ref));await batch.commit()}
}
async function saveMonthlyCompareResultFile(month,wb,fileName){
  const base64=XLSX.write(wb,{type:'base64',bookType:'xlsx'}),version=String(Date.now()),chunks=[];
  for(let i=0;i<base64.length;i+=MONTHLY_COMPARE_FILE_CHUNK)chunks.push(base64.slice(i,i+MONTHLY_COMPARE_FILE_CHUNK));
  for(let p=0;p<chunks.length;p+=300){
    const batch=db.batch();
    chunks.slice(p,p+300).forEach((data,j)=>{const idx=p+j,id=`${safeId(month)}_${version}_${String(idx).padStart(4,'0')}`;batch.set(userCol('monthlySalesCompareFiles').doc(id),{month,version,index:idx,data})});
    await batch.commit();
  }
  await deleteOldMonthlyCompareFileChunks(month,version);
  return {version,chunkCount:chunks.length,bytes:Math.ceil(base64.length*3/4)};
}
async function confirmMonthlyCompare(){
  if(!user)throw new Error('로그인이 필요합니다.');
  if(compareState.mode!=='sales'||!compareState.rows?.length)throw new Error('먼저 월매출 비교를 실행해 주세요.');
  const month=$('monthlyCompareMonth')?.value||'';
  if(!/^\d{4}-\d{2}$/.test(month))throw new Error('비교월을 선택해 주세요.');
  const mismatch=(compareState.rows||[]).filter(r=>r.status!=='일치');
  if(mismatch.length)throw new Error(`아직 불일치/확인 항목이 ${mismatch.length}건 있습니다. 전부 맞춘 뒤 확인완료해 주세요.`);
  const matched=(compareState.rows||[]).filter(r=>r.status==='일치'),special=(compareState.rows||[]).filter(r=>r.special),wb=buildCompareWorkbook();
  const now=Date.now(),fileName=`월매출비교_${month.replace('-','')}_일치확인_${new Date(now).toISOString().slice(0,10).replace(/-/g,'')}.xlsx`;
  const file=await saveMonthlyCompareResultFile(month,wb,fileName),meta=compareState.meta||{};
  await userCol('monthlySalesCompareHistory').doc(month).set({
    month,status:'confirmed',confirmed:true,allMatched:true,legacy:false,note:'월매출 비교 전 항목 일치 확인',
    matchRuleVersion:MONTHLY_COMPARE_MATCH_RULE_VERSION,recheckRequired:false,recheckReason:'',
    checkedAtMs:now,checkedAt:firebase.firestore.FieldValue.serverTimestamp(),
    matchedCount:matched.length,mismatchCount:0,specialCount:special.length,
    manualAdjustmentCount:(compareState.rows||[]).filter(r=>r.manualRuleAdjusted||r.manualEcountAdjusted).length,
    storeCount:Number(meta.storeCount||0),warehouseCount:Number(meta.warehouseCount||0),ecountCount:Number(meta.ecountCount||0),
    excludedCount:Number(meta.excludedCount||0)+Number((compareState.manualExcluded||[]).length),manualExcludedCount:Number((compareState.manualExcluded||[]).length),sourceTotal:Number(meta.sourceTotal||0),confirmedSourceTotal:(compareState.rows||[]).reduce((sum,r)=>sum+Number(r.source||0),0),
    confirmedEcountTotal:(compareState.rows||[]).reduce((sum,r)=>sum+Number(r.ecount||0),0),
    ecountTotal:Number(meta.ecountTotal||0),
    sourceFiles:meta.sourceFiles||{},fileAvailable:true,fileName,fileVersion:file.version,fileChunkCount:file.chunkCount,fileBytes:file.bytes,
    updatedAt:firebase.firestore.FieldValue.serverTimestamp()
  },{merge:true});
  await loadMonthlySalesCompareHistory();
  $('monthlyCompareStatus').textContent=`✓ ${month} 월매출 일치확인 저장 완료 · 결과파일 자동 다운로드 + Firebase 보관`;
  try{
    XLSX.writeFile(wb,fileName);
  }catch(downloadErr){
    console.warn('월매출 확인결과 자동 다운로드 실패',downloadErr);
  }
  try{await userCol('monthlySalesCompareAdjustments').doc(month).set({finalized:true,finalizedAtMs:now,finalizedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true})}catch(e){console.warn('월매출 수정금액 최종확정 표시 실패',e)}
  alert(`${month} 월매출 전 항목 일치확인을 완료했습니다. 수정금액과 결과 엑셀을 저장했고 다운로드도 시작합니다.`);
}
window.downloadSavedMonthlyCompareFile=async function(month){
  try{
    if(!user)throw new Error('로그인이 필요합니다.');
    const h=monthlyCompareHistoryByMonth(month);if(!h?.fileAvailable||!h.fileVersion)throw new Error('저장된 결과파일이 없습니다.');
    const snap=await userCol('monthlySalesCompareFiles').get();
    const docs=snap.docs.map(d=>d.data()||{}).filter(x=>x.month===month&&String(x.version||'')===String(h.fileVersion)).sort((a,b)=>Number(a.index||0)-Number(b.index||0));
    if(!docs.length)throw new Error('결과파일 조각을 찾지 못했습니다.');
    const base64=docs.map(x=>x.data||'').join(''),bin=atob(base64),arr=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)arr[i]=bin.charCodeAt(i);
    const blob=new Blob([arr],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=h.fileName||`월매출비교_${month.replace('-','')}_결과.xlsx`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch(e){alert(e.message||e)}
};

function renderCompare(){
  const all=compareState.rows||[];
  monthlyCompareRememberAuto(all);
  const rows=all.filter(r=>(compareState.loc==='all'||r.loc===compareState.loc)&&(!compareState.mismatchOnly||r.status!=='일치')),
        counts={
          ok:all.filter(r=>r.status==='일치').length,
          bad:all.filter(r=>r.status!=='일치').length,
          store:all.filter(r=>r.loc==='store').length,
          warehouse:all.filter(r=>r.loc==='warehouse').length
        },
        meta=compareState.meta||{};
  const specialCount=(compareState.mode==='sales'||compareState.mode==='balance')?all.filter(r=>r.special).length:0;
  const manualCount=compareState.mode==='sales'?all.filter(r=>r.manualRuleAdjusted||r.manualEcountAdjusted).length:0;
  const manualExcludedCount=compareState.mode==='sales'?(compareState.manualExcluded||[]).length:0;

  const metaBadges=compareState.mode==='sales'
    ?`<span class="statusPill">기본제외 ${Number(meta.excludedCount||0)}</span>
      <span class="statusPill">수동제외 ${manualExcludedCount}</span>
      <span class="statusPill">신상마켓 VAT환산 ${Number(meta.vatAdjustedCount||0)}</span>
      <span class="statusPill ${all.filter(r=>r.splitCustomer).length?'bad':''}">다중거래처 합산 ${all.filter(r=>r.splitCustomer).length}</span>
      <span class="statusPill">특수매칭 ${specialCount}</span>
      <span class="statusPill">수동수정 ${manualCount}</span>
      <span class="statusPill">이카운트 기준</span>`
    :compareState.mode==='balance'
      ?`<span class="statusPill">비교제외 ${Number(meta.excludedCount||0)}</span>
        <span class="statusPill">S/P·SP 제외 ${Number(meta.sampleExcludedCount||0)}</span>
        <span class="statusPill">0원 제외 ${Number(meta.sourceZeroCount||0)}</span>
        <span class="statusPill">신상마켓 별도 ${Number(meta.shinsangExcludedCount||0)}</span>
        <span class="statusPill">특수매칭 ${specialCount}</span>
        <span class="statusPill">이카운트 잔액 기준</span>
        ${meta.dateWarning?'<span class="statusPill bad">기준일 불일치</span>':''}`
      :'';

  $('compareSummary').innerHTML=
    `${all.length&&counts.bad===0?'<div class="cashCloseEquation ok">✓ 전 거래처 금액 일치 · 월 확인완료 가능</div>':''}
     <div class="compareSummary">
       <span class="statusPill ok">일치 ${counts.ok}</span>
       <span class="statusPill ${counts.bad?'bad':'ok'}">불일치/확인 ${counts.bad}</span>
       <span class="statusPill">매장 ${counts.store}</span>
       <span class="statusPill">창고 ${counts.warehouse}</span>
       ${metaBadges}
     </div>
     ${monthlyManualExcludedHtml()}`;

  if(compareState.mode==='sales'){
    $('compareTable').innerHTML=`<table>
      <thead><tr>
        <th>구분</th>
        <th>거래처</th>
        <th>엑셀금액</th>
        <th>규칙적용금액</th>
        <th>이카운트 합계</th>
        <th>차이(이카운트-규칙적용금액)</th>
        <th>상태</th>
        <th>이카운트 연결</th>
        <th>적용규칙</th>
        <th>관리</th>
      </tr></thead>
      <tbody>${rows.map(r=>{
        const ri=all.indexOf(r);
        const manual=!!(r.manualRuleAdjusted||r.manualEcountAdjusted);
        return `<tr class="${monthlyMergePickRowId===monthlyCompareRowId(r,ri)?'monthlyMergeSelected':''}">
          <td>${r.loc==='store'?'매장':r.loc==='warehouse'?'창고':'미분류'}</td>
          <td>${esc(r.name)}</td>
          <td>${r.rawSource==null?'-':Number(r.rawSource).toLocaleString()}</td>
          <td>${monthlyEditableAmountCell(r,ri,'source')}</td>
          <td>${monthlyEditableAmountCell(r,ri,'ecount')}</td>
          <td>${Number(r.diff||0).toLocaleString()}</td>
          <td>${r.status==='일치'
            ?`<span class="statusPill ok">${manual?'✓ 확인완료':'일치'}</span>`
            :`<span class="statusPill bad">${esc(r.status)}</span>`}
            ${r.splitCustomer?`<div style="margin-top:4px"><span class="statusPill bad">⚠ ${Number(r.splitCustomerCount||0)}개 거래처 합산</span></div>`:''}
          </td>
          <td>${r.splitCustomer
            ?`<div class="compareSpecialMatch">${(r.ecountCustomerGroups||[]).map((g,idx)=>`<div class="compareSpecialMatchLine"><b>${idx+1}. ${esc(g.name||'(거래처명 없음)')}</b>${g.jangki&&g.jangki!==g.name?` / 장끼명 ${esc(g.jangki)}`:''}${g.code?` / 코드 ${esc(g.code)}`:''}<br>합산금액 <b>${Number(g.amount||0).toLocaleString()}원</b></div>`).join('')}</div>`
            :`<span class="small">${esc((r.ecountCustomerGroups||[])[0]?.name||r.ecountName||'-')}</span>`}
          </td>
          <td class="compareRuleNote">${esc(r.note||'')}</td>
          <td>${monthlyCompareManageButtons(r,ri)}</td>
        </tr>`;
      }).join('')}</tbody>
    </table>`;
  }else{
    $('compareTable').innerHTML=`<table><thead><tr>
      <th>구분</th><th>거래처</th><th>원본 최종잔액</th><th>이카운트 잔액</th>
      <th>차이(이카운트-원본)</th><th>상태</th><th>적용규칙</th>
    </tr></thead><tbody>${rows.map(r=>`<tr>
      <td>${r.loc==='store'?'매장':r.loc==='warehouse'?'창고':'미분류'}</td>
      <td>${esc(r.name)}</td>
      <td>${r.source==null?'-':Number(r.source).toLocaleString()}</td>
      <td>${r.ecount==null?'-':Number(r.ecount).toLocaleString()}</td>
      <td>${Number(r.diff).toLocaleString()}</td>
      <td>${r.status==='일치'?'<span class="statusPill ok">일치</span>':`<span class="statusPill bad">${esc(r.status)}</span>`}</td>
      <td class="compareRuleNote">${esc(r.note||'')}</td>
    </tr>`).join('')}</tbody></table>`;
  }

  renderCompareSpecialDetails();
  updateMonthlyCompareConfirmButton();
}

// ===== v4.41 신상마켓 전 거래처 검색형 영구매칭 =====
