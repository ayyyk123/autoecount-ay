/* js/14-excel-autodetect.js — 공통 엑셀 자동인식
   구 index.html 인라인 스크립트 L4329~L4394 (실행 순서 유지용 파일) */
// ===== 공통 엑셀 자동인식 =====
function excelValueToYmd(v){if(v==null||v==='')return'';if(typeof v==='number'&&v>20000&&v<100000){const d=new Date(Date.UTC(1899,11,30)+Math.round(v)*86400000);return `${d.getUTCFullYear()}${pad2(d.getUTCMonth()+1)}${pad2(d.getUTCDate())}`}return ymd(v)}
function pad2(n){return String(n).padStart(2,'0')}
function findHeaderAlias(headers,aliases){const hs=headers.map(norm);for(const a of aliases){const exact=hs.findIndex(h=>h===a);if(exact>=0)return headers[exact]}for(const a of aliases){const idx=hs.findIndex(h=>h.includes(a));if(idx>=0)return headers[idx]}return ''}
async function genericExcelObjects(file){const wb=await readWb(file);let best=null;const known=['일자','날짜','거래처','거래처명','판매처','금액','잔액','매출액','현금액','수금액','사입비','거래처코드','코드','승인번호','매출일시','거래일시','발행구분','거래구분','총금액','비고'];for(const sh of wb.SheetNames){const a=aoaFromSheet(wb,sh);for(let i=0;i<Math.min(30,a.length);i++){const hs=(a[i]||[]).map(norm),score=hs.filter(h=>known.some(k=>h.includes(k))).length;if(!best||score>best.score)best={a,hi:i,score};}}if(!best||best.score<1)throw new Error(`${file.name}: 헤더 행을 자동인식하지 못했습니다.`);const headers=best.a[best.hi].map((x,i)=>norm(x)||`열${i+1}`),rows=best.a.slice(best.hi+1).filter(r=>r.some(v=>v!==null&&v!=='')).map(r=>{const o={};headers.forEach((h,i)=>o[h]=r[i]);return o});return {headers,rows}}
function extractRows(parsed,kind,loc=''){const h=parsed.headers,dateKey=findHeaderAlias(h,['일자','날짜','거래일자','거래일']),nameKey=findHeaderAlias(h,['거래처명','거래처','판매처','상호','장끼거래처명']),codeKey=findHeaderAlias(h,['거래처코드','거래처 코드','코드']);let amountAliases=kind==='purchase'?['사입비','지출액','현금지출','지급액','금액','합계']:kind==='collection'?['현금수금액','수금액','현금액','차변금액','차변 금액','차변','금액','합계']:kind==='balance'?['잔액','현재잔액','미수잔액','잔액금액','금액']:['월매출액','매출액','판매액','공급가액','합계','금액'];const amountKey=findHeaderAlias(h,amountAliases);if(!nameKey&&!codeKey)throw new Error(`거래처명 또는 거래처코드 열을 찾지 못했습니다. 인식한 열: ${h.join(', ')}`);if(!amountKey)throw new Error(`금액 열을 찾지 못했습니다. 인식한 열: ${h.join(', ')}`);if(kind==='purchase'&&!dateKey)throw new Error(`사입비 파일에서 날짜 열을 찾지 못했습니다. 인식한 열: ${h.join(', ')}`);return parsed.rows.map(o=>({date:dateKey?(ymd(o[dateKey])||norm(o[dateKey])):'',name:nameKey?norm(o[nameKey]):'',code:codeKey?norm(o[codeKey]):'',amount:num(o[amountKey]),loc})).filter(r=>(r.name||r.code)&&Number.isFinite(r.amount))}

function purchaseYearMonth(sheetName,fileName=''){
  const s=`${sheetName||''} ${fileName||''}`;
  let m=s.match(/(20\d{2})\s*년\s*(1[0-2]|0?[1-9])\s*월/);
  if(!m)m=s.match(/(20\d{2})[-_. ]?(1[0-2]|0[1-9])(?:[-_. ]|월|$)/);
  if(m)return {y:Number(m[1]),m:Number(m[2])};
  m=s.match(/(?:^|\D)(1[0-2]|0?[1-9])\s*월/);
  return m?{y:new Date().getFullYear(),m:Number(m[1])}:null;
}
function purchaseDayToYmd(v,ym){
  const full=excelValueToYmd(v);if(full&&String(full).length===8)return full;
  const s=norm(v);let d=Number(s);
  if(!Number.isInteger(d)){const m=s.match(/(?:^|\D)(1[0-2]|0?[1-9])[\/.\-](3[01]|[12]\d|0?[1-9])(?:\D|$)/);if(m&&ym)return `${ym.y}${pad2(Number(m[1]))}${pad2(Number(m[2]))}`;return ''}
  if(d<1||d>31)return'';return ym?`${ym.y}${pad2(ym.m)}${pad2(d)}`:String(d);
}
async function parsePurchaseExpenseFile(file){
  const wb=await readWbStyled(file);let best=null;
  for(const sh of wb.SheetNames){
    const a=aoaFromSheet(wb,sh);if(!a?.length)continue;
    for(let i=0;i<Math.min(25,a.length);i++){
      const first=norm((a[i]||[])[0]);if(!['날짜','일자'].includes(first))continue;
      let hi=i-1;for(let j=i-1;j>=Math.max(0,i-5);j--){if(/^(거래처|거래처명)$/.test(norm((a[j]||[])[0]))){hi=j;break}}
      if(hi<0)continue;const headers=a[hi]||[];const vendorCount=headers.slice(1).filter(x=>norm(x)).length;
      const dayCount=a.slice(i+1,i+40).filter(r=>{const n=Number(norm(r?.[0]));return Number.isInteger(n)&&n>=1&&n<=31}).length;
      const score=vendorCount+dayCount*5;if(!best||score>best.score)best={sh,a,dateRow:i,headerRow:hi,score};
    }
  }
  if(!best){const p=await genericExcelObjects(file);const cashRows=extractRows(p,'purchase');return {rows:cashRows,cashRows,bankRows:[],miscRows:[],mode:'행형',yearMonth:null};}
  const headers=best.a[best.headerRow]||[],ym=purchaseYearMonth(best.sh,file.name),cashRows=[],bankRows=[],miscRows=[],ws=wb.Sheets[best.sh];
  const summaryNames=headers.map(x=>norm(x).replace(/\s+/g,''));
  let sumCol=summaryNames.findIndex(x=>x==='사입비합');if(sumCol<0)sumCol=headers.length;
  let evidenceCol=summaryNames.findIndex(x=>x==='증빙없음');if(evidenceCol<0)evidenceCol=headers.length;
  for(let ri=best.dateRow+1;ri<best.a.length;ri++){
    const r=best.a[ri]||[],date=purchaseDayToYmd(r[0],ym);if(!date)continue;
    for(let c=1;c<Math.min(sumCol,Math.max(headers.length,r.length));c++){
      const name=norm(headers[c]);if(!name)continue;const raw=r[c];if(raw==null||raw==='')continue;const amount=num(raw);if(!Number.isFinite(amount)||amount===0)continue;
      const cell=ws?.[XLSX.utils.encode_cell({r:ri,c})],base={date,name,code:'',amount,loc:'',category:'사입비'};
      if(xlsxCellIsYellow(cell))bankRows.push({...base,payType:'bank'});else cashRows.push({...base,payType:'cash'});
    }
    for(let c=sumCol+1;c<Math.min(evidenceCol,Math.max(headers.length,r.length));c++){
      const category=norm(headers[c]);if(!category)continue;const raw=r[c];if(raw==null||raw==='')continue;const amount=num(raw);if(!Number.isFinite(amount)||amount===0)continue;
      miscRows.push({date,name:category,code:'',amount,loc:'',category,payType:'cash_misc'});
    }
  }
  if(!cashRows.length&&!bankRows.length&&!miscRows.length)throw new Error('사입비 파일의 날짜/거래처 구조는 찾았지만 금액 데이터를 읽지 못했습니다.');
  return {rows:cashRows,cashRows,bankRows,miscRows,mode:'날짜×거래처 표형',yearMonth:ym?`${ym.y}-${pad2(ym.m)}`:null};
}
async function parseCashCollectionFile(file){
  const p=await genericExcelObjects(file),h=p.headers;
  const nameKey=findHeaderAlias(h,['거래처명','거래처','판매처','상호','장끼거래처명']),codeKey=findHeaderAlias(h,['거래처코드','거래처 코드','코드']),amountKey=findHeaderAlias(h,['현금수금액','수금액','현금액','차변금액','차변 금액','차변','금액','합계']);
  if(!nameKey&&!codeKey)throw new Error(`거래처명 또는 거래처코드 열을 찾지 못했습니다. 인식한 열: ${h.join(', ')}`);
  if(!amountKey)throw new Error(`금액 열을 찾지 못했습니다. 인식한 열: ${h.join(', ')}`);
  let totalOverride=null;const rows=[];
  for(const o of p.rows){const name=nameKey?norm(o[nameKey]):'',code=codeKey?norm(o[codeKey]):'',amount=num(o[amountKey]);if(!Number.isFinite(amount))continue;const label=name||code;if(/^(합계|총계|전체합계)$/.test(label)){totalOverride=amount;continue}if(label)rows.push({date:'',name,code,amount,loc:''});}
  if(totalOverride==null&&!rows.length)throw new Error('현금리스트에서 금액 데이터를 읽지 못했습니다.');
  return {rows,totalOverride};
}
function sumRows(rows,keyFn){const m=new Map();for(const r of rows){const k=keyFn(r);if(!k)continue;m.set(k,(m.get(k)||0)+Number(r.amount||0));}return m}
function tableFromMap(m,head1,head2){return `<table><thead><tr><th>${head1}</th><th>${head2}</th></tr></thead><tbody>${[...m.entries()].sort((a,b)=>String(a[0]).localeCompare(String(b[0]))).map(([k,v])=>`<tr><td>${esc(k)}</td><td>${Number(v).toLocaleString()}</td></tr>`).join('')}</tbody></table>`}

