import { readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync, strToU8 } from 'fflate';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const entries = {};
async function add(path) { entries[path.replaceAll('\\','/')] = new Uint8Array(await readFile(resolve(root,path))); }
async function walk(path) {
  for (const item of await readdir(resolve(root,path), {withFileTypes:true})) {
    const file=relative(root,resolve(root,path,item.name));
    if(item.isDirectory())await walk(file);else await add(file);
  }
}
for(const path of ['package.json','package-lock.json','index.html','tsconfig.json','vite.config.ts','LICENSE','THIRD_PARTY_NOTICES.md','README.md','CONTRIBUTING.md','Dockerfile','compose.yaml','.dockerignore','scripts/build-source.mjs','docs/phase2/SELF_HOSTING.md'])await add(path);
for(const path of ['src','shared','public','server/notices'])await walk(path);
for(const name of ['app','auth','store','validation','index','maintenance','cli'])await add(`server/${name}.mjs`);
for(const name of ['package.json','package-lock.json'])await add('server/'+name);
entries['SOURCE_INFO.txt']=strToU8('Corresponding Coffee Life application source and build manifests. Generated from this build. Dependencies are specified by lockfiles; third-party notices are included.\n');
await writeFile(resolve(root,'dist/source.zip'),zipSync(entries,{level:6}));
process.stdout.write(`Corresponding application source: ${Object.keys(entries).length} files in dist/source.zip\n`);
