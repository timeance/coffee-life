import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../src/lib/db'
import { fields } from '../src/lib/fields'
import { inventory } from '../src/lib/domain'
import { createStocktake, removeBrew, resolveInventory, saveAdjustment, saveAttachment, saveBag, saveBrew, saveCoffee, saveEquipment, saveGearSet, saveRecipe } from '../src/lib/repository'
import type { Bag, Brew, Coffee, Equipment, GearSet, InventoryAdjustment, Recipe } from '../src/lib/models'

const meta = (id: string) => ({ id, datasetId: 'dataset', revision: 0, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', deletedAt: null })
const coffee = (overrides: Partial<Coffee> = {}): Coffee => ({ ...meta('coffee'), name: 'Coffee', roaster: '', country: '', region: '', farm: '', altitude: '', variety: '', process: '', roast: '', merchantFlavor: '', link: '', notes: '', experience: '', nextTry: '', favorite: false, ratingHalf: null, buyAgain: null, ...overrides })
const bag = (overrides: Partial<Bag> = {}): Bag => ({ ...meta('bag'), coffeeId: '', name: 'Bag', initialMg: 100_000, priceMinor: null, currency: 'CNY', purchaseDate: null, roastDate: null, openDate: null, channel: '', storage: '', restDays: null, drinkDays: null, archived: false, favorite: false, attachmentId: null, activeStocktakeId: null, ...overrides })
const equipment = (overrides: Partial<Equipment> = {}): Equipment => ({ ...meta('equipment'), name: 'Grinder', kind: 'grinder', brand: '', model: 'Original grinder', purchaseDate: null, priceMinor: null, currency: 'CNY', notes: '', attachmentId: null, archived: false, defaults: { grind: '3 turns' }, hiddenFields: [], fieldOrder: [], ...overrides })
const set = (overrides: Partial<GearSet> = {}): GearSet => ({ ...meta('set'), name: 'Set', equipmentIds: ['equipment'], defaults: {}, hiddenFields: [], fieldOrder: [], archived: false, ...overrides })
const recipe = (overrides: Partial<Recipe> = {}): Recipe => ({ ...meta('recipe'), name: 'Recipe', method: 'espresso', target: { targetDoseMg: 18_000 }, settings: {}, equipmentIds: [], coffeeId: null, scope: 'general', roast: '', process: '', notes: '', steps: '', favorite: false, isDefault: false, archived: false, ...overrides })
const brew = (overrides: Partial<Brew> = {}): Brew => ({ ...meta('brew'), bagId: 'bag', method: 'espresso', equipmentIds: [], gearSetId: null, recipeId: null, state: 'saved', outcome: 'normal', occurredAt: '2026-12-01T10:00:00+08:00', timeZone: 'Asia/Hong_Kong', lateEntry: false, observedStocktakeId: null, target: {}, settings: {}, actual: { doseMg: 7000 }, equipmentSnapshot: [], recipeSnapshot: null, fieldSnapshots: [], ratingHalf: null, sensory: {}, tags: [], defects: [], notes: '', nextTry: '', favorite: false, ...overrides })
const adjustment = (overrides: Partial<InventoryAdjustment> = {}): InventoryAdjustment => ({ ...meta('adjustment'), bagId: 'bag', amountMg: -1000, notes: '', lateEntry: false, observedStocktakeId: null, ...overrides })
const png = () => new Blob([Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0U8AAAAASUVORK5CYII='), x => x.charCodeAt(0))], { type: 'image/png' })
async function balance(activeOnly = false) {
  const current = (await db.bags.get('bag'))!
  const rows = await db.brews.toArray()
  return inventory(current, activeOnly ? rows.filter(x => !x.deletedAt) : rows, await db.adjustments.toArray(), await db.stocktakes.toArray())
}

beforeEach(async () => {
  await db.transaction('rw', db.tables, async () => { for (const table of db.tables) await table.clear() })
})
afterAll(async () => { await db.delete() })

describe('transactional revision checks and references', () => {
  it('rejects every stale entity form after a dataset reset, including never-saved forms', async () => {
    await db.settings.put({ key: 'datasetId', value: 'replacement' })
    const attempts = [
      () => saveCoffee(coffee()), () => saveBag(bag()), () => saveEquipment(equipment()),
      () => saveGearSet(set()), () => saveRecipe(recipe()), () => saveBrew(brew({ state: 'draft', bagId: '' })),
      () => saveAdjustment(adjustment()),
    ]
    for (const attempt of attempts) await expect(attempt()).rejects.toThrow(/dataset/i)
    for (const table of db.tables.filter(t => t.name !== 'settings')) expect(await table.count()).toBe(0)
    expect((await saveCoffee(coffee({ datasetId: 'replacement' }))).revision).toBe(1)
  })
  it('rejects a pre-restore form even when restored identity and revision match', async () => {
    const old = await saveCoffee(coffee())
    await db.transaction('rw', [db.coffees, db.settings], async () => {
      await db.coffees.put({ ...old, datasetId: 'restored', name: 'Restored coffee' })
      await db.settings.put({ key: 'datasetId', value: 'restored' })
    })
    await expect(saveCoffee({ ...old, name: 'Old tab' })).rejects.toThrow(/dataset/i)
    expect((await db.coffees.get(old.id))!.name).toBe('Restored coffee')
  })
  it('serializes a reset with saving so an old form cannot enter the new dataset', async () => {
    await db.settings.put({ key: 'datasetId', value: 'dataset' })
    const reset = db.transaction('rw', db.tables, async () => {
      for (const table of db.tables) await table.clear()
      await db.settings.put({ key: 'datasetId', value: 'replacement' })
    })
    const pendingSave = saveCoffee(coffee())
    await reset
    await expect(pendingSave).rejects.toThrow(/dataset/i)
    expect(await db.coffees.count()).toBe(0)
  })
  it('checks the active dataset for ID-based inventory and attachment commands', async () => {
    await saveBag(bag())
    await saveBrew(brew())
    const checkpoint = await createStocktake('bag', 75000, '')
    await db.settings.put({ key: 'datasetId', value: 'replacement' })
    await expect(removeBrew('brew')).rejects.toThrow(/dataset/i)
    await expect(createStocktake('bag', 70000, '')).rejects.toThrow(/dataset/i)
    await expect(resolveInventory(checkpoint.id, 'brew:brew', 'excluded')).rejects.toThrow(/dataset/i)
    await expect(saveAttachment('bag', 'bag', png())).rejects.toThrow(/dataset/i)
    expect((await db.brews.get('brew'))!.deletedAt).toBeNull()
    expect(await db.stocktakes.toArray()).toEqual([checkpoint])
    expect(await db.attachments.count()).toBe(0)
  })
  it('creates revision one, preserves created time, and rejects stale writes', async () => {
    const original = coffee()
    const first = await saveCoffee(original)
    expect(first.revision).toBe(1)
    expect(original.revision).toBe(0)
    const saved = await saveCoffee({ ...first, name: 'Edited', createdAt: '2025-01-01T00:00:00Z' })
    expect(saved).toMatchObject({ revision: 2, name: 'Edited', createdAt: first.createdAt })
    expect(Date.parse(saved.updatedAt)).toBeGreaterThan(Date.parse(first.updatedAt))
    await expect(saveCoffee({ ...first, name: 'Stale' })).rejects.toThrow(/Revision conflict/)
    expect((await db.coffees.get(first.id))!.name).toBe('Edited')
    await expect(saveCoffee(coffee({ id: 'not-yet-created', revision: 1 }))).rejects.toThrow(/Revision conflict/)
  })
  it('serializes competing IndexedDB writes so exactly one CAS succeeds', async () => {
    const first = await saveBag(bag())
    const attempts = await Promise.allSettled([saveBag({ ...first, name: 'A' }), saveBag({ ...first, name: 'B' })])
    expect(attempts.filter(x => x.status === 'fulfilled')).toHaveLength(1)
    expect(attempts.filter(x => x.status === 'rejected')).toHaveLength(1)
    expect((await db.bags.get(first.id))!.revision).toBe(2)
  })
  it('checks all entity references and local input values before writes', async () => {
    await expect(saveBag(bag({ coffeeId: 'missing' }))).rejects.toThrow()
    await saveCoffee(coffee({ datasetId: 'foreign' }))
    await expect(saveBag(bag({ coffeeId: 'coffee' }))).rejects.toThrow()
    expect(await db.bags.count()).toBe(0)
    await expect(saveEquipment(equipment({ defaults: { pressureCenti: 10001 } }))).rejects.toThrow()
    await expect(saveGearSet(set())).rejects.toThrow()
    await expect(saveRecipe(recipe({ scope: 'coffee' }))).rejects.toThrow()
    await expect(saveAdjustment(adjustment())).rejects.toThrow()
    await expect(saveBrew(brew())).rejects.toThrow()
    await expect(saveBag(bag({ initialMg: 0.5 }))).rejects.toThrow()
    await expect(saveCoffee(coffee({ ratingHalf: 0 }))).rejects.toThrow()
    await expect(saveBag(bag({ activeStocktakeId: 'fake' }))).rejects.toThrow()
    await saveEquipment(equipment())
    expect((await saveGearSet(set())).revision).toBe(1)
    expect((await saveRecipe(recipe({ equipmentIds: ['equipment'] }))).revision).toBe(1)
  })
  it('accepts a draft with no bag, but requires a live bag for formal saving', async () => {
    const draft = await saveBrew(brew({ state: 'draft', bagId: '', actual: { doseMg: null } }))
    expect(draft.fieldSnapshots).toEqual([])
    await expect(saveBrew({ ...draft, state: 'saved' })).rejects.toThrow()
    await saveBag(bag())
    const formal = await saveBrew({ ...draft, state: 'saved', bagId: 'bag', actual: { doseMg: 0, yieldMg: 0 } })
    expect(formal.revision).toBe(2)
    expect((await balance()).balanceMg).toBe(100_000)
    await expect(saveBrew({ ...formal, actual: { doseMg: 1.5 } })).rejects.toThrow()
  })
})

describe('ID command preconditions', () => {
  it.each(['delete', 'stocktake', 'resolve', 'picture'] as const)('rejects a pre-restore %s intent against the same ID and revision', async command => {
    await saveBag(bag())
    const oldBrew = await saveBrew(brew())
    const oldCheckpoint = await createStocktake('bag', 75000, '')
    const oldBag = (await db.bags.get('bag'))!
    const restoredBag = { ...oldBag, datasetId: 'restored', name: 'Restored bag' }
    const restoredBrew = { ...oldBrew, datasetId: 'restored', notes: 'Restored history' }
    const restoredCheckpoint = { ...oldCheckpoint, datasetId: 'restored' }
    await db.transaction('rw', [db.bags, db.brews, db.stocktakes, db.settings], async () => {
      await db.bags.put(restoredBag)
      await db.brews.put(restoredBrew)
      await db.stocktakes.put(restoredCheckpoint)
      await db.settings.put({ key: 'datasetId', value: 'restored' })
    })
    const commands = {
      delete: () => removeBrew(oldBrew.id, oldBrew),
      stocktake: () => createStocktake(oldBag.id, 70000, 'Old count', oldBag),
      resolve: () => resolveInventory(oldCheckpoint.id, 'brew:brew', 'excluded', oldCheckpoint, oldBrew.revision),
      picture: () => saveAttachment('bag', oldBag.id, png(), oldBag),
    }
    await expect(commands[command]()).rejects.toThrow(/dataset/i)
    expect(await db.bags.get(oldBag.id)).toEqual(restoredBag)
    expect(await db.brews.get(oldBrew.id)).toEqual(restoredBrew)
    expect(await db.stocktakes.toArray()).toEqual([restoredCheckpoint])
    expect(await db.attachments.count()).toBe(0)
  })
  it('rejects stale revisions on all four ID commands without changing current rows', async () => {
    await saveBag(bag())
    const oldBrew = await saveBrew(brew())
    const checkpoint = await createStocktake('bag', 75000, '')
    const oldBag = (await db.bags.get('bag'))!
    const currentBag = await saveBag({ ...oldBag, name: 'Edited bag' })
    const currentBrew = await saveBrew({ ...oldBrew, actual: { doseMg: 8000 } })
    const currentCheckpoint = await resolveInventory(checkpoint.id, 'brew:brew', 'included', checkpoint, currentBrew.revision)
    await expect(removeBrew(oldBrew.id, oldBrew)).rejects.toThrow(/Revision conflict/)
    await expect(createStocktake(oldBag.id, 70000, '', oldBag)).rejects.toThrow(/Revision conflict/)
    await expect(resolveInventory(checkpoint.id, 'brew:brew', 'excluded', checkpoint, currentBrew.revision)).rejects.toThrow(/Revision conflict/)
    await expect(saveAttachment('bag', oldBag.id, png(), oldBag)).rejects.toThrow(/Revision conflict/)
    expect(await db.bags.get(oldBag.id)).toEqual(currentBag)
    expect(await db.brews.get(oldBrew.id)).toEqual(currentBrew)
    expect(await db.stocktakes.toArray()).toEqual([currentCheckpoint])
    expect(await db.attachments.count()).toBe(0)
  })
  it.each(['brew', 'adjustment'] as const)('does not bind an old confirmation to a changed %s revision', async kind => {
    await saveBag(bag())
    const checkpoint = await createStocktake('bag', 75000, '')
    const first = kind === 'brew' ? await saveBrew(brew({ lateEntry: true })) : await saveAdjustment(adjustment({ lateEntry: true }))
    const current = kind === 'brew'
      ? await saveBrew({ ...(await db.brews.get(first.id))!, actual: { doseMg: 8000 } })
      : await saveAdjustment({ ...(await db.adjustments.get(first.id))!, amountMg: -2000 })
    const key = `${kind}:${first.id}`
    await expect(resolveInventory(checkpoint.id, key, 'included', checkpoint, first.revision)).rejects.toThrow(/Revision conflict/)
    expect(await db.stocktakes.get(checkpoint.id)).toEqual(checkpoint)
    expect((await balance()).uncertain).toMatchObject([{ key, revision: current.revision }])
    const resolved = await resolveInventory(checkpoint.id, key, 'included', checkpoint, current.revision)
    expect(resolved.relations[key]).toEqual({ relation: 'included', revision: current.revision, factId: current.factId })
    expect(await resolveInventory(checkpoint.id, key, 'included', resolved, current.revision)).toEqual(resolved)
  })
  it('rejects confirmation after deletion but can resolve an omitted tombstone revision', async () => {
    await saveBag(bag())
    const first = await saveBrew(brew())
    const checkpoint = await createStocktake('bag', 75000, '')
    const tombstone = await removeBrew(first.id, first)
    await expect(resolveInventory(checkpoint.id, 'brew:brew', 'included', checkpoint, first.revision)).rejects.toThrow(/Revision conflict/)
    expect(await db.stocktakes.get(checkpoint.id)).toEqual(checkpoint)
    expect((await balance(true)).uncertain).toMatchObject([{ key: 'brew:brew', revision: -1 }])
    const resolved = await resolveInventory(checkpoint.id, 'brew:brew', 'included', checkpoint)
    expect(resolved.relations['brew:brew'].revision).toBe(tombstone.revision)
    expect((await balance(true)).uncertain).toEqual([])
    expect(await removeBrew(first.id, tombstone)).toEqual(tombstone)
  })
  it('rolls back deletion if clearing a stocktake relation fails after its precondition passes', async () => {
    await saveBag(bag())
    const first = await saveBrew(brew())
    const checkpoint = await createStocktake('bag', 75000, '')
    const resolved = await resolveInventory(checkpoint.id, 'brew:brew', 'included', checkpoint, first.revision)
    const fail = () => { throw new Error('Injected relation failure') }
    db.stocktakes.hook('updating', fail)
    try { await expect(removeBrew(first.id, first)).rejects.toThrow('Injected relation failure') }
    finally { db.stocktakes.hook('updating').unsubscribe(fail) }
    expect(await db.brews.get(first.id)).toEqual(first)
    expect(await db.stocktakes.get(checkpoint.id)).toEqual(resolved)
  })
})

describe('historical snapshots and inventory writes', () => {
  it('edits saved history through trusted snapshots after equipment, recipe and set removal', async () => {
    await saveBag(bag())
    const grinder = await saveEquipment(equipment())
    const source = await saveRecipe(recipe())
    const gear = await saveGearSet(set())
    const first = await saveBrew(brew({ equipmentIds: [grinder.id], recipeId: source.id, gearSetId: gear.id }))
    await db.equipment.put({ ...grinder, deletedAt: grinder.updatedAt })
    await db.recipes.delete(source.id)
    await db.gearSets.delete(gear.id)
    const changed = await saveBrew({ ...first, notes: 'History remains editable', nextTry: 'Grind finer', equipmentSnapshot: [], recipeSnapshot: null })
    expect(changed.equipmentSnapshot).toEqual(first.equipmentSnapshot)
    expect(changed.recipeSnapshot).toEqual(first.recipeSnapshot)
    expect(changed.notes).toBe('History remains editable')
    expect((await balance()).balanceMg).toBe(93000)
    await expect(saveBrew({ ...changed, equipmentIds: [...changed.equipmentIds, 'missing'] })).rejects.toThrow(/reference/)
    await expect(saveBrew({ ...changed, recipeId: 'missing' })).rejects.toThrow(/reference/)
    await expect(saveBrew({ ...changed, gearSetId: 'missing' })).rejects.toThrow(/reference/)
    await expect(saveBrew(brew({ id: 'new', equipmentIds: [grinder.id], equipmentSnapshot: first.equipmentSnapshot }))).rejects.toThrow(/reference/)
    expect((await db.brews.get(first.id))!.revision).toBe(changed.revision)
  })
  it('does not bind unchanged recipe history to later edits of its source method', async () => {
    await saveBag(bag())
    const source = await saveRecipe(recipe())
    const first = await saveBrew(brew({ recipeId: source.id }))
    await saveRecipe({ ...source, method: 'pour_over' })
    const changed = await saveBrew({ ...first, favorite: true })
    expect(changed.recipeSnapshot).toEqual(first.recipeSnapshot)
    await expect(saveBrew(brew({ id: 'new', recipeId: source.id }))).rejects.toThrow(/method/)
  })
  it('retains included coverage after review edits and keeps uncertain edits explicit', async () => {
    await saveBag(bag())
    const first = await saveBrew(brew())
    const checkpoint = await createStocktake('bag', 75000, '')
    const reviewed = await saveBrew({ ...first, notes: 'Fruitier', nextTry: 'Lower temperature', ratingHalf: 9, favorite: true })
    expect(await balance()).toMatchObject({ balanceMg: 75000, uncertain: [] })
    const changed = await saveBrew({ ...reviewed, actual: { doseMg: 8000 } })
    expect((await balance()).uncertain).toHaveLength(1)
    await resolveInventory(checkpoint.id, 'brew:brew', 'excluded')
    expect((await balance()).balanceMg).toBe(67000)
    await saveBrew({ ...changed, actual: { doseMg: 7000 } })
    expect(await balance()).toMatchObject({ balanceMg: 75000, uncertain: [{ key: 'brew:brew' }] })
  })
  it('keeps independent repurchase balances and history when linking and archiving bags', async () => {
    const first = await saveBag(bag())
    const second = await saveBag(bag({ id: 'repurchase', initialMg: 200000, roastDate: '2026-11-15', priceMinor: 5000 }))
    const rows = [await saveBrew(brew()), await saveBrew(brew({ id: 'second', bagId: second.id, actual: { doseMg: 14000 } }))]
    const parent = await saveCoffee(coffee())
    const linked = await saveBag({ ...first, coffeeId: parent.id, archived: true })
    const linkedSecond = await saveBag({ ...second, coffeeId: parent.id })
    expect(inventory(linked, rows, [], []).balanceMg).toBe(93000)
    expect(inventory(linkedSecond, rows, [], []).balanceMg).toBe(186000)
    await saveBag({ ...linked, archived: false })
    expect(await db.brews.toArray()).toEqual(rows)
    expect((await db.bags.get(second.id))!.roastDate).toBe('2026-11-15')
  })
  it('captures snapshots only on first formal save and edits corresponding field values', async () => {
    await saveBag(bag())
    const grinder = await saveEquipment(equipment())
    const source = await saveRecipe(recipe())
    const draft = await saveBrew(brew({ state: 'draft', equipmentIds: [grinder.id], recipeId: source.id }))
    expect(draft.equipmentSnapshot).toEqual([])
    const first = await saveBrew({ ...draft, state: 'saved' })
    expect(first.equipmentSnapshot[0].model).toBe('Original grinder')
    expect(first.recipeSnapshot!.target.targetDoseMg).toBe(18000)
    expect(first.fieldSnapshots.find(x => x.key === 'doseMg')).toMatchObject({ label: '粉量', unit: 'g', type: 'number', value: 7000 })
    await saveEquipment({ ...grinder, model: 'Changed grinder' })
    await saveRecipe({ ...source, target: { targetDoseMg: 21000 } })
    const field = fields.find(x => x.key === 'doseMg')!
    const label = field.zh
    field.zh = 'Renamed later'
    try {
      const changed = await saveBrew({ ...first, actual: { doseMg: 8000, yieldMg: 0 }, notes: 'Explicit history edit', equipmentSnapshot: [], recipeSnapshot: null, fieldSnapshots: [] })
      expect(changed.equipmentSnapshot).toEqual(first.equipmentSnapshot)
      expect(changed.recipeSnapshot).toEqual(first.recipeSnapshot)
      expect(changed.fieldSnapshots.find(x => x.key === 'doseMg')).toMatchObject({ label, value: 8000 })
      expect(changed.fieldSnapshots.find(x => x.key === 'yieldMg')!.value).toBe(0)
      const unchanged = await saveBrew({ ...changed, notes: 'Note only' })
      expect(unchanged.fieldSnapshots).toEqual(changed.fieldSnapshots)
      const cleared = await saveBrew({ ...unchanged, actual: {} })
      expect(cleared.fieldSnapshots.find(x => x.key === 'doseMg')!.value).toBeNull()
    } finally { field.zh = label }
  })
  it('deducts once on save, updates consumption, and keeps an idempotent tombstone on delete', async () => {
    await saveBag(bag())
    const first = await saveBrew(brew({ outcome: 'failed' }))
    expect((await balance()).balanceMg).toBe(93_000)
    await expect(saveBrew(brew())).rejects.toThrow()
    const changed = await saveBrew({ ...first, actual: { doseMg: 8000 } })
    expect((await balance()).balanceMg).toBe(92_000)
    const tombstone = await removeBrew(first.id)
    expect(tombstone.revision).toBe(changed.revision + 1)
    expect(tombstone.deletedAt).toBeTruthy()
    expect(await removeBrew(first.id)).toEqual(tombstone)
    expect((await balance()).balanceMg).toBe(100_000)
    await expect(saveBrew({ ...tombstone, deletedAt: null })).rejects.toThrow()
  })
  it('snapshots current effective events, atomically points the bag to the latest absolute count', async () => {
    await saveBag(bag())
    await saveBrew(brew())
    await saveBrew(brew({ id: 'draft', state: 'draft' }))
    await saveBrew(brew({ id: 'deleted' }))
    await removeBrew('deleted')
    await saveAdjustment(adjustment())
    const first = await createStocktake('bag', 75000, 'Weighed')
    expect(first.coverage).toEqual({ 'brew:brew': { revision: 1, amountMg: -7000, factId: (await db.brews.get('brew'))!.factId }, 'adjustment:adjustment': { revision: 1, amountMg: -1000, factId: (await db.adjustments.get('adjustment'))!.factId } })
    expect((await db.bags.get('bag'))!.activeStocktakeId).toBe(first.id)
    expect((await balance()).balanceMg).toBe(75000)
    const second = await createStocktake('bag', 75000, 'Same absolute balance')
    expect(second.id).not.toBe(first.id)
    expect((await balance()).balanceMg).toBe(75000)
  })
  it('keeps covered edits/deletes uncertain and resolves exact revisions idempotently', async () => {
    await saveBag(bag())
    const first = await saveBrew(brew())
    const checkpoint = await createStocktake('bag', 75000, '')
    const edited = await saveBrew({ ...first, actual: { doseMg: 8000 } })
    expect(await balance()).toMatchObject({ balanceMg: 75000, uncertain: [{ key: 'brew:brew', revision: edited.revision }] })
    const resolved = await resolveInventory(checkpoint.id, 'brew:brew', 'included')
    expect(resolved.relations['brew:brew'].revision).toBe(edited.revision)
    expect(await resolveInventory(checkpoint.id, 'brew:brew', 'included')).toEqual(resolved)
    expect((await balance()).uncertain).toHaveLength(0)
    const deleted = await removeBrew('brew')
    expect(await balance()).toMatchObject({ balanceMg: 75000, uncertain: [{ key: 'brew:brew', revision: deleted.revision }] })
    expect(await balance(true)).toMatchObject({ balanceMg: 75000, uncertain: [{ revision: -1 }] })
    await resolveInventory(checkpoint.id, 'brew:brew', 'included')
    expect((await balance()).uncertain).toEqual([])
    expect((await balance(true)).uncertain).toEqual([])
    const latest = await createStocktake('bag', 74000, '')
    expect(latest.coverage).toEqual({})
    await expect(resolveInventory(checkpoint.id, 'brew:brew', 'included')).rejects.toThrow(/no longer current/)
  })
  it('distinguishes new observed events, backfills and unknown dose without inventing values', async () => {
    await saveBag(bag({ initialMg: null }))
    const unknown = await saveBrew(brew({ actual: { doseMg: null } }))
    expect((await balance()).balanceMg).toBeNull()
    const checkpoint = await createStocktake('bag', 75000, '')
    expect(checkpoint.relations['brew:brew']).toEqual({ revision: unknown.revision, factId: unknown.factId, relation: 'included' })
    expect((await balance()).balanceMg).toBe(75000)
    const draft = await saveBrew(brew({ id: 'new', state: 'draft', observedStocktakeId: checkpoint.id }))
    await saveBrew({ ...draft, state: 'saved', actual: { doseMg: 15000 } })
    expect(await balance()).toMatchObject({ balanceMg: 60000, uncertain: [] })
    const late = await saveAdjustment(adjustment({ lateEntry: true, observedStocktakeId: checkpoint.id }))
    expect(await balance()).toMatchObject({ balanceMg: 60000, uncertain: [{ key: 'adjustment:adjustment' }] })
    await resolveInventory(checkpoint.id, `adjustment:${late.id}`, 'excluded')
    expect((await balance()).balanceMg).toBe(59000)
    await saveAdjustment({ ...late, amountMg: -2000 })
    expect((await balance()).uncertain).toHaveLength(1)
  })
  it('rolls back a stocktake if the bag pointer cannot be written', async () => {
    await saveBag(bag())
    const fail = () => { throw new Error('Injected write failure') }
    db.bags.hook('updating', fail)
    try { await expect(createStocktake('bag', 75000, '', (await db.bags.get('bag'))!)).rejects.toThrow('Injected write failure') }
    finally { db.bags.hook('updating').unsubscribe(fail) }
    expect(await db.stocktakes.count()).toBe(0)
    expect((await db.bags.get('bag'))!.activeStocktakeId).toBeNull()
    expect((await db.bags.get('bag'))!.revision).toBe(1)
  })
})

describe('default recipe transactions', () => {
  it('keeps one default per scope, method and applicable conditions, independent of equipment order', async () => {
    await saveCoffee(coffee())
    await saveCoffee(coffee({ id: 'other-coffee' }))
    await saveEquipment(equipment())
    await saveEquipment(equipment({ id: 'other-equipment' }))
    const conditions: Partial<Recipe>[] = [
      { scope: 'general' }, { scope: 'general', method: 'pour_over' },
      { scope: 'coffee', coffeeId: 'coffee' }, { scope: 'coffee', coffeeId: 'other-coffee' },
      { scope: 'equipment', equipmentIds: ['equipment'] },
      { scope: 'equipment', equipmentIds: ['equipment', 'other-equipment'] },
      { scope: 'combination', coffeeId: 'coffee', equipmentIds: ['equipment', 'other-equipment'] },
      { scope: 'combination', coffeeId: 'other-coffee', equipmentIds: ['equipment', 'other-equipment'] },
      { scope: 'attributes', roast: 'Light', process: 'Washed' },
      { scope: 'attributes', roast: 'Light', process: 'Natural' },
    ]
    const originals: Recipe[] = []
    for (const [index, condition] of conditions.entries()) originals.push(await saveRecipe(recipe({ ...condition, id: `original-${index}`, isDefault: true })))
    expect((await db.recipes.toArray()).filter(r => r.isDefault)).toHaveLength(conditions.length)
    for (const original of originals) {
      const replacement = await saveRecipe({ ...original, ...meta(`replacement-${original.id}`), equipmentIds: [...original.equipmentIds].reverse() })
      const demoted = (await db.recipes.get(original.id))!
      expect(demoted).toMatchObject({ isDefault: false, revision: original.revision + 1, createdAt: original.createdAt })
      expect(replacement.isDefault).toBe(true)
    }
    expect((await db.recipes.toArray()).filter(r => r.isDefault)).toHaveLength(conditions.length)
    await expect(saveRecipe({ ...originals[0], notes: 'Stale default form' })).rejects.toThrow(/Revision conflict/)
  })
  it('serializes competing defaults and rolls back demotion if the new recipe fails', async () => {
    await Promise.all([saveRecipe(recipe({ id: 'a', isDefault: true })), saveRecipe(recipe({ id: 'b', isDefault: true }))])
    const before = await db.recipes.toArray()
    expect(before.filter(r => r.isDefault)).toHaveLength(1)
    const fail = () => { throw new Error('Injected recipe failure') }
    db.recipes.hook('creating', fail)
    try { await expect(saveRecipe(recipe({ id: 'failed', isDefault: true }))).rejects.toThrow('Injected recipe failure') }
    finally { db.recipes.hook('creating').unsubscribe(fail) }
    expect(await db.recipes.toArray()).toEqual(before)
  })
})

describe('image transactions', () => {
  it.each(['restore', 'edit'] as const)('rechecks the expected owner after hashing while a concurrent %s completes', async change => {
    const first = await saveBag(bag())
    const picture = await saveAttachment('bag', first.id, png(), first)
    const owner = (await db.bags.get(first.id))!
    const digest = crypto.subtle.digest.bind(crypto.subtle)
    let hashing!: () => void, resume!: () => void
    const entered = new Promise<void>(resolve => { hashing = resolve })
    const gate = new Promise<void>(resolve => { resume = resolve })
    const hash = vi.spyOn(crypto.subtle, 'digest').mockImplementation(async (...args) => {
      const result = await digest(...args)
      hashing()
      await gate
      return result
    })
    const pending = saveAttachment('bag', owner.id, png(), owner)
    try {
      await entered
      if (change === 'restore') {
        await db.transaction('rw', [db.bags, db.attachments, db.settings], async () => {
          await db.bags.put({ ...owner, datasetId: 'restored', name: 'Restored owner' })
          await db.attachments.put({ ...picture, datasetId: 'restored' })
          await db.settings.put({ key: 'datasetId', value: 'restored' })
        })
      } else await saveBag({ ...owner, name: 'Edited while hashing' })
      const currentOwner = await db.bags.get(owner.id)
      const pictures = await db.attachments.toArray()
      resume()
      await expect(pending).rejects.toThrow(change === 'restore' ? /dataset/i : /Revision conflict/)
      expect(await db.bags.get(owner.id)).toEqual(currentOwner)
      expect(await db.attachments.toArray()).toEqual(pictures)
      expect(await (await db.attachments.get(picture.id))!.blob.arrayBuffer()).toEqual(await png().arrayBuffer())
    } finally { resume(); await pending.catch(() => {}); hash.mockRestore() }
  })
  it('rejects a PNG over 40 million pixels from its header before decoding', async () => {
    const owner = await saveBag(bag())
    const bytes = new Uint8Array(await png().arrayBuffer())
    const header = new DataView(bytes.buffer)
    header.setUint32(16, 10000)
    header.setUint32(20, 4001)
    const decode = vi.fn()
    vi.stubGlobal('createImageBitmap', decode)
    try {
      await expect(saveAttachment('bag', owner.id, new Blob([bytes], { type: 'image/png' }), owner)).rejects.toThrow(/pixels/)
      expect(decode).not.toHaveBeenCalled()
      expect(await db.bags.get(owner.id)).toEqual(owner)
      expect(await db.attachments.count()).toBe(0)
    } finally { vi.unstubAllGlobals() }
  })
  it.each([4000, 4001])('uses an inclusive 40-million-pixel decoded limit (10000 x %i)', async height => {
    const owner = await saveEquipment(equipment())
    const close = vi.fn()
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 10000, height, close }))
    try {
      const pending = saveAttachment('equipment', owner.id, png(), owner)
      if (height === 4000) {
        const picture = await pending
        expect((await db.equipment.get(owner.id))!.attachmentId).toBe(picture.id)
      } else {
        await expect(pending).rejects.toThrow(/pixels/)
        expect(await db.equipment.get(owner.id)).toEqual(owner)
        expect(await db.attachments.count()).toBe(0)
      }
      expect(close).toHaveBeenCalledOnce()
    } finally { vi.unstubAllGlobals() }
  })
  it('requires an existing owner and rejects SVG, spoofing, empty and oversized data', async () => {
    await expect(saveAttachment('bag', 'bag', png())).rejects.toThrow(/owner/)
    await saveBag(bag())
    for (const file of [new Blob(['<svg/>'], { type: 'image/svg+xml' }), new Blob(['<svg/>'], { type: 'image/png' }), new Blob([], { type: 'image/png' }), new Blob([new Uint8Array(10 * 1024 * 1024 + 1)], { type: 'image/png' }), new Blob([await png().arrayBuffer()], { type: 'image/jpeg' })]) {
      await expect(saveAttachment('bag', 'bag', file)).rejects.toThrow()
    }
    expect(await db.attachments.count()).toBe(0)
  })
  it('stores exact Blob/hash/size and replaces the owner picture without orphans', async () => {
    const original = await saveBag(bag())
    const file = png()
    const attachment = await saveAttachment('bag', original.id, file)
    const expected = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())), x => x.toString(16).padStart(2, '0')).join('')
    expect(attachment).toMatchObject({ size: file.size, mime: 'image/png', sha256: expected, ownerId: original.id, revision: 1 })
    const stored = (await db.attachments.get(attachment.id))!
    expect(await stored.blob.arrayBuffer()).toEqual(await file.arrayBuffer())
    const owner = (await db.bags.get(original.id))!
    expect(owner).toMatchObject({ attachmentId: attachment.id, revision: 2 })
    await expect(saveBag({ ...original, name: 'Stale after image' })).rejects.toThrow(/Revision conflict/)
    const replacement = await saveAttachment('bag', original.id, file)
    expect(await db.attachments.get(attachment.id)).toBeUndefined()
    expect(await db.attachments.count()).toBe(1)
    const latest = (await db.bags.get(original.id))!
    expect(latest).toMatchObject({ revision: 3, attachmentId: replacement.id })
    await saveBag({ ...latest, attachmentId: null })
    expect(await db.attachments.count()).toBe(0)
  })
  it('supports equipment owners, and rejects cross-owner references', async () => {
    const owner = await saveEquipment(equipment())
    const attachment = await saveAttachment('equipment', owner.id, png())
    expect((await db.equipment.get(owner.id))!.attachmentId).toBe(attachment.id)
    await expect(saveBag(bag({ attachmentId: attachment.id }))).rejects.toThrow(/owner/)
    expect(await db.bags.count()).toBe(0)
  })
  it('rolls back the new attachment when owner update fails, preserving the old image', async () => {
    await saveBag(bag())
    const old = await saveAttachment('bag', 'bag', png())
    const owner = (await db.bags.get('bag'))!
    const fail = () => { throw new Error('Injected owner failure') }
    db.bags.hook('updating', fail)
    try { await expect(saveAttachment('bag', 'bag', png(), owner)).rejects.toThrow('Injected owner failure') }
    finally { db.bags.hook('updating').unsubscribe(fail) }
    expect(await db.attachments.count()).toBe(1)
    expect(await db.attachments.get(old.id)).toBeDefined()
    expect(await db.bags.get('bag')).toEqual(owner)
  })
})
