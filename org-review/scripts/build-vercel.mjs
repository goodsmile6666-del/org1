import {cp, mkdir, readdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

// Both supported Vercel project roots publish only the client-side reviewer demo.
const dist=fileURLToPath(new URL('../dist/',import.meta.url));
const output=path.resolve('vercel-public');
await mkdir(output,{recursive:true});
for(const entry of await readdir(dist,{withFileTypes:true})){
  if(entry.name.startsWith('.') || entry.name==='server' || entry.name==='workspace-mode.js')continue;
  await cp(path.join(dist,entry.name),path.join(output,entry.name),{recursive:true});
}
await writeFile(path.join(output,'workspace-mode.js'),'export const browserDemo = true;\n');
console.log('Built static Vercel demo in '+output);
