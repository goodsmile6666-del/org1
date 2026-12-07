import {createDemoWorkspace} from './demo-workspace.js';
import {initialDirectory, updateAccount, updateRoute} from './workflow.js';
import {readLegacyWorkspace} from './local-store.js';
import {validateWorkspace} from './workspace-format.js';
import {browserDemo} from './workspace-mode.js';
import {readBrowserWorkspace,writeBrowserWorkspace} from './browser-workspace.js';
export {hasLegacyWorkspace} from './local-store.js';
export {validateWorkspace} from './workspace-format.js';

const endpoint = '/api/workspace';
const stale = '다른 담당자가 자료를 변경했습니다. 최신 내용을 다시 확인하세요.';
let current, revision;
let pending = Promise.resolve();

// Publish cache and ETag together in request order even when role changes overlap a save.
function run(operation) {
  const result = pending.then(operation);
  pending = result.catch(() => {});
  return result;
}

async function failure(response) {
  const body = await response.json().catch(() => ({}));
  return new Error(typeof body.error === 'string' ? body.error : '업무 JSON 파일을 처리할 수 없습니다 (HTTP ' + response.status + ').');
}

function remember(data, etag) {
  if (!etag) throw new Error('저장된 업무 JSON의 버전을 확인할 수 없습니다. 다시 불러오세요.');
  current = data;
  revision = etag;
  return data;
}

async function readFile() {
  if (browserDemo) {
    const stored=await readBrowserWorkspace();
    if (!stored) return null;
    if (current && stored.revision===revision) return current;
    return remember(validateWorkspace(JSON.parse(stored.text)),stored.revision);
  }
  const response = await fetch(endpoint, {cache:'no-store', headers:revision ? {'If-None-Match':revision} : {}});
  if (response.status === 304 && current) return current;
  if (response.status === 204) return null;
  if (!response.ok) throw await failure(response);
  return remember(validateWorkspace(await response.json()), response.headers.get('etag'));
}

async function writeFile(data, expected) {
  if (browserDemo) {
    const next=await writeBrowserWorkspace(data,expected);
    if (!next) return false;
    remember(data,next);
    return true;
  }
  const headers = {'Content-Type':'application/json'};
  if (expected == null) headers['If-None-Match'] = '*';
  else headers['If-Match'] = expected;
  const response = await fetch(endpoint, {method:'PUT', headers, body:JSON.stringify(data)});
  if (response.status === 412) return false;
  if (!response.ok) throw await failure(response);
  remember(data, response.headers.get('etag'));
  return true;
}

async function encodeAttachment(storageKey, file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  // Chunks aligned to three bytes allow base64 segments to be joined without padding in the middle.
  const step = 3 * 8192, parts = [];
  for (let offset = 0; offset < bytes.length; offset += step) {
    parts.push(btoa(String.fromCharCode(...bytes.subarray(offset, offset + step))));
  }
  return {storageKey, mime:file.type || 'application/octet-stream', data:parts.join('')};
}

export async function exportLegacyWorkspace() {
  const legacy = await readLegacyWorkspace(initialDirectory, encodeAttachment);
  if (!legacy) throw new Error('이 브라우저에 이전 시연 자료가 없습니다.');
  return validateWorkspace(legacy);
}

async function refresh() {
  const data = await readFile();
  if (data) return data;
  if (current) throw new Error('사용 중인 업무 JSON 파일을 찾을 수 없습니다. 파일 위치를 확인하세요.');
  const initial = createDemoWorkspace();
  validateWorkspace(initial);
  if (await writeFile(initial, null)) return initial;
  // Another tab or device initialized the shared file first.
  const existing = await readFile();
  if (!existing) throw new Error(stale);
  return existing;
}

export function initWorkspace() { return run(async () => { await refresh(); }); }
export function getRevision() { return revision; }
export function getDirectory() {
  if (!current) throw new Error('업무 JSON을 먼저 불러오세요.');
  return structuredClone(current.directory);
}

export function loadData() {
  return run(async () => {
    const data = await refresh();
    return structuredClone({records:data.records, directory:data.directory, sheets:data.batches.flatMap(batch => batch.sheets)});
  });
}

export function loadSheet(sheet) {
  return run(async () => {
    const data = current || await refresh();
    const result = data.sheets.find(item => item.id === sheet.id);
    if (!result) throw new Error('업무 JSON에서 이 시트를 찾을 수 없습니다.');
    return structuredClone(result);
  });
}

function mutate(change) {
  return run(async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const latest = await refresh();
      const {data, result} = change(latest);
      if (!data || await writeFile(data, revision)) return structuredClone(result);
    }
    throw new Error(stale);
  });
}

export async function saveRecord(record, expectedVersion = null, guard, attachment) {
  const encoded = attachment ? await encodeAttachment(attachment.storageKey, attachment.file) : null;
  return mutate(latest => {
    guard?.(latest.directory);
    const index = latest.records.findIndex(row => row.id === record.id);
    const previous = latest.records[index];
    if ((previous?.version ?? null) !== expectedVersion) throw new Error(stale);
    const saved = {...record, version:(previous?.version ?? 0) + 1, updatedAt:new Date().toISOString()};
    const records = latest.records.slice();
    if (index < 0) records.push(saved);
    else records[index] = saved;
    let attachments = latest.attachments;
    if (encoded) {
      if (!record.attachments?.some(a => a.storageKey === encoded.storageKey) ||
          attachments.some(a => a.storageKey === encoded.storageKey)) throw new Error('첨부 원본의 연결 정보를 확인하세요.');
      attachments = [...attachments, encoded];
    }
    return {data:{...latest, records, attachments}, result:saved};
  });
}

export function getAttachment(storageKey) {
  return run(async () => {
    const data = await refresh();
    const item = data.attachments.find(file => file.storageKey === storageKey);
    if (!item) throw new Error('업무 JSON에서 첨부 원본을 찾을 수 없습니다.');
    const binary = atob(item.data);
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    return new Blob([bytes], {type:item.mime || 'application/octet-stream'});
  });
}

export function importBatch(batch, guard) {
  return mutate(latest => {
    guard?.(latest.directory);
    if (latest.batches.some(old => old.id === batch.fingerprint)) return {result:{duplicate:true,count:0}};
    const ids = new Set(latest.records.map(row => row.id));
    for (const record of batch.records) {
      if (ids.has(record.id)) throw new Error('같은 연도·부처에 이미 등록된 요구 건이 있습니다. 기존 건을 열어 수정하세요.');
      ids.add(record.id);
    }
    const records = batch.records.map(record => ({...record,year:record.year ?? batch.year,sourceName:batch.name,version:1}));
    const meta = batch.sheets.map((sheet, index) => ({
      id:batch.fingerprint + '/' + index, importId:batch.fingerprint, name:sheet.name,
      columns:sheet.columns, rowCount:sheet.rows.length, sourceName:batch.name
    }));
    const sheets = batch.sheets.map((sheet, index) => ({...sheet,...meta[index]}));
    return {data:{...latest, records:[...latest.records,...records], sheets:[...latest.sheets,...sheets],
      batches:[...latest.batches,{id:batch.fingerprint,name:batch.name,sheets:meta}]},
      result:{duplicate:false,count:records.length}};
  });
}

function changeDirectory(apply) {
  return mutate(latest => {
    const directory = structuredClone(latest.directory);
    apply(directory);
    return {data:{...latest, directory}, result:directory};
  });
}

export const saveAccount = (actor, account, before) => changeDirectory(dir => updateAccount(dir, actor, account, before));
export const saveRoute = (actor, route, before) => changeDirectory(dir => updateRoute(dir, actor, route, before));
export function exportWorkspace() { return run(async () => structuredClone(await refresh())); }

export function replaceWorkspace(value, expectedRevision) {
  return run(async () => {
    if (!expectedRevision) throw new Error(stale);
    const data = validateWorkspace(value);
    if (!await writeFile(data, expectedRevision)) throw new Error(stale);
  });
}
