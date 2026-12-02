import type { Table } from 'dexie'
import { db, write } from './db'
import type { Attachment, Bag, Brew, Coffee, Entity, Equipment, FieldSnapshot, GearSet, InventoryAdjustment, ParamMap, Recipe, Relation, Stocktake } from './models'
import { calendarDate, currency, instant, integer, inventoryEvents, MAX_MG, MAX_MONEY, validateBag, validateBrew, validateParams } from './domain'
import { fields, snapshots } from './fields'
import { captureCustomSnapshots, validateExtras } from './customFields'

function text(value: unknown, name: string, required = false): asserts value is string {
  if (typeof value !== 'string' || value.length > 20000 || (required && !value.trim())) throw new Error(`${name}: text required (maximum 20000 characters)`)
}
function strings(value: unknown, name: string): asserts value is string[] {
  if (!Array.isArray(value) || value.length > 1000 || value.some(x => typeof x !== 'string' || !x.trim() || x.length > 20000) || new Set(value).size !== value.length) throw new Error(`${name}: unique text array required (maximum 1000 entries)`)
}
function bool(value: unknown, name: string): void { if (typeof value !== 'boolean') throw new Error(`${name}: boolean required`) }
function nullableId(value: unknown, name: string): void { if (value !== null) text(value, name, true) }
function texts(row: object, keys: string[]): void { for (const key of keys) text((row as Record<string, unknown>)[key], key) }
function booleans(row: object, keys: string[]): void { for (const key of keys) bool((row as Record<string, unknown>)[key], key) }
function metadata(row: Entity): void {
  text(row.id, 'id', true); text(row.datasetId, 'datasetId', true)
  integer(row.revision, 0, Number.MAX_SAFE_INTEGER - 1, 'revision', false)
  instant(row.createdAt, 'createdAt'); instant(row.updatedAt, 'updatedAt')
  if (row.deletedAt != null) throw new Error('Use a deletion command; deleted records cannot be saved')
}
function revised<T extends Entity>(row: T, previous?: T): T {
  metadata(row)
  if (previous && (previous.deletedAt || previous.datasetId !== row.datasetId)) throw new Error('Deleted record or dataset mismatch')
  if (row.revision !== (previous?.revision ?? 0)) throw new Error('Revision conflict: reload before saving')
  if (previous?.factId && previous.factId !== row.factId) throw new Error('Revision conflict: this record changed on another device')
  const now = new Date(Math.max(Date.now(), previous ? Date.parse(previous.updatedAt) + 1 : 0)).toISOString()
  return { ...row, factId: crypto.randomUUID(), revision: row.revision + 1, createdAt: previous?.createdAt ?? row.createdAt, updatedAt: now, deletedAt: null }
}
async function requireDataset(datasetId: string): Promise<void> {
  const current = await db.settings.get('datasetId')
  if (current && current.value !== datasetId) throw new Error('Stale dataset: reload before saving')
}
type Expected = Pick<Entity, 'datasetId' | 'revision' | 'factId'>
function requireExpected(current: Entity, expected?: Expected): void {
  if (!expected) return
  if (current.datasetId !== expected.datasetId) throw new Error('Stale dataset: reload before saving')
  if (current.revision !== expected.revision) throw new Error('Revision conflict: reload before saving')
  if (expected.factId && current.factId !== expected.factId) throw new Error('Revision conflict: this record changed on another device')
}
async function requireRef<T extends Entity>(table: Pick<Table<T, string>, 'get' | 'name'>, id: string, datasetId: string): Promise<T> {
  const value = await table.get(id)
  if (!value || value.deletedAt || value.datasetId !== datasetId) throw new Error(`Missing or invalid ${table.name} reference`)
  return value
}
async function equipmentRefs(ids: string[], datasetId: string): Promise<Equipment[]> {
  strings(ids, 'equipmentIds')
  const result: Equipment[] = []
  for (const id of ids) result.push(await requireRef(db.equipment, id, datasetId))
  return result
}
function layout(row: Equipment | GearSet): void {
  validateParams(row.defaults); strings(row.hiddenFields, 'hiddenFields'); strings(row.fieldOrder, 'fieldOrder')
}
async function pictureReference(row: Bag | Equipment, ownerType: Attachment['ownerType']): Promise<void> {
  nullableId(row.attachmentId, 'attachmentId')
  if (!row.attachmentId) return
  const attachment = await requireRef(db.attachments, row.attachmentId, row.datasetId)
  if (attachment.ownerType !== ownerType || attachment.ownerId !== row.id) throw new Error('Attachment owner mismatch')
}
async function releasePicture(previous: Bag | Equipment | undefined, next: Bag | Equipment): Promise<void> {
  if (previous?.attachmentId && previous.attachmentId !== next.attachmentId) await db.attachments.delete(previous.attachmentId)
}

export class EquipmentInUseError extends Error {}
export async function removeGearItem(type: 'equipment' | 'set', id: string, expected: Expected): Promise<void> {
  const expectedState = { ...expected }
  text(id, 'id', true)
  await write(async () => {
    const table = type === 'equipment' ? db.equipment : db.gearSets
    const current = await table.get(id)
    if (!current) throw new Error('Equipment or set not found')
    requireExpected(current, expectedState)
    await requireDataset(current.datasetId)
    if (current.deletedAt) return
    const brews = await db.brews.where('datasetId').equals(current.datasetId).toArray()
    let referenced = brews.some(b => !b.deletedAt && (type === 'equipment' ? b.equipmentIds.includes(id) : b.gearSetId === id))
    if (type === 'equipment') {
      const sets = await db.gearSets.where('datasetId').equals(current.datasetId).toArray()
      const recipes = await db.recipes.where('datasetId').equals(current.datasetId).toArray()
      const definitions = await db.fieldDefinitions.where('datasetId').equals(current.datasetId).toArray()
      referenced ||= sets.some(s => !s.deletedAt && s.equipmentIds.includes(id)) || recipes.some(r => !r.deletedAt && r.equipmentIds.includes(id)) || definitions.some(f => !f.deletedAt && f.equipmentIds.includes(id))
    }
    if (referenced) throw new EquipmentInUseError('Item is still referenced; archive it instead')
    const saved = revised(current, current)
    saved.deletedAt = saved.updatedAt
    if (type === 'equipment') {
      await db.equipment.put({ ...saved, attachmentId: null } as Equipment)
      for (const photo of await db.attachments.where('ownerId').equals(id).toArray()) if (photo.ownerType === 'equipment' && photo.datasetId === current.datasetId && !photo.deletedAt) await db.attachments.delete(photo.id)
    } else await db.gearSets.put(saved as GearSet)
  })
}

export async function saveCoffee(coffee: Coffee): Promise<Coffee> {
  const input = structuredClone(coffee)
  text(input.name, 'name', true)
  texts(input, ['roaster', 'country', 'region', 'farm', 'altitude', 'variety', 'process', 'roast', 'merchantFlavor', 'link', 'notes', 'experience', 'nextTry'])
  bool(input.favorite, 'favorite'); integer(input.ratingHalf, 2, 10, 'ratingHalf')
  if (input.buyAgain !== null) bool(input.buyAgain, 'buyAgain')
  return write(async () => {
    await requireDataset(input.datasetId)
    const saved = revised(input, await db.coffees.get(input.id))
    await db.coffees.put(saved)
    return saved
  })
}

export async function saveBag(bag: Bag): Promise<Bag> {
  const input = structuredClone(bag)
  validateBag(input)
  text(input.coffeeId, 'coffeeId'); texts(input, ['channel', 'storage'])
  booleans(input, ['archived', 'favorite']); nullableId(input.activeStocktakeId, 'activeStocktakeId')
  return write(async () => {
    await requireDataset(input.datasetId)
    const previous = await db.bags.get(input.id)
    const saved = revised(input, previous)
    if (input.coffeeId) await requireRef(db.coffees, input.coffeeId, input.datasetId)
    if (input.activeStocktakeId !== (previous?.activeStocktakeId ?? null)) throw new Error('Use createStocktake to change the active stocktake')
    await pictureReference(saved, 'bag')
    await db.bags.put(saved)
    await releasePicture(previous, saved)
    return saved
  })
}

export async function saveEquipment(equipment: Equipment): Promise<Equipment> {
  const input = structuredClone(equipment)
  text(input.name, 'name', true); texts(input, ['brand', 'model', 'notes'])
  if (!['grinder', 'machine', 'dripper', 'basket', 'kettle', 'scale', 'other'].includes(input.kind)) throw new Error('Invalid equipment kind')
  calendarDate(input.purchaseDate, 'purchaseDate'); integer(input.priceMinor, 0, MAX_MONEY, 'priceMinor'); currency(input.currency)
  bool(input.archived, 'archived'); layout(input)
  return write(async () => {
    await requireDataset(input.datasetId)
    const previous = await db.equipment.get(input.id)
    const saved = revised(input, previous)
    await pictureReference(saved, 'equipment')
    await db.equipment.put(saved)
    await releasePicture(previous, saved)
    return saved
  })
}

export async function saveGearSet(set: GearSet): Promise<GearSet> {
  const input = structuredClone(set)
  text(input.name, 'name', true); bool(input.archived, 'archived'); layout(input)
  return write(async () => {
    await requireDataset(input.datasetId)
    const saved = revised(input, await db.gearSets.get(input.id))
    await equipmentRefs(input.equipmentIds, input.datasetId)
    await db.gearSets.put(saved)
    return saved
  })
}

function recipeConditions(recipe: Recipe): string {
  return JSON.stringify([
    recipe.scope, recipe.method,
    ['coffee', 'combination'].includes(recipe.scope) ? recipe.coffeeId : null,
    ['equipment', 'combination'].includes(recipe.scope) ? [...recipe.equipmentIds].sort() : [],
    recipe.scope === 'attributes' ? [recipe.roast.trim(), recipe.process.trim()] : [],
  ])
}

export async function saveRecipe(recipe: Recipe): Promise<Recipe> {
  const input = structuredClone(recipe)
  text(input.name, 'name', true); texts(input, ['roast', 'process', 'notes', 'steps'])
  booleans(input, ['favorite', 'isDefault', 'archived']); nullableId(input.coffeeId, 'coffeeId')
  if (!['pour_over', 'espresso'].includes(input.method)) throw new Error('Invalid method')
  if (!['general', 'coffee', 'equipment', 'combination', 'attributes'].includes(input.scope)) throw new Error('Invalid recipe scope')
  validateParams(input.target); validateParams(input.settings)
  return write(async () => {
    await requireDataset(input.datasetId)
    const saved = revised(input, await db.recipes.get(input.id))
    await equipmentRefs(input.equipmentIds, input.datasetId)
    if (input.coffeeId) await requireRef(db.coffees, input.coffeeId, input.datasetId)
    if (['coffee', 'combination'].includes(input.scope) && !input.coffeeId) throw new Error('Recipe scope requires coffee')
    if (['equipment', 'combination'].includes(input.scope) && !input.equipmentIds.length) throw new Error('Recipe scope requires equipment')
    if (saved.isDefault) {
      const conditions = recipeConditions(saved)
      for (const other of await db.recipes.where('datasetId').equals(saved.datasetId).toArray()) {
        if (other.id !== saved.id && !other.deletedAt && other.isDefault && recipeConditions(other) === conditions) {
          await db.recipes.put(revised({ ...other, isDefault: false }, other))
        }
      }
    }
    await db.recipes.put(saved)
    return saved
  })
}

function fieldSnapshot(group: string, key: string, value: string | number | null): FieldSnapshot {
  const field = fields.find(x => x.key === key)
  if (!field || field.section !== group) throw new Error('Invalid parameter section')
  return { key, label: field.zh, labelEn: field.en, unit: field.unit, type: field.text ? 'text' : 'number', value }
}
function captureFields(brew: Brew, previous?: Brew): FieldSnapshot[] {
  if (!previous) return snapshots(brew, brew.method)
  const snapshotMap = new Map((previous?.fieldSnapshots ?? []).map(x => [x.key, structuredClone(x)]))
  for (const group of ['target', 'settings', 'actual'] as const) {
    const before: ParamMap = previous?.[group] ?? {}
    const after = brew[group]
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      const snapshotKey = key
      if (!(key in after)) {
        const old = snapshotMap.get(snapshotKey)
        if (old) snapshotMap.set(snapshotKey, { ...old, value: null })
      }
      else if (!previous || !Object.hasOwn(before, key) || before[key] !== after[key]) {
        const old = snapshotMap.get(snapshotKey)
        snapshotMap.set(snapshotKey, old ? { ...old, value: after[key] } : fieldSnapshot(group, key, after[key]))
      }
    }
  }
  return [...snapshotMap.values()]
}

export async function saveBrew(brew: Brew): Promise<Brew> {
  const input = structuredClone(brew)
  validateBrew(input)
  nullableId(input.gearSetId, 'gearSetId'); nullableId(input.recipeId, 'recipeId'); nullableId(input.observedStocktakeId, 'observedStocktakeId')
  texts(input, ['notes', 'nextTry']); bool(input.favorite, 'favorite'); strings(input.tags, 'tags'); strings(input.defects, 'defects')
  return write(async () => {
    await requireDataset(input.datasetId)
    const previous = await db.brews.get(input.id)
    const definitions = await db.fieldDefinitions.toArray()
    validateExtras(input, definitions, previous)
    const saved = revised(input, previous)
    if (input.customValues !== undefined || input.customSnapshots !== undefined || previous?.customSnapshots !== undefined) saved.customSnapshots = captureCustomSnapshots(input, definitions, previous)
    if (previous?.state === 'saved' && input.state === 'draft') throw new Error('A saved brew cannot become a draft')
    if (input.bagId) await requireRef(db.bags, input.bagId, input.datasetId)
    // Only persisted, unchanged history references may use their original snapshots.
    const history = previous?.state === 'saved' ? previous : undefined
    strings(input.equipmentIds, 'equipmentIds')
    const equipment: Equipment[] = []
    for (const id of input.equipmentIds) {
      const snapshot = history?.equipmentIds.includes(id) ? history.equipmentSnapshot.find(x => x.id === id && x.datasetId === input.datasetId) : undefined
      equipment.push(snapshot ?? await requireRef(db.equipment, id, input.datasetId))
    }
    if (input.gearSetId && input.gearSetId !== history?.gearSetId) await requireRef(db.gearSets, input.gearSetId, input.datasetId)
    const recipeSnapshot = history?.recipeId === input.recipeId && history?.recipeSnapshot?.id === input.recipeId && history.recipeSnapshot.datasetId === input.datasetId ? history.recipeSnapshot : null
    const recipe = input.recipeId ? recipeSnapshot ?? await requireRef(db.recipes, input.recipeId, input.datasetId) : null
    if (recipe && recipe.method !== input.method) throw new Error('Recipe method mismatch')
    if (input.observedStocktakeId) {
      const stocktake = await requireRef(db.stocktakes, input.observedStocktakeId, input.datasetId)
      if (stocktake.bagId !== input.bagId) throw new Error('Observed stocktake bag mismatch')
    }
    if (input.state === 'saved' && previous?.state !== 'saved') {
      saved.equipmentSnapshot = structuredClone(equipment)
      saved.recipeSnapshot = structuredClone(recipe)
      saved.fieldSnapshots = captureFields(input)
    } else if (previous?.state === 'saved') {
      saved.equipmentSnapshot = structuredClone(previous.equipmentSnapshot)
      saved.recipeSnapshot = structuredClone(previous.recipeSnapshot)
      saved.fieldSnapshots = captureFields(input, previous)
    } else {
      saved.equipmentSnapshot = []; saved.recipeSnapshot = null; saved.fieldSnapshots = []
    }
    // Revision-1 facts already have an unambiguous post-count relation in the
    // inventory derivation. Draft promotion still needs its explicit evidence.
    if (saved.revision > 1 && saved.state === 'saved' && previous?.state !== 'saved' && !saved.lateEntry && saved.observedStocktakeId) {
      const checkpoint = await db.stocktakes.get(saved.observedStocktakeId)
      const bag = await db.bags.get(saved.bagId)
      const key = `brew:${saved.id}`
      if (checkpoint && bag?.activeStocktakeId === checkpoint.id && !checkpoint.coverage[key] && !checkpoint.relations[key]) {
        const updated = revised(checkpoint, checkpoint)
        updated.relations = { ...checkpoint.relations, [key]: { revision: saved.revision, ...(saved.factId?{factId:saved.factId}:{}), relation: 'excluded' } }
        await db.stocktakes.put(updated)
      }
    }
    await db.brews.put(saved)
    return saved
  })
}

export async function removeBrew(id: string, expected?: Expected): Promise<Brew> {
  const expectedState = expected && { datasetId: expected.datasetId, revision: expected.revision, factId: expected.factId }
  text(id, 'id', true)
  return write(async () => {
    const previous = await db.brews.get(id)
    if (!previous) throw new Error('Brew not found')
    requireExpected(previous, expectedState)
    await requireDataset(previous.datasetId)
    if (previous.deletedAt) return previous
    const saved = revised(previous, previous)
    saved.deletedAt = saved.updatedAt
    await db.brews.put(saved)
    for (const stocktake of await db.stocktakes.toArray()) {
      const key = `brew:${id}`
      if (stocktake.datasetId !== saved.datasetId || !stocktake.relations[key]) continue
      const updated = revised(stocktake, stocktake)
      updated.relations = { ...stocktake.relations }
      delete updated.relations[key]
      await db.stocktakes.put(updated)
    }
    return saved
  })
}

export async function saveAdjustment(adjustment: InventoryAdjustment): Promise<InventoryAdjustment> {
  const input = structuredClone(adjustment)
  integer(input.amountMg, -MAX_MG, MAX_MG, 'amountMg', false)
  text(input.notes, 'notes'); bool(input.lateEntry, 'lateEntry'); nullableId(input.observedStocktakeId, 'observedStocktakeId')
  return write(async () => {
    await requireDataset(input.datasetId)
    const saved = revised(input, await db.adjustments.get(input.id))
    await requireRef(db.bags, input.bagId, input.datasetId)
    if (input.observedStocktakeId) {
      const stocktake = await requireRef(db.stocktakes, input.observedStocktakeId, input.datasetId)
      if (stocktake.bagId !== input.bagId) throw new Error('Observed stocktake bag mismatch')
    }
    await db.adjustments.put(saved)
    return saved
  })
}

export async function createStocktake(bagId: string, absoluteMg: number, notes: string, expected?: Expected): Promise<Stocktake> {
  const expectedState = expected && { datasetId: expected.datasetId, revision: expected.revision, factId: expected.factId }
  integer(absoluteMg, 0, MAX_MG, 'absoluteMg', false); text(notes, 'notes'); text(bagId, 'bagId', true)
  return write(async () => {
    const bag = await db.bags.get(bagId)
    if (!bag || bag.deletedAt) throw new Error('Bag not found')
    requireExpected(bag, expectedState)
    await requireDataset(bag.datasetId)
    const now = new Date().toISOString()
    const stocktake: Stocktake = { id: crypto.randomUUID(), factId: crypto.randomUUID(), datasetId: bag.datasetId, revision: 1, createdAt: now, updatedAt: now, deletedAt: null, bagId, absoluteMg, notes, coverage: {}, relations: {} }
    const brews = await db.brews.where('bagId').equals(bagId).toArray()
    const adjustments = await db.adjustments.where('bagId').equals(bagId).toArray()
    for (const event of inventoryEvents(brews.filter(x => x.datasetId === bag.datasetId), adjustments.filter(x => x.datasetId === bag.datasetId))) {
      if (!event.effective) continue
      if (event.amount !== null) stocktake.coverage[event.key] = { revision: event.revision, ...(event.factId?{factId:event.factId}:{}), amountMg: event.amount }
      else stocktake.relations[event.key] = { revision: event.revision, ...(event.factId?{factId:event.factId}:{}), relation: 'included' }
    }
    await db.stocktakes.add(stocktake)
    await db.bags.put(revised({ ...bag, activeStocktakeId: stocktake.id }, bag))
    return stocktake
  })
}

export async function resolveInventory(stocktakeId: string, key: string, relation: Relation, expected?: Expected, expectedEventRevision?: number, expectedEventFactId?: string): Promise<Stocktake> {
  const expectedState = expected && { datasetId: expected.datasetId, revision: expected.revision, factId: expected.factId }
  if (expectedEventRevision !== undefined) integer(expectedEventRevision, 1, Number.MAX_SAFE_INTEGER, 'expectedEventRevision', false)
  if (!['included', 'excluded'].includes(relation)) throw new Error('Invalid inventory relation')
  const match = /^(brew|adjustment):(.+)$/.exec(key)
  if (!match) throw new Error('Invalid event key')
  return write(async () => {
    const stocktake = await db.stocktakes.get(stocktakeId)
    if (!stocktake || stocktake.deletedAt) throw new Error('Stocktake not found')
    requireExpected(stocktake, expectedState)
    await requireDataset(stocktake.datasetId)
    const bag = await requireRef(db.bags, stocktake.bagId, stocktake.datasetId)
    if (bag.activeStocktakeId !== stocktake.id) throw new Error('Stocktake is no longer current')
    const event = match[1] === 'brew' ? await db.brews.get(match[2]) : await db.adjustments.get(match[2])
    if (!event || event.datasetId !== stocktake.datasetId || (event.bagId !== bag.id && !stocktake.coverage[key] && !stocktake.relations[key])) throw new Error('Event not found in this inventory')
    if (expectedEventRevision !== undefined && event.revision !== expectedEventRevision) throw new Error('Revision conflict: inventory event changed; reload before confirming')
    if (expectedEventFactId !== undefined && event.factId !== expectedEventFactId) throw new Error('Revision conflict: inventory fact changed on another device; reload before confirming')
    const old = stocktake.relations[key]
    if (old?.revision === event.revision && (!old.factId||old.factId===event.factId) && old.relation === relation) return stocktake
    const saved = revised(stocktake, stocktake)
    saved.relations = { ...stocktake.relations, [key]: { revision: event.revision, ...(event.factId?{factId:event.factId}:{}), relation } }
    await db.stocktakes.put(saved)
    return saved
  })
}

function imageMime(bytes: Uint8Array): Attachment['mime'] {
  const starts = (signature: number[]) => signature.every((value, index) => bytes[index] === value)
  if (starts([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]) && bytes.length >= 45 && String.fromCharCode(...bytes.slice(12, 16)) === 'IHDR' && String.fromCharCode(...bytes.slice(-8, -4)) === 'IEND') {
    const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const width = header.getUint32(16), height = header.getUint32(20)
    if (!width || !height || width * height > 40_000_000) throw new Error('Image must have nonzero dimensions and at most 40000000 pixels')
    return 'image/png'
  }
  if (starts([0xff, 0xd8, 0xff]) && bytes.length > 12 && bytes[bytes.length - 2] === 0xff && bytes[bytes.length - 1] === 0xd9) return 'image/jpeg'
  if (String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP' && ['VP8 ', 'VP8L', 'VP8X'].includes(String.fromCharCode(...bytes.slice(12, 16))) && bytes.length >= 25 && new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(4, true) + 8 === bytes.length) return 'image/webp'
  throw new Error('Only actual JPEG, PNG or WebP images are accepted')
}

export async function saveAttachment(ownerType: Attachment['ownerType'], ownerId: string, file: Blob, expected?: Expected): Promise<Attachment> {
  const expectedState = expected && { datasetId: expected.datasetId, revision: expected.revision, factId: expected.factId }
  if (!['bag', 'equipment'].includes(ownerType)) throw new Error('Invalid attachment owner type')
  text(ownerId, 'ownerId', true)
  if (!(file instanceof Blob) || file.size === 0 || file.size > 10 * 1024 * 1024) throw new Error('Image must be nonempty and at most 10 MB')
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Unsupported image media type')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const mime = imageMime(bytes)
  if (mime !== file.type || bytes.length !== file.size) throw new Error('Image media type or size mismatch')
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file)
    try { if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 40_000_000) throw new Error('Image must have nonzero dimensions and at most 40000000 pixels') } finally { bitmap.close() }
  }
  // Hash/decode before opening IndexedDB: external promises must not expire its transaction.
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  const sha256 = Array.from(new Uint8Array(digest), x => x.toString(16).padStart(2, '0')).join('')
  return write(async () => {
    const table = ownerType === 'bag' ? db.bags : db.equipment
    const owner = await table.get(ownerId)
    if (!owner || owner.deletedAt) throw new Error('Save the owner before attaching an image')
    requireExpected(owner, expectedState)
    await requireDataset(owner.datasetId)
    const now = new Date().toISOString()
    const attachment: Attachment = { id: crypto.randomUUID(), factId: crypto.randomUUID(), datasetId: owner.datasetId, revision: 1, createdAt: now, updatedAt: now, deletedAt: null, ownerType, ownerId, mime, size: file.size, sha256, blob: file }
    await db.attachments.add(attachment)
    const savedOwner = revised({ ...owner, attachmentId: attachment.id }, owner)
    if (ownerType === 'bag') await db.bags.put(savedOwner as Bag)
    else await db.equipment.put(savedOwner as Equipment)
    if (owner.attachmentId) await db.attachments.delete(owner.attachmentId)
    return attachment
  })
}
