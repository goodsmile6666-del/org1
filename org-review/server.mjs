// Local-only entry point. Site hosting serves dist/ and never includes ../data.
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readdir, readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { localSummary } from './local-summary.mjs';
import { workspaceResponse } from './lib/workspace-http.mjs';
import { workspaceFile } from './lib/workspace-file.mjs';
import { validateWorkspace } from './dist/workspace-format.js';

const base = path.dirname(fileURLToPath(import.meta.url));
const source = path.resolve(base, '../data');
const workspace = workspaceFile(path.resolve(process.env.ORG_REVIEW_JSON_PATH || path.join(source, 'org-review.json')));
const dist = path.join(base, 'dist');
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs':'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
const server = http.createServer(async (req, res) => {
  try {
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '')) { res.writeHead(403).end(); return; }
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (pathname === '/api/workspace') {
      const options = {method: req.method, headers: req.headers};
      if (req.method === 'PUT') Object.assign(options, {body: Readable.toWeb(req), duplex: 'half'});
      const request = new Request('http://' + req.headers.host + pathname, options);
      const response = await workspaceResponse(request, workspace, validateWorkspace);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      if (response.body) Readable.fromWeb(response.body).pipe(res);
      else res.end();
      return;
    }
    if (pathname === '/api/bizrouter-summary') { await localSummary(req,res); return; }
    if (!['GET','HEAD'].includes(req.method)) { res.writeHead(405).end(); return; }
    let body, type;
    if (pathname === '/local-workbooks' || pathname.startsWith('/local-workbooks/')) {
      const names = (await readdir(source, {withFileTypes:true})).filter(f => f.isFile() && /\.xlsx$/i.test(f.name) && !f.name.startsWith('~$')).map(f => f.name).sort();
      if (pathname === '/local-workbooks') { body = JSON.stringify(names); type = mime['.json']; }
      else {
        const name = pathname.slice('/local-workbooks/'.length);
        if (!names.includes(name)) throw new Error('missing');
        body = await readFile(path.join(source, name)); type = mime['.xlsx'];
      }
    } else {
      if (pathname.startsWith('/server/') || pathname.split('/').some(part=>part.startsWith('.'))) throw new Error('missing');
      const file = path.resolve(dist, '.' + (pathname === '/' ? '/index.html' : pathname));
      if (!file.startsWith(dist + path.sep)) throw new Error('missing');
      body = await readFile(file); type = mime[path.extname(file)] || 'application/octet-stream';
    }
    res.writeHead(200, {'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}).end(req.method === 'HEAD' ? undefined : body);
  } catch { res.writeHead(404).end(); }
});
const port = Number(process.env.PORT || 4174);
server.on('error', error => { console.error(error.message); process.exitCode = 1; });
server.listen(port, '127.0.0.1', () => console.log('정부조직 직제관리 시스템  http://127.0.0.1:' + server.address().port));
