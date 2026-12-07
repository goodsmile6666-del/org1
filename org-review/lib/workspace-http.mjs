const workspaceLimit = 32 * 1024 * 1024;
const workspaceHeaders = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff'
};

class WorkspaceRequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readWorkspaceText(request) {
  const tooLarge = () => new WorkspaceRequestError(413, '첨부를 포함한 업무 JSON 파일은 최대 32 MiB까지 저장할 수 있습니다.');
  if (Number(request.headers.get('content-length')) > workspaceLimit) throw tooLarge();
  if (!request.body) throw new WorkspaceRequestError(400, '저장할 JSON 파일 내용이 없습니다.');
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', {fatal: true});
  let total = 0;
  let text = '';
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > workspaceLimit) {
        await reader.cancel();
        throw tooLarge();
      }
      text += decoder.decode(value, {stream: true});
    }
    return text + decoder.decode();
  } catch (error) {
    if (error instanceof WorkspaceRequestError) throw error;
    throw new WorkspaceRequestError(400, 'UTF-8 JSON 파일 내용을 읽을 수 없습니다.');
  } finally {
    reader.releaseLock();
  }
}

// read() returns {body, etag} or null. write() atomically compares the previous
// ETag (null for creation) and returns the new quoted ETag or null on conflict.
export async function workspaceResponse(request, storage, validateWorkspace) {
  const failure = (status, message) => new Response(JSON.stringify({error: message}), {status, headers: workspaceHeaders});
  try {
    const origin = request.headers.get('origin');
    const siteOrigin = new URL(request.url).origin;
    if ((origin && origin !== siteOrigin) || request.headers.get('sec-fetch-site') === 'cross-site') {
      return failure(403, '현재 업무 화면에서 요청하세요.');
    }
    if (request.method === 'GET') {
      const cached = request.headers.get('if-none-match');
      const saved = await storage.read(cached);
      if (!saved) return new Response(null, {status: 204, headers: workspaceHeaders});
      if (cached === saved.etag) return new Response(null, {status: 304, headers: {...workspaceHeaders, ETag: saved.etag}});
      return new Response(saved.body, {headers: {...workspaceHeaders, ETag: saved.etag}});
    }
    if (request.method !== 'PUT') return new Response(null, {status: 405, headers: {...workspaceHeaders, Allow: 'GET, PUT'}});
    if (origin !== siteOrigin) return failure(403, '현재 업무 화면에서 저장하세요.');
    if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return failure(415, 'application/json 형식으로 전송하세요.');
    }
    const match = request.headers.get('if-match');
    const none = request.headers.get('if-none-match');
    if (!match && !none) return failure(428, '현재 파일을 다시 읽은 후 저장하세요.');
    if ((none !== null && (none !== '*' || match !== null)) || (match !== null && !/^"[a-zA-Z0-9-]+"$/.test(match))) {
      return failure(400, '파일 버전 정보가 올바르지 않습니다.');
    }
    const text = await readWorkspaceText(request);
    let workspace;
    try { workspace = JSON.parse(text); }
    catch { return failure(400, '업무 파일의 JSON 문법이 올바르지 않습니다.'); }
    try { validateWorkspace(workspace); }
    catch (error) { return failure(400, error.message || '업무 파일 구조가 올바르지 않습니다.'); }
    const etag = await storage.write(text, match);
    if (!etag) return failure(412, '업무 파일이 변경되었습니다. 최신 내용을 다시 확인하세요.');
    return new Response(null, {status: 204, headers: {...workspaceHeaders, ETag: etag}});
  } catch (error) {
    if (error instanceof WorkspaceRequestError) return failure(error.status, error.message);
    return failure(500, '업무 JSON 파일에 접근할 수 없습니다. 저장소를 확인한 후 다시 시도하세요.');
  }
}
