import test from 'node:test';
import assert from 'node:assert/strict';
import {validateWorkspace} from '../dist/workspace-format.js';
import {demoRows} from '../dist/demo-rows.js';

async function setup(t) {
  let state = null, rev = 0, beforeWrite;
  const etag = () => '"' + rev + '"';
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const headers = new Headers(options.headers);
    if (options.method !== 'PUT') {
      if (!state) return new Response(null, {status:204});
      if (headers.get('if-none-match') === etag()) return new Response(null, {status:304});
      return Response.json(state, {headers:{ETag:etag()}});
    }
    if (beforeWrite) { beforeWrite(state); rev++; beforeWrite = null; }
    const accepts = state ? headers.get('if-match') === etag() : headers.get('if-none-match') === '*';
    if (!accepts) return new Response(null, {status:412});
    state = validateWorkspace(JSON.parse(options.body));
    rev++;
    return new Response(null, {status:204,headers:{ETag:etag()}});
  });
  const store = await import('../dist/json-store.js?test=' + crypto.randomUUID());
  await store.initWorkspace();
  return {store, race(fn) { beforeWrite = fn; }};
}

test('a new shared JSON starts with the demo dataset even when a browser has older role settings', async t => {
  const oldDirectory = {routes:[],accounts:[{id:'previous',name:'기존 담당자',role:'admin',enabled:true}]};
  const descriptor = Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:() => JSON.stringify(oldDirectory)}});
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis,'localStorage',descriptor);
    else delete globalThis.localStorage;
  });
  const {store} = await setup(t);
  const data = await store.loadData();
  assert.deepEqual(data.records.map(r=>r.id),demoRows().map(r=>r.id));
  assert.notDeepEqual(data.directory,oldDirectory);
  assert.equal(await store.hasLegacyWorkspace(),true);
  assert.deepEqual((await store.exportLegacyWorkspace()).directory,oldDirectory);
});

test('file round-trip preserves row grades, review rounds, source formulas, binary evidence and directory', async t => {
  const {store} = await setup(t);
  const data = await store.loadData(), source = data.records[0];
  const admin = data.directory.accounts.find(a => a.role === 'admin');
  const [route] = data.directory.routes;
  await store.saveRoute(admin,{...route,department:'분석과'},route);
  const bytes = new Uint8Array(30001).map((_,i) => i % 256);
  const key = source.id + '/binary';
  const meta = {id:'binary', name:'첨부.pdf', size:bytes.length, storageKey:key};
  const record = await store.saveRecord({...source,attachments:[meta]},source.version,undefined,
    {storageKey:key,file:new Blob([bytes],{type:'application/pdf'})});
  assert.equal(record.version,source.version+1);
  const cell = {n:2,cells:{A:10},formulas:{A:'=SUM(B2:D2)'}};
  const batch = {fingerprint:'source-1',name:'집계.xlsx',year:2027,records:[{
    ...source,id:'sheet-row',breakdown:{grades:{'일반직 · 7급':3}},reviews:[{round:1,org:0,staff:2}]
  }],sheets:[{name:'원본자료',columns:4,rows:[cell]}]};
  assert.deepEqual(await store.importBatch(batch),{duplicate:false,count:1});
  assert.deepEqual(await store.importBatch(batch),{duplicate:true,count:0});
  await assert.rejects(store.importBatch({...batch,fingerprint:'other'}),/이미 등록/);

  const backup = JSON.parse(JSON.stringify(await store.exportWorkspace()));
  const before = store.getRevision();
  await store.replaceWorkspace(backup,before);
  assert.deepEqual(await store.exportWorkspace(),backup);
  const file = await store.getAttachment(key);
  assert.equal(file.type,'application/pdf');
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()),bytes);
  assert.deepEqual((await store.loadSheet({id:'source-1/0'})).rows,[cell]);
  assert.equal(store.getDirectory().routes[0].department,'분석과');
});

test('unrelated racing updates survive retries and a stale edit, attachment or restore cannot overwrite', async t => {
  const {store,race} = await setup(t);
  const original = await store.exportWorkspace(), oldTag = store.getRevision();
  const [row,other] = original.records;
  race(state => { state.records[1].title = '별도 변경'; state.records[1].version++; });
  const updated = await store.saveRecord({...row,note:'검토 진행'},row.version);
  assert.equal(updated.note,'검토 진행');
  const latest = await store.exportWorkspace();
  assert.equal(latest.records.find(r=>r.id===other.id).title,'별도 변경');
  const attachment = {storageKey:row.id+'/stale',file:new Blob(['original'])};
  race(state => { state.records[0].title = '다른 검토 중'; state.records[0].version++; });
  await assert.rejects(store.saveRecord({...updated,attachments:[{id:'stale',storageKey:attachment.storageKey,name:'자료'}]},
    updated.version,undefined,attachment),/변경했습니다/);
  await assert.rejects(store.replaceWorkspace(original,oldTag),/변경했습니다/);
  const final = await store.exportWorkspace();
  assert.equal(final.records[0].title,'다른 검토 중');
  assert.deepEqual(final.attachments,[]);
});

test('a revoked role is rechecked after a write conflict; invalid backups leave the file intact', async t => {
  const {store,race} = await setup(t);
  const snapshot = await store.exportWorkspace();
  const account = snapshot.directory.accounts.find(a => a.role === 'ministry');
  const row = snapshot.records[0];
  race(state => { state.directory.accounts.find(a=>a.id===account.id).enabled = false; });
  let checks = 0;
  await assert.rejects(store.saveRecord({...row,title:'권한 회수 후 등록'},row.version,dir=>{
    checks++;
    if (dir.accounts.find(a=>a.id===account.id).enabled===false) throw new Error('권한 회수');
  }),/권한 회수/);
  assert.equal(checks,2);
  const current = await store.exportWorkspace(), revision = store.getRevision();
  const bad = structuredClone(current);
  bad.records[0].attachments = [{id:'missing',storageKey:row.id+'/missing',name:'자료.pdf'}];
  await assert.rejects(store.replaceWorkspace(bad,revision),/첨부 원본/);
  await assert.rejects(store.replaceWorkspace({...current,schemaVersion:99},revision),/버전/);
  await assert.rejects(store.replaceWorkspace({...current,records:[row,row]},revision),/요구 건/);
  assert.deepEqual(await store.exportWorkspace(),current);
  assert.equal(store.getRevision(),revision);
});
