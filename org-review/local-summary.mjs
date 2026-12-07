import { Readable } from 'node:stream';
import { generateSummary, requestBody, SummaryError } from './lib/bizrouter.mjs';

export async function localSummary(req, res) {
  let status=200, payload;
  try {
    if (req.method !== 'POST') throw new SummaryError(405, 'POST 요청만 허용합니다.');
    if (req.headers.origin !== 'http://' + req.headers.host) throw new SummaryError(403, '같은 로컬 앱에서 요약을 요청하세요.');
    if (req.headers['content-type']?.split(';')[0] !== 'application/json') throw new SummaryError(415, 'JSON 요청이 필요합니다.');
    const input = await requestBody(Readable.toWeb(req));
    payload = await generateSummary(input, {apiKey:process.env.BIZROUTER_API_KEY, model:process.env.BIZROUTER_MODEL});
  } catch (err) { status=err.status || 500; payload={error:err instanceof SummaryError ? err.message : '요약 요청을 완료할 수 없습니다.'}; }
  res.writeHead(status, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}).end(JSON.stringify(payload));
}
