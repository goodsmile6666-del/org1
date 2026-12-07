import {esc, option, button, empty, errorMessage} from './ui.js';

function column(n) {
  let name='';
  for (; n>0; n=Math.floor((n-1)/26)) name=String.fromCharCode(65+(n-1)%26)+name;
  return name;
}
export function renderSheets(host,sheets,load) {
  if (!sheets.length) { host.innerHTML = '<section class="panel">' + empty('엑셀을 가져오면 원본자료와 총괄표를 시트별로 열 수 있습니다.') + '</section>'; return; }
  let index=0, page=0, col=0, query='', mode='value', current, token=0;
  const pageSize=24, colSize=12;
  host.innerHTML='<section class="panel"><div class="filters"><label class="field">파일 · 시트<select id="sheet-select">'+sheets.map((s,i)=>option(i,s.sourceName+' / '+s.name,0)).join('')+'</select></label><label class="field">표시<select id="sheet-mode"><option value="value">저장된 값</option><option value="formula">수식</option></select></label><label class="field">시트 내 검색<input id="sheet-search" type="search" placeholder="값 또는 수식 검색"></label></div><div id="sheet-grid" aria-live="polite"></div></section>';
  const grid=host.querySelector('#sheet-grid');
  function draw() {
    const term=query.trim().toLowerCase();
    const rows = current.rows.filter(row=>!term || Object.values(row.cells).some(v=>String(v).toLowerCase().includes(term)) || Object.values(row.formulas || {}).some(v=>String(v).toLowerCase().includes(term)));
    const totalPages=Math.max(1, Math.ceil(rows.length/pageSize));
    const wide=Math.max(1,current.columns);
    const cols=Array.from({length:Math.min(colSize,wide-col)},(_,i)=>column(col+i+1));
    grid.innerHTML='<div class="panel-head"><div><h2>'+esc(current.name)+'</h2><p>'+esc(current.sourceName || sheets[index].sourceName)+' · 가져온 시점의 값과 수식</p></div></div><div class="table-wrap sheet-scroller"><table class="sheet-table"><thead><tr><th>행</th>'+cols.map(c=>'<th>'+c+'</th>').join('')+'</tr></thead><tbody>'+rows.slice(page*pageSize,(page+1)*pageSize).map(row=>'<tr><th scope="row">'+row.n+'</th>'+cols.map(c=>{
      const f=row.formulas?.[c], v=row.cells[c];
      const text=mode==='formula' && f ? (String(f).startsWith('=') ? f : '='+f) : v;
      return '<td'+(f?' class="formula-cell"':'')+'>'+esc(text)+'</td>';
    }).join('')+'</tr>').join('')+'</tbody></table></div>'+(!rows.length?empty('검색 결과가 없습니다.'):'')+'<div class="pager"><span>'+rows.length.toLocaleString()+'개 행 · '+cols[0]+'–'+cols.at(-1)+'열</span><div class="actions">'+button('col-prev','이전 열')+button('col-next','다음 열')+button('row-prev','이전 행')+'<span>'+(page+1)+' / '+totalPages+'</span>'+button('row-next','다음 행')+'</div></div>';
    for (const [key,disabled,run] of [
      ['col-prev',col===0,()=>col-=colSize],['col-next',col+colSize>=wide,()=>col+=colSize],
      ['row-prev',page===0,()=>page--],['row-next',page+1>=totalPages,()=>page++]]) {
      const el=grid.querySelector('[data-action="'+key+'"]');
      el.disabled=disabled; el.onclick=()=>{run();draw();};
    }
  }
  async function select() {
    const t=++token; current=null; grid.innerHTML=empty('시트를 여는 중입니다.');
    try {
      const sheet=await load(sheets[index]);
      if (t!==token) return;
      current=sheet; page=0; col=0; draw();
    } catch(e) { if (t===token) grid.textContent=errorMessage(e); }
  }
  host.querySelector('#sheet-select').onchange=e=>{index=Number(e.target.value);select();};
  host.querySelector('#sheet-mode').onchange=e=>{mode=e.target.value;if(current)draw();};
  host.querySelector('#sheet-search').oninput=e=>{query=e.target.value;page=0;if(current)draw();};
  select();
}
