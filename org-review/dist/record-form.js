import {esc, number, button, option, stages, roundLabel, modal} from './ui.js';
import {browserDemo} from './workspace-mode.js';
import {splitRequestGrades,gradeFields,bindGradeInputs,finishGradeBreakdown,gradeSummary,normalizeGrades,reviewHeadcount} from './request-grades.js';

function field(name, label, value='', {type='text', required=false, full=false, readonly=false}={}) {
  return '<label class="' + (full ? 'full' : '') + '">' + esc(label) + '<input name="' + name + '" type="' + type + '" value="' + esc(value) + '"' + (required ? ' required' : '') + (readonly ? ' readonly' : '') + (type === 'number' ? ' step="1"' : ' maxlength="1000"') + '></label>';
}
function area(name, label, value, required=false) {
  return '<label class="full">' + label + '<textarea name="' + name + '" maxlength="12000"' + (required ? ' required' : '') + '>' + esc(value) + '</textarea></label>';
}

// The workbook contains separate sums for nested grades and staff classes.
// Keep each dimension independent. Never sum the class and grade grids together.
const dimensions = {staff:'직종별 정원', grades:'직급별 정원', org:'기구별 수', changes:'직급조정·재배치·이체'};
function breakdownFields(breakdown={}) {
  const labels={...dimensions,staff:'다른 직종의 정원',grades:'기타 직급 세부 내역'};
  return '<details class="full detail-box"><summary>직종·직급·기구 세부 내역</summary><p class="muted">항목과 수량을 한 줄에 하나씩 입력하세요. 예시: 연구지도직 = 3</p><div class="form-grid">' +
    Object.entries(labels).map(([key,label]) => area('bd_' + key,label,Object.entries(breakdown?.[key] || {}).map(([k,v]) => k + ' = ' + v).join('\n'))).join('') + '</div></details>';
}
function readBreakdown(form, previous={}) {
  const bd = {...previous,orgName:String(form.get('orgName') || '').trim()};
  for (const [key,label] of Object.entries(dimensions)) {
    const pairs = [];
    for (const line of String(form.get('bd_' + key) || '').split(/\r?\n/).map(v=>v.trim()).filter(Boolean)) {
      const match = /^(.+?)\s*=\s*(-?\d+)$/.exec(line);
      if (!match || !Number.isSafeInteger(Number(match[2]))) throw new Error(label + ' 입력을 확인하세요. 입력 예시: 일반직 = 3');
      const name=match[1].trim();
      if (pairs.some(([k])=>k===name)) throw new Error(label + '에 같은 항목이 두 번 입력됐습니다.');
      pairs.push([name,Number(match[2])]);
    }
    bd[key] = Object.fromEntries(pairs);
  }
  const orgCounts=Object.values(bd.org);
  const orgTotal=Number(form.get('requestedOrg') ?? form.get('org'));
  if (orgCounts.length && orgCounts.reduce((a,b)=>a+b,0)!==orgTotal) throw new Error('기구 세부 수량의 합계와 입력한 기구 합계가 다릅니다.');
  bd.grades=normalizeGrades(bd.grades);
  return bd;
}
const formFooter = label => '<div class="dialog-actions"><span class="form-error" role="alert"></span>' + button('close','취소') + '<button type="submit" class="btn primary">' + label + '</button></div>';
function bindForm(el, make, onSave) {
  el.querySelector('form').onsubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('[type=submit]');
    if (submit.disabled) return;
    submit.disabled = true;
    try { await onSave(make(new FormData(form))); if (form.isConnected) el.close(); }
    catch (err) { form.querySelector('.form-error').textContent = err.message; }
    finally { submit.disabled = false; }
  };
}
export function editRequest(record,{year,ministry,lockedMinistry=false,initialTitle='',fileName=''},onSave) {
  const r = record || {title:initialTitle};
  const parts=splitRequestGrades(r);
  const el = modal(record ? '요구 내용 수정' : '요구 등록', '<form><div class="dialog-body form-grid">' +
    (fileName ? '<div class="full form-context"><strong>'+esc(fileName)+'</strong><p>'+(browserDemo?'초안을 저장하면 이 파일을 요구 건에 첨부합니다.':'초안을 저장하면 이 파일을 첨부하고 내용을 BizRouter로 보내 요약합니다.')+'</p></div>' : '') +
    field('year','직제 연도',r.year || year,{type:'number',required:true,readonly:Boolean(record?.sourceRow)}) +
    field('ministry','요구 부처',r.ministry || ministry,{required:true,readonly:lockedMinistry || Boolean(record?.sourceRow)}) +
    area('title','요구 내용',r.title,true) +
    field('requestedOrg','요구 기구 (개)',r.requestedOrg ?? 0,{type:'number',required:true}) +
    field('requestedStaff','요구 정원 (명)',r.requestedStaff ?? 0,{type:'number',required:true}) +
    field('orgName','기구 명칭',r.breakdown?.orgName,{full:true}) + gradeFields(parts) +
    field('unit','본부 / 소속 구분',r.unit,{full:true}) +
    field('responsibleAgency','책임운영기관명',r.responsibleAgency) + field('responsibleType','책임운영기관 유형',r.responsibleType) +
    field('type','요구 유형',r.type) + field('theme','테마 분류 ①',r.theme) +
    field('theme2','테마 분류 ②',r.theme2) + field('policy','국정과제',r.policy) +
    field('policyTheme','국정목표 테마',r.policyTheme) + field('policySubtheme','중분류',r.policySubtheme) +
    field('legalBasis','기능수행 근거법령',r.legalBasis,{full:true}) +
    area('note','요구 비고',r.note) + breakdownFields({...r.breakdown,staff:parts.otherStaff,grades:parts.otherGrades}) +
    field('office','소관 부서',r.office,{full:true}) +
    '</div>' + formFooter(fileName && !browserDemo ? '초안 저장 및 AI 요약' : '초안 저장') + '</form>');
  bindGradeInputs(el.querySelector('form'));
  bindForm(el,f => {
    const recordYear = Number(f.get('year'));
    if (!Number.isInteger(recordYear) || recordYear<1900 || recordYear>2200) throw new Error('직제 연도를 확인하세요.');
    const fields = Object.fromEntries([...f].filter(([k]) => !k.startsWith('bd_') && !k.startsWith('rank_') && k !== 'orgName').map(([k,v])=>[k,String(v).trim()]));
    if (!fields.title || !fields.ministry) throw new Error('요구 부처와 내용을 입력하세요.');
    const {total,breakdown}=finishGradeBreakdown(f,readBreakdown(f,r.breakdown));
    return { ...r,...fields,id:r.id || crypto.randomUUID(),year:recordYear,requestedStaff:total,requestedOrg:Number(fields.requestedOrg),reviews:r.reviews || [],breakdown };
  },onSave);
}

export function addReview(record,onSave) {
  const existing = stages(record);
  const last = existing.at(-1);
  const next = (last?.round || 0) + 1;
  const numbers = Array.from({length:next},(_,i)=>i+1).filter(i=>!existing.some(r=>r.round===i));
  const el = modal('검토 차수 추가', '<form><div class="dialog-body form-grid"><div class="full form-context"><strong>' + esc(record.ministry) + '</strong><p>' + esc(record.title) + '</p>요구 정원 ' + number(record.requestedStaff) + '명 · 요구 기구 ' + number(record.requestedOrg) + '개</div>' +
    '<label>검토 차수<select name="round">' + numbers.map(i=>option(i,roundLabel(i),next)).join('') + '</select></label>' +
    '<label>검토 결과<select name="decision">' + ['수용','조정수용','불수용','보류'].map(x=>option(x,x,'조정수용')).join('') + '</select></label>' +
    field('org','이번 차수 기구 (개)','',{type:'number',required:true}) + field('staff','이번 차수 정원 (명)','',{type:'number',required:true}) +
    field('orgName','기구 명칭','',{full:true}) + gradeFields({basic:{}},reviewHeadcount) +
    '<label class="full">본부 / 소속 구분<input name="unit" list="review-units" maxlength="1000" value="'+esc(record.unit)+'"><datalist id="review-units"><option value="본부"></option><option value="소속"></option></datalist></label>' +
    breakdownFields() + area('note','검토 의견','',true) + '</div>' + formFooter('검토 저장') + '</form>');
  bindGradeInputs(el.querySelector('form'),reviewHeadcount);
  bindForm(el,f => {
    const n=Number(f.get('round')), note=String(f.get('note')).trim();
    if (!note) throw new Error('검토 의견을 입력하세요.');
    const {total,breakdown}=finishGradeBreakdown(f,readBreakdown(f),reviewHeadcount);
    const review = {round:n,label:roundLabel(n),staff:total,org:Number(f.get('org')),unit:String(f.get('unit')).trim(),note,decision:f.get('decision'),breakdown,createdAt:new Date().toISOString()};
    return {...record,reviews:[...existing,review].sort((a,b)=>a.round-b.round)};
  },onSave);
}

function breakdownView(bd) {
  if (!bd) return '';
  const values={...bd,grades:normalizeGrades(bd.grades)};
  const rows = Object.entries(dimensions).flatMap(([key,label])=>Object.entries(values[key]||{}).map(([name,v])=>'<tr><td>' + label + '</td><td>' + esc(name) + '</td><td class="num">' + number(v) + '</td></tr>'));
  for (const [k,v] of Object.entries(bd.adjustments || {})) rows.push('<tr><td>기구 조정 표기</td><td>'+esc(k)+'</td><td class="num">'+esc(v)+'</td></tr>');
  return gradeSummary(bd)+(rows.length ? '<details class="detail-box"><summary>세부 수량 (' + rows.length + '개 항목)</summary><div class="table-wrap"><table><thead><tr><th>구분</th><th>항목</th><th class="num">수량</th></tr></thead><tbody>' + rows.join('') + '</tbody></table></div></details>' : '');
}
function reviewCard(review) {
  const {round,decision,org,staff,unit,note,breakdown}=review;
  return '<section class="review-card"><h3>'+esc(roundLabel(round))+
    (decision?' <span class="badge">'+esc(decision)+'</span>':'')+
    '</h3><p>기구 <b>'+number(org)+'개</b> · 정원 <b>'+number(staff)+'명</b></p>'+
    (breakdown?.orgName?'<p>기구 명칭 · '+esc(breakdown.orgName)+'</p>':'')+
    (unit?'<p>본부 / 소속 구분 · '+esc(unit)+'</p>':'')+
    (note?'<p class="review-note">'+esc(note)+'</p>':'')+
    breakdownView(breakdown)+'</section>';
}
export function showRecord(r,{actions,workflowHeader,history}) {
  const meta = [['소관 부서',r.office],['본부 / 소속',r.unit],['요구 유형',r.type],['책임운영기관',[r.responsibleAgency,r.responsibleType].filter(Boolean).join(' · ')],['국정과제',r.policy],['국정목표 테마',[r.policyTheme,r.policySubtheme].filter(Boolean).join(' · ')],['테마 분류',[r.theme,r.theme2].filter(Boolean).join(' · ')],['근거법령',r.legalBasis],['기구 명칭',r.breakdown?.orgName],['요구 비고',r.note]];
  return modal('요구 건 상세', '<div class="dialog-body stack"><section><span class="eyebrow">' + esc(r.year) + '년 · ' + esc(r.ministry) + (r.demo?' · 시연 자료':'') + '</span><h3 class="request-title">' + esc(r.title) + '</h3></section>'+workflowHeader+'<div id="row-evidence"></div><div id="row-summary"></div><dl class="detail-meta">' + meta.filter(([,v])=>v).map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+esc(v)+'</dd></div>').join('') + '</dl><section class="review-card"><h3>부처 요구</h3><p>정원 <b>' + number(r.requestedStaff) + '명</b> · 기구 <b>' + number(r.requestedOrg) + '개</b></p>' + breakdownView(r.breakdown) + '</section>' +
    stages(r).map(reviewCard).join('') +
    (r.sourceRow ? '<small class="muted">출처 · ' + esc(r.sourceName || '가져온 파일') + ' / 원본자료 ' + esc(r.sourceRow) + '행</small>' : '') +
    history+'</div><footer class="dialog-actions">' + actions + '</footer>');
}
