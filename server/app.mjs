import { createServer } from 'node:http';
import { readFile, realpath, stat } from 'node:fs/promises';
import { resolve, relative, sep, extname } from 'node:path';
import { openStore } from './store.mjs';
import { authentication, hashPassword } from './auth.mjs';
import { InputError } from './validation.mjs';
import { isRecord } from '../shared/protocol.mjs';
import { acquireLock } from './maintenance.mjs';

const mime = { '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.txt':'text/plain; charset=utf-8','.woff2':'font/woff2' };
async function jsonBody(req) {
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type'] ?? '') || req.headers['content-encoding']) throw new InputError('JSON required',415);
  const max = 128*1024*1024;
  if (Number(req.headers['content-length']) > max) throw new InputError('Request too large',413);
  let size=0; const chunks=[];
  for await (const chunk of req) { size += chunk.length; if(size > max) throw new InputError('Request too large',413); chunks.push(chunk); }
  try { return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks))); }
  catch { throw new InputError('Invalid JSON'); }
}
export async function createApp({dbPath,distDir=resolve(import.meta.dirname,'../dist'),allowedOrigins=[],secureCookies=true,password,passwordFile}={}) {
  if (!dbPath) throw new Error('Database path required');
  const origins = new Set(allowedOrigins);
  if (!origins.size) throw new Error('Explicit allowed origin required');
  for (const origin of origins) {
    const url = new URL(origin);
    if (!['https:','http:'].includes(url.protocol) || url.origin !== origin || url.username || url.password || (!secureCookies && !['localhost','127.0.0.1','[::1]'].includes(url.hostname))) throw new Error('Invalid allowed origin or insecure non-loopback configuration');
    if (secureCookies && url.protocol !== 'https:') throw new Error('HTTPS required for secure cookies');
  }
  const release = await acquireLock(dbPath);
  let store;
  try { store = openStore(dbPath); } catch(e) {await release();throw e;}
  try {
    const existing = store.db.prepare('SELECT hash FROM auth WHERE id=1').get();
    if (!existing) {
      let initial = password;
      if (passwordFile) initial = (await readFile(passwordFile,'utf8')).replace(/\r?\n$/,'');
      if (!initial) throw new Error('Initialize a password or supply COFFEE_PASSWORD_FILE before starting');
      const hash = await hashPassword(initial);
      store.db.prepare('INSERT INTO auth VALUES (1,?)').run(hash);
    }
  } catch(e) { store.close(); await release(); throw e; }
  const auth = authentication(store.db,{secureCookies});
  const root = await realpath(distDir).catch(()=>resolve(distDir));
  function send(res,status,body) {
    res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(body));
  }
  const server = createServer(async(req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self' https:"+(secureCookies?'':" http://127.0.0.1:* http://localhost:* http://[::1]:*")+"; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
    res.setHeader('Cache-Control','no-store');
    try {
      // Check the unnormalized request target before WHATWG URL can erase dot segments.
      const rawPath = decodeURIComponent((req.url ?? '/').split('?')[0]);
      if (rawPath.includes('\\') || rawPath.includes('\0') || rawPath.split('/').some(x=>x === '.' || x === '..')) throw new InputError('Invalid path');
      const url = new URL(req.url,'http://localhost');
      const path = url.pathname;
      if (path.startsWith('/api/') || path === '/api') {
        if (req.method === 'POST') {
          if (!origins.has(req.headers.origin)) throw new InputError('Origin not allowed',403);
          if (req.headers['sec-fetch-site'] === 'cross-site') throw new InputError('Cross-site request rejected',403);
        }
        if (path === '/api/login' && req.method === 'POST') {
          const data = await jsonBody(req);
          if (!isRecord(data) || Object.keys(data).length !== 1 || typeof data.password !== 'string') throw new InputError('Invalid login payload');
          res.setHeader('Set-Cookie',await auth.login(req,data.password)); send(res,200,{ok:true});return;
        }
        if (!auth.authorized(req)) throw new InputError('Authentication required',401);
        if (req.method === 'POST' && path === '/api/logout') {
          const body = await jsonBody(req);
          if (!isRecord(body) || Object.keys(body).length) throw new InputError('Empty JSON object required');
          res.setHeader('Set-Cookie',auth.logout(req));send(res,200,{ok:true});return;
        }
        if (req.method === 'GET' && path === '/api/session') {send(res,200,{protocol:1,epoch:store.meta('epoch'),datasetId:store.meta('datasetId')});return;}
        if (req.method === 'POST' && path === '/api/sync') {send(res,200,await store.sync(await jsonBody(req)));return;}
        if (req.method === 'GET' && path === '/api/changes') {
          const args = {};
          for (const [key,value] of url.searchParams) {
            if (!['cursor','limit','watermark'].includes(key) || Object.hasOwn(args,key) || !/^(0|[1-9]\d*)$/.test(value)) throw new InputError('Invalid changes query');
            args[key] = Number(value);
          }
          send(res,200,store.changes(args));return;
        }
        throw new InputError('API route not found',404);
      }
      if (!['GET','HEAD'].includes(req.method)) throw new InputError('Method not allowed',405);
      if (rawPath.split('/').some(x=>x.startsWith('.'))) throw new InputError('Not found',404);
      let file = rawPath === '/' ? resolve(root,'index.html') : resolve(root,'.'+rawPath);
      const within = p => { const rel=relative(root,p);return rel !== '..' && !rel.startsWith('..'+sep) && !rel.startsWith(sep) && !/^[A-Za-z]:/.test(rel); };
      if (!within(file)) throw new InputError('Invalid path');
      let info = await stat(file).catch(()=>null);
      if (!info?.isFile()) {
        if (extname(rawPath) || !String(req.headers.accept).includes('text/html')) throw new InputError('Not found',404);
        file=resolve(root,'index.html');
      }
      const actual=await realpath(file).catch(()=>null);
      if (!actual || !within(actual)) throw new InputError('Not found',404);
      const bytes=await readFile(actual);
      res.setHeader('Content-Type',mime[extname(actual)] ?? 'application/octet-stream');
      res.setHeader('Content-Length',bytes.length);
      if (extname(actual) !== '.html' && !actual.endsWith(sep+'sw.js')) res.setHeader('Cache-Control','public, max-age=3600');
      res.writeHead(200);res.end(req.method === 'HEAD'?undefined:bytes);
    } catch(e) {
      if (res.headersSent) { res.destroy();return; }
      if (e instanceof URIError) send(res,400,{error:'Invalid path'});
      else if (e instanceof InputError) send(res,e.status,{error:e.message});
      else if (e.code === 'SQLITE_BUSY' || e.code === 'SQLITE_BUSY_SNAPSHOT') send(res,503,{error:'Database busy; retry the same operation'});
      else send(res,500,{error:'Internal server error'}); // Never expose raw errors, paths or request bodies.
    }
  });
  server.requestTimeout=30000;server.headersTimeout=10000;server.maxHeadersCount=50;
  return {server,store,async close(){ if(server.listening) await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()));store.close();await release(); }};
}
