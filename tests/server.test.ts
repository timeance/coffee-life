// @ts-nocheck -- Exercise the shipped .mjs directly through Vitest, without a second build.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm, writeFile, readFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { randomUUID, createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { request as httpRequest } from 'node:http'
import { createRequire } from 'node:module'
import { canonicalJSON, validateEnvelope, SYNC_TABLES } from '../shared/protocol.mjs'
import { openStore } from '../server/store.mjs'
import { createApp } from '../server/app.mjs'
import { validateRow } from '../server/validation.mjs'
import { backupDatabase, restoreDatabase } from '../server/maintenance.mjs'
const sharpModule = createRequire(new URL('../server/package.json', import.meta.url))('sharp')
const sharp = sharpModule.default ?? sharpModule

const root = resolve('.test-data', 'server-' + randomUUID())
const timestamp = '2026-12-02T10:00:00+08:00'
const syntheticPassword = 'synthetic-test-only-strong-password'
const meta = (id: string) => ({ id, datasetId: 'device-local-dataset', revision: 1, factId: randomUUID(), createdAt: timestamp, updatedAt: timestamp, deletedAt: null })
const coffee = (id = 'c', extra = {}) => ({ ...meta(id), name: 'Coffee', roaster: '', country: '', region: '', farm: '', altitude: '', variety: '', process: '', roast: '', merchantFlavor: '', link: '', notes: '', experience: '', nextTry: '', favorite: false, ratingHalf: null, buyAgain: null, ...extra })
const bag = (id = 'b', extra = {}) => ({ ...meta(id), name: 'Bag', coffeeId: '', initialMg: 100000, priceMinor: null, currency: 'CNY', purchaseDate: null, roastDate: null, openDate: null, channel: '', storage: '', restDays: null, drinkDays: null, archived: false, favorite: false, attachmentId: null, activeStocktakeId: null, ...extra })
const recipe = (id = 'r', extra = {}) => ({ ...meta(id), name: 'Recipe', method: 'espresso', target: {}, settings: {}, equipmentIds: [], coffeeId: null, scope: 'general', roast: '', process: '', notes: '', steps: '', favorite: false, isDefault: false, archived: false, ...extra })
const brew = (id = 'brew', extra = {}) => ({ ...meta(id), bagId: 'b', method: 'espresso', equipmentIds: [], gearSetId: null, recipeId: null, state: 'saved', outcome: 'normal', occurredAt: timestamp, timeZone: 'Asia/Hong_Kong', lateEntry: false, observedStocktakeId: null, target: {}, settings: {}, actual: { doseMg: 7000, yieldMg: 0 }, equipmentSnapshot: [], recipeSnapshot: null, fieldSnapshots: [], ratingHalf: null, sensory: {}, tags: [], defects: [], notes: '', nextTry: '', favorite: false, ...extra })
const field = (id = 'f', extra = {}) => ({ ...meta(id), key: 'salinity', label: 'Salinity', labelEn: '', unit: 'ppm', type: 'number', options: [], methods: [], equipmentIds: [], hidden: false, order: 0, ...extra })
const change = (table: string, data: any, baseRevision = 0, baseOpId?: string) => ({ table, id: data.id, baseRevision, ...(baseOpId ? { baseOpId } : {}), data })
const envelope = (store: any, changes: any[], opId = randomUUID()) => ({ protocol: 1, epoch: store.meta('epoch'), opId, changes })
const closers: (() => any)[] = [], directories: string[] = []
async function directory() { const dir = await mkdtemp(join(root, 'case-')); directories.push(dir); return dir }
async function store() { const dir = await directory(); const s = openStore(join(dir, 'coffee.sqlite')); closers.push(() => s.close()); return s }
async function image(extra = {}) {
  const bytes = await sharp({ create: { width: 2, height: 2, channels: 3, background: 'white' } }).png().toBuffer()
  return { ...meta('image'), ownerType: 'bag', ownerId: 'b', mime: 'image/png', size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), base64: bytes.toString('base64'), ...extra }
}
beforeAll(async () => { await mkdir(root, { recursive: true }); await writeFile(join(root, 'Beta服务端测试.txt'), 'Synthetic fixtures only; no user data or credentials.\n') })
afterEach(async () => { for (const close of closers.splice(0).reverse()) await close(); for (const dir of directories.splice(0)) await rm(dir, { recursive: true, force: true }) })
afterAll(async () => { await rm(root, { recursive: true, force: true }) })

describe('browser-safe protocol canonical vectors', () => {
  it('sorts UTF-16 keys, preserves array order, missing/null and Unicode, normalizes -0', () => {
    expect(canonicalJSON({ z: [3, null, -0], a: { é: 'é', e: '\u0065\u0301' } })).toBe('{"a":{"e":"é","é":"é"},"z":[3,null,0]}')
    expect(canonicalJSON({})).not.toBe(canonicalJSON({ a: null }))
    expect(canonicalJSON(1e-7)).toBe('1e-7')
    expect(canonicalJSON(1e30)).toBe('1e+30')
  })
  it('rejects undefined/nonfinite/cycles/lone surrogates and unknown/sensitive tables', () => {
    for (const value of [{ a: undefined }, NaN, Infinity, new Date(), '\ud800', [, 1]]) expect(() => canonicalJSON(value)).toThrow()
    const cycle: any = {}; cycle.self = cycle; expect(() => canonicalJSON(cycle)).toThrow()
    expect(SYNC_TABLES).not.toContain('settings')
    expect(() => validateEnvelope({ protocol: 1, epoch: 'e', opId: 'o', changes: [change('settings', { id: 's' })] })).toThrow()
  })
})

describe('real SQLite atomic sync and durable receipts', () => {
  it('commits once, returns durable receipt after restart, rejects changed opId payload', async () => {
    const dir = await directory(), path = join(dir, 'db.sqlite'); let s = openStore(path)
    const op = envelope(s, [change('coffees', coffee())]); const response = await s.sync(op); s.close()
    s = openStore(path); closers.push(() => s.close())
    expect(await s.sync(op)).toEqual(response)
    expect(s.changes().changes).toHaveLength(1)
    const modified = structuredClone(op); modified.changes[0].data.name = 'Other'
    await expect(s.sync(modified)).rejects.toThrow(/payload mismatch/)
    expect(s.get('coffees', 'c').data.name).toBe('Coffee')
  })
  it('keeps conservative CAS candidates/current rows and blocks successors of conflicts', async () => {
    const s = await store(), row = coffee(); await s.sync(envelope(s, [change('coffees', row)]))
    const stale = envelope(s, [change('coffees', { ...row, name: 'Offline intent' })]); const conflict = await s.sync(stale)
    expect(conflict.status).toBe('conflict'); expect(conflict.changes[0].data.name).toBe('Coffee')
    expect(conflict.conflict.candidates[0].data.name).toBe('Offline intent')
    expect(await s.sync(stale)).toEqual(conflict)
    const next = await s.sync(envelope(s, [change('coffees', { ...row, name: 'Next intent' }, 1, stale.opId)]))
    expect(next.conflict.reason).toBe('predecessor_not_applied')
    expect(s.changes().changes).toHaveLength(1)
  })
  it('chains an immutable predecessor revision and rejects a stale successor after another writer', async () => {
    const s = await store(), row = coffee(), first = envelope(s, [change('coffees', row)])
    await s.sync(first)
    expect((await s.sync(envelope(s, [change('coffees', { ...row, name: 'Second' }, 0, first.opId)]))).changes[0].serverRevision).toBe(2)
    expect((await s.sync(envelope(s, [change('coffees', { ...row, name: 'Stale' }, 0, first.opId)]))).status).toBe('conflict')
  })
  it('isolates epochs before receipt lookup, with no old-operation replay', async () => {
    const s = await store(), op = envelope(s, [change('coffees', coffee())]); await s.sync(op)
    s.db.prepare("UPDATE meta SET value=? WHERE key='epoch'").run(randomUUID())
    await expect(s.sync(op)).rejects.toThrow(/epoch/)
  })
  it('keeps watermark fixed while concurrent new changes wait for the next round', async () => {
    const s = await store(); await s.sync(envelope(s, [change('coffees', coffee('a')), change('coffees', coffee('b'))]))
    const page = s.changes({ limit: 1 }); expect(page.hasMore).toBe(true)
    await s.sync(envelope(s, [change('coffees', coffee('new'))]))
    const rest = s.changes({ cursor: page.cursor, limit: 1, watermark: page.watermark })
    expect(rest.changes.map(x => x.id)).toEqual(['b']); expect(rest.hasMore).toBe(false); expect(rest.watermark).toBe(page.watermark)
    expect(s.changes({ cursor: rest.cursor }).changes.map(x => x.id)).toEqual(['new'])
    expect(() => s.changes({ cursor: 999 })).toThrow(/rebaseline/)
  })
  it('does not revive tombstones in either delete/edit ordering', async () => {
    const s = await store(), row = coffee(); await s.sync(envelope(s, [change('coffees', row)]))
    await s.sync(envelope(s, [change('coffees', { ...row, deletedAt: timestamp }, 1)]))
    const revive = await s.sync(envelope(s, [change('coffees', { ...row, name: 'Revive' }, 2)]))
    expect(revive.conflict.reason).toBe('tombstone_protected')
    expect((await s.sync(envelope(s, [change('coffees', row, 1)]))).status).toBe('conflict')
  })
  it('restricts referenced deletion and rolls back all changes, receipt and cursor', async () => {
    const s = await store(), c = coffee(), b = bag('b', { coffeeId: 'c' })
    await s.sync(envelope(s, [change('bags', b), change('coffees', c)]))
    const op = envelope(s, [change('coffees', { ...c, deletedAt: timestamp }, 1), change('bags', { ...b, name: 'Should roll back' }, 1)])
    await expect(s.sync(op)).rejects.toThrow(/reference/)
    expect(s.get('bags', 'b').data.name).toBe('Bag'); expect(s.changes().changes).toHaveLength(2)
    expect(s.db.prepare('SELECT COUNT(*) n FROM receipts').get().n).toBe(1)
  })
  it('cannot break default recipe uniqueness and can atomically switch the selection', async () => {
    const s = await store(), a = recipe('a', { isDefault: true }), b = recipe('b', { isDefault: true })
    await s.sync(envelope(s, [change('recipes', a)]))
    const conflict = await s.sync(envelope(s, [change('recipes', b)]))
    expect(conflict.status).toBe('conflict'); expect(conflict.changes[0].id).toBe('a'); expect(s.get('recipes', 'b')).toBeNull()
    expect((await s.sync(envelope(s, [change('recipes', b), change('recipes', { ...a, isDefault: false }, 1)]))).status).toBe('applied')
    s.validateReferences()
  })
  it('serializes CAS across independent SQLite connections', async () => {
    const dir = await directory(), path = join(dir, 'db.sqlite'), a = openStore(path), b = openStore(path); closers.push(() => a.close(), () => b.close())
    const row = coffee(); const results = await Promise.all([a.sync(envelope(a, [change('coffees', row)])), b.sync(envelope(b, [change('coffees', { ...row, name: 'Other' })]))])
    expect(results.map(x => x.status).sort()).toEqual(['applied', 'conflict'])
    expect(a.changes().changes).toHaveLength(1)
  })
  it('rolls back a mid-transaction SQLite failure, then safely retries the identical operation', async () => {
    const s = await store(), op = envelope(s, [change('coffees', coffee('a')), change('coffees', coffee('b'))])
    s.db.exec("CREATE TRIGGER simulated_failure BEFORE INSERT ON entities WHEN NEW.id='b' BEGIN SELECT RAISE(ABORT,'synthetic SQL failure'); END")
    await expect(s.sync(op)).rejects.toThrow(/synthetic SQL failure/)
    expect(s.get('coffees', 'a')).toBeNull(); expect(s.changes().cursor).toBe(0)
    expect(s.db.prepare('SELECT COUNT(*) n FROM receipts').get().n).toBe(0)
    s.db.exec('DROP TRIGGER simulated_failure')
    expect((await s.sync(op)).status).toBe('applied'); expect(s.changes().changes).toHaveLength(2)
  })
  it('preserves unknown dose and prevents duplicate active custom-field keys', async () => {
    const s = await store(), f = field()
    await s.sync(envelope(s, [change('bags', bag()), change('brews', brew('brew', { actual: { doseMg: null } })), change('fieldDefinitions', f)]))
    expect(s.get('brews', 'brew').data.actual.doseMg).toBeNull()
    const result = await s.sync(envelope(s, [change('fieldDefinitions', field('other'))]))
    expect(result.conflict.reason).toBe('custom_field_key_conflict'); expect(result.changes[0].id).toBe('f')
    expect((await s.sync(envelope(s, [change('fieldDefinitions', { ...f, deletedAt: timestamp }, 1), change('fieldDefinitions', field('other'))]))).status).toBe('applied')
  })
  it('accepts a real 20,000-entity atomic initial migration', async () => {
    const s = await store(), changes = Array.from({ length: 20000 }, (_, i) => change('coffees', coffee('c' + i)))
    expect((await s.sync(envelope(s, changes))).changes).toHaveLength(20000)
    expect(s.db.prepare('SELECT COUNT(*) n FROM entities').get().n).toBe(20000)
  }, 30000)
})

describe('images, schema and historical facts', () => {
  it('accepts an empty optional bag name while requiring named domain entities', async () => {
    const s = await store(), row = bag('b', { name: '', coffeeId: 'c' })
    expect((await s.sync(envelope(s, [change('coffees', coffee()), change('bags', row)]))).status).toBe('applied')
    expect(s.get('bags', 'b').data.name).toBe('')
    const equipment = { ...meta('equipment'), name: '', kind: 'grinder', brand: '', model: '', purchaseDate: null, priceMinor: null, currency: 'CNY', notes: '', attachmentId: null, archived: false, defaults: {}, hiddenFields: [], fieldOrder: [] }
    const gearSet = { ...meta('set'), name: '', equipmentIds: [], defaults: {}, hiddenFields: [], fieldOrder: [], archived: false }
    for (const [table, entity] of [['coffees', coffee('empty', { name: '' })], ['equipment', equipment], ['gearSets', gearSet], ['recipes', recipe('empty', { name: '' })]]) expect(() => validateRow(table, entity)).toThrow('Name is required')
  })
  it('commits actual BLOB bytes and linked owner in the same atomic group', async () => {
    const s = await store(), a = await image()
    await expect(s.sync(envelope(s, [change('bags', bag('b', { attachmentId: 'image' }))]))).rejects.toThrow(/reference/)
    expect(s.get('bags', 'b')).toBeNull()
    expect((await s.sync(envelope(s, [change('bags', bag('b', { attachmentId: 'image' })), change('attachments', a)]))).status).toBe('applied')
    expect(s.db.prepare("SELECT typeof(bytes) type FROM entities WHERE kind='attachments'").get().type).toBe('blob')
    expect(s.get('attachments', 'image').data.base64).toBe(a.base64)
    await expect(s.sync(envelope(s, [change('attachments', { ...a, deletedAt: timestamp }, 1)]))).rejects.toThrow(/reference/)
  })
  it('rejects base64, size, hash, MIME/signature and truncated image before any write', async () => {
    const s = await store(), a = await image()
    const damaged = Buffer.from(a.base64, 'base64').subarray(0, 30)
    for (const invalid of [{ base64: a.base64 + '!' }, { size: a.size + 1 }, { sha256: '0'.repeat(64) }, { mime: 'image/jpeg' }, { mime: 'image/svg+xml' }, { base64: damaged.toString('base64'), size: damaged.length, sha256: createHash('sha256').update(damaged).digest('hex') }]) {
      await expect(s.sync(envelope(s, [change('bags', bag('b', { attachmentId: 'image' })), change('attachments', { ...a, ...invalid })]))).rejects.toThrow()
      expect(s.changes().cursor).toBe(0)
    }
  })
  it('rechecks references after asynchronous image decoding and never acknowledges missing BLOBs', async () => {
    const s = await store(), c = coffee(), a = await image(); await s.sync(envelope(s, [change('coffees', c)]))
    const pending = s.sync(envelope(s, [change('bags', bag('b', { coffeeId: 'c', attachmentId: 'image' })), change('attachments', a)]))
    const rejected = expect(pending).rejects.toThrow(/reference/)
    await s.sync(envelope(s, [change('coffees', { ...c, deletedAt: timestamp }, 1)])); await rejected
    expect(s.get('bags', 'b')).toBeNull()
    const b = bag('b', { attachmentId: 'image' }); await s.sync(envelope(s, [change('bags', b), change('attachments', a)]))
    s.db.prepare("UPDATE entities SET bytes=NULL WHERE kind='attachments'").run()
    await expect(s.sync(envelope(s, [change('bags', { ...b, notes: 'Unknown fields also rejected' }, 1)]))).rejects.toThrow()
    await expect(s.sync(envelope(s, [change('bags', { ...b, name: 'Cannot acknowledge missing media' }, 1)]))).rejects.toThrow(/bytes.*ready/)
    expect(() => s.get('attachments', 'image')).toThrow(/unavailable/)
  })
  it('validates unknown fields, null/zero, ranges, real calendar dates and offset times', async () => {
    const s = await store()
    for (const invalid of [{ initialMg: -1 }, { initialMg: 0.5 }, { initialMg: 1e9 + 1 }, { purchaseDate: '2026-02-29' }, { purchaseDate: '0000-01-01' }, { createdAt: '2026-12-01T25:00:00Z' }, { createdAt: '2026-12-01T00:00:00+08:99' }, { apiKey: 'synthetic-only' }, { favorite: 'yes' }]) await expect(s.sync(envelope(s, [change('bags', bag('b', invalid))]))).rejects.toThrow()
    await s.sync(envelope(s, [change('bags', bag('b', { initialMg: null, priceMinor: 0, purchaseDate: '2024-02-29' }))]))
    const response = await s.sync(envelope(s, [change('brews', brew())])); expect(response.status).toBe('applied')
    expect(s.get('brews', 'brew').data.actual.yieldMg).toBe(0)
  })
  it('preserves optional fact IDs and historical snapshots after definition deletion', async () => {
    const s = await store(), f = field(), b = bag(), cup = brew('brew', { customValues: { salinity: '1.25' }, customSnapshots: [{ definitionId: f.id, key: f.key, label: f.label, labelEn: '', unit: 'ppm', type: 'number', options: [], value: '1.25' }] })
    await s.sync(envelope(s, [change('bags', b), change('fieldDefinitions', f), change('brews', cup)]))
    await s.sync(envelope(s, [change('fieldDefinitions', { ...f, deletedAt: timestamp }, 1)]))
    expect((await s.sync(envelope(s, [change('brews', { ...cup, notes: 'Old units retained' }, 1)]))).status).toBe('applied')
    const stocktake = { ...meta('st'), bagId: 'b', absoluteMg: 75000, notes: '', coverage: { 'brew:brew': { revision: 1, factId: cup.factId, amountMg: -7000 } }, relations: {} }
    expect((await s.sync(envelope(s, [change('stocktakes', stocktake)]))).status).toBe('applied')
    expect(s.get('stocktakes', 'st').data.coverage['brew:brew'].factId).toBe(cup.factId)
  })
  it('rejects invalid custom decimals and invalid timer marks while retaining nulls', async () => {
    const s = await store(); await s.sync(envelope(s, [change('bags', bag())]))
    const timer = { brewId: 'brew', method: 'espresso', status: 'finished', mode: 'count_up', elapsedMs: 10, runningSince: null, targetDurationMs: null, stages: [], marks: [{ id: 'm', kind: 'mark', elapsedMs: 11, weightMg: null }], finalWeightMg: null }
    await expect(s.sync(envelope(s, [change('brews', brew('brew', { timer }))]))).rejects.toThrow()
    for (const value of ['1e2', '-0', '1.0000001', '1000000001', '0.0']) await expect(s.sync(envelope(s, [change('brews', brew('brew', { customValues: { salinity: value }, customSnapshots: [{ definitionId: 'f', key: 'salinity', label: 'Salinity', labelEn: '', unit: 'ppm', type: 'number', options: [], value }] }))]))).rejects.toThrow()
  })
})

describe('real HTTP session and static security', () => {
  async function app(secureCookies = false) {
    const dir = await directory(); await mkdir(join(dir, 'dist')); await writeFile(join(dir, 'dist', 'index.html'), '<!doctype html><title>Coffee Life</title>')
    const origin = secureCookies ? 'https://coffee.example' : 'http://127.0.0.1:5173'
    const a = await createApp({ dbPath: join(dir, 'db.sqlite'), distDir: join(dir, 'dist'), allowedOrigins: [origin], secureCookies, password: syntheticPassword }); closers.push(() => a.close())
    await new Promise<void>(resolve => a.server.listen(0, '127.0.0.1', resolve)); const url = `http://127.0.0.1:${a.server.address().port}`
    const post = (path: string, body = {}, headers = {}) => fetch(url + path, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) })
    const login = await post('/api/login', { password: syntheticPassword }); const cookie = login.headers.get('set-cookie')!.split(';')[0]
    return { a, url, origin, post, cookie, login }
  }
  it('requires explicit initialization, never installs a default password', async () => {
    const dir = await directory(); await expect(createApp({ dbPath: join(dir, 'db.sqlite'), allowedOrigins: ['https://coffee.example'] })).rejects.toThrow(/password/)
  })
  it('returns JSON login/logout; uses secure HttpOnly same-site cookies and hashes at rest', async () => {
    const { a, post, login, cookie, url } = await app(true)
    expect(await login.json()).toEqual({ ok: true }); expect(login.headers.get('set-cookie')).toMatch(/HttpOnly; SameSite=Strict; Max-Age=43200; Secure/)
    expect(a.store.db.prepare('SELECT hash FROM auth').get().hash).toMatch(/^scrypt\$/)
    expect(JSON.stringify(a.store.db.prepare('SELECT * FROM sessions').all())).not.toContain(cookie.split('=')[1])
    expect((await fetch(url + '/api/session')).status).toBe(401)
    const session = await fetch(url + '/api/session', { headers: { cookie } }); expect(await session.json()).toEqual({ protocol: 1, epoch: a.store.meta('epoch'), datasetId: a.store.meta('datasetId') })
    const logout = await post('/api/logout', {}, { cookie }); expect(await logout.json()).toEqual({ ok: true })
    expect((await fetch(url + '/api/session', { headers: { cookie } })).status).toBe(401)
  })
  it('protects all API reads, sync, media/backup paths, and rejects unapproved origins and non-JSON', async () => {
    const { a, post, url, cookie } = await app()
    for (const route of ['/api/changes', '/api/session', '/api/attachments/image', '/api/backup', '/api/unknown']) expect((await fetch(url + route)).status).toBe(401)
    expect((await post('/api/sync', envelope(a.store, [change('coffees', coffee())]))).status).toBe(401)
    expect((await post('/api/sync', {}, { cookie, Origin: 'https://evil.example' })).status).toBe(403)
    expect((await post('/api/logout', {}, { cookie, 'Content-Type': 'text/plain' })).status).toBe(415)
    expect((await post('/api/logout', {}, { cookie, Origin: '' })).status).toBe(403)
    const response = await post('/api/sync', envelope(a.store, [change('coffees', coffee())]), { cookie })
    expect(response.status).toBe(200); expect((await response.json()).status).toBe('applied')
    const page = await fetch(url + '/api/changes?cursor=0&limit=1', { headers: { cookie } }); expect((await page.json()).changes[0].data.name).toBe('Coffee')
  })
  it('bounds login attempts without trusting forwarded IP headers', async () => {
    const { post } = await app()
    for (let i = 0; i < 4; i++) expect((await post('/api/login', { password: 'synthetic-wrong' }, { 'X-Forwarded-For': String(i) })).status).toBe(401)
    expect((await post('/api/login', { password: syntheticPassword })).status).toBe(429)
  })
  it('serves same-origin dist with CSP and rejects raw encoded path traversal', async () => {
    const { url } = await app(); const response = await fetch(url + '/'); expect(response.status).toBe(200)
    expect(response.headers.get('content-security-policy')).toContain('http://127.0.0.1:*')
    const port = Number(new URL(url).port)
    for (const path of ['/%2e%2e/server/package.json', '/..%5cserver/package.json', '/%00', '/.env']) {
      const status = await new Promise<number>(resolve => { const req = httpRequest({ host: '127.0.0.1', port, path }, res => { res.resume(); res.on('end', () => resolve(res.statusCode!)) }); req.end() })
      expect([400, 404]).toContain(status)
    }
  })
})

describe('consistent backup and offline recovery', () => {
  it('backs up BLOBs under WAL without secrets; restores with new epoch and rejects old queue', async () => {
    const dir = await directory(), source = join(dir, 'original.sqlite'), snapshot = join(dir, 'snapshot.sqlite'), target = join(dir, 'restored.sqlite')
    const s = openStore(source); closers.push(() => s.close()); const attachment = await image()
    const oldOp = envelope(s, [change('bags', bag('b', { attachmentId: 'image' })), change('attachments', attachment)])
    await s.sync(oldOp); s.db.prepare('INSERT INTO auth VALUES(1,?)').run('synthetic-hash-for-backup-exclusion'); s.db.prepare('INSERT INTO sessions VALUES(?,?)').run('synthetic-session-for-exclusion', Date.now() + 10000)
    await backupDatabase(s.db, snapshot); const oldEpoch = s.meta('epoch')
    const result = await restoreDatabase(snapshot, target); expect(result.epoch).not.toBe(oldEpoch)
    const restored = openStore(target); closers.push(() => restored.close())
    expect(restored.get('attachments', 'image').data.base64).toBe(attachment.base64)
    expect(restored.db.prepare('SELECT COUNT(*) n FROM sessions').get().n).toBe(0); expect(restored.db.prepare('SELECT COUNT(*) n FROM auth').get().n).toBe(0)
    expect(restored.changes().changes).toHaveLength(2)
    await expect(restored.sync(oldOp)).rejects.toThrow(/epoch/)
    await expect(backupDatabase(s.db, snapshot)).rejects.toThrow(/exists/)
  })
  it('refuses live restore and malformed snapshots without changing the target', async () => {
    const dir = await directory(), target = join(dir, 'target.sqlite'), invalid = join(dir, 'bad.sqlite')
    await writeFile(invalid, 'not a database'); await writeFile(target, 'original target preserved'); const before = await readFile(target)
    await expect(restoreDatabase(invalid, target, { replace: true })).rejects.toThrow()
    expect(await readFile(target)).toEqual(before)
    await writeFile(target + '.lock', 'synthetic lock')
    await expect(restoreDatabase(invalid, target, { replace: true })).rejects.toThrow(/lock/)
    expect(await readFile(target)).toEqual(before)
  })
  it('runs actual manual backup/restore CLI commands', async () => {
    const dir = await directory(), source = join(dir, 'source.sqlite'), snapshot = join(dir, 'backup.sqlite'), target = join(dir, 'target.sqlite')
    const s = openStore(source); await s.sync(envelope(s, [change('coffees', coffee())])); s.close()
    const backup = spawnSync(process.execPath, ['server/cli.mjs', 'backup', source, snapshot], { encoding: 'utf8' }); expect(backup.status, backup.stderr).toBe(0)
    const restore = spawnSync(process.execPath, ['server/cli.mjs', 'restore', snapshot, target], { encoding: 'utf8' }); expect(restore.status, restore.stderr).toBe(0)
    const restored = openStore(target); closers.push(() => restored.close()); expect(restored.get('coffees', 'c').data.name).toBe('Coffee')
  })
})
