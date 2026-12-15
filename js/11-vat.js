/* js/11-vat.js — VAT 자동적용/미적용 처리 화면
   구 index.html 인라인 스크립트 L3014~L3148 (실행 순서 유지용 파일) */
function renderAutoVat(rows){
  const sec=$('vatAutoSection'),box=$('vatAutoTable'),count=$('vatAutoCount');
  if(count)count.textContent=`(${rows.length.toLocaleString()}개)`;
  if(!rows.length){sec.classList.add('hidden');box.innerHTML='';return;}
  sec.classList.remove('hidden');

  let h='<table><thead><tr><th>일자</th><th>No.</th><th>거래처</th><th>처리</th><th>적용 근거</th><th>품목수</th><th>상세</th></tr></thead><tbody>';

  rows.forEach((r,i)=>{
    const modeText=r.mode==='included'?'부가세 포함 → 단가÷1.1':'부가세 별도 → 단가 그대로';
    const detailId='vatAutoDetail_'+i;

    h+=`<tr>
      <td>${r.date}</td>
      <td>${r.no}</td>
      <td>${esc(r.cust)}</td>
      <td>${modeText}</td>
      <td>${esc(r.source||'')}</td>
      <td>${r.productCount}</td>
      <td><button class="detailbtn" onclick="toggleVatDetail('${detailId}')">상세보기</button></td>
    </tr>`;

    h+=`<tr id="${detailId}" class="hidden"><td colspan="7">
      <div class="vatdetail">
        <div class="sumline">
          <b>${esc(r.cust)}</b> · ${r.date} · No.${r.no}
          &nbsp;|&nbsp; 원금액 합계 ${money(r.originalTotal)}원
          · 공급가 합계 <b>${money(r.supplyTotal)}원</b>
          · 부가세 합계 ${money(r.taxTotal)}원
        </div>
        <table>
          <thead><tr>
            <th>품목</th><th>규격</th><th>수량</th>
            <th>원단가</th><th>변환단가</th><th>원금액</th>
            <th>수정 공급가</th><th>부가세</th>
          </tr></thead><tbody>`;

    for(const d of (r.details||[])){
      h+=`<tr>
        <td>${esc(d.item)}</td>
        <td>${esc(d.spec)}</td>
        <td>${money(d.qty)}</td>
        <td>${money(d.rawUnit)}</td>
        <td>${money(d.convertedUnit)}</td>
        <td>${money(d.originalAmount)}</td>
        <td><b>${money(d.supply)}</b></td>
        <td>${money(d.tax)}</td>
      </tr>`;
    }

    h+='</tbody></table></div></td></tr>';
  });

  h+='</tbody></table>';
  box.innerHTML=h;
}
function renderVat(pending){
  const sec=$('vatSection'),box=$('vatTable');
  if(!pending.length){sec.classList.add('hidden');box.innerHTML='';return}
  sec.classList.remove('hidden');

  let h='<table><thead><tr><th>구분</th><th>일자</th><th>No.</th><th>거래처</th><th>품목수</th><th>확인</th><th>저장</th><th>상세</th></tr></thead><tbody>';

  pending.forEach((t,i)=>{
    const products=t.rows.filter(o=>['판매','반품'].includes(norm(o['구분']))&&norm(o['상품명'])!=='부가세');
    const detailId='vatPendingDetail_'+i;
    const locText=t.loc==='store'?'매장':'창고';

    let selectHtml='',saveHtml='';
    if(t.pendingKind==='warehouse'){
      selectHtml=`<select data-vat-key="${escAttr(t.key)}" data-vat-customer="${escAttr(t.cust)}">
        <option value="">확인 필요</option>
        <option value="warehouse_confirm">부가세품목 누락 확인 → 단가 그대로 진행</option>
      </select>`;
      saveHtml='<span class="small">매번 확인</span>';
    }else{
      selectHtml=`<select data-vat-key="${escAttr(t.key)}" data-vat-customer="${escAttr(t.cust)}">
        <option value="">선택</option>
        <option value="included">부가세 포함 → 단가÷1.1</option>
        <option value="separate">부가세 별도/누락 → 단가 그대로</option>
      </select>`;
      saveHtml=`<label><input type="checkbox" data-vat-save="${escAttr(t.key)}"> 기본규칙으로 저장</label>`;
    }

    h+=`<tr>
      <td><b>${locText}</b></td>
      <td>${t.date}</td>
      <td>${t.no}</td>
      <td>${esc(t.cust)}</td>
      <td>${products.length}</td>
      <td>${selectHtml}</td>
      <td>${saveHtml}</td>
      <td><button class="detailbtn" onclick="toggleVatDetail('${detailId}')">상세보기</button></td>
    </tr>`;

    const pv=previewVatRows(t);
    h+=`<tr id="${detailId}" class="hidden"><td colspan="8"><div class="vatdetail">
      <div class="sumline"><b>${locText} · ${esc(t.cust)}</b> · ${t.date} · No.${t.no}</div>
      <table><thead><tr>
        <th>품목</th><th>규격</th><th>수량</th><th>원단가</th><th>원금액</th>`;

    if(t.pendingKind==='warehouse'){
      h+='<th>진행시 공급가</th><th>계산 부가세</th>';
    }else{
      h+='<th>포함시 변환단가</th><th>포함시 공급가</th><th>별도시 공급가</th>';
    }

    h+='</tr></thead><tbody>';

    for(const d of pv){
      h+=`<tr>
        <td>${esc(d.item)}</td>
        <td>${esc(d.spec)}</td>
        <td>${money(d.qty)}</td>
        <td>${money(d.rawUnit)}</td>
        <td>${money(d.originalAmount)}</td>`;

      if(t.pendingKind==='warehouse'){
        h+=`<td><b>${money(d.sepSupply)}</b></td><td>${money(d.sepTax)}</td>`;
      }else{
        h+=`<td>${money(d.incUnit)}</td><td><b>${money(d.incSupply)}</b></td><td><b>${money(d.sepSupply)}</b></td>`;
      }
      h+='</tr>';
    }

    h+='</tbody></table></div></td></tr>';
  });

  h+='</tbody></table><div class="actions"><button class="btn" id="applyVatBtn">선택 적용 후 다시 계산</button></div>';
  box.innerHTML=h;
  $('applyVatBtn').onclick=applyVatChoices;
}
async function applyVatChoices(){try{const overrides={...(state.parsed?.ticketOverrides||{})},toSave=[]; let missing=0; document.querySelectorAll('select[data-vat-key]').forEach(s=>{if(!s.value){missing++;return;} overrides[s.dataset.vatKey]=s.value; const cb=document.querySelector(`input[data-vat-save="${CSS.escape(s.dataset.vatKey)}"]`); if(cb?.checked)toSave.push({customer:s.dataset.vatCustomer,mode:s.value});}); if(missing)throw new Error('VAT 검수 항목을 모두 선택해 주세요.'); for(const r of toSave){await userCol('vatRules').doc(safeId(r.customer)).set({customer:r.customer,mode:r.mode,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true}); cloud.vatRules.set(norm(r.customer),r.mode);} renderRulesDashboard(); await processAll(overrides);}catch(e){alert(e.message||e)}}


