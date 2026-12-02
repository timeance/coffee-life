import { describe, expect, it } from 'vitest'
import { calendarKey, statistics } from '../src/lib/statistics'
import type { AppData, Bag, Brew, Equipment, Recipe } from '../src/lib/models'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { StatsPage } from '../src/pages/StatsPage'
import { HomePage } from '../src/pages/HomePage'
import { UIContext } from '../src/lib/state'

const meta = { id: 'bag', datasetId: 'dataset', revision: 1, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', deletedAt: null }
const bag = (overrides: Partial<Bag> = {}): Bag => ({ ...meta, coffeeId: 'coffee', name: 'Coffee', initialMg: 100000, priceMinor: 1000, currency: 'CNY', purchaseDate: '2026-12-01', roastDate: null, openDate: null, channel: '', storage: '', restDays: null, drinkDays: null, archived: false, favorite: false, attachmentId: null, activeStocktakeId: null, ...overrides })
const brew = (overrides: Partial<Brew> = {}): Brew => ({ ...meta, id: 'brew', bagId: 'bag', method: 'espresso', equipmentIds: [], gearSetId: null, recipeId: null, state: 'saved', outcome: 'normal', occurredAt: '2026-12-01T10:00:00+08:00', timeZone: 'Asia/Hong_Kong', lateEntry: false, observedStocktakeId: null, target: {}, settings: {}, actual: { doseMg: 10000 }, equipmentSnapshot: [], recipeSnapshot: null, fieldSnapshots: [], ratingHalf: null, sensory: {}, tags: [], defects: [], notes: '', nextTry: '', favorite: false, ...overrides })
const equipment = (overrides: Partial<Equipment> = {}): Equipment => ({ ...meta, id: 'grinder', name: 'Grinder', kind: 'grinder', brand: '', model: '', purchaseDate: null, priceMinor: null, currency: 'CNY', notes: '', attachmentId: null, archived: true, defaults: {}, hiddenFields: [], fieldOrder: [], ...overrides })
const recipe = (overrides: Partial<Recipe> = {}): Recipe => ({ ...meta, id: 'recipe', name: 'Recipe', method: 'espresso', target: {}, settings: {}, equipmentIds: [], coffeeId: null, scope: 'general', roast: '', process: '', notes: '', steps: '', favorite: false, isDefault: false, archived: true, ...overrides })
const data = (overrides: Partial<AppData> = {}): AppData => ({ coffees: [], bags: [bag()], brews: [], recipes: [], equipment: [], gearSets: [], adjustments: [], stocktakes: [], attachments: [], settings: [], ...overrides })
const now = new Date('2026-12-02T10:00:00Z')
const summarize = (value: AppData) => statistics(value, now, 'Asia/Hong_Kong')

describe('local calendar boundaries', () => {
  it('respects east/west timezone boundaries rather than timestamp slices', () => {
    expect(calendarKey('2026-11-30T16:30:00Z', 'Asia/Hong_Kong')).toBe('2026-12-01')
    expect(calendarKey('2026-12-01T02:30:00Z', 'America/Los_Angeles')).toBe('2026-11-30')
    const result = summarize(data({ brews: [brew({ occurredAt: '2026-11-30T16:30:00Z' }), brew({ id: 'west', occurredAt: '2026-12-01T02:30:00Z', timeZone: 'America/Los_Angeles' })] }))
    expect(result.month.cups).toBe(1)
    expect(result.week.cups).toBe(2)
  })
  it('uses the occurrence and stored timezone, not created/edited dates', () => {
    const result = summarize(data({ brews: [brew({ occurredAt: '2026-11-01T08:00:00Z', createdAt: '2026-12-02T10:00:00Z', updatedAt: '2026-12-02T10:00:00Z' })] }))
    expect(result.month.attempts).toBe(0)
    expect(result.year.attempts).toBe(1)
  })
  it('keeps Monday-week boundaries correct across the year', () => {
    const result = statistics(data({ brews: [
      brew({ id: 'sunday', occurredAt: '2026-12-27T15:59:59Z' }),
      brew({ id: 'monday', occurredAt: '2026-12-27T16:00:00Z' }),
      brew({ id: 'new-year', occurredAt: '2026-12-31T16:00:00Z' }),
      brew({ id: 'next-week', occurredAt: '2027-01-03T16:00:00Z' }),
    ] }), new Date('2027-01-01T00:00:00Z'), 'Asia/Hong_Kong')
    expect(result.weekStart).toBe('2026-12-28')
    expect(result.weekEnd).toBe('2027-01-04')
    expect(result.week.cups).toBe(2)
    expect(result.month.cups).toBe(2)
    expect(result.year.cups).toBe(2)
  })
  it('handles DST transitions as calendar days, not 24-hour buckets', () => {
    const result = statistics(data({ brews: [
      brew({ id: 'pre', occurredAt: '2026-11-01T08:30:00Z', timeZone: 'America/Los_Angeles' }),
      brew({ id: 'post', occurredAt: '2026-11-01T09:30:00Z', timeZone: 'America/Los_Angeles' }),
    ] }), new Date('2026-11-01T10:00:00Z'), 'America/Los_Angeles')
    expect(result.month.cups).toBe(2)
    expect(result.week.cups).toBe(2)
  })
  it('keeps date-only purchases in their calendar month across timezones', () => {
    const input = data({ bags: [bag({ purchaseDate: '2026-12-01' }), bag({ id: 'nov', purchaseDate: '2026-11-30' })] })
    const result = statistics(input, new Date('2026-12-01T00:30:00+14:00'), 'Pacific/Kiritimati')
    expect(result.month.purchases[0].knownMinor).toBe(1000)
    expect(result.year.purchases[0].knownMinor).toBe(2000)
  })
})

describe('honest amounts and denominators', () => {
  it('counts failed/dial-in consumption, excluding drafts/deleted from everything', () => {
    const result = summarize(data({ brews: [brew({ ratingHalf: 9 }), brew({ id: 'failed', outcome: 'failed', ratingHalf: 2 }), brew({ id: 'dial', outcome: 'dial_in', ratingHalf: 10 }), brew({ id: 'draft', state: 'draft', ratingHalf: 10 }), brew({ id: 'deleted', deletedAt: meta.createdAt, ratingHalf: 10 }), brew({ id: 'unrated' })] }))
    expect(result.month).toMatchObject({ cups: 2, attempts: 4, consumedMg: 40000, ratedCount: 1, mean: 4.5 })
    expect(result.month.consumption[0]).toMatchObject({ knownMinor: 400, knownCount: 4, normalKnownCount: 2, normalKnownMinor: 200 })
    expect(result.month.purchases[0].knownMinor).toBe(1000)
  })
  it('distinguishes missing doses/prices/weights from real zero', () => {
    const result = summarize(data({ bags: [bag({ priceMinor: 0 }), bag({ id: 'unknown-price', priceMinor: null }), bag({ id: 'unknown-weight', initialMg: null }), bag({ id: 'zero-weight', initialMg: 0 })], brews: [
      brew({ actual: { doseMg: 0 }, outcome: 'failed' }), brew({ id: 'dose-unknown', actual: {} }),
      brew({ id: 'price-unknown', bagId: 'unknown-price' }), brew({ id: 'weight-unknown', bagId: 'unknown-weight' }), brew({ id: 'weight-zero', bagId: 'zero-weight' }),
    ] }))
    expect(result.month).toMatchObject({ consumedMg: 30000, unknownDoseCount: 1, mean: null })
    expect(result.month.consumption[0]).toMatchObject({ knownMinor: 0, knownCount: 1, unknownCount: 4 })
    expect(result.month.purchases[0]).toMatchObject({ knownMinor: 2000, knownCount: 3, unknownCount: 1 })
  })
  it('never adds different currencies, including zero and three decimal currencies', () => {
    const result = summarize(data({ bags: [bag(), bag({ id: 'usd', currency: 'USD', priceMinor: 2000 }), bag({ id: 'jpy', currency: 'JPY', priceMinor: 3000 }), bag({ id: 'kwd', currency: 'KWD', priceMinor: 4000 })], brews: [brew(), brew({ id: 'usd', bagId: 'usd' }), brew({ id: 'jpy', bagId: 'jpy' }), brew({ id: 'kwd', bagId: 'kwd' })] }))
    expect(result.month.purchases.map(r => [r.currency, r.knownMinor])).toEqual([['CNY', 1000], ['JPY', 3000], ['KWD', 4000], ['USD', 2000]])
    expect(result.month.consumption.map(r => [r.currency, r.knownMinor])).toEqual([['CNY', 100], ['JPY', 300], ['KWD', 400], ['USD', 200]])
  })
  it('accumulates fractional minor units before display rounding', () => {
    const result = summarize(data({ bags: [bag({ initialMg: 3, priceMinor: 1 })], brews: Array.from({ length: 3 }, (_, i) => brew({ id: String(i), actual: { doseMg: 1 } })) }))
    expect(result.month.consumption[0].knownMinor).toBeCloseTo(1, 14)
  })
  it('reports unpriced consumption and undated purchases separately', () => {
    const result = summarize(data({ bags: [bag({ purchaseDate: null, priceMinor: null })], brews: [brew(), brew({ id: 'missing-bag', bagId: 'missing' })] }))
    expect(result.month.purchases).toEqual([])
    expect(result.undatedPurchases).toBe(1)
    expect(result.all.purchases[0].unknownCount).toBe(1)
    expect(result.month.consumption.map(r => [r.currency, r.unknownCount])).toEqual([['CNY', 1], ['UNKNOWN', 1]])
  })
})

describe('equipment and recipe history', () => {
  it('includes archived bags, devices and recipes; averages only rated normal brews', () => {
    const input = data({ bags: [bag({ archived: true })], equipment: [equipment()], recipes: [recipe()], brews: [
      brew({ equipmentIds: ['grinder', 'grinder'], recipeId: 'recipe', ratingHalf: 7 }),
      brew({ id: 'unrated', equipmentIds: ['grinder'], recipeId: 'recipe' }),
      brew({ id: 'fail', equipmentIds: ['grinder'], recipeId: 'recipe', outcome: 'failed', ratingHalf: 10 }),
      brew({ id: 'dial', equipmentIds: ['grinder'], recipeId: 'recipe', outcome: 'dial_in', ratingHalf: 2 }),
      brew({ id: 'draft', state: 'draft', equipmentIds: ['grinder'], recipeId: 'recipe' }),
    ] })
    const before = structuredClone(input)
    const result = summarize(input)
    expect(result.equipment[0]).toMatchObject({ uses: 4, success: 2, ratedCount: 1, mean: 3.5 })
    expect(result.recipes[0]).toMatchObject({ uses: 4, success: 2, ratedCount: 1, mean: 3.5 })
    expect(result.month.purchases[0].knownMinor).toBe(1000)
    expect(input).toEqual(before)
  })
  it('uses historical names for deleted equipment/recipes without discarding history', () => {
    const result = summarize(data({ equipment: [equipment({ deletedAt: meta.createdAt })], recipes: [], brews: [brew({ equipmentIds: ['grinder'], equipmentSnapshot: [equipment({ name: 'Old grinder' })], recipeId: 'recipe', recipeSnapshot: recipe({ name: 'Old plan' }) })] }))
    expect(result.equipment[0]).toMatchObject({ name: 'Old grinder', uses: 1, mean: null })
    expect(result.recipes[0]).toMatchObject({ name: 'Old plan', uses: 1, mean: null })
  })
  it('leaves empty averages unknown and shows unassigned usage explicitly', () => {
    const empty = summarize(data({ equipment: [equipment()], recipes: [recipe()] }))
    expect(empty.month.mean).toBeNull()
    expect(empty.equipment[0]).toMatchObject({ uses: 0, mean: null })
    const result = summarize(data({ brews: [brew()] }))
    expect(result.equipment[0]).toMatchObject({ id: null, uses: 1, success: 1 })
    expect(result.recipes[0]).toMatchObject({ id: null, uses: 1, success: 1 })
  })
})

describe('bilingual page rendering without a browser', () => {
  it.each(['zh', 'en'] as const)('renders empty home/statistics states in %s', lang => {
    for (const Page of [HomePage, StatsPage]) {
      const html = renderToStaticMarkup(createElement(UIContext.Provider, { value: { lang, tx: (zh, en) => lang === 'zh' ? zh : en, notify: () => {}, navigate: () => {} } }, createElement(Page, { data: data({ bags: [] }), onBrew: () => {} })))
      expect(html).toContain(lang === 'zh' ? '开始冲煮' : 'Start a brew')
      expect(html).not.toContain('NaN')
      expect(html).not.toContain('undefined')
      expect(html).not.toContain('Infinity')
    }
  })
})
