import {esc,number,option,button,empty,roundLabel,stages} from './ui.js';
import {STAGE_LABELS,stageOf} from './workflow.js';

export const roleStage={ministry:'draft',reviewer:'review',collector:'collect',lead:'final'};
export const stepOrder=['draft','review','collect','final','done'];
export const submitLabel={review:'요구 제출',collect:'부서 취합으로 보내기',final:'총괄 취합으로 보내기',done:'총괄 취합 확정'};
export function stageBadge(stage) {
  return '<span class="step-badge s-'+esc(stage)+'">'+esc(STAGE_LABELS[stage])+'</span>';
}
export function progressRail(stage) {
  return '<ol class="progress-rail" aria-label="업무 단계">'+stepOrder.map((s,i)=>'<li class="'+(s===stage?'current':i<stepOrder.indexOf(stage)?'passed':'')+'"'+(s===stage?' aria-current="step"':'')+'>'+esc(STAGE_LABELS[s])+'</li>').join('')+'</ol>';
}
export function stageCounts(rows,active='') {
  return '<div class="stage-counts">'+stepOrder.map(s=>'<button type="button" data-stage-filter="'+s+'" aria-pressed="'+(active===s)+'"><span>'+esc(STAGE_LABELS[s])+'</span><strong>'+number(rows.filter(r=>stageOf(r)===s).length)+'<small>건</small></strong></button>').join('')+'</div>';
}
export function renderInbox(container,rows,actor,filter,routes) {
  const ministries=[...new Set(rows.map(x=>x.ministry))].sort((a,b)=>a.localeCompare(b,'ko'));
  container.innerHTML=stageCounts(rows,filter.stage)+'<section class="panel"><div class="panel-head"><div><h2>건별 처리 목록</h2><p>'+esc(actor.ministry || actor.department || '전체 부처')+' · 요구 한 행이 한 건입니다.</p></div></div><div class="filters"><label class="field grow">요구 검색<input type="search" id="q" placeholder="요구 내용, 부처, 법령" value="'+esc(filter.q)+'"></label><label class="field">부처<select id="ministry">'+option('','전체',filter.ministry)+ministries.map(m=>option(m,m,filter.ministry)).join('')+'</select></label><label class="field">처리 단계<select id="stage">'+option('','모든 단계',filter.stage)+stepOrder.map(s=>option(s,STAGE_LABELS[s],filter.stage)).join('')+'</select></label></div><div id="request-grid"></div></section>';
  function draw() {
    const q=filter.q.trim().toLowerCase();
    const found=rows.filter(r=>(!filter.ministry||r.ministry===filter.ministry) && (!filter.stage||stageOf(r)===filter.stage) && [r.ministry,r.title,r.legalBasis,r.type,r.theme,r.office].some(v=>String(v||'').toLowerCase().includes(q)));
    const pages=Math.max(1,Math.ceil(found.length/20)); filter.page=Math.min(filter.page,pages-1);
    const grid=container.querySelector('#request-grid');
    grid.innerHTML=(found.length?'<div class="table-wrap"><table class="request-table"><thead><tr><th>요구 부처</th><th>요구 내용</th><th class="num">요구 정원</th><th class="num">최근 검토</th><th>처리 단계</th></tr></thead><tbody>'+found.slice(filter.page*20,filter.page*20+20).map(r=>{
      const last=stages(r).at(-1);
      const department=routes.find(route=>route.ministry===r.ministry && route.enabled!==false)?.department;
      return '<tr><td class="ministry">'+esc(r.ministry)+'<small class="cell-sub">'+esc(department || '소관 미배정')+'</small></td><td><button type="button" class="row-link" data-record="'+esc(r.id)+'">'+esc(r.title)+'</button>'+(r.demo?'<small class="cell-sub">시연 자료</small>':'')+'</td><td class="num">'+number(r.requestedStaff)+'명</td><td class="num">'+(last?number(last.staff)+'명<small class="cell-sub">'+esc(roundLabel(last.round))+'</small>':'—')+'</td><td>'+stageBadge(stageOf(r))+'</td></tr>';
    }).join('')+'</tbody></table></div>':empty('조건에 맞는 요구 건이 없습니다.'))+'<div class="pager"><span>전체 '+number(found.length)+'건</span><div class="actions">'+button('prev','이전')+'<span>'+(filter.page+1)+' / '+pages+'</span>'+button('next','다음')+'</div></div>';
    for (const [key,end,delta] of [['prev',filter.page===0,-1],['next',filter.page===pages-1,1]]) {
      const btn=grid.querySelector('[data-action="'+key+'"]');btn.disabled=end;btn.onclick=()=>{filter.page+=delta;draw();};
    }
    container.querySelectorAll('[data-stage-filter]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.stageFilter===filter.stage)));
  }
  for(const id of ['q','ministry','stage']) container.querySelector('#'+id).addEventListener(id==='q'?'input':'change',e=>{filter[id]=e.target.value;filter.page=0;draw();});
  container.querySelectorAll('[data-stage-filter]').forEach(b=>b.onclick=()=>{
    filter.stage=filter.stage===b.dataset.stageFilter?'':b.dataset.stageFilter;
    container.querySelector('#stage').value=filter.stage;filter.page=0;draw();
  });
  draw();
}
