import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {workspaceFile} from '../lib/workspace-file.mjs';
import {workspaceResponse} from '../lib/workspace-http.mjs';
import {validateWorkspace} from '../dist/workspace-format.js';
import {createSiteWorker} from '../worker/index.mjs';

const site = 'https://site.example';
const url = site + '/api/workspace';
const identity = {'oai-authenticated-user-id': 'test-owner'};
const initial = {
  schemaVersion: 1, records: [], sheets: [], batches: [], attachments: [],
  directory: {accounts: [{id: 'admin', name: '관리자', role: 'admin'}], routes: []}
};
const text = JSON.stringify(initial);
const updated = JSON.stringify({...initial, directory: {...initial.directory, routes: [{ministry: '교육부', department: '사회조직과'}]}});
function get(headers = identity) { return new Request(url, {headers}); }
function put(body, conditions, extra = {}) {
  return new Request(url, {method: 'PUT', body, headers: {...identity, origin: site, 'Content-Type': 'application/json', ...conditions, ...extra}});
}

async function verifyWrites(call) {
  const read = await call(get());
  assert.equal(read.status, 204);
  const init = await Promise.all([1, 2].map(() => call(put(text, {'If-None-Match': '*'}))));
  assert.deepEqual(init.map(r => r.status).sort(), [204, 412]);
  const first = init.find(r => r.ok).headers.get('ETag');
  const current = await call(get());
  assert.equal(current.headers.get('ETag'), first);
  assert.deepEqual(await current.json(), initial);
  assert.equal((await call(get({...identity, 'If-None-Match': first}))).status, 304);
  const writes = await Promise.all([1, 2].map(() => call(put(updated, {'If-Match': first}))));
  assert.deepEqual(writes.map(r => r.status).sort(), [204, 412]);
  const last = writes.find(r => r.ok).headers.get('ETag');
  assert.ok(last && last !== first);
  assert.equal((await call(put(text, {'If-Match': first}))).status, 412);
  assert.equal((await call(put(text, {}))).status, 428);
  assert.equal((await call(put(text, {'If-Match': '*'}))).status, 400);
  assert.equal((await call(put('{"records":[]}', {'If-Match': last}))).status, 400);
  assert.equal((await call(put(text, {'If-Match': last}, {origin: 'https://elsewhere.example'}))).status, 403);
  assert.equal((await call(put(text, {'If-Match': last}, {'Content-Type': 'text/plain'}))).status, 415);
  assert.equal((await call(put(text, {'If-Match': last}, {'Content-Length': String(32 * 1024 * 1024 + 1)}))).status, 413);
  assert.equal(await (await call(get())).text(), updated);
  return last;
}

test('local JSON file survives reopening and serializes competing updates', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'org-review-file-test-'));
  t.after(() => rm(directory, {recursive: true, force: true}));
  const path = join(directory, 'org-review.json');
  const store = workspaceFile(path);
  const result = await verifyWrites(request => workspaceResponse(request, store, validateWorkspace));
  assert.deepEqual(await readdir(directory), ['org-review.json']);
  assert.equal(await readFile(path, 'utf8'), updated);
  assert.equal((await workspaceFile(path).read()).etag, result);
  await writeFile(path, text);
  assert.equal(await store.write(updated, result), null);
});

test('private Site uses the same conditional write contract for one JSON object', async () => {
  let saved;
  const bucket = {
    async get(key) {
      assert.equal(key, 'org-review.json');
      return saved;
    },
    async put(key, body, {onlyIf, httpMetadata}) {
      assert.equal(key, 'org-review.json');
      assert.match(httpMetadata.contentType, /application\/json/);
      const previous = onlyIf.get('If-Match');
      if (previous ? saved?.httpEtag !== previous : saved || onlyIf.get('If-None-Match') !== '*') return null;
      saved = {body, httpEtag: '"' + createHash('md5').update(body).digest('hex') + '"'};
      return saved;
    }
  };
  const worker = createSiteWorker({});
  const call = request => worker.fetch(request, {BUCKET: bucket});
  assert.equal((await call(get({}))).status, 401);
  assert.equal((await worker.fetch(get(), {})).status, 503);
  await verifyWrites(call);
});
