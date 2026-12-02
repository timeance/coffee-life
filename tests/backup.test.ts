import Dexie from 'dexie'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { db, initialize } from '../src/lib/db'
import { exportBackup, exportCSV, exportJSON, inspectBackup, restoreBackup } from '../src/lib/backup'
import { inventory } from '../src/lib/domain'
import { createStocktake, removeBrew, resolveInventory, saveAdjustment, saveAttachment, saveBag, saveBrew, saveCoffee, saveEquipment, saveGearSet, saveRecipe } from '../src/lib/repository'
import type { AppData, Bag, Brew, Coffee, Equipment, Recipe } from '../src/lib/models'

const tables = ['coffees', 'bags', 'equipment', 'gearSets', 'recipes', 'brews', 'adjustments', 'stocktakes', 'attachments'] as const
const meta = (id: string) => ({ id, datasetId: 'dataset', revision: 0, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', deletedAt: null })
const coffee = (overrides: Partial<Coffee> = {}): Coffee => ({ ...meta('coffee'), name: '咖啡 Coffee', roaster: '', country: '', region: '', farm: '', altitude: '', variety: '', process: '', roast: '', merchantFlavor: '', link: '', notes: '', experience: '', nextTry: '', favorite: false, ratingHalf: null, buyAgain: null, ...overrides })
const bag = (overrides: Partial<Bag> = {}): Bag => ({ ...meta('bag'), coffeeId: 'coffee', name: 'Bag', initialMg: 100_000, priceMinor: 12_345, currency: 'CNY', purchaseDate: '2024-02-29', roastDate: null, openDate: null, channel: '', storage: '', restDays: null, drinkDays: null, archived: false, favorite: false, attachmentId: null, activeStocktakeId: null, ...overrides })
const equipment = (): Equipment => ({ ...meta('grinder'), name: 'Grinder', kind: 'grinder', brand: '', model: 'Historical model', purchaseDate: null, priceMinor: null, currency: 'JPY', notes: '', attachmentId: null, archived: false, defaults: { grind: '3 turns' }, hiddenFields: ['pressureCenti'], fieldOrder: ['grind'], })
const recipe = (): Recipe => ({ ...meta('recipe'), name: 'Recipe', method: 'espresso', target: { targetDoseMg: 18_000 }, settings: { grind: '3 turns' }, equipmentIds: ['grinder'], coffeeId: 'coffee', scope: 'combination', roast: '', process: '', notes: '', steps: 'Preinfuse, then extract', favorite: true, isDefault: true, archived: false })
const brew = (overrides: Partial<Brew> = {}): Brew => ({ ...meta('brew'), bagId: 'bag', method: 'espresso', equipmentIds: ['grinder'], gearSetId: 'set', recipeId: 'recipe', state: 'saved', outcome: 'normal', occurredAt: '2026-12-01T10:00:00+08:00', timeZone: 'Asia/Hong_Kong', lateEntry: false, observedStocktakeId: null, target: { targetDoseMg: 18_000 }, settings: { grind: '3 turns' }, actual: { doseMg: 7000, yieldMg: 0, durationMs: 30_000 }, equipmentSnapshot: [], recipeSnapshot: null, fieldSnapshots: [], ratingHalf: null, sensory: { acidity: null, sweetness: 4 }, tags: ['柑橘'], defects: [], notes: 'Line 1, "quoted"\n第二行', nextTry: 'Finer', favorite: false, ...overrides })
const png = () => new Blob([Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0U8AAAAASUVORK5CYII='), x => x.charCodeAt(0))], { type: 'image/png' })
const credentials = new Dexie('coffee-ai-settings')
credentials.version(1).stores({ settings: 'key' })
const secret = 'test-only-ai-secret-never-export'
const credential = { key: 'ai', value: { baseUrl: 'https://example.invalid/v1', apiKey: secret, model: 'model', visionModel: 'vision' } }

async function readData(): Promise<AppData> {
  return db.transaction('r', db.tables, async () => Object.fromEntries(await Promise.all(db.tables.map(async table => [table.name, await table.toArray()])))) as Promise<AppData>
}
async function balance() {
  return inventory((await db.bags.get('bag'))!, await db.brews.toArray(), await db.adjustments.toArray(), await db.stocktakes.toArray())
}
async function hash(bytes: Uint8Array) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>)), x => x.toString(16).padStart(2, '0')).join('')
}
function blob(bytes: Uint8Array) { return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/zip' }) }
async function archive(entries: Record<string, Uint8Array>) {
  const hashes = Object.fromEntries(await Promise.all(Object.entries(entries).filter(([name]) => name !== 'manifest.json').map(async ([name, bytes]) => [name, await hash(bytes)])))
  return blob(zipSync({ ...entries, 'manifest.json': strToU8(JSON.stringify({ format: 'coffee-life-backup', version: 1, files: hashes })) }))
}
let entries: Record<string, Uint8Array>
async function edited(edit: (envelope: any) => void) {
  const envelope = JSON.parse(strFromU8(entries['data.json']))
  edit(envelope)
  return archive({ ...entries, 'data.json': strToU8(JSON.stringify(envelope)) })
}
async function seed() {
  await saveCoffee(coffee())
  await saveBag(bag())
  const grinder = await saveEquipment(equipment())
  const plan = await saveRecipe(recipe())
  await saveGearSet({ ...meta('set'), name: 'Set', equipmentIds: ['grinder'], defaults: { setTemperatureDeci: 930 }, hiddenFields: [], fieldOrder: ['grind'], archived: false })
  await saveAttachment('bag', 'bag', png())
  await saveAttachment('equipment', 'grinder', png())
  await saveBrew(brew())
  await saveBrew(brew({ id: 'failed', outcome: 'failed', actual: { doseMg: 1000, yieldMg: 0 } }))
  await saveBrew(brew({ id: 'dial-in', outcome: 'dial_in', actual: { doseMg: 1000 } }))
  await saveBrew(brew({ id: 'deleted', actual: { doseMg: 2000 } }))
  await saveBrew(brew({ id: 'draft', state: 'draft', bagId: '', actual: { doseMg: null } }))
  await saveAdjustment({ ...meta('adjustment'), bagId: 'bag', amountMg: -1000, notes: 'Spill', lateEntry: false, observedStocktakeId: null })
  const checkpoint = await createStocktake('bag', 75_000, 'Measured, not delta')
  await removeBrew('deleted')
  await saveBrew(brew({ id: 'late', lateEntry: true, actual: { doseMg: 3000 } }))
  await resolveInventory(checkpoint.id, 'brew:late', 'excluded')
  await saveAdjustment({ ...meta('post'), bagId: 'bag', amountMg: 500, notes: '', lateEntry: false, observedStocktakeId: checkpoint.id })
  // Change current definitions after snapshots have been captured.
  await saveEquipment({ ...(await db.equipment.get(grinder.id))!, model: 'Current model', archived: true })
  await saveRecipe({ ...plan, target: { targetDoseMg: 21_000 }, archived: true })
}

beforeEach(async () => {
  await db.transaction('rw', db.tables, async () => { for (const table of db.tables) await table.clear() })
  await initialize()
  await db.settings.bulkPut([{ key: 'datasetId', value: 'dataset' }, { key: 'deviceId', value: 'device-before' }, { key: 'language', value: 'en' }, { key: 'theme', value: 'dark' }])
  await credentials.table('settings').put(credential)
  await seed()
  entries = unzipSync(new Uint8Array(await (await exportBackup()).arrayBuffer()))
})
afterAll(async () => { await db.delete(); await credentials.delete() })

describe('complete business backup roundtrip', () => {
  it('preserves both conflict versions and exact image evidence without transport credentials',async()=>{
    const picture=(await db.attachments.toArray())[0]
    const datasetId=(await db.settings.get('datasetId'))!.value as string
    await db.syncState.put({key:'binding',url:'https://private-host.invalid',epoch:'epoch-private',serverDatasetId:'private-server',localDatasetId:datasetId,generation:'private-generation',cursor:9876,paused:true})
    await db.syncConflicts.put({id:'attachments:'+picture.id,table:'attachments',entityId:picture.id,opId:'private-transport-op',base:null,local:picture as any,remote:{...picture,revision:picture.revision+1},serverRevision:42,createdAt:new Date().toISOString()})
    const original=await picture.blob.arrayBuffer(),file=await exportBackup(),unpacked=unzipSync(new Uint8Array(await file.arrayBuffer())),json=strFromU8(unpacked['data.json'])
    expect(json).not.toMatch(/private-host|epoch-private|private-server|private-generation|private-transport-op|serverRevision/)
    const token=await inspectBackup(file);await restoreBackup(token)
    expect(await db.syncState.count()).toBe(0);expect(await db.syncOutbox.count()).toBe(0);expect(await db.syncConflicts.count()).toBe(0)
    const evidence=(await db.conflictArchive.toArray())[0];expect(evidence.local?.id).toBe(picture.id);expect(await (evidence.local!.blob as Blob).arrayBuffer()).toEqual(original);expect(await (evidence.remote.blob as Blob).arrayBuffer()).toEqual(original)
  })
  it('restores every entity, exact Blob bytes, historical snapshots and uncertain inventory with fresh identity', async () => {
    const original = await readData()
    const stock = await balance()
    expect(stock.balanceMg).toBe(72_500)
    expect(stock.uncertain.map(x => x.key)).toEqual(['brew:deleted'])
    const token = await inspectBackup(await archive(entries))
    expect(token).toMatchObject({ records: tables.reduce((n, t) => n + original[t].length, 0), images: 2 })
    expect(Object.isFrozen(token)).toBe(true)
    await saveCoffee(coffee({ id: 'replace-me' }))
    await db.settings.put({ key: 'syncCursor', value: 'old cursor' })
    await restoreBackup(token)
    const restored = await readData()
    const datasetId = (await db.settings.get('datasetId'))!.value as string
    expect(datasetId).not.toBe('dataset')
    expect((await db.settings.get('deviceId'))!.value).not.toBe('device-before')
    expect(restored.settings).toEqual(expect.arrayContaining([{ key: 'language', value: 'en' }, { key: 'theme', value: 'dark' }]))
    expect(restored.settings.map(x => x.key).sort()).toEqual(['datasetId', 'deviceId', 'language', 'theme'])
    for (const t of tables) {
      for (const row of original[t]) {
        row.datasetId = datasetId
        if (t === 'brews') {
          const b = row as Brew
          b.equipmentSnapshot.forEach(e => { e.datasetId = datasetId })
          if (b.recipeSnapshot) b.recipeSnapshot.datasetId = datasetId
        }
      }
      expect(restored[t], t).toEqual(original[t])
    }
    for (const a of restored.attachments) expect(await a.blob.arrayBuffer()).toEqual(await png().arrayBuffer())
    expect(restored.brews.find(b => b.id === 'brew')!.equipmentSnapshot[0].model).toBe('Historical model')
    expect(restored.brews.find(b => b.id === 'brew')!.recipeSnapshot!.target.targetDoseMg).toBe(18_000)
    expect(await balance()).toEqual(stock)
    expect(await credentials.table('settings').get('ai')).toEqual(credential)
    // A second export must itself be restorable, including rewritten snapshot identities.
    await expect(inspectBackup(await exportBackup())).resolves.toMatchObject({ images: 2 })
    db.close()
    await db.open()
    expect(await balance()).toEqual(stock)
    await expect(restoreBackup(token)).rejects.toThrow()
  })

  it('allows unlinked bags, unknown weights/prices, zero values and all three supported currencies', async () => {
    for (const currency of ['CNY', 'USD', 'JPY']) await saveBag(bag({ id: currency, coffeeId: '', currency, initialMg: null, priceMinor: currency === 'USD' ? 0 : null }))
    const token = await inspectBackup(await exportBackup())
    await restoreBackup(token)
    expect(await db.bags.get('USD')).toMatchObject({ coffeeId: '', initialMg: null, priceMinor: 0, currency: 'USD' })
    expect(await db.bags.get('JPY')).toMatchObject({ priceMinor: null, currency: 'JPY' })
  })

  it('accepts omitted optional deletedAt on entities and nested snapshots', async () => {
    const backup = await edited(e => {
      for (const t of tables) for (const row of e.data[t]) delete row.deletedAt
      for (const b of e.data.brews) {
        for (const row of b.equipmentSnapshot) delete row.deletedAt
        if (b.recipeSnapshot) delete b.recipeSnapshot.deletedAt
      }
    })
    await expect(inspectBackup(backup)).resolves.toMatchObject({ images: 2 })
  })

  it('roundtrips a freshly initialized empty database', async () => {
    await db.transaction('rw', db.tables, async () => { for (const t of db.tables) await t.clear() })
    const token = await inspectBackup(await exportBackup())
    expect(token).toMatchObject({ records: 0, images: 0 })
    await restoreBackup(token)
    expect(await db.coffees.count()).toBe(0)
  })
  it('preserves pour-over stages and historical attachment IDs after picture replacement', async () => {
    const previousImage = (await db.brews.get('brew'))!.equipmentSnapshot[0].attachmentId
    await saveAttachment('equipment', 'grinder', png())
    await saveBrew(brew({ id: 'pour-over', method: 'pour_over', recipeId: null, actual: { doseMg: 15000, waterMg: 250000, yieldMg: null, stages: '0:30 / 50 g; 1:20 / 250 g' }, target: { targetWaterMg: 250000 }, settings: { bloomMg: 50000 } }))
    await restoreBackup(await inspectBackup(await exportBackup()))
    expect(await db.attachments.get(previousImage!)).toBeUndefined()
    expect((await db.brews.get('brew'))!.equipmentSnapshot[0].attachmentId).toBe(previousImage)
    expect((await db.brews.get('pour-over'))!.actual).toEqual({ doseMg: 15000, waterMg: 250000, yieldMg: null, stages: '0:30 / 50 g; 1:20 / 250 g' })
  })
})

describe('restore authorization and atomicity', () => {
  it('rolls back clears, rows, blobs and settings when a database hook fails, and allows retry', async () => {
    const token = await inspectBackup(await archive(entries))
    await saveCoffee(coffee({ id: 'local-only', name: 'Preserve on failure' }))
    await db.settings.put({ key: 'syncCursor', value: 'preserve on failure' })
    const before = await readData()
    const failure = () => { throw Error('Injected restore DB failure') }
    // Attachments are inserted last, after all earlier tables have been cleared/replaced.
    db.attachments.hook('creating', failure)
    try { await expect(restoreBackup(token)).rejects.toThrow('Injected restore DB failure') }
    finally { db.attachments.hook('creating').unsubscribe(failure) }
    expect(await readData()).toEqual(before)
    for (const a of (await readData()).attachments) expect(await a.blob.arrayBuffer()).toEqual(await png().arrayBuffer())
    expect(await credentials.table('settings').get('ai')).toEqual(credential)
    await restoreBackup(token)
    expect(await db.coffees.get('local-only')).toBeUndefined()
  })

  it('rejects forged and cloned inspection tokens without touching local data', async () => {
    const token = await inspectBackup(await archive(entries))
    const before = await readData()
    await expect(restoreBackup({ ...token })).rejects.toThrow()
    await expect(restoreBackup({ createdAt: '', images: 0, records: 0 })).rejects.toThrow()
    expect(await readData()).toEqual(before)
  })

  it('rejects stale existing edits and stale new forms from the previous dataset', async () => {
    const stale = (await db.coffees.get('coffee'))!
    const pendingNew = coffee({ id: 'pending-new-form' })
    await restoreBackup(await inspectBackup(await archive(entries)))
    await expect(saveCoffee({ ...stale, name: 'Stale edit' })).rejects.toThrow(/dataset/i)
    await expect(saveCoffee(pendingNew)).rejects.toThrow(/dataset/i)
    await expect(saveBag(bag({ id: 'pending-new-bag', coffeeId: '' }))).rejects.toThrow(/dataset/i)
    expect(await db.coffees.get(pendingNew.id)).toBeUndefined()
  })
})

describe('backup integrity and schema validation', () => {
  it('does not mutate local data during successful or failed inspection', async () => {
    const before = await readData()
    await inspectBackup(await archive(entries))
    await expect(inspectBackup(await edited(e => { e.data.bags[0].coffeeId = 'missing' }))).rejects.toThrow()
    expect(await readData()).toEqual(before)
  })

  it('rejects tampered content even when the JSON still parses', async () => {
    const envelope = JSON.parse(strFromU8(entries['data.json']))
    envelope.data.coffees[0].name = 'Tampered'
    await expect(inspectBackup(blob(zipSync({ ...entries, 'data.json': strToU8(JSON.stringify(envelope)) })))).rejects.toThrow()
  })

  it.each([
    ['future manifest schema', (e: any) => { e.version = 2 }],
    ['unknown manifest field', (e: any) => { e.apiKey = secret }],
    ['missing manifest hash', (e: any) => { delete e.files['data.json'] }],
    ['wrong manifest hash', (e: any) => { e.files['data.json'] = '0'.repeat(64) }],
    ['unlisted file hash', (e: any) => { e.files['media/missing.bin'] = '0'.repeat(64) }],
    ['manifest self-hash', (e: any) => { e.files['manifest.json'] = '0'.repeat(64) }],
  ])('rejects %s', async (_name, change) => {
    const manifest = JSON.parse(strFromU8(entries['manifest.json']))
    change(manifest)
    await expect(inspectBackup(blob(zipSync({ ...entries, 'manifest.json': strToU8(JSON.stringify(manifest)) })))).rejects.toThrow()
  })

  const badData: [string, (e: any) => void][] = [
    ['future data schema', e => { e.version = 2 }],
    ['wrong format', e => { e.format = 'coffee-life-data' }],
    ['unknown envelope field', e => { e.token = secret }],
    ['empty unknown property name', e => { e[''] = secret }],
    ['unknown table', e => { e.data.tokens = [] }],
    ['unknown entity field', e => { e.data.coffees[0].apiKey = secret }],
    ['missing required coffee field', e => { delete e.data.coffees[0].country }],
    ['unknown nested snapshot field', e => { e.data.brews[0].equipmentSnapshot[0].password = secret }],
    ['unknown parameter', e => { e.data.brews[0].actual.apiKey = secret }],
    ['wrong parameter section', e => { e.data.brews[0].actual.targetDoseMg = 1000 }],
    ['duplicate entity ID', e => { e.data.coffees.push(e.data.coffees[0]) }],
    ['dataset mismatch', e => { e.data.bags[0].datasetId = 'foreign' }],
    ['snapshot dataset mismatch', e => { e.data.brews[0].equipmentSnapshot[0].datasetId = 'foreign' }],
    ['missing coffee reference', e => { e.data.bags[0].coffeeId = 'missing' }],
    ['missing brew bag', e => { e.data.brews[0].bagId = 'missing' }],
    ['missing equipment', e => { e.data.gearSets[0].equipmentIds = ['missing'] }],
    ['missing recipe', e => { e.data.brews[0].recipeId = 'missing' }],
    ['missing stocktake event', e => { e.data.stocktakes[0].coverage['brew:missing'] = { revision: 1, amountMg: -1000 } }],
    ['invalid stocktake relation', e => { e.data.stocktakes[0].relations['brew:late'].relation = 'guess' }],
    ['invalid stocktake coverage revision', e => { e.data.stocktakes[0].coverage['brew:brew'].revision = 0 }],
    ['wrong owner attachment reference', e => { e.data.bags[0].attachmentId = e.data.equipment[0].attachmentId }],
    ['unknown setting', e => { e.data.settings = [{ key: 'datasetId', value: 'dataset' }, { key: 'apiKey', value: secret }] }],
    ['missing dataset setting', e => { e.data.settings = [] }],
    ['duplicate dataset setting', e => { e.data.settings = [{ key: 'datasetId', value: 'dataset' }, { key: 'datasetId', value: 'dataset' }] }],
    ['invalid language', e => { e.data.settings.find((s: any) => s.key === 'language').value = 'fr' }],
    ['invalid theme', e => { e.data.settings.find((s: any) => s.key === 'theme').value = 'secret' }],
    ['lowercase currency', e => { e.data.bags[0].currency = 'usd' }],
    ['overlong currency', e => { e.data.equipment[0].currency = 'USDD' }],
    ['fractional money', e => { e.data.bags[0].priceMinor = 0.1 }],
    ['unsafe money', e => { e.data.bags[0].priceMinor = 1e20 }],
    ['impossible purchase date', e => { e.data.bags[0].purchaseDate = '2026-02-29' }],
    ['timestamp in calendar date', e => { e.data.bags[0].roastDate = '2026-12-01T00:00:00Z' }],
    ['timestamp without timezone', e => { e.data.brews[0].occurredAt = '2026-12-01T10:00:00' }],
    ['invalid hour', e => { e.createdAt = '2026-12-01T24:00:00Z' }],
    ['invalid tombstone date', e => { e.data.brews[0].deletedAt = '2026-02-30T00:00:00Z' }],
    ['invalid timezone', e => { e.data.brews[0].timeZone = 'Mars/Coffee' }],
    ['excessive text', e => { e.data.coffees[0].notes = 'x'.repeat(20001) }],
    ['excessive records', e => { e.data.coffees = Array(20001).fill(e.data.coffees[0]) }],
    ['prototype property', e => { e.data.coffees[0] = JSON.parse(JSON.stringify(e.data.coffees[0]).replace('{', '{"__proto__":{"polluted":true},')) }],
    ['constructor injection', e => { e.data.stocktakes[0].coverage.constructor = { prototype: { polluted: true } } }],
    ['path in attachment ID', e => { e.data.attachments[0].id = '../escape' }],
    ['attachment hash mismatch', e => { e.data.attachments[0].sha256 = '0'.repeat(64) }],
    ['attachment size mismatch', e => { e.data.attachments[0].size++ }],
    ['attachment MIME mismatch', e => { e.data.attachments[0].mime = 'image/jpeg' }],
    ['SVG image', e => { e.data.attachments[0].mime = 'image/svg+xml' }],
    ['attachment path injection', e => { e.data.attachments[0].file = '../escape.bin' }],
  ]
  it.each(badData)('rejects %s with valid archive checksums', async (_name, edit) => {
    await expect(inspectBackup(await edited(edit))).rejects.toThrow()
    expect(({} as any).polluted).toBeUndefined()
  })
})

describe('ZIP paths, malformed archives and allocation limits', () => {
  it.each(['../escape', '/data.json', 'media/../../escape.bin', 'media\\evil.bin', 'C:/escape', '__proto__', 'constructor', 'unlisted.txt'])('rejects archive path %s', async name => {
    // fflate itself special-cases __proto__ when creating a ZIP. Rename bytes
    // in both headers so the test reaches our parser with a real hostile entry.
    const safe = name === '__proto__' ? 'safe-name' : name
    const files = Object.fromEntries([...Object.entries(entries), [safe, strToU8('untrusted')]])
    const bytes = new Uint8Array(await (await archive(files)).arrayBuffer())
    if (safe !== name) {
      const from = strToU8(safe), to = strToU8(name)
      for (let i = 0; i < bytes.length - from.length; i++) if (from.every((b, n) => bytes[i + n] === b)) bytes.set(to, i)
    }
    await expect(inspectBackup(blob(bytes))).rejects.toThrow()
  })
  it('rejects unreferenced media and missing required entries', async () => {
    await expect(inspectBackup(await archive({ ...entries, 'media/orphan.bin': new Uint8Array([1]) }))).rejects.toThrow()
    for (const name of ['manifest.json', 'data.json', Object.keys(entries).find(x => x.startsWith('media/'))!]) {
      const files = { ...entries }; delete files[name]
      await expect(inspectBackup(blob(zipSync(files)))).rejects.toThrow()
    }
  })
  it('rejects non-ZIP data, truncation and invalid JSON', async () => {
    const bytes = zipSync(entries)
    for (const invalid of [new Uint8Array(), strToU8('x'.repeat(40)), bytes.subarray(0, bytes.length - 8)]) await expect(inspectBackup(blob(invalid))).rejects.toThrow()
    await expect(inspectBackup(await archive({ ...entries, 'data.json': strToU8('{ broken') }))).rejects.toThrow()
  })
  it.each([['data.json', 8], ['manifest.json', 2], ['media/large.bin', 10]] as const)('rejects %s inflated size before decompression', async (name, mb) => {
    const oversized = new Uint8Array(mb * 1024 * 1024 + 1)
    await expect(inspectBackup(blob(zipSync({ ...entries, [name]: oversized })))).rejects.toThrow()
  })
  it('rejects compressed input over 32 MiB before reading it', async () => {
    const oversized = new Blob([new Uint8Array(32 * 1024 * 1024 + 1)])
    const read = vi.spyOn(oversized, 'arrayBuffer')
    await expect(inspectBackup(oversized)).rejects.toThrow()
    expect(read).not.toHaveBeenCalled()
  })
  it('rejects duplicate central-directory entry names', async () => {
    const bytes = zipSync({ 'data.json': entries['data.json'], 'same.json': entries['data.json'], 'manifest.json': entries['manifest.json'] })
    const from = strToU8('same.json'), to = strToU8('data.json')
    for (let i = 0; i < bytes.length - from.length; i++) if (from.every((b, n) => bytes[i + n] === b)) bytes.set(to, i)
    await expect(inspectBackup(blob(bytes))).rejects.toThrow()
  })
  it.each(['local signature', 'central signature', 'local filename', 'encryption flag', 'inflated size mismatch'])('rejects malformed ZIP %s', async damage => {
    const bytes = zipSync(entries)
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const end = bytes.length - 22
    const central = view.getUint32(end + 16, true)
    const local = view.getUint32(central + 42, true)
    if (damage === 'local signature') bytes[local] = 0
    if (damage === 'central signature') bytes[central] = 0
    if (damage === 'local filename') bytes[local + 30] ^= 1
    if (damage === 'encryption flag') { bytes[local + 6] |= 1; bytes[central + 8] |= 1 }
    if (damage === 'inflated size mismatch') view.setUint32(central + 24, view.getUint32(central + 24, true) + 1, true)
    await expect(inspectBackup(blob(bytes))).rejects.toThrow()
  })

  it('rejects excessive aggregate inflated bytes and entry counts', async () => {
    const large: Record<string, Uint8Array> = { ...entries }
    const padding = new Uint8Array(9 * 1024 * 1024)
    for (let i = 0; i < 8; i++) large[`media/extra-${i}.bin`] = padding
    await expect(inspectBackup(blob(zipSync(large)))).rejects.toThrow()
    const many: Record<string, Uint8Array> = { ...entries }
    for (let i = 0; i < 20001; i++) many[`media/empty-${i}.bin`] = new Uint8Array()
    await expect(inspectBackup(blob(zipSync(many)))).rejects.toThrow()
  })
  it('rejects compressed output hidden behind a falsely small inflated size', async () => {
    const prefix = entries['data.json']
    const expanded = strToU8(strFromU8(prefix) + ' '.repeat(10 * 1024 * 1024))
    const bytes = zipSync({ ...entries, 'data.json': expanded })
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    let central = view.getUint32(bytes.length - 22 + 16, true)
    const count = view.getUint16(bytes.length - 22 + 10, true)
    for (let n = 0; n < count; n++) {
      const length = view.getUint16(central + 28, true)
      const name = strFromU8(bytes.subarray(central + 46, central + 46 + length))
      if (name === 'data.json') {
        const local = view.getUint32(central + 42, true)
        view.setUint32(central + 24, prefix.length, true)
        view.setUint32(local + 22, prefix.length, true)
      }
      central += 46 + length + view.getUint16(central + 30, true) + view.getUint16(central + 32, true)
    }
    await expect(inspectBackup(blob(bytes))).rejects.toThrow()
  })
  it('rejects signed and checksummed fake images even without browser image decoding', async () => {
    const envelope = JSON.parse(strFromU8(entries['data.json']))
    const image = envelope.data.attachments[0]
    const fake = new Uint8Array([137, 80, 78, 71])
    image.size = fake.length
    image.sha256 = await hash(fake)
    await expect(inspectBackup(await archive({ ...entries, [image.file]: fake, 'data.json': strToU8(JSON.stringify(envelope)) }))).rejects.toThrow()
  })
  it.each([[0, 1], [1, 0], [10000, 10000]])('rejects decoded image dimensions %i x %i and closes the bitmap', async (width, height) => {
    const close = vi.fn()
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width, height, close }))
    try { await expect(inspectBackup(await archive(entries))).rejects.toThrow(); expect(close).toHaveBeenCalledOnce() }
    finally { vi.unstubAllGlobals() }
  })
})

describe('credential separation and analysis exports', () => {
  it('exports only nonsecret business settings and leaves the AI database untouched', async () => {
    await db.settings.bulkPut([
      { key: 'apiKey', value: secret }, { key: 'authToken', value: secret }, { key: 'syncBinding', value: { token: secret } },
    ])
    const files = unzipSync(new Uint8Array(await (await exportBackup()).arrayBuffer()))
    const json = await (await exportJSON()).text()
    const csv = await (await exportCSV()).text()
    for (const data of [strFromU8(files['data.json']), strFromU8(files['manifest.json']), json, csv]) expect(data).not.toContain(secret)
    expect(JSON.parse(json).data.settings.map((s: any) => s.key).sort()).toEqual(['datasetId', 'language', 'theme'])
    expect(JSON.parse(json).data.attachments.every((a: any) => !Object.hasOwn(a, 'blob') && a.file === `media/${a.id}.bin`)).toBe(true)
    expect(JSON.parse(json).format).toBe('coffee-life-data')
    await restoreBackup(await inspectBackup(blob(zipSync(files))))
    expect(await credentials.table('settings').get('ai')).toEqual(credential)
    expect(await db.settings.get('authToken')).toBeUndefined()
  })
  it('does not export extra raw setting properties containing credentials', async () => {
    await db.settings.put({ key: 'language', value: 'en', apiKey: secret } as any)
    const files = unzipSync(new Uint8Array(await (await exportBackup()).arrayBuffer()))
    expect(strFromU8(files['data.json'])).not.toContain(secret)
    expect(await (await exportJSON()).text()).not.toContain(secret)
    await expect(inspectBackup(blob(zipSync(files)))).resolves.toMatchObject({ images: 2 })
  })
  it('rejects credentials hidden in an allowed setting value before any export', async () => {
    await db.settings.put({ key: 'language', value: { language: 'en', apiKey: secret } })
    await expect(exportBackup()).rejects.toThrow()
    await expect(exportJSON()).rejects.toThrow()
    await expect(exportCSV()).rejects.toThrow()
  })
  it.each(['=HYPERLINK("https://example.invalid")', '+SUM(1,1)', '@SUM(1,1)', '-1+2', '  =1+1', '\tformula', '\rformula', '\nformula'])('escapes spreadsheet formula %j in CSV', async formula => {
    await saveCoffee({ ...(await db.coffees.get('coffee'))!, name: formula })
    const csv = await (await exportCSV()).text()
    expect(csv).toContain('"\'' + formula.replaceAll('"', '""') + '"')
  })
  it('quotes CSV text, preserves null/zero semantics and exports saved nondeleted brews only', async () => {
    const saved = (await db.brews.get('brew'))!
    await saveBrew({ ...saved, ratingHalf: 9 })
    const exported = await exportCSV()
    const csv = await exported.text()
    expect(new Uint8Array(await exported.arrayBuffer()).slice(0, 3)).toEqual(new Uint8Array([0xef, 0xbb, 0xbf]))
    expect(csv).toContain('"7","","0","30","4.5"')
    expect(csv).toContain('"Line 1, ""quoted""\n第二行"')
    expect(csv).not.toContain('"draft"')
    expect(csv).not.toContain('"deleted"')
    expect(csv).toContain('"failed"')
    expect(csv).toContain('"dial-in"')
  })
})
