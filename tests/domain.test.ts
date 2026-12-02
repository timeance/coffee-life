import { describe, expect, it } from 'vitest'
import { inventory, parseScaled, unitCost, validateBag, validateBrew, validateParams } from '../src/lib/domain'
import { fields } from '../src/lib/fields'
import type { Bag, Brew, InventoryAdjustment, Stocktake } from '../src/lib/models'

const meta = { id: 'bag', datasetId: 'dataset', revision: 1, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', deletedAt: null }
const bag = (overrides: Partial<Bag> = {}): Bag => ({ ...meta, coffeeId: '', name: 'Coffee', initialMg: 100_000, priceMinor: 1234, currency: 'CNY', purchaseDate: null, roastDate: null, openDate: null, channel: '', storage: '', restDays: null, drinkDays: null, archived: false, favorite: false, attachmentId: null, activeStocktakeId: null, ...overrides })
const brew = (overrides: Partial<Brew> = {}): Brew => ({ ...meta, id: 'brew', bagId: 'bag', method: 'espresso', equipmentIds: [], gearSetId: null, recipeId: null, state: 'saved', outcome: 'normal', occurredAt: '2026-12-01T10:00:00+08:00', timeZone: 'Asia/Hong_Kong', lateEntry: false, observedStocktakeId: null, target: {}, settings: {}, actual: { doseMg: 7000 }, equipmentSnapshot: [], recipeSnapshot: null, fieldSnapshots: [], ratingHalf: null, sensory: {}, tags: [], defects: [], notes: '', nextTry: '', favorite: false, ...overrides })
const adjustment = (overrides: Partial<InventoryAdjustment> = {}): InventoryAdjustment => ({ ...meta, id: 'adjustment', bagId: 'bag', amountMg: 2000, notes: '', lateEntry: false, observedStocktakeId: null, ...overrides })
const checkpoint = (overrides: Partial<Stocktake> = {}): Stocktake => ({ ...meta, id: 'stocktake', bagId: 'bag', absoluteMg: 75_000, notes: '', coverage: { 'brew:brew': { revision: 1, amountMg: -7000 } }, relations: {}, ...overrides })

describe('exact decimal parsing and cost', () => {
  it('keeps blanks unknown, zero real, and exact storage units', () => {
    expect(parseScaled('', 1000, 0, 1e9)).toBeNull()
    expect(parseScaled(' 0.000 ', 1000, 0, 1e9)).toBe(0)
    expect(parseScaled('1.001', 1000, 0, 1e9)).toBe(1001)
    expect(parseScaled('-100.0', 10, -1000, 3000)).toBe(-1000)
    expect(parseScaled('9007199254740.991', 1000, 0, Number.MAX_SAFE_INTEGER)).toBe(Number.MAX_SAFE_INTEGER)
  })
  it.each(['1.0001', '1.0000', '1e3', 'NaN', 'Infinity', '1,000', '1 2', '.1', '1.', '--1', '0x10'])('rejects unsupported or overprecise decimal %s', value => {
    expect(() => parseScaled(value, 1000, 0, 1e9)).toThrow()
  })
  it('rejects out-of-range values and invalid scale', () => {
    expect(() => parseScaled('1000000.001', 1000, 0, 1e9)).toThrow()
    expect(() => parseScaled('-0.001', 1000, 0, 1e9)).toThrow()
    expect(() => parseScaled('1', 3, 0, 10)).toThrow()
    expect(() => parseScaled('9007199254740.992', 1000, 0, Number.MAX_SAFE_INTEGER)).toThrow()
  })
  it('returns fractional minor units without rounding each brew', () => {
    expect(unitCost(bag({ initialMg: 3, priceMinor: 1 }), 1)).toBeCloseTo(1 / 3, 15)
    expect(unitCost(bag({ initialMg: 1e9, priceMinor: 1e12 }), 999_999_999)).toBe(999_999_999_000)
    expect(unitCost(bag(), 0)).toBe(0)
    expect(unitCost(bag({ priceMinor: 0 }), 7000)).toBe(0)
    expect(unitCost(bag({ priceMinor: null }), 7000)).toBeNull()
    expect(unitCost(bag({ initialMg: 0 }), 7000)).toBeNull()
    expect(unitCost(bag(), null)).toBeNull()
    expect(() => unitCost(bag({ initialMg: 1, priceMinor: 1e12 }), 1e9)).toThrow()
  })
})

describe('domain validation', () => {
  it('validates every numeric preset against its shared definition', () => {
    for (const field of fields.filter(x => !x.text)) {
      expect(() => validateParams({ [field.key]: field.min })).not.toThrow()
      expect(() => validateParams({ [field.key]: field.max })).not.toThrow()
      expect(() => validateParams({ [field.key]: null })).not.toThrow()
      for (const value of [field.min - 1, field.max + 1, 0.1, NaN, Infinity, '0']) expect(() => validateParams({ [field.key]: value })).toThrow()
    }
    expect(() => validateParams({ grind: '2.5 turns' })).not.toThrow()
    expect(() => validateParams({ grind: 2.5 })).toThrow()
    expect(() => validateParams({ madeUpMg: 1 })).toThrow()
  })
  it('accepts missing and real zero data, and draft without bag', () => {
    expect(() => validateBag(bag({ name: '', initialMg: null, priceMinor: null }))).not.toThrow()
    expect(() => validateBag(bag({ initialMg: null, priceMinor: null }))).not.toThrow()
    expect(() => validateBag(bag({ initialMg: 0, priceMinor: 0, roastDate: '2024-02-29' }))).not.toThrow()
    expect(() => validateBrew(brew({ state: 'draft', bagId: '', actual: { doseMg: null, yieldMg: 0 }, sensory: { acidity: null } }))).not.toThrow()
    expect(() => validateBrew(brew({ outcome: 'failed', actual: { doseMg: 0, yieldMg: 0 } }))).not.toThrow()
  })
  it('rejects invalid dates, timestamps, ratings, sensory and mark order', () => {
    for (const date of ['2026-02-29', '2026-04-31', '0000-01-01', '2026-1-01']) expect(() => validateBag(bag({ roastDate: date }))).toThrow()
    expect(() => validateBrew(brew({ bagId: '' }))).toThrow()
    for (const value of [0, 1, 10.1, 11, NaN]) expect(() => validateBrew(brew({ ratingHalf: value }))).toThrow()
    expect(() => validateBrew(brew({ sensory: { acidity: 0 } }))).toThrow()
    expect(() => validateBrew(brew({ occurredAt: '2026-02-30T00:00:00Z' }))).toThrow()
    expect(() => validateBrew(brew({ occurredAt: '2026-12-01T24:00:00Z' }))).toThrow()
    expect(() => validateBrew(brew({ occurredAt: '2026-12-01T10:00:00' }))).toThrow()
    expect(() => validateBrew(brew({ timeZone: 'Made/Up' }))).toThrow()
    expect(() => validateBrew(brew({ actual: { firstDropMs: 100, continuousMs: 50 } }))).toThrow()
    expect(() => validateBrew(brew({ actual: { firstDropMs: 100, durationMs: 99 } }))).toThrow()
  })
})

describe('inventory facts and checkpoints', () => {
  it('tracks the A03 consumption example without treating drafts or reviews as new consumption', () => {
    const normal = brew()
    const failed = brew({ id: 'failed', outcome: 'failed', actual: { doseMg: 14000 } })
    const dial = brew({ id: 'dial', outcome: 'dial_in', actual: { doseMg: 3000 } })
    const draft = brew({ id: 'draft', state: 'draft', actual: { doseMg: 20000 } })
    expect(inventory(bag(), [normal, failed, dial, draft], [], []).balanceMg).toBe(76000)
    const reviewed = { ...normal, revision: 2, notes: 'Good', nextTry: 'Grind finer', favorite: true }
    expect(inventory(bag(), [reviewed, failed, dial, draft], [], []).balanceMg).toBe(76000)
    const edited = { ...reviewed, revision: 3, actual: { doseMg: 8000 } }
    expect(inventory(bag(), [normal, reviewed, edited, failed, dial, draft], [], []).balanceMg).toBe(75000)
    expect(inventory(bag(), [edited, { ...edited, revision: 4, deletedAt: meta.updatedAt }, failed, dial, draft], [], []).balanceMg).toBe(83000)
  })
  it('retains covered consumption on nonconsumptive edits without ignoring stale explicit decisions', () => {
    const b = bag({ activeStocktakeId: 'stocktake' })
    const reviewed = brew({ revision: 2, notes: 'New tasting note', ratingHalf: 9 })
    expect(inventory(b, [reviewed], [], [checkpoint()])).toMatchObject({ balanceMg: 75000, uncertain: [] })
    const explicitlyExcluded = checkpoint({ relations: { 'brew:brew': { revision: 1, relation: 'excluded' } } })
    expect(inventory(b, [brew()], [], [explicitlyExcluded])).toMatchObject({ balanceMg: 68000, uncertain: [] })
    expect(inventory(b, [reviewed], [], [explicitlyExcluded])).toMatchObject({ balanceMg: 75000, uncertain: [{ key: 'brew:brew', revision: 2 }] })
  })
  it('counts each stable brew once, including failure/dial-in but excluding drafts and tombstones', () => {
    expect(inventory(bag(), [brew(), brew()], [], []).balanceMg).toBe(93_000)
    expect(inventory(bag(), [brew({ actual: { doseMg: 8000 }, revision: 2 })], [], []).balanceMg).toBe(92_000)
    expect(inventory(bag(), [brew({ revision: 3, deletedAt: meta.updatedAt })], [], []).balanceMg).toBe(100_000)
    for (const outcome of ['failed', 'dial_in'] as const) expect(inventory(bag(), [brew({ outcome })], [], []).balanceMg).toBe(93_000)
    expect(inventory(bag(), [brew({ state: 'draft' })], [adjustment()], []).balanceMg).toBe(102_000)
    expect(inventory(bag(), [], [adjustment({ deletedAt: meta.updatedAt })], []).balanceMg).toBe(100_000)
  })
  it('preserves negative balances and unknown initial/dose', () => {
    expect(inventory(bag({ initialMg: 0 }), [brew()], [], [])).toMatchObject({ balanceMg: -7000, negative: true })
    expect(inventory(bag({ initialMg: null }), [], [], []).balanceMg).toBeNull()
    expect(inventory(bag(), [brew({ actual: { doseMg: null } })], [], []).balanceMg).toBeNull()
    expect(inventory(bag(), [brew({ actual: { doseMg: 0 } })], [], []).balanceMg).toBe(100_000)
  })
  it('uses the active absolute stocktake, never subtracts repeated same-value calibrations', () => {
    const latest = checkpoint({ id: 'latest', createdAt: '2026-01-01T00:00:00Z' })
    expect(inventory(bag({ initialMg: null, activeStocktakeId: 'latest' }), [brew()], [], [checkpoint(), latest])).toMatchObject({ balanceMg: 75_000, uncertain: [] })
    expect(() => inventory(bag({ activeStocktakeId: 'missing' }), [], [], [])).toThrow()
  })
  it('automatically excludes only newly observed, non-backfilled events', () => {
    const b = bag({ activeStocktakeId: 'stocktake' })
    const next = brew({ id: 'next', actual: { doseMg: 15000 }, observedStocktakeId: 'stocktake' })
    expect(inventory(b, [brew(), next], [], [checkpoint()])).toMatchObject({ balanceMg: 60_000, uncertain: [] })
    expect(inventory(b, [brew(), next], [adjustment({ observedStocktakeId: 'stocktake' })], [checkpoint()]).balanceMg).toBe(62_000)
    for (const changed of [next, { ...next, lateEntry: true }, { ...next, revision: 2 }]) {
      const row = changed === next ? { ...changed, observedStocktakeId: null } : changed
      expect(inventory(b, [brew(), row], [], [checkpoint()])).toMatchObject({ balanceMg: 75_000, uncertain: [{ key: 'brew:next' }] })
    }
  })
  it('retains calibrated balance on covered edits, deletes, moved bags and absent coverage rows', () => {
    const b = bag({ activeStocktakeId: 'stocktake' })
    for (const edited of [brew({ revision: 2, actual: { doseMg: 8000 } }), brew({ revision: 2, deletedAt: meta.updatedAt }), brew({ revision: 2, bagId: 'other' }), brew({ revision: 2, state: 'draft' })]) {
      expect(inventory(b, [edited], [], [checkpoint()])).toMatchObject({ balanceMg: 75_000, uncertain: [{ key: 'brew:brew', revision: 2 }] })
    }
    expect(inventory(b, [], [], [checkpoint()])).toMatchObject({ balanceMg: 75_000, uncertain: [{ key: 'brew:brew', revision: -1 }] })
  })
  it('binds explicit resolutions to exact revisions for both event types', () => {
    const b = bag({ activeStocktakeId: 'stocktake' })
    const edited = brew({ revision: 2, actual: { doseMg: 8000 } })
    const take = checkpoint({ relations: { 'brew:brew': { revision: 2, relation: 'included' }, 'adjustment:adjustment': { revision: 1, relation: 'excluded' } } })
    expect(inventory(b, [edited], [adjustment()], [take])).toMatchObject({ balanceMg: 77_000, uncertain: [] })
    expect(inventory(b, [{ ...edited, revision: 3 }], [], [take]).uncertain).toHaveLength(1)
    expect(inventory(b, [edited], [], [{ ...take, relations: { 'brew:brew': { revision: 2, relation: 'excluded' } } }]).balanceMg).toBe(67_000)
    const coveredAdjustment = checkpoint({ coverage: { 'adjustment:adjustment': { revision: 1, amountMg: 2000 } } })
    expect(inventory(b, [], [adjustment({ revision: 2, amountMg: 3000 })], [coveredAdjustment])).toMatchObject({ balanceMg: 75_000, uncertain: [{ key: 'adjustment:adjustment' }] })
    expect(inventory(b, [], [], [coveredAdjustment]).uncertain).toHaveLength(1)
  })
  it('ignores foreign datasets', () => {
    expect(inventory(bag(), [brew({ datasetId: 'foreign' })], [adjustment({ datasetId: 'foreign' })], []).balanceMg).toBe(100_000)
  })
})
