import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import type { Server as HTTPServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import type { AppData, Attachment, Bag, Brew, Entity, Equipment, FieldDefinition, GearSet, Recipe } from '../src/lib/models'
import type { ChangesPage, SyncReceipt } from '../shared/protocol.mjs'

// Only select the synthetic device behind singleton-based commands. Domain,
// outbox, synchronization, HTTP/SQLite and archive implementations are real.
const selected = vi.hoisted(() => ({ database: undefined as CoffeeDB | undefined }))
vi.mock('../src/lib/db', async importOriginal => {
  const original = await importOriginal<typeof import('../src/lib/db')>()
  const current = () => selected.database ?? original.db
  return {
    ...original,
    get db() { return current() },
    write: <T>(fn: () => Promise<T>) => current().write(fn),
    initialize: async () => {
      const database = current()
      await database.transaction('rw', database.settings, async () => {
        if (!await database.settings.get('datasetId')) await database.settings.put({ key: 'datasetId', value: crypto.randomUUID() })
        if (!await database.settings.get('deviceId')) await database.settings.put({ key: 'deviceId', value: crypto.randomUUID() })
      })
    },
  }
})
import { CoffeeDB } from '../src/lib/db'
import { SyncClient } from '../src/lib/sync'
import { exportBackup, inspectBackup, restoreBackup, validatePortableData } from '../src/lib/backup'
import { inventory } from '../src/lib/domain'
import { createStocktake, EquipmentInUseError, removeGearItem, saveAttachment, saveBag, saveBrew, saveEquipment, saveGearSet, saveRecipe } from '../src/lib/repository'
// The service is plain Node ESM, intentionally outside browser TypeScript.
// @ts-expect-error Service modules have no browser declaration.
import { createApp } from '../server/app.mjs'

interface Service {
  server: HTTPServer
  close(): Promise<void>
  store: { get(table: string, id: string): { serverRevision: number; data: Record<string, unknown> } | null }
}
interface Device { db: CoffeeDB; datasetId: string; client: SyncClient; request: typeof fetch; receipts: SyncReceipt[] }
type Owner = Attachment['ownerType']
type Choice = 'local' | 'remote'
type Sharp = (input: { create: { width: number; height: number; channels: 3; background: { r: number; g: number; b: number } } }) => { png(): { toBuffer(): Promise<Buffer> } }
const sharp = createRequire(new URL('../server/package.json', import.meta.url))('sharp') as Sharp
const databases: CoffeeDB[] = [], services: Service[] = [], directories: string[] = []
const dataRoot = resolve(process.env.COFFEE_REVIEW_DATA_ROOT ?? join(tmpdir(), 'coffee-life-sync-review'))
const evidenceRoot = process.env.COFFEE_REVIEW_EVIDENCE_DIR ? resolve(process.env.COFFEE_REVIEW_EVIDENCE_DIR) : undefined
const password = 'synthetic-core-review-only'

const meta = (id: string, datasetId: string): Entity => ({ id, datasetId, revision: 0, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', deletedAt: null })
const bag = (datasetId: string): Bag => ({ ...meta('bag', datasetId), coffeeId: '', name: 'Bag', initialMg: 100000, priceMinor: null, currency: 'CNY', purchaseDate: null, roastDate: null, openDate: null, channel: '', storage: '', restDays: null, drinkDays: null, archived: false, favorite: false, attachmentId: null, activeStocktakeId: null })
const equipment = (datasetId: string): Equipment => ({ ...meta('equipment', datasetId), name: 'Grinder', kind: 'grinder', brand: '', model: '', purchaseDate: null, priceMinor: null, currency: 'CNY', notes: '', attachmentId: null, archived: false, defaults: {}, hiddenFields: [], fieldOrder: [] })
const gearSet = (datasetId: string, changes: Partial<GearSet> = {}): GearSet => ({ ...meta('set', datasetId), name: 'Set', equipmentIds: [], defaults: {}, hiddenFields: [], fieldOrder: [], archived: false, ...changes })
const recipe = (datasetId: string): Recipe => ({ ...meta('recipe', datasetId), name: 'Archived recipe', method: 'espresso', target: {}, settings: {}, equipmentIds: ['equipment'], coffeeId: null, scope: 'equipment', roast: '', process: '', notes: '', steps: '', favorite: false, isDefault: false, archived: true })
const brew = (id: string, datasetId: string, changes: Partial<Brew> = {}): Brew => ({ ...meta(id, datasetId), bagId: 'bag', method: 'espresso', equipmentIds: [], gearSetId: null, recipeId: null, state: 'saved', outcome: 'normal', occurredAt: '2026-12-02T10:00:00+08:00', timeZone: 'Asia/Hong_Kong', lateEntry: false, observedStocktakeId: null, target: {}, settings: {}, actual: { doseMg: 7000 }, equipmentSnapshot: [], recipeSnapshot: null, fieldSnapshots: [], ratingHalf: null, sensory: {}, tags: [], defects: [], notes: '', nextTry: '', favorite: false, ...changes })

async function on<T>(device: Device | CoffeeDB, fn: () => Promise<T>): Promise<T> {
  selected.database = device instanceof CoffeeDB ? device : device.db
  return fn()
}
async function database(): Promise<{ db: CoffeeDB; datasetId: string }> {
  const db = new CoffeeDB('sync-review-' + crypto.randomUUID()), datasetId = crypto.randomUUID()
  databases.push(db)
  await db.settings.bulkPut([{ key: 'datasetId', value: datasetId }, { key: 'deviceId', value: crypto.randomUUID() }])
  return { db, datasetId }
}
function sameOriginTransport(origin: string, receipts: SyncReceipt[] = []): typeof fetch {
  let cookie = ''
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    expect(url.origin).toBe(origin)
    const headers = new Headers(init?.headers); headers.set('Origin', origin)
    if (cookie) headers.set('Cookie', cookie)
    const response = await fetch(input, { ...init, headers })
    const next = response.headers.get('set-cookie'); if (next) cookie = next.split(';')[0]
    if (url.pathname === '/api/sync' && response.ok) receipts.push(await response.clone().json() as SyncReceipt)
    return response
  }
}
async function server(): Promise<{ app: Service; url: string }> {
  await mkdir(dataRoot, { recursive: true })
  const directory = await mkdtemp(join(dataRoot, 'service-')); directories.push(directory)
  // Reserve an ephemeral port to configure the service's exact same Origin.
  const reservation = createServer()
  await new Promise<void>((done, reject) => { reservation.once('error', reject); reservation.listen(0, '127.0.0.1', done) })
  const address = reservation.address(); if (!address || typeof address === 'string') throw Error('Missing TCP address')
  const url = `http://127.0.0.1:${address.port}`
  await new Promise<void>((done, reject) => reservation.close(error => error ? reject(error) : done()))
  const app: Service = await createApp({ dbPath: join(directory, 'coffee.sqlite'), allowedOrigins: [url], secureCookies: false, password })
  services.push(app)
  await new Promise<void>((done, reject) => { app.server.once('error', reject); app.server.listen(address.port, '127.0.0.1', done) })
  return { app, url }
}
async function device(url: string): Promise<Device> {
  const local = await database(), receipts: SyncReceipt[] = [], request = sameOriginTransport(url, receipts)
  return { ...local, client: new SyncClient(local.db, request), request, receipts }
}
function lateResponseTransport(origin: string, path: string) {
  const request = sameOriginTransport(origin), paths: string[] = []
  let armed = false, signal: AbortSignal | null | undefined
  let arrive!: () => void, release!: () => void
  const ready = new Promise<void>(done => { arrive = done })
  const hold = new Promise<void>(done => { release = done })
  const transport: typeof fetch = async (input, init) => {
    const pathname = new URL(input instanceof Request ? input.url : String(input)).pathname
    paths.push(pathname)
    // Deliberately ignore cancellation in the transport. A real successful
    // HTTP response arrives late, so the client must check its own controller.
    const response = await request(input, { ...init, signal: undefined })
    if (armed && pathname === path) {
      armed = false; signal = init?.signal; arrive(); await hold
    }
    return response
  }
  return { request: transport, ready, release, paths, arm: () => { armed = true }, signal: () => signal }
}
function settled(task: Promise<void>) {
  return task.then(() => ({ status: 'fulfilled' as const }), reason => ({ status: 'rejected' as const, reason: reason as unknown }))
}
async function picture(index: number): Promise<Blob> {
  const bytes = await sharp({ create: { width: 2, height: 2, channels: 3, background: { r: index * 37 % 256, g: index * 61 % 256, b: index * 97 % 256 } } }).png().toBuffer()
  return new Blob([new Uint8Array(bytes)], { type: 'image/png' })
}
async function attach(d: Device, owner: Owner, index: number): Promise<Attachment> {
  return on(d, async () => saveAttachment(owner, owner, await picture(index)))
}
async function ownerRow(d: Device, owner: Owner): Promise<Bag | Equipment> {
  const row = owner === 'bag' ? await d.db.bags.get(owner) : await d.db.equipment.get(owner)
  if (!row) throw Error('Synthetic owner missing')
  return row
}
async function rename(d: Device, owner: Owner): Promise<void> {
  await on(d, async () => {
    if (owner === 'bag') await saveBag({ ...(await d.db.bags.get(owner))!, name: 'Server name' })
    else await saveEquipment({ ...(await d.db.equipment.get(owner))!, name: 'Server name' })
  })
}
async function setupPictures(owner: Owner, initial: boolean) {
  const service = await server(), a = await device(service.url), b = await device(service.url)
  await on<Bag | Equipment>(a, () => owner === 'bag' ? saveBag(bag(a.datasetId)) : saveEquipment(equipment(a.datasetId)))
  const original = initial ? await attach(a, owner, 1) : undefined
  await a.client.bind(service.url, password, true); await b.client.bind(service.url, password, true)
  return { ...service, a, b, original }
}
async function portable(db: CoffeeDB): Promise<AppData> {
  return db.transaction('r', db.tables, async () => ({
    coffees: await db.coffees.toArray(), bags: await db.bags.toArray(), equipment: await db.equipment.toArray(),
    gearSets: await db.gearSets.toArray(), recipes: await db.recipes.toArray(), brews: await db.brews.toArray(),
    adjustments: await db.adjustments.toArray(), stocktakes: await db.stocktakes.toArray(), attachments: await db.attachments.toArray(),
    fieldDefinitions: await db.fieldDefinitions.toArray(), conflictArchive: await db.conflictArchive.toArray(),
    settings: (await db.settings.toArray()).filter(row => ['datasetId', 'language', 'theme'].includes(row.key)),
  }))
}
async function state(db: CoffeeDB): Promise<Record<string, unknown[]>> {
  return db.transaction('r', db.tables, async () => Object.fromEntries(await Promise.all(db.tables.map(async table => [table.name, await table.toArray() as unknown[]]))))
}
async function assertPictures(d: Device): Promise<void> {
  const data = await portable(d.db)
  await validatePortableData(data)
  for (const photo of data.attachments.filter(row => !row.deletedAt)) {
    const owner = (photo.ownerType === 'bag' ? data.bags : data.equipment).find(row => row.id === photo.ownerId)
    expect(owner?.deletedAt).toBeNull(); expect(owner?.attachmentId).toBe(photo.id)
    expect((await photo.blob.arrayBuffer()).byteLength).toBeGreaterThan(0)
    expect(photo.blob.size).toBe(photo.size)
  }
  for (const owner of [...data.bags, ...data.equipment].filter(row => !row.deletedAt && row.attachmentId)) {
    const photo = data.attachments.find(row => row.id === owner.attachmentId)
    expect(photo).toBeDefined(); expect(photo?.deletedAt).toBeNull()
  }
}
async function assertBytes(row: Attachment | undefined, expected: Attachment): Promise<void> {
  expect(row).toBeDefined()
  if (!row) throw Error('Attachment bytes lost')
  expect(new Uint8Array(await row.blob.arrayBuffer())).toEqual(new Uint8Array(await expected.blob.arrayBuffer()))
  expect(row.sha256).toBe(expected.sha256)
}
async function assertServerBytes(d: Device, url: string, photo: Attachment): Promise<void> {
  const response = await d.request(url + '/api/changes?cursor=0&limit=200')
  expect(response.status).toBe(200)
  const page = await response.json() as ChangesPage
  expect(page.hasMore).toBe(false)
  const row = page.changes.filter(change => change.table === 'attachments' && change.id === photo.id).at(-1)
  expect(typeof row?.data.base64).toBe('string')
  if (typeof row?.data.base64 !== 'string') throw Error('Same-origin attachment bytes unavailable')
  expect(Buffer.from(row.data.base64, 'base64')).toEqual(Buffer.from(await photo.blob.arrayBuffer()))
}
async function assertBackup(d: Device, photos: Attachment[], selectedId: string | null, label: string): Promise<void> {
  const data = await portable(d.db); await validatePortableData(data)
  const archive = await on(d, exportBackup), token = await inspectBackup(archive)
  const entries = unzipSync(new Uint8Array(await archive.arrayBuffer()))
  const envelope = JSON.parse(strFromU8(entries['data.json'])) as { data: { attachments: Array<Omit<Attachment, 'blob'> & { file: string }> } }
  expect(token.images).toBe(data.attachments.length)
  for (const photo of photos) {
    const row = envelope.data.attachments.find(value => value.id === photo.id)
    expect(row).toBeDefined(); expect(entries[`media/${photo.id}.bin`]).toEqual(new Uint8Array(await photo.blob.arrayBuffer()))
    if (photo.id !== selectedId) expect(row?.deletedAt).toBeTruthy()
  }
  if (evidenceRoot) { await mkdir(evidenceRoot, { recursive: true }); await writeFile(join(evidenceRoot, label + '.zip'), new Uint8Array(await archive.arrayBuffer())) }
  const restored = await database()
  await on(restored.db, () => restoreBackup(token))
  await validatePortableData(await portable(restored.db))
  for (const photo of photos) await assertBytes(await restored.db.attachments.get(photo.id), photo)
}
async function decisions(d: Device, choice: Choice): Promise<Record<string, Choice>> {
  const conflicts = await d.db.syncConflicts.toArray()
  expect(conflicts.length).toBeGreaterThan(0)
  return Object.fromEntries(conflicts.map(c => [c.id, choice]))
}
async function resolveChoice(d: Device, choice: Choice, label: string): Promise<void> {
  try { await d.client.resolve(await decisions(d, choice)) }
  catch (error) {
    const receipt = d.receipts.at(-1)
    if (evidenceRoot && receipt?.status === 'conflict') {
      await mkdir(evidenceRoot, { recursive: true })
      await writeFile(join(evidenceRoot, label + '-receipt.json'), JSON.stringify(receipt, null, 2))
    }
    throw error
  }
}
async function balance(d: Device) { return inventory((await d.db.bags.get('bag'))!, await d.db.brews.toArray(), await d.db.adjustments.toArray(), await d.db.stocktakes.toArray()) }
function failOutbox(db: CoffeeDB): () => void {
  const fail = () => { throw Error('synthetic outbox failure') }
  db.syncOutbox.hook('creating', fail)
  return () => db.syncOutbox.hook('creating').unsubscribe(fail)
}
afterEach(async () => {
  selected.database = undefined
  for (const app of services.splice(0)) await app.close()
  for (const db of databases.splice(0)) await db.delete()
  for (const directory of directories.splice(0)) {
    if (dirname(directory) !== dataRoot) throw Error('Refusing cleanup outside synthetic root')
    await rm(directory, { recursive: true, force: true })
  }
})

describe('B1 photo and owner choices over real same-origin HTTP SQLite', () => {
  for (const owner of ['bag', 'equipment'] as const) for (const initial of [false, true]) for (const scenario of ['remote-name', 'both-pictures'] as const) for (const choice of ['local', 'remote'] as const) {
    it(`${owner} initial=${initial} ${scenario} ${choice}`, async () => {
      const { a, b, url, original } = await setupPictures(owner, initial)
      const remote = scenario === 'both-pictures' ? await attach(a, owner, 2) : original
      if (scenario === 'remote-name') await rename(a, owner)
      const local = await attach(b, owner, 3)
      await a.client.run(); await expect(b.client.run()).rejects.toThrow(/核对|review/)
      await resolveChoice(b, choice, `b1-${owner}-${initial}-${scenario}-${choice}`); await a.client.run()
      const expected = choice === 'local' ? local : remote, selectedId = expected?.id ?? null
      const photos = [original, remote, local].filter((photo): photo is Attachment => !!photo).filter((photo, index, rows) => rows.findIndex(other => other.id === photo.id) === index)
      for (const d of [a, b]) {
        expect((await ownerRow(d, owner)).attachmentId).toBe(selectedId)
        expect(await d.db.syncConflicts.count()).toBe(0); expect(await d.db.syncOutbox.where('status').equals('pending').count()).toBe(0)
        await assertPictures(d)
        for (const photo of photos) { const row = await d.db.attachments.get(photo.id); await assertBytes(row, photo); if (photo.id !== selectedId) expect(row?.deletedAt).toBeTruthy() }
      }
      if (expected) await assertServerBytes(b, url, expected)
      await assertBackup(b, photos, selectedId, `b1-${owner}-${initial}-${scenario}-${choice}`)
    })
  }
  for (const owner of ['bag', 'equipment'] as const) for (const choice of ['local', 'remote'] as const) {
    it(`${owner} preserves every intermediate offline replacement with ${choice}`, async () => {
      const { a, b, url, original } = await setupPictures(owner, true)
      const remote = await attach(a, owner, 2), local: Attachment[] = []
      for (const index of [3, 4, 5]) local.push(await attach(b, owner, index))
      expect(new Set(local.map(photo => photo.sha256)).size).toBe(3)
      await a.client.run(); await expect(b.client.run()).rejects.toThrow(/核对|review/)
      await resolveChoice(b, choice, `b1-${owner}-intermediate-${choice}`); await a.client.run()
      const expected = choice === 'local' ? local.at(-1)! : remote, photos = [original!, remote, ...local]
      for (const d of [a, b]) {
        await assertPictures(d)
        for (const photo of photos) { const row = await d.db.attachments.get(photo.id); await assertBytes(row, photo); if (photo.id !== expected.id) expect(row?.deletedAt).toBeTruthy() }
      }
      await assertServerBytes(b, url, expected)
      await assertBackup(b, photos, expected.id, `b1-${owner}-intermediate-${choice}`)
    })
    it(`${owner} remote replacement and local rename preserve the chosen bytes with ${choice}`, async () => {
      const { a, b, url, original } = await setupPictures(owner, true)
      const remote = await attach(a, owner, 2)
      await rename(b, owner)
      const localOwner = await ownerRow(b, owner)
      await a.client.run(); await expect(b.client.run()).rejects.toThrow(/核对|review/)
      await resolveChoice(b, choice, `b1-${owner}-local-rename-${choice}`); await a.client.run()
      const chosenOwner = await ownerRow(b, owner), selectedId = chosenOwner.attachmentId!
      const selectedPhoto = (await b.db.attachments.get(selectedId))!
      if (choice === 'local') {
        expect(selectedId).not.toBe(original!.id); expect(selectedId).not.toBe(remote.id)
        expect(chosenOwner.name).toBe('Server name')
        expect(chosenOwner.revision).toBe(localOwner.revision + 1); expect(chosenOwner.factId).not.toBe(localOwner.factId)
        expect(selectedPhoto.revision).toBe(1); expect(selectedPhoto.factId).not.toBe(original!.factId)
        expect(selectedPhoto.sha256).toBe(original!.sha256)
        expect(new Uint8Array(await selectedPhoto.blob.arrayBuffer())).toEqual(new Uint8Array(await original!.blob.arrayBuffer()))
      } else { expect(selectedId).toBe(remote.id); expect(chosenOwner.name).toBe(owner === 'bag' ? 'Bag' : 'Grinder') }
      const photos = [original!, remote, selectedPhoto].filter((photo, index, rows) => rows.findIndex(other => other.id === photo.id) === index)
      for (const d of [a, b]) {
        expect((await ownerRow(d, owner)).attachmentId).toBe(selectedId)
        expect((await ownerRow(d, owner)).factId).toBe(chosenOwner.factId)
        expect(await d.db.syncConflicts.count()).toBe(0); expect(await d.db.syncOutbox.where('status').equals('pending').count()).toBe(0)
        await assertPictures(d)
        for (const photo of photos) { const row = await d.db.attachments.get(photo.id); await assertBytes(row, photo); if (photo.id !== selectedId) expect(row?.deletedAt).toBeTruthy() }
      }
      await assertServerBytes(b, url, selectedPhoto)
      await assertBackup(b, photos, selectedId, `b1-${owner}-local-rename-${choice}`)
    })
  }
  for (const owner of ['bag', 'equipment'] as const) {
    it(`${owner} rolls back resolution, queues and archives if the new outbox fails`, async () => {
      const { a, b } = await setupPictures(owner, false)
      await rename(a, owner); const local = await attach(b, owner, 3)
      await a.client.run(); await expect(b.client.run()).rejects.toThrow(/核对|review/)
      const choices = await decisions(b, 'remote'), before = await state(b.db), undo = failOutbox(b.db)
      try { await expect(b.client.resolve(choices)).rejects.toThrow(/synthetic outbox failure/) } finally { undo() }
      expect(await state(b.db)).toEqual(before); await assertBytes(await b.db.attachments.get(local.id), local)
      expect((await b.db.attachments.get(local.id))?.deletedAt).toBeNull()
      await b.client.resolve(choices); await a.client.run(); await assertPictures(b)
    })
    it(`${owner} rolls back a replacement and physical old-photo cleanup when outbox fails`, async () => {
      const { a, original } = await setupPictures(owner, true), before = await state(a.db), undo = failOutbox(a.db)
      try { await expect(attach(a, owner, 3)).rejects.toThrow(/synthetic outbox failure/) } finally { undo() }
      expect(await state(a.db)).toEqual(before); await assertBytes(await a.db.attachments.get(original!.id), original!)
      expect((await ownerRow(a, owner)).attachmentId).toBe(original!.id)
    })
  }
})

describe('B2 repository equipment and set deletion', () => {
  for (const variant of ['equipment', 'set', 'equipment-photo'] as const) {
    it(`queues fresh facts and propagates ${variant} tombstones`, async () => {
      const { app, url } = await server(), a = await device(url), b = await device(url)
      const type = variant === 'set' ? 'set' : 'equipment'
      await on<Equipment | GearSet>(a, () => type === 'set' ? saveGearSet(gearSet(a.datasetId)) : saveEquipment(equipment(a.datasetId)))
      const photo = variant === 'equipment-photo' ? await attach(a, 'equipment', 1) : undefined
      await a.client.bind(url, password, true); await b.client.bind(url, password, true)
      const table = type === 'set' ? 'gearSets' : 'equipment', before = (await a.db.table<GearSet | Equipment, string>(table).get(type))!
      await on(a, () => removeGearItem(type, type, before))
      const deleted = (await a.db.table<GearSet | Equipment, string>(table).get(type))!, pending = await a.db.syncOutbox.where('status').equals('pending').toArray()
      expect(deleted.deletedAt).toBeTruthy(); expect(deleted.revision).toBe(before.revision + 1); expect(deleted.factId).not.toBe(before.factId)
      expect(pending).toHaveLength(1); expect(pending[0].changes).toHaveLength(photo ? 2 : 1)
      expect(pending[0].changes.find(c => c.table === table)?.data.factId).toBe(deleted.factId)
      if (photo) {
        expect((deleted as Equipment).attachmentId).toBeNull(); expect(await a.db.attachments.get(photo.id)).toBeUndefined()
        const wire = pending[0].changes.find(c => c.table === 'attachments')?.data
        expect(wire?.deletedAt).toBeTruthy(); expect(wire?.factId).not.toBe(photo.factId)
        expect(wire?.blob).toBeInstanceOf(Blob)
      }
      await on(a, async () => { await inspectBackup(await exportBackup()) })
      await a.client.run(); await b.client.run()
      for (const d of [a, b]) {
        expect((await d.db.table<GearSet | Equipment, string>(table).get(type))?.deletedAt).toBeTruthy()
        expect(await d.db.syncOutbox.where('status').equals('pending').count()).toBe(0)
        await validatePortableData(await portable(d.db))
      }
      expect(app.store.get(table, type)?.data.deletedAt).toBeTruthy()
      if (photo) { const row = await b.db.attachments.get(photo.id); expect(row?.deletedAt).toBeTruthy(); await assertBytes(row, photo); await assertServerBytes(b, url, photo) }
    })
  }
  for (const reference of ['field', 'archived-set', 'archived-recipe', 'draft-equipment', 'draft-set'] as const) {
    it(`blocks deletion referenced by ${reference} without changing any table`, async () => {
      const { url } = await server(), a = await device(url)
      await on(a, () => saveEquipment(equipment(a.datasetId)))
      await on(a, () => saveBag(bag(a.datasetId)))
      if (reference === 'field') {
        const definition: FieldDefinition = { ...meta('field', a.datasetId), revision: 1, factId: crypto.randomUUID(), key: 'cf_reference', label: 'Reference', labelEn: 'Reference', unit: '', type: 'text', options: [], methods: [], equipmentIds: ['equipment'], hidden: false, order: 0 }
        await a.db.fieldDefinitions.put(definition)
      } else if (reference === 'archived-set') await on(a, () => saveGearSet(gearSet(a.datasetId, { archived: true, equipmentIds: ['equipment'] })))
      else if (reference === 'archived-recipe') await on(a, () => saveRecipe(recipe(a.datasetId)))
      else if (reference === 'draft-equipment') await on(a, () => saveBrew(brew('draft', a.datasetId, { state: 'draft', equipmentIds: ['equipment'] })))
      else { await on(a, () => saveGearSet(gearSet(a.datasetId))); await on(a, () => saveBrew(brew('draft', a.datasetId, { state: 'draft', gearSetId: 'set' }))) }
      await a.client.bind(url, password, true)
      const type = reference === 'draft-set' ? 'set' : 'equipment', row = type === 'set' ? (await a.db.gearSets.get('set'))! : (await a.db.equipment.get('equipment'))!, before = await state(a.db)
      await expect(on(a, () => removeGearItem(type, type, row))).rejects.toBeInstanceOf(EquipmentInUseError)
      expect(await state(a.db)).toEqual(before)
    })
  }
  for (const type of ['equipment', 'set'] as const) {
    it(`rejects ${type} forms with the same revision and a different factId`, async () => {
      const { url } = await server(), a = await device(url)
      const row = await on<Equipment | GearSet>(a, () => type === 'set' ? saveGearSet(gearSet(a.datasetId)) : saveEquipment(equipment(a.datasetId)))
      await a.client.bind(url, password, true)
      const before = await state(a.db)
      await expect(on(a, () => removeGearItem(type, type, { ...row, factId: crypto.randomUUID() }))).rejects.toThrow(/changed on another device/)
      expect(await state(a.db)).toEqual(before)
    })
    it(`rolls back ${type} deletion and associated bytes when outbox fails`, async () => {
      const { url } = await server(), a = await device(url)
      await on<Equipment | GearSet>(a, () => type === 'set' ? saveGearSet(gearSet(a.datasetId)) : saveEquipment(equipment(a.datasetId)))
      const photo = type === 'equipment' ? await attach(a, 'equipment', 1) : undefined
      await a.client.bind(url, password, true)
      const row = type === 'set' ? (await a.db.gearSets.get(type))! : (await a.db.equipment.get(type))!, before = await state(a.db), undo = failOutbox(a.db)
      try { await expect(on(a, () => removeGearItem(type, type, row))).rejects.toThrow(/synthetic outbox failure/) } finally { undo() }
      expect(await state(a.db)).toEqual(before)
      if (photo) await assertBytes(await a.db.attachments.get(photo.id), photo)
    })
  }
})

describe('I1 first-save causal boundary', () => {
  async function countedPair() {
    const { url } = await server(), a = await device(url), b = await device(url)
    await on(a, () => saveBag(bag(a.datasetId)))
    const checkpoint = await on(a, () => createStocktake('bag', 75000, 'Weighed'))
    await a.client.bind(url, password, true); await b.client.bind(url, password, true)
    return { a, b, checkpoint }
  }
  it('direct revision-1 saves never rewrite the shared checkpoint and converge without conflicts', async () => {
    const { a, b, checkpoint } = await countedPair()
    for (const [d, id] of [[a, 'a'], [b, 'b']] as const) {
      const saved = await on(d, () => saveBrew(brew(id, d.datasetId, { observedStocktakeId: checkpoint.id })))
      expect(saved.revision).toBe(1)
      const pending = await d.db.syncOutbox.where('status').equals('pending').toArray()
      expect(pending).toHaveLength(1); expect(pending[0].changes.map(c => c.table)).toEqual(['brews'])
      expect((await d.db.stocktakes.get(checkpoint.id))?.revision).toBe(checkpoint.revision)
      expect((await d.db.stocktakes.get(checkpoint.id))?.relations).toEqual({})
    }
    await a.client.run(); await b.client.run(); await a.client.run()
    for (const d of [a, b]) { expect(await d.db.brews.count()).toBe(2); expect(await d.db.syncConflicts.count()).toBe(0); expect(await balance(d)).toMatchObject({ balanceMg: 61000, uncertain: [] }) }
  })
  it('draft promotion keeps the exact saved revision/fact relation and correct balance on both devices', async () => {
    const { a, b, checkpoint } = await countedPair()
    const draft = await on(a, () => saveBrew(brew('draft', a.datasetId, { state: 'draft', observedStocktakeId: checkpoint.id })))
    expect(draft.revision).toBe(1); expect(await balance(a)).toMatchObject({ balanceMg: 75000, uncertain: [] })
    const saved = await on(a, () => saveBrew({ ...draft, state: 'saved', actual: { doseMg: 15000 } }))
    expect(saved.revision).toBe(2)
    const latest = (await a.db.syncOutbox.where('status').equals('pending').sortBy('seq')).at(-1)!
    expect(new Set(latest.changes.map(c => c.table))).toEqual(new Set(['brews', 'stocktakes']))
    expect((await a.db.stocktakes.get(checkpoint.id))?.relations['brew:draft']).toEqual({ revision: saved.revision, factId: saved.factId, relation: 'excluded' })
    await a.client.run(); await b.client.run()
    for (const d of [a, b]) { expect(await balance(d)).toMatchObject({ balanceMg: 60000, uncertain: [] }); expect((await d.db.stocktakes.get(checkpoint.id))?.relations['brew:draft'].factId).toBe(saved.factId) }
  })
  it('concurrent draft promotions preserve both candidate relations for explicit conflict review', async () => {
    const { a, b, checkpoint } = await countedPair()
    for (const [d, id] of [[a, 'a'], [b, 'b']] as const) {
      const draft = await on(d, () => saveBrew(brew(id, d.datasetId, { state: 'draft', observedStocktakeId: checkpoint.id })))
      await on(d, () => saveBrew({ ...draft, state: 'saved' }))
      expect(await balance(d)).toMatchObject({ balanceMg: 68000, uncertain: [] })
    }
    await a.client.run(); await expect(b.client.run()).rejects.toThrow(/核对|review/)
    const conflict = (await b.db.syncConflicts.toArray()).find(c => c.id === `stocktakes:${checkpoint.id}`)
    expect(conflict?.local?.relations).toHaveProperty('brew:b'); expect(conflict?.remote.relations).toHaveProperty('brew:a')
    expect(await b.db.syncOutbox.where('status').equals('pending').count()).toBe(2)
  })
  it('backfills remain uncertain rather than gaining a guessed post-count relation', async () => {
    const { a, checkpoint } = await countedPair()
    await on(a, () => saveBrew(brew('backfill', a.datasetId, { observedStocktakeId: checkpoint.id, lateEntry: true })))
    expect((await a.db.stocktakes.get(checkpoint.id))?.relations).toEqual({})
    expect(await balance(a)).toMatchObject({ balanceMg: 75000, uncertain: [{ key: 'brew:backfill' }] })
  })
  it('editing a revision-1 consumption does not silently reuse its automatic exclusion', async () => {
    const { a, checkpoint } = await countedPair()
    const saved = await on(a, () => saveBrew(brew('edited', a.datasetId, { observedStocktakeId: checkpoint.id })))
    expect(await balance(a)).toMatchObject({ balanceMg: 68000, uncertain: [] })
    await on(a, () => saveBrew({ ...saved, actual: { doseMg: 8000 } }))
    expect((await a.db.stocktakes.get(checkpoint.id))?.relations).toEqual({})
    expect(await balance(a)).toMatchObject({ balanceMg: 75000, uncertain: [{ key: 'brew:edited', revision: 2 }] })
  })
})

describe('I2 cancellation at late connection response boundaries', () => {
  for (const path of ['/api/login', '/api/session'] as const) {
    it(`pause rejects first bind after a late ${path} response without binding or upload`, async () => {
      const { app, url } = await server(), local = await database(), gate = lateResponseTransport(url, path)
      const client = new SyncClient(local.db, gate.request)
      await on(local.db, () => saveBag(bag(local.datasetId)))
      const before = await state(local.db), run = vi.spyOn(client, 'run')
      gate.arm()
      const outcome = settled(client.bind(url, password, true))
      try {
        await Promise.race([gate.ready, outcome.then(result => { throw Error(`Bind completed before response gate: ${result.status}`) })])
        await client.pause(true)
        expect(gate.signal()?.aborted).toBe(true)
      } finally { gate.release() }
      expect(await outcome).toMatchObject({ status: 'rejected', reason: { name: 'AbortError' } })
      expect(await local.db.syncState.get('binding')).toBeUndefined()
      expect(await local.db.syncOutbox.count()).toBe(0); expect(await state(local.db)).toEqual(before)
      expect(run).not.toHaveBeenCalled(); expect(gate.paths).not.toContain('/api/sync')
      expect(app.store.get('bags', 'bag')).toBeNull()
    })
  }
  it('pause cancels an already-bound login even when its successful response ignores AbortSignal', async () => {
    const { app, url } = await server(), local = await database(), gate = lateResponseTransport(url, '/api/login')
    const client = new SyncClient(local.db, gate.request)
    const saved = await on(local.db, () => saveBag(bag(local.datasetId)))
    await client.bind(url, password, true)
    await on(local.db, () => saveBag({ ...saved, name: 'Pending local edit' }))
    const pending = await local.db.syncOutbox.where('status').equals('pending').toArray()
    const run = vi.spyOn(client, 'run'), offset = gate.paths.length
    gate.arm()
    const outcome = settled(client.login(password))
    try {
      await Promise.race([gate.ready, outcome.then(result => { throw Error(`Login completed before response gate: ${result.status}`) })])
      await client.pause(true)
      expect(gate.signal()?.aborted).toBe(true)
    } finally { gate.release() }
    expect(await outcome).toMatchObject({ status: 'rejected', reason: { name: 'AbortError' } })
    expect((await local.db.syncState.get('binding'))?.paused).toBe(true)
    expect(await local.db.syncOutbox.where('status').equals('pending').toArray()).toEqual(pending)
    expect(run).not.toHaveBeenCalled(); expect(gate.paths.slice(offset)).toEqual(['/api/login'])
    expect(app.store.get('bags', 'bag')?.data.name).toBe('Bag')
    expect((await local.db.bags.get('bag'))?.name).toBe('Pending local edit')
  })
  it('login started while paused can refresh the cookie while retaining paused state and pending data', async () => {
    const { app, url } = await server(), a = await device(url)
    const saved = await on(a, () => saveBag(bag(a.datasetId)))
    await a.client.bind(url, password, true); await a.client.pause(true)
    await on(a, () => saveBag({ ...saved, name: 'Pending while paused' }))
    const pending = await a.db.syncOutbox.where('status').equals('pending').toArray(), receipts = a.receipts.length
    await expect(a.client.login(password)).resolves.toBeUndefined()
    expect((await a.db.syncState.get('binding'))?.paused).toBe(true)
    expect(await a.db.syncOutbox.where('status').equals('pending').toArray()).toEqual(pending)
    expect(a.receipts).toHaveLength(receipts); expect(app.store.get('bags', 'bag')?.data.name).toBe('Bag')
  })
})
