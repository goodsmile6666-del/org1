import { generateSummary, requestBody, SummaryError } from '../lib/bizrouter.mjs';
import { workspaceResponse } from '../lib/workspace-http.mjs';
import { validateWorkspace } from '../dist/workspace-format.js';

const jsonHeaders = {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const json = (status,value)=>new Response(JSON.stringify(value),{status,headers:jsonHeaders});

function privateWorkspace(request, env) {
  if (!request.headers.get('oai-authenticated-user-id')?.trim()) return json(401,{error:'비공개 시연 사이트에 로그인하세요.'});
  if (!env.BUCKET) return json(503,{error:'업무 JSON 파일 저장소에 연결할 수 없습니다.'});
  const key = 'org-review.json';
  return workspaceResponse(request, {
    async read(cached) {
      const options = cached && /^"[a-zA-Z0-9-]+"$/.test(cached) ? {onlyIf: new Headers({'If-None-Match': cached})} : undefined;
      const object = await env.BUCKET.get(key, options);
      return object ? {body: object.body, etag: object.httpEtag} : null;
    },
    async write(text, expected) {
      const onlyIf = new Headers(expected ? {'If-Match': expected} : {'If-None-Match': '*'});
      const object = await env.BUCKET.put(key, text, {onlyIf, httpMetadata: {contentType: 'application/json; charset=utf-8'}});
      return object?.httpEtag ?? null;
    }
  }, validateWorkspace);
}

// Sites dispatch verifies access to the owner-private Site and supplies this
// visitor header. No identity or API token from the browser payload is used.
async function privateSummary(request, env, origin) {
  if (!request.headers.get('oai-authenticated-user-id')?.trim()) return json(401,{error:'이 비공개 사이트에 로그인한 뒤 요약을 요청하세요.'});
  if (request.method !== 'POST') return json(405,{error:'POST 요청만 허용합니다.'});
  if (request.headers.get('origin')!==origin) return json(403,{error:'현재 사이트에서 요약을 요청하세요.'});
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') return json(415,{error:'JSON 요청이 필요합니다.'});
  try {
    const input=await requestBody(request.body);
    return json(200,await generateSummary(input,{apiKey:env.BIZROUTER_API_KEY,model:env.BIZROUTER_MODEL}));
  } catch (e) {
    return e instanceof SummaryError ? json(e.status,{error:e.message}) : json(500,{error:'요약 요청을 완료할 수 없습니다.'});
  }
}

export function createSiteWorker(assets) {
  return {
    async fetch(request,env) {
      const url=new URL(request.url);
      if (url.pathname==='/api/workspace') return privateWorkspace(request,env);
      if (url.pathname==='/api/bizrouter-summary') return privateSummary(request,env,url.origin);
      if (request.method!=='GET' && request.method!=='HEAD') return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
      const path=url.pathname==='/'?'/index.html':url.pathname;
      const value=Object.hasOwn(assets,path) ? assets[path] : null;
      if (!value) return new Response(null,{status:404});
      const [mime,etag,compressed]=value;
      const headers={'Content-Type':mime,ETag:etag,'Cache-Control':'private, no-cache','X-Content-Type-Options':'nosniff'};
      if (request.headers.get('if-none-match')===etag) return new Response(null,{status:304,headers});
      if (request.method==='HEAD') return new Response(null,{headers});
      const bytes=Uint8Array.from(atob(compressed),c=>c.charCodeAt(0));
      const content=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      return new Response(content,{headers});
    }
  };
}
