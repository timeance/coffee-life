// Isolated HTTP mock contract experiment. Node fetch does not enforce browser CORS.
import http from 'node:http';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const tests = [];
const key = 'phase0-fake-token-only'; // synthetic; never a user credential
let mode = 'ok';
const seen = [];
const origin = 'https://phase0.invalid';
function endpoint(base) {
  const u = new URL(base);
  if (u.username || u.password || u.search || u.hash) throw new Error('Invalid base URL');
  let path = u.pathname.replace(/\/+$/, '');
  if (!path.endsWith('/v1')) path += '/v1';
  u.pathname = path + '/chat/completions';
  return u.href;
}
const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    if (mode !== 'cors-denied') {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'POST');
      res.setHeader('Access-Control-Allow-Headers', 'authorization,content-type');
    }
    res.writeHead(204).end(); return;
  }
  if (mode === 'timeout') { setTimeout(() => res.end('{}'), 120).unref(); return; }
  if (mode === 'unauthorized' || mode === 'forbidden') { res.writeHead(mode === 'unauthorized' ? 401 : 403).end('{}'); return; }
  if (mode === 'vision-unsupported') { res.writeHead(400).end('{"error":{"message":"unsupported image"}}'); return; }
  if (mode === 'malformed') { res.end('broken-json'); return; }
  const chunks = []; for await (const c of req) chunks.push(c);
  const body = JSON.parse(Buffer.concat(chunks));
  if (Array.isArray(body.messages[0].content)) assert.match(body.messages[0].content[1].image_url.url, /^data:image\/png;base64,/);
  assert.equal(req.headers.authorization, `Bearer ${key}`);
  assert.match(req.url, /\/v1\/chat\/completions$/);
  seen.push({ path: req.url, model: body.model, vision: Array.isArray(body.messages[0].content) });
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ choices: [{ message: { content: '{"name":"synthetic coffee","roast_date":null}' } }] }));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
async function request(model, vision = false, timeout = 1000) {
  const content = vision ? [{ type: 'text', text: 'Read visible fields only.' },
    { type: 'image_url', image_url: { url: 'data:image/png;base64,iVBORw0KGgo=' } }] : 'connection test';
  if (vision) content[1].image_url.url = 'data:image/png;base64,' + 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aDecAAAAASUVORK5CYII=';
  const res = await fetch(endpoint(base + '/gateway/v1/'), {
    method: 'POST', signal: AbortSignal.timeout(timeout),
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, messages: [{ role: 'user', content }] }),
  });
  if (!res.ok) throw new Error(`HTTP_${res.status}`);
  const data = await res.json();
  if (typeof data?.choices?.[0]?.message?.content !== 'string') throw new Error('Invalid response');
  const draft = JSON.parse(data.choices[0].message.content);
  assert.equal(draft.roast_date, null);
  return draft;
}
async function test(name, run) { await run(); tests.push({ name, result: 'PASS' }); }
try {
  await test('base URL root/v1/custom path/trailing slash', () => {
    for (const [input, expected] of [['', '/v1/chat/completions'], ['/v1/', '/v1/chat/completions'], ['/custom', '/custom/v1/chat/completions'], ['/custom/v1/', '/custom/v1/chat/completions']])
      assert.equal(new URL(endpoint(base + input)).pathname, expected);
    assert.throws(() => endpoint('https://user:password@example.invalid/v1'));
    assert.throws(() => endpoint(base + '?key=unsafe'));
  });
  await test('independent text/vision models and image_url draft shape', async () => {
    await request('text-mock'); await request('vision-mock', true);
    assert.deepEqual(seen.map(s => [s.model, s.vision]), [['text-mock', false], ['vision-mock', true]]);
  });
  await test('HTTP preflight allow/deny headers only; not browser enforcement', async () => {
    const headers = { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type' };
    let r = await fetch(endpoint(base), { method: 'OPTIONS', headers });
    assert.equal(r.headers.get('access-control-allow-origin'), origin);
    mode = 'cors-denied'; r = await fetch(endpoint(base), { method: 'OPTIONS', headers });
    assert.equal(r.headers.get('access-control-allow-origin'), null); mode = 'ok';
  });
  for (const [variant, expected] of [['unauthorized', /HTTP_401/], ['forbidden', /HTTP_403/], ['vision-unsupported', /HTTP_400/], ['malformed', /JSON|Unexpected/], ['timeout', /timeout|abort/i]]) {
    await test(variant, async () => { mode = variant; await assert.rejects(() => request('mock', true, variant === 'timeout' ? 30 : 1000), expected); });
  }
  await test('unreachable endpoint yields generic network failure', async () => {
    const dead = http.createServer(); await new Promise(resolve => dead.listen(0, '127.0.0.1', resolve));
    const port = dead.address().port; await new Promise(resolve => dead.close(resolve));
    await assert.rejects(() => fetch(`http://127.0.0.1:${port}`, { signal: AbortSignal.timeout(1000) }), /fetch failed/);
  });
  const result = { environment: { node: process.version }, scope: 'localhost mock only; no real model inference, browser CORS/mixed-content, credential persistence, sync/export or actual packaging recognition tested', tests, request_metadata_without_credentials: seen };
  assert.equal(JSON.stringify(result).includes(key), false);
  writeFileSync(join(root, 'evidence', 'ai_probe_result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
} finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
