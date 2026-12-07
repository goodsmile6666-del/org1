import {esc,number,icon,button,empty,statusText} from './ui.js';

const sum=(rows,key)=>rows.reduce((total,row)=>total+(Number(row[key])||0),0);
const stage=(rows,n)=>rows.flatMap(r=>(r.reviews||[]).filter(v=>v.round===n));
function metric(label,value,unit,note,glyph) {
  return '<article class="metric"><span class="metric-icon">'+icon(glyph)+'</span><p class="metric-label">'+label+'</p><p class="metric-value">'+number(value)+'<small>'+unit+'</small></p><p class="metric-note">'+note+'</p></article>';
}
export function requestTable(records) {
  if (!records.length) return empty('표시할 요구 건이 없습니다.');
  return '<div class="table-wrap"><table class="request-table"><thead><tr><th>부처</th><th>요구 내용</th><th class="num">요구 정원</th><th class="num">요구 기구</th><th>검토 현황</th></tr></thead><tbody>'+records.map(r=>'<tr><td class="ministry">'+esc(r.ministry)+'</td><td><button type="button" class="row-link" data-record="'+esc(r.id)+'">'+esc(r.title)+'</button></td><td class="num">'+number(r.requestedStaff)+'명</td><td class="num">'+number(r.requestedOrg)+'개</td><td><span class="badge '+(r.reviews?.length?'':'neutral')+'">'+esc(statusText(r))+'</span></td></tr>').join('')+'</tbody></table></div>';
}
export function dashboard(rows,metricType) {
  const org=metricType==='org', unit=org?'개':'명', key=org?'requestedOrg':'requestedStaff';
  const groups=new Map();
  for (const r of rows) groups.set(r.ministry,(groups.get(r.ministry)||0)+Number(r[key]||0));
  const top=[...groups].sort((a,b)=>b[1]-a[1]).slice(0,5);
  const highest=Math.max(1,...top.map(v=>Math.abs(v[1])));
  const rounds=[...new Set(rows.flatMap(r=>(r.reviews||[]).map(v=>v.round)))].sort((a,b)=>a-b);
  const points=[{label:'부처 요구',sum:sum(rows,key),count:rows.length},...rounds.map(n=>{
    const reviewed=stage(rows,n);
    return {label:n===2?'재검토':n+'차 검토',sum:sum(reviewed,metricType),count:reviewed.length};
  })];
  const peak=Math.max(1,...points.map(p=>Math.abs(p.sum)));
  return '<div class="metrics">'+metric('요구 건수',rows.length,'건',groups.size+'개 부처·기관 구분','requests')+metric('요구 정원',sum(rows,'requestedStaff'),'명','부처 요구 정원 합계','people')+metric('요구 기구',sum(rows,'requestedOrg'),'개','부처 요구 기구 합계','building')+metric('검토 기록 보유',rows.filter(r=>r.reviews?.length).length,'건','한 차수 이상 입력된 요구','check')+'</div>'+
    (rows.length?'':'<section class="panel import-intro"><div><h2>첫 요구자료를 등록하세요</h2><p class="muted">정기직제 엑셀을 가져오거나 부처 요구를 직접 입력하면 현황이 집계됩니다.</p></div></section>')+
    '<div class="dashboard-grid"><section class="panel"><header class="panel-head"><div><h2>차수별 '+(org?'기구':'정원')+' 규모</h2><p>차수마다 검토값이 입력된 건의 합계</p></div><div class="segmented">'+['staff','org'].map((k,i)=>'<button data-metric="'+k+'" aria-pressed="'+(metricType===k)+'">'+['정원','기구'][i]+'</button>').join('')+'</div></header><div class="panel-body"><div class="stage-chart">'+points.map((p,i)=>'<div class="stage-col"><div class="stage-plot"><b>'+number(p.sum)+'<small>'+unit+'</small></b><div class="stage-bar stage-'+Math.min(i,2)+'" style="height:'+Math.max(2,89*Math.abs(p.sum)/peak)+'px"></div></div><strong>'+esc(p.label)+'</strong><small>'+number(p.count)+'건</small></div>').join('')+'</div></div></section>'+
    '<section class="panel"><header class="panel-head"><div><h2>부처별 요구 '+(org?'기구':'정원')+'</h2><p>요구 규모 상위 5개 부처</p></div><span class="chart-unit">단위 · '+unit+'</span></header><div class="panel-body"><div class="bar-chart">'+(top.map(([name,v])=>'<div class="bar-row"><span>'+esc(name)+'</span><div class="bar-track"><i class="bar-fill" style="width:'+Math.abs(v)/highest*100+'%"></i></div><strong>'+number(v)+'</strong></div>').join('')||empty('집계 자료가 없습니다.'))+'</div></div></section></div>'+
    '<section class="panel"><header class="panel-head"><div><h2>부처 요구 목록</h2><p>선택한 연도의 요구 내용과 검토 현황</p></div>'+button('list','전체 보기','ghost')+'</header>'+requestTable(rows.slice(0,5))+'</section>';
}
