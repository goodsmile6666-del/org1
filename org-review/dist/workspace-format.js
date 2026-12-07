const roles = new Set(['ministry', 'reviewer', 'collector', 'lead', 'admin']);
const stages = new Set(['draft', 'review', 'collect', 'final', 'done']);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => typeof value === 'string' && value.trim().length > 0;

function check(condition, label) {
  if (!condition) throw new Error('업무 JSON의 ' + label + ' 항목을 확인하세요.');
}

function uniqueKeys(items, key, label) {
  check(Array.isArray(items), label);
  const keys = new Set();
  for (const item of items) {
    check(object(item) && text(item[key]) && !keys.has(item[key]), label);
    keys.add(item[key]);
  }
  return keys;
}

export function validateWorkspace(value) {
  check(object(value) && value.schemaVersion === 1, '파일 형식 또는 버전');
  uniqueKeys(value.records, 'id', '요구 건');
  uniqueKeys(value.batches, 'id', '엑셀 가져오기 이력');
  const sheetIds = uniqueKeys(value.sheets, 'id', '원본 시트');
  const files = uniqueKeys(value.attachments, 'storageKey', '첨부 원본');
  const dir = value.directory;
  check(object(dir), '역할 설정');
  uniqueKeys(dir.accounts, 'id', '담당 계정');
  uniqueKeys(dir.routes, 'ministry', '부처별 소관 배정');
  check(dir.accounts.every(a => text(a.name) && roles.has(a.role)), '담당 계정');
  check(dir.accounts.some(a => a.role === 'admin' && a.enabled !== false), '활성 권한 관리자');
  check(dir.routes.every(r => text(r.department)), '소관 부서');

  for (const file of value.attachments) {
    const data = file.data;
    check(typeof data === 'string' && data.length % 4 === 0 && !/[^A-Za-z0-9+/=]/.test(data), '첨부 원본 데이터');
    const padding = data.indexOf('=');
    check(padding === -1 || data.slice(padding) === '=' || data.slice(padding) === '==', '첨부 원본 인코딩');
  }
  for (const row of value.records) {
    check(text(row.title) && text(row.ministry) && Number.isInteger(row.year) &&
      Number.isInteger(row.version) && row.version >= 1, '요구 내용과 버전');
    check(Number.isFinite(row.requestedStaff) && Number.isFinite(row.requestedOrg), '요구 정원과 기구');
    if (row.workflow != null) {
      check(stages.has(row.workflow.stage) && Array.isArray(row.workflow.history) &&
        row.workflow.history.every(object), '업무 단계와 처리 이력');
    }
    if (row.reviews != null) {
      check(Array.isArray(row.reviews) && row.reviews.every(review => object(review) &&
        Number.isInteger(review.round) && review.round > 0 && Number.isFinite(review.staff) &&
        Number.isFinite(review.org)), '차수별 검토');
    }
    if (row.attachments != null) {
      uniqueKeys(row.attachments, 'id', '요구 건의 첨부 자료');
      check(row.attachments.every(a => text(a.name) && a.storageKey === row.id + '/' + a.id &&
        files.has(a.storageKey)), '요구 건에 연결된 첨부 원본');
    }
  }
  const listed = new Set();
  for (const batch of value.batches) {
    check(Array.isArray(batch.sheets), '엑셀 시트 목록');
    for (const sheet of batch.sheets) {
      check(object(sheet) && sheetIds.has(sheet.id) && !listed.has(sheet.id), '엑셀 시트 연결');
      listed.add(sheet.id);
    }
  }
  check(listed.size === sheetIds.size, '원본 시트 연결');
  for (const sheet of value.sheets) {
    check(text(sheet.name) && Number.isInteger(sheet.columns) && sheet.columns >= 0 &&
      Array.isArray(sheet.rows) && sheet.rows.every(r => object(r) && Number.isInteger(r.n) &&
      object(r.cells) && (r.formulas == null || object(r.formulas))), '원본 시트 셀');
  }
  return value;
}
