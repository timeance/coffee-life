import type { Bag, Brew, InventoryAdjustment, InventoryResult, ParamMap, Stocktake } from './models'
import { fields, sensoryFields } from './fields'

export const MAX_MG = 1_000_000_000
export const MAX_MONEY = 1_000_000_000_000

/** scale is the storage multiplier (g -> mg: 1000), bounds are storage units. */
export function parseScaled(input: string, scale: number, min: number, max: number): number | null {
  if (typeof input !== 'string') throw new Error('Expected decimal text')
  if (!Number.isSafeInteger(scale) || scale < 1 || !/^10*$/.test(String(scale))) throw new Error('Invalid scale')
  if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || min > max) throw new Error('Invalid bounds')
  const text = input.trim()
  if (!text) return null
  if (!/^[+-]?\d+(?:\.\d+)?$/.test(text)) throw new Error('Invalid decimal')
  const digits = String(scale).length - 1
  const [whole, fraction = ''] = text.replace(/^[+-]/, '').split('.')
  if (fraction.length > digits) throw new Error('Decimal precision exceeded')
  const value = (BigInt(whole) * BigInt(scale) + BigInt(fraction.padEnd(digits, '0') || '0')) * (text[0] === '-' ? -1n : 1n)
  if (value < BigInt(min) || value > BigInt(max)) throw new Error('Value out of range')
  return Number(value)
}

export function integer(value: unknown, min: number, max: number, name: string, nullable = true): asserts value is number | null {
  if (value === null && nullable) return
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) throw new Error(`${name}: invalid integer or range`)
}

export function calendarDate(value: unknown, name: string, nullable = true): void {
  if (value === null && nullable) return
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) throw new Error(`${name}: invalid date`)
  const date = new Date(`${value}T00:00:00Z`)
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new Error(`${name}: invalid date`)
}

export function instant(value: unknown, name: string): void {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) throw new Error(`${name}: ISO timestamp with offset required`)
  calendarDate(value.slice(0, 10), name, false)
  const hour = Number(value.slice(11, 13)), minute = Number(value.slice(14, 16)), second = Number(value.slice(17, 19))
  const offset = /([+-])(\d{2}):(\d{2})$/.exec(value)
  if (hour > 23 || minute > 59 || second > 59 || (offset && (Number(offset[2]) > 23 || Number(offset[3]) > 59)) || !Number.isFinite(Date.parse(value))) throw new Error(`${name}: invalid timestamp`)
}

export function currency(value: unknown): void {
  if (typeof value !== 'string' || !/^[A-Z]{3}$/.test(value)) throw new Error('Invalid currency')
}

export function validateParams(params: ParamMap): void {
  if (!params || typeof params !== 'object' || Array.isArray(params)) throw new Error('Invalid parameters')
  for (const [key, value] of Object.entries(params)) {
    const field = fields.find(x => x.key === key)
    if (!field) throw new Error(`${key}: unknown parameter`)
    if (value === null) continue
    if (field.text) {
      if (typeof value !== 'string' || value.length > 20000) throw new Error(`${key}: text required (maximum 20000 characters)`)
    } else integer(value, field.min, field.max, key, false)
  }
}

export function validateBag(bag: Bag): void {
  if (!bag || typeof bag.name !== 'string') throw new Error('Invalid bag label')
  integer(bag.initialMg, 0, MAX_MG, 'initialMg')
  integer(bag.priceMinor, 0, MAX_MONEY, 'priceMinor')
  integer(bag.restDays, 0, 365_000, 'restDays')
  integer(bag.drinkDays, 0, 365_000, 'drinkDays')
  currency(bag.currency)
  calendarDate(bag.purchaseDate, 'purchaseDate')
  calendarDate(bag.roastDate, 'roastDate')
  calendarDate(bag.openDate, 'openDate')
}

export function validateBrew(brew: Brew): void {
  if (!['draft', 'saved'].includes(brew.state)) throw new Error('Invalid brew state')
  if (!['pour_over', 'espresso'].includes(brew.method)) throw new Error('Invalid method')
  if (!['normal', 'failed', 'dial_in'].includes(brew.outcome)) throw new Error('Invalid outcome')
  if (typeof brew.bagId !== 'string' || (brew.state === 'saved' && !brew.bagId)) throw new Error('Saved brew requires a bag')
  if (typeof brew.lateEntry !== 'boolean') throw new Error('Invalid lateEntry')
  instant(brew.occurredAt, 'occurredAt')
  try { new Intl.DateTimeFormat('en', { timeZone: brew.timeZone }).format() } catch { throw new Error('Invalid time zone') }
  if (typeof brew.timeZone !== 'string' || !brew.timeZone) throw new Error('Time zone required')
  integer(brew.ratingHalf, 2, 10, 'ratingHalf')
  if (!brew.sensory || typeof brew.sensory !== 'object' || Array.isArray(brew.sensory)) throw new Error('Invalid sensory')
  for (const [key, value] of Object.entries(brew.sensory)) {
    if (!sensoryFields.some(x => x[0] === key)) throw new Error('Unknown sensory field')
    integer(value, 1, 5, key)
  }
  validateParams(brew.target)
  validateParams(brew.settings)
  validateParams(brew.actual)
  const first = brew.actual.firstDropMs, continuous = brew.actual.continuousMs, total = brew.actual.durationMs
  if (typeof first === 'number' && typeof continuous === 'number' && first > continuous) throw new Error('First drop must precede continuous flow')
  for (const mark of [first, continuous]) if (typeof mark === 'number' && typeof total === 'number' && mark > total) throw new Error('Mark exceeds total duration')
}

/** Minor currency units, without per-brew rounding; round only for display. */
export function unitCost(bag: Bag, doseMg: number | null): number | null {
  integer(bag.priceMinor, 0, MAX_MONEY, 'priceMinor')
  integer(bag.initialMg, 0, MAX_MG, 'initialMg')
  integer(doseMg, 0, MAX_MG, 'doseMg')
  if (bag.priceMinor === null || bag.initialMg === null || bag.initialMg === 0 || doseMg === null) return null
  const denominator = BigInt(bag.initialMg)
  const numerator = BigInt(bag.priceMinor) * BigInt(doseMg)
  const whole = numerator / denominator
  if (whole > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Cost exceeds safe integer')
  return Number(whole) + Number(numerator % denominator) / Number(denominator)
}

interface Event { key: string; label: string; revision: number; factId?: string; amount: number | null; effective: boolean; bagId: string; lateEntry: boolean; observedStocktakeId: string | null }

export function inventoryEvents(brews: Brew[], adjustments: InventoryAdjustment[]): Event[] {
  const events = new Map<string, Event>()
  for (const brew of brews) {
    const effective = !brew.deletedAt && brew.state === 'saved'
    const dose = brew.actual.doseMg
    if (dose !== undefined) integer(dose, 0, MAX_MG, 'doseMg')
    const event: Event = { key: `brew:${brew.id}`, label: brew.notes || brew.occurredAt, revision: brew.revision, factId: brew.factId, amount: effective ? (dose == null ? null : -Number(dose)) : 0, effective, bagId: brew.bagId, lateEntry: brew.lateEntry, observedStocktakeId: brew.observedStocktakeId }
    if (!events.has(event.key) || events.get(event.key)!.revision < event.revision) events.set(event.key, event)
  }
  for (const adjustment of adjustments) {
    integer(adjustment.amountMg, -MAX_MG, MAX_MG, 'amountMg', false)
    const effective = !adjustment.deletedAt
    const event: Event = { key: `adjustment:${adjustment.id}`, label: adjustment.notes || adjustment.id, revision: adjustment.revision, factId: adjustment.factId, amount: effective ? adjustment.amountMg : 0, effective, bagId: adjustment.bagId, lateEntry: adjustment.lateEntry, observedStocktakeId: adjustment.observedStocktakeId }
    if (!events.has(event.key) || events.get(event.key)!.revision < event.revision) events.set(event.key, event)
  }
  return [...events.values()]
}

export function inventory(bag: Bag, brews: Brew[], adjustments: InventoryAdjustment[], stocktakes: Stocktake[]): InventoryResult {
  integer(bag.initialMg, 0, MAX_MG, 'initialMg')
  const events = inventoryEvents(brews.filter(x => x.datasetId === bag.datasetId), adjustments.filter(x => x.datasetId === bag.datasetId))
  const checkpoint = bag.activeStocktakeId ? stocktakes.find(x => x.id === bag.activeStocktakeId && x.bagId === bag.id && x.datasetId === bag.datasetId && !x.deletedAt) : undefined
  if (bag.activeStocktakeId && !checkpoint) throw new Error('Active stocktake missing')
  if (checkpoint) integer(checkpoint.absoluteMg, 0, MAX_MG, 'absoluteMg', false)
  let balance: bigint | null = checkpoint ? BigInt(checkpoint.absoluteMg) : bag.initialMg === null ? null : BigInt(bag.initialMg)
  const uncertain: InventoryResult['uncertain'] = []
  const seen = new Set<string>()
  for (const event of events) {
    const covered = checkpoint?.coverage[event.key]
    const resolved = checkpoint?.relations[event.key]
    if (event.bagId !== bag.id && !covered && !resolved) continue
    seen.add(event.key)
    const amount = event.bagId === bag.id ? event.amount : 0
    if (!checkpoint) {
      if (!event.effective) continue
      balance = amount === null || balance === null ? null : balance + BigInt(amount)
      continue
    }
    let relation: 'included' | 'excluded' | undefined
    if (resolved?.revision === event.revision && (!resolved.factId || resolved.factId === event.factId)) relation = resolved.relation
    else if (!resolved && covered && covered.amountMg === amount && event.effective && event.bagId === bag.id) relation = 'included'
    // Only a new event observed after this checkpoint carries automatic exclusion evidence.
    else if (!covered && !resolved && event.effective && event.revision === 1 && !event.lateEntry && event.observedStocktakeId === checkpoint.id) relation = 'excluded'
    else if (!covered && !resolved && !event.effective) continue
    if (relation === 'excluded') balance = amount === null || balance === null ? null : balance + BigInt(amount)
    else if (!relation) {
      if (amount === null) balance = null
      // A tombstone retains the previously covered amount as useful evidence.
      const evidence = amount === null ? covered?.amountMg : (!event.effective || event.bagId !== bag.id) && covered ? covered.amountMg : amount
      // The result model has no nullable uncertain amount. Missing doses make the
      // balance unknown; never invent a zero-valued consumption for that row.
      if (evidence !== undefined) uncertain.push({ key: event.key, label: event.label, amountMg: evidence, revision: event.revision, ...(event.factId?{factId:event.factId}:{}) })
    }
  }
  if (checkpoint) for (const [key, covered] of Object.entries(checkpoint.coverage)) {
    if (!seen.has(key)) {
      // Active-only callers omit tombstones. A deletion resolution is bound to
      // its newer tombstone revision; removeBrew invalidates earlier resolutions.
      if ((checkpoint.relations[key]?.revision ?? -1) > covered.revision) continue
      uncertain.push({ key, label: key, amountMg: covered.amountMg, revision: -1 })
    }
  }
  if (balance !== null && (balance > BigInt(Number.MAX_SAFE_INTEGER) || balance < BigInt(Number.MIN_SAFE_INTEGER))) throw new Error('Inventory exceeds safe integer')
  return { balanceMg: balance === null ? null : Number(balance), uncertain, negative: balance !== null && balance < 0n }
}
