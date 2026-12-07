import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { createSiteWorker } from '../worker/index.mjs';

const site='https://test.example.invalid';
const assetText='<html lang="ko">정부조직 직제관리 시스템</html>';
const worker=createSiteWorker({'/index.html':['text/html; charset=utf-8','"abc"',gzipSync(assetText).toString('base64')]});
const summaryPath=site+'/api/bizrouter-summary';
const headers={'Content-Type':'application/json',origin:site,'oai-authenticated-user-id':'owner-fixture'};
const post=(extra={})=>new Request(summaryPath,{method:'POST',headers:{...headers,...extra},body:JSON.stringify({text:'시험 자료 한 건',name:'자료.txt'})});

test('serves exact compressed asset contents with type, ETag, GET and HEAD',async()=>{
  const result=await worker.fetch(new Request(site+'/'),{});
  assert.equal(await result.text(),assetText);assert.equal(result.headers.get('content-type'),'text/html; charset=utf-8');
  const head=await worker.fetch(new Request(site+'/index.html',{method:'HEAD'}),{});
  assert.equal(head.status,200);assert.equal(await head.text(),'');
  const cache=await worker.fetch(new Request(site+'/',{headers:{'If-None-Match':'"abc"'}}),{});
  assert.equal(cache.status,304);
  const absent=await worker.fetch(new Request(site+'/.openai/hosting.json'),{});
  assert.equal(absent.status,404);
});
test('private endpoint rejects missing dispatch identity or cross-origin request; no key reports configuration need',async()=>{
  assert.equal((await worker.fetch(post({'oai-authenticated-user-id':''}),{})).status,401);
  assert.equal((await worker.fetch(post({origin:'https://other.invalid'}),{})).status,403);
  assert.equal((await worker.fetch(post({'Content-Type':'text/plain'}),{})).status,415);
  const missing=await worker.fetch(post(),{});
  assert.equal(missing.status,503);assert.match((await missing.json()).error,/BIZROUTER_API_KEY/);
});
test('owner-private workbench calls provider server-side with its configured model',async t=>{
  t.mock.method(globalThis,'fetch',async (url,opts)=>{
    assert.equal(url,'https://api.bizrouter.ai/v1/chat/completions');
    assert.equal(opts.headers.Authorization,'Bearer test');
    assert.match(JSON.parse(opts.body).messages[1].content,/시험 자료 한 건/);
    return Response.json({model:'mock',choices:[{message:{content:'시험 요약 1건'},finish_reason:'stop'}]});
  });
  const res=await worker.fetch(post(),{BIZROUTER_API_KEY:'test',BIZROUTER_MODEL:'mock'});
  assert.equal(res.status,200);assert.equal((await res.json()).summary,'시험 요약 1건');
});
