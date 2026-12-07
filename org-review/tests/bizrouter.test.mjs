import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { requestBody, generateSummary, maxTextLength } from '../lib/bizrouter.mjs';
import { localSummary } from '../local-summary.mjs';

test('provider request and result retain submitted numbers and model provenance', async()=>{
  let calls=0;
  const result=await generateSummary({text:'기관을 1개 신설하고 정원 0명을 요청함.',name:'근거.txt',title:'기구 신설',ministry:'예시부'},{
    apiKey:'test-only', model:'mock/text',fetcher:async (url,req)=>{
      calls++;
      assert.equal(url,'https://api.bizrouter.ai/v1/chat/completions');
      assert.equal(req.headers.Authorization,'Bearer test-only');
      const body=JSON.parse(req.body);
      assert.equal(body.model,'mock/text');
      assert.match(JSON.parse(body.messages[1].content).본문,/정원 0명/);
      return Response.json({model:'mock/text-v1',choices:[{message:{content:'기관 1개 신설을 요구하며 정원 증원은 0명이다.'},finish_reason:'stop'}]});
    }});
  assert.equal(calls,1);assert.match(result.summary,/0명/);assert.equal(result.model,'mock/text-v1');
  assert.ok(Date.parse(result.summarizedAt));
});
test('key missing, malformed text and provider failures return actionable errors',async()=>{
  const input={text:'test'};
  await assert.rejects(generateSummary(input,{}),/BIZROUTER_API_KEY/);
  await assert.rejects(generateSummary({text:'a'.repeat(maxTextLength+1)},{apiKey:'mock',model:'mock'}),/48,000/);
  await assert.rejects(generateSummary(input,{apiKey:'mock',model:'mock',fetcher:async()=>new Response('',{status:429})}),/한도/);
  await assert.rejects(generateSummary(input,{apiKey:'mock',model:'mock',fetcher:async()=>Response.json({choices:[]})}),/본문/);
});
test('limit checked during stream read and malformed json rejected',async()=>{
  const bytes=t=>new Blob([t]).stream();
  assert.deepEqual(await requestBody(bytes('{"a":0}')),{a:0});
  await assert.rejects(requestBody(bytes('{')),/형식/);
  await assert.rejects(requestBody(bytes('x'.repeat(270000))),/큽니다/);
});
test('localhost proxy rejects a cross-origin request before calling provider',async()=>{
  const req=Readable.from(['{}']);
  Object.assign(req,{method:'POST',headers:{host:'127.0.0.1:4174',origin:'https://elsewhere.test','content-type':'application/json'}});
  const res={writeHead(status){this.status=status;return this;},end(value){this.body=value;}};
  await localSummary(req,res);
  assert.equal(res.status,403);
});
