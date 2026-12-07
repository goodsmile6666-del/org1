import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const dist=join(root,'dist');
const mime={
  '.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.mjs':'text/javascript; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp',
  '.jpg':'image/jpeg','.ico':'image/x-icon','.woff2':'font/woff2','.json':'application/json','.bcmap':'application/octet-stream'
};
const manifest=await readFile(join(root,'.openai','hosting.json'),'utf8');
if (JSON.parse(manifest).static) throw new Error('Switch the Site manifest from static to Worker before building.');
const assets={};
async function collect(dir) {
  const entries=await readdir(dir,{withFileTypes:true});
  entries.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
  for (const entry of entries) {
    if (entry.name.startsWith('.') || (dir===dist && entry.name==='server')) continue;
    const file=join(dir,entry.name);
    if (entry.isDirectory()) { await collect(file); continue; }
    const type=entry.name==='LICENSE'?'text/plain; charset=utf-8':mime[extname(file).toLowerCase()];
    if (!entry.isFile() || !type) throw new Error('Unexpected public asset: '+entry.name);
    const bytes=await readFile(file);
    const etag='"'+createHash('sha256').update(bytes).digest('hex').slice(0,24)+'"';
    assets['/'+relative(dist,file).split(sep).join('/')]=[type,etag,gzipSync(bytes,{level:9}).toString('base64')];
  }
}
await collect(dist);
if (!assets['/index.html']) throw new Error('Missing index.html');
const workerDir=join(root,'worker');
let source=await readFile(join(workerDir,'index.mjs'),'utf8');
// The Worker uses local, dependency-free ES modules. Inline each module in
// its own scope; only the named imports are visible to the Worker entrypoint.
const imports=[...source.matchAll(/^import (\{[\w,\s]+\}) from '(\.\.\/(?:lib|dist)\/[\w.-]+)';$/gm)];
for (const [statement,names,file] of imports) {
  const module=await readFile(resolve(workerDir,file),'utf8');
  if (/^import /m.test(module)) throw new Error('Unexpected nested Worker dependency in '+file);
  const scope=module.replace(/^export (?=(?:async )?(?:const|class|function) )/gm,'');
  source=source.replace(statement,()=> 'const '+names+' = (() => {\n'+scope+'\nreturn '+names+';\n})();');
}
if (/^import /m.test(source)) throw new Error('Unsupported Worker import.');
const output=[source.trim(),'export default createSiteWorker('+JSON.stringify(assets)+');',''].join('\n');
await Promise.all([mkdir(join(dist,'server'),{recursive:true}),mkdir(join(dist,'.openai'),{recursive:true})]);
await Promise.all([writeFile(join(dist,'server','index.js'),output),writeFile(join(dist,'.openai','hosting.json'),manifest)]);
console.log('Built private Site Worker with '+Object.keys(assets).length+' assets ('+Buffer.byteLength(output)+' bytes).');
