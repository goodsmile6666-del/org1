import {normalizeGrades} from './request-grades.js';

const groupingLabels = {
  ministry: '부처', office: '소관 부서', unit: '본부 / 소속', type: '요구 유형',
  theme: '테마 분류 ①', theme2: '테마 분류 ②', legalBasis: '근거법령', policy: '국정과제',
  responsibleAgency: '책임운영기관', responsibleType: '책임운영기관 유형',
  policyTheme: '국정과제 분야', policySubtheme: '국정과제 세부 분야',
};
const measures = {
  staffTotal: { label: '정원 합계', unit: '명' },
  orgTotal: { label: '기구 합계', unit: '개' },
  staff: { label: '직종별 정원', unit: '명' },
  grades: { label: '직급별 정원', unit: '명' },
  org: { label: '기구 유형별', unit: '개' },
  changes: { label: '조정·재배치·이체', unit: '명' },
};
const demand = 'demand';
const collator = new Intl.Collator('ko', { numeric: true });
const numbers = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 4 });
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[ch]);

function displayNumber(value, signed = false) {
  if (value === null) return '—';
  return (signed && value > 0 ? '+' : '') + numbers.format(value);
}

function getStages(records) {
  const rounds = new Map();
  for (const record of records) {
    for (const review of record.reviews ?? []) {
      const round = Number(review.round);
      if (!Number.isSafeInteger(round) || round <= 0) continue;
      rounds.set(round, String(review.label || rounds.get(round) || `${round}차 검토`));
    }
  }
  if (!rounds.size) rounds.set(1, '1차 검토');
  return [
    [demand, '부처 요구'],
    ...[...rounds].sort(([a], [b]) => a - b).map(([round, label]) => [String(round), label]),
  ];
}

function getStage(record, key) {
  return key === demand ? record : record.reviews?.find(review => String(review.round) === key);
}

function breakdownFor(entry,measure) {
  const values=entry?.breakdown?.[measure];
  return measure==='grades' && values ? normalizeGrades(values) : values;
}

function getValue(record, stage, measure, item) {
  const entry = getStage(record, stage);
  if (!entry) return null;
  let value;
  if (measure === 'staffTotal') value = stage === demand ? entry.requestedStaff : entry.staff;
  else if (measure === 'orgTotal') value = stage === demand ? entry.requestedOrg : entry.org;
  else {
    const breakdown = breakdownFor(entry,measure);
    if (!breakdown || !item) return null;
    // XLSX import omits zeroes in each existing stage's sparse breakdown.
    value = Object.hasOwn(breakdown, item) ? breakdown[item] : 0;
  }
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function detailKeys(records, state) {
  const keys = new Set();
  for (const record of records) {
    for (const stage of [state.first, state.second]) {
      const values = breakdownFor(getStage(record,stage),state.measure);
      for (const [key, value] of Object.entries(values ?? {})) {
        if (typeof value === 'number' && Number.isFinite(value)) keys.add(key);
      }
    }
  }
  return [...keys].sort(collator.compare);
}

function newRow(label) {
  return { label, count: 0, firstCount: 0, firstSum: 0, secondCount: 0, secondSum: 0, pairs: 0, delta: 0 };
}

function addValues(row, first, second) {
  row.count++;
  if (first !== null) {
    row.firstCount++;
    row.firstSum += first;
  }
  if (second !== null) {
    row.secondCount++;
    row.secondSum += second;
  }
  if (first !== null && second !== null) {
    row.pairs++;
    row.delta += second - first;
  }
}

function summarize(records, state) {
  const groups = new Map();
  const total = newRow('합계');
  for (const record of records) {
    const label = String(record[state.group] ?? '').trim() || '미분류';
    const first = getValue(record, state.first, state.measure, state.detail);
    const second = getValue(record, state.second, state.measure, state.detail);
    if (!groups.has(label)) groups.set(label, newRow(label));
    addValues(groups.get(label), first, second);
    addValues(total, first, second);
  }
  const rows = [...groups.values()].sort((a, b) => b.firstSum - a.firstSum || b.secondSum - a.secondSum || collator.compare(a.label, b.label));
  return { rows, total };
}

function options(entries, selection) {
  return entries.map(([value, label]) => `<option value="${escapeHtml(value)}"${selection === value ? ' selected' : ''}>${escapeHtml(label)}</option>`).join('');
}

function field(label, id, entries, selection) {
  return `<label class="field">${label}<select data-analysis="${id}">${options(entries, selection)}</select></label>`;
}

function controls(stages, ministries, state, details) {
  const groupChoices = Object.entries(groupingLabels);
  const measureChoices = Object.entries(measures).map(([key, value]) => [key, value.label]);
  const detailChoice = details && (details.length
    ? field('세부 항목', 'detail', details.map(key => [key, key]), state.detail)
    : '<label class="field">세부 항목<select disabled><option>입력된 항목 없음</option></select></label>');
  return `<section class="panel analysis-controls" aria-label="분석 조건"><div class="analysis-fields">
    ${field('부처 범위', 'ministry', [['', '전체 부처'], ...ministries.map(name => [name, name])], state.ministry)}
    ${field('집계 기준', 'group', groupChoices, state.group)}
    ${field('지표', 'measure', measureChoices, state.measure)}
    ${detailChoice || ''}
    ${field('기준 단계', 'first', stages, state.first)}
    ${field('비교 단계', 'second', stages, state.second)}
    </div></section>`;
}

function pairedChart(rows, firstLabel, secondLabel, unit, groupLabel) {
  const eligible = rows.filter(row => row.firstCount || row.secondCount);
  if (!eligible.length) return '';
  const entries = eligible.slice(0, 6);
  const floor = Math.min(0, ...entries.flatMap(row => [row.firstSum, row.secondSum]));
  const ceiling = Math.max(0, ...entries.flatMap(row => [row.firstSum, row.secondSum]));
  const range = ceiling - floor || 1;
  const baseline = -floor / range * 100;
  const track = (count, value, theme, stage) => {
    const left = Math.min(baseline, baseline + (value / range) * 100);
    const width = Math.abs(value / range * 100);
    return `<div class="comparison-series" aria-label="${escapeHtml(stage)} ${count ? displayNumber(value) + unit : '미입력'}">
      <span class="comparison-track"><i class="axis" style="left:${baseline}%"></i><i class="series-fill ${theme}" style="left:${left}%;width:${width}%"></i></span>
      <span class="series-value">${displayNumber(count ? value : null)}</span></div>`;
  };
  return `<section class="panel"><div class="panel-head"><div><h2>${groupLabel}별 비교</h2>
      <p>기준 단계 합계순 ${entries.length}개 그룹 · 단위 ${unit}</p></div>
      <div class="legend"><span><i class="legend-dot stage-a"></i>${escapeHtml(firstLabel)}</span>
        <span><i class="legend-dot stage-b"></i>${escapeHtml(secondLabel)}</span></div></div>
    <div class="comparison-chart">${entries.map(row => `<div class="comparison-line"><span class="group-name">${escapeHtml(row.label)}</span>
      <div>${track(row.firstCount, row.firstSum, 'stage-a', firstLabel)}${track(row.secondCount, row.secondSum, 'stage-b', secondLabel)}</div></div>`).join('')}</div></section>`;
}

function resultCell(sum, count) {
  return `<td class="num">${displayNumber(count ? sum : null)}<small>${count.toLocaleString('ko-KR')}건 입력</small></td>`;
}

function resultRow(row, summary = false) {
  return `<tr${summary ? ' class="analysis-total"' : ''}><th scope="row">${escapeHtml(row.label)}</th>
    <td class="num">${displayNumber(row.count)}</td>
    ${resultCell(row.firstSum, row.firstCount)}${resultCell(row.secondSum, row.secondCount)}
    <td class="num">${displayNumber(row.pairs)}</td>
    <td class="num delta">${displayNumber(row.pairs ? row.delta : null, true)}</td></tr>`;
}

function resultTable(rows, total, firstLabel, secondLabel, metricLabel, unit, groupLabel) {
  return `<section class="panel analysis-table"><div class="panel-head"><div><h2>${escapeHtml(metricLabel)} 집계표</h2><p>단위 ${unit} · 차이는 두 단계 모두 값이 입력된 건의 비교 단계 값에서 기준 단계 값을 뺀 합계입니다.</p></div>
      <button type="button" class="btn secondary" data-csv ${rows.length ? '' : 'disabled'}>CSV 내려받기</button></div>
    <div class="table-wrap"><table><thead><tr><th scope="col">${groupLabel}</th><th scope="col" class="num">요구 건수</th>
      <th scope="col" class="num">${escapeHtml(firstLabel)}</th><th scope="col" class="num">${escapeHtml(secondLabel)}</th>
      <th scope="col" class="num">비교 가능 건수</th><th scope="col" class="num">차이</th>
      </tr></thead><tbody>${rows.length ? rows.map(row => resultRow(row)).join('') : '<tr><td colspan="6" class="empty">이 조건에 해당하는 요구 건이 없습니다.</td></tr>'}</tbody>
      ${rows.length ? `<tfoot>${resultRow(total, true)}</tfoot>` : ''}</table></div></section>`;
}

function csvCell(value) {
  if (value === null) return '';
  if (typeof value === 'number') return String(value);
  const text = String(value);
  const safe = /^[\s\uFEFF]*[=+@-]|^[\r\n\t]/.test(text) ? "'" + text : text;
  return '"' + safe.replace(/"/g, '""') + '"';
}

function downloadCsv(rows, total, firstLabel, secondLabel, groupLabel, metricLabel, unit) {
  const cells = [groupLabel, '요구 건수', firstLabel + ' (' + unit + ')', firstLabel + ' 입력 건수',
    secondLabel + ' (' + unit + ')', secondLabel + ' 입력 건수', '비교 가능 건수', '차이 (' + unit + ')'];
  const data = [cells, ...[...rows, total].map(row => [row.label, row.count,
    row.firstCount ? row.firstSum : null, row.firstCount, row.secondCount ? row.secondSum : null,
    row.secondCount, row.pairs, row.pairs ? row.delta : null])];
  const csv = '\uFEFF' + data.map(row => row.map(csvCell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = ('정부조직 직제관리 시스템_' + groupLabel + '별_' + metricLabel + '.csv').replace(/[\\/:*?"<>|]/g, '_');
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Mount the report for the records visible in the current year and workspace. */
export function renderAnalysis(container, records) {
  const stages = getStages(records);
  const ministries = [...new Set(records.map(record => record.ministry).filter(Boolean))].sort(collator.compare);
  const state = { group: 'ministry', measure: 'staffTotal', first: demand, second: stages.at(-1)[0], ministry: '', detail: '' };
  function render() {
    const scoped = state.ministry ? records.filter(record => record.ministry === state.ministry) : records;
    const details = ['staffTotal', 'orgTotal'].includes(state.measure) ? null : detailKeys(scoped, state);
    if (details && !details.includes(state.detail)) state.detail = details[0] ?? '';
    const { rows, total } = summarize(scoped, state);
    const stageNames = Object.fromEntries(stages);
    const firstLabel = stageNames[state.first];
    const secondLabel = stageNames[state.second];
    const { unit, label } = measures[state.measure];
    const metricLabel = details && state.detail ? `${label} · ${state.detail}` : label;
    const groupLabel = groupingLabels[state.group];
    container.innerHTML = `<div class="stack analysis-report">${controls(stages, ministries, state, details)}
      ${pairedChart(rows, firstLabel, secondLabel, unit, groupLabel)}
      ${resultTable(rows, total, firstLabel, secondLabel, metricLabel, unit, groupLabel)}</div>`;
    for (const select of container.querySelectorAll('[data-analysis]')) {
      select.addEventListener('change', () => {
        const key = select.dataset.analysis;
        const previous = state[key];
        state[key] = select.value;
        if (key === 'first' && state.first === state.second) state.second = previous;
        if (key === 'second' && state.first === state.second) state.first = previous;
        render();
        container.querySelector(`[data-analysis="${key}"]`)?.focus();
      });
    }
    container.querySelector('[data-csv]').addEventListener('click', () => downloadCsv(rows, total, firstLabel, secondLabel, groupLabel, metricLabel, unit));
  }
  render();
}
