import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { advisorContext, advisorParameters, advisorRecipe, parseAdvisorDraft, requestAdvice, type AdvisorDraft, type AdvisorSelection } from '../src/lib/advisor'
import { clearAISettings, requestTextJSON, saveAISettings } from '../src/lib/ai'
import { db, entity } from '../src/lib/db'
import { saveBag, saveBrew, saveCoffee, saveEquipment, saveRecipe } from '../src/lib/repository'
import type { AISettings, AppData, Bag, Brew, Coffee, Equipment, Recipe } from '../src/lib/models'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { AdvisorPage } from '../src/pages/AdvisorPage'
import { UIContext } from '../src/lib/state'

const meta = { id: 'bag', datasetId: 'dataset', revision: 1, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', deletedAt: null }
const bag = (overrides: Partial<Bag> = {}): Bag => ({ ...meta, coffeeId: 'coffee', name: 'Selected bag', initialMg: 100000, priceMinor: 1000, currency: 'CNY', purchaseDate: '2026-12-01', roastDate: null, openDate: null, channel: 'PRIVATE CHANNEL', storage: '', restDays: null, drinkDays: null, archived: false, favorite: false, attachmentId: null, activeStocktakeId: null, ...overrides })
const coffee = (overrides: Partial<Coffee> = {}): Coffee => ({ ...meta, id: 'coffee', name: 'Selected coffee', roaster: '', country: '', region: '', farm: '', altitude: '', variety: '', process: 'washed', roast: 'light', merchantFlavor: '', link: 'PRIVATE LINK', notes: 'PRIVATE COFFEE NOTES', experience: '', nextTry: '', favorite: false, ratingHalf: null, buyAgain: null, ...overrides })
const equipment = (overrides: Partial<Equipment> = {}): Equipment => ({ ...meta, id: 'grinder', name: 'Selected grinder', kind: 'grinder', brand: '', model: '', purchaseDate: null, priceMinor: null, currency: 'CNY', notes: 'PRIVATE EQUIPMENT NOTES', attachmentId: null, archived: false, defaults: {}, hiddenFields: [], fieldOrder: [], ...overrides })
const recipe = (overrides: Partial<Recipe> = {}): Recipe => ({ ...meta, id: 'recipe', name: 'Selected recipe', method: 'espresso', target: { targetDoseMg: 18000 }, settings: {}, equipmentIds: ['grinder'], coffeeId: 'coffee', scope: 'combination', roast: '', process: '', notes: 'PRIVATE RECIPE NOTES', steps: '', favorite: false, isDefault: true, archived: false, ...overrides })
const brew = (overrides: Partial<Brew> = {}): Brew => ({ ...meta, id: 'brew', bagId: 'bag', method: 'espresso', equipmentIds: ['grinder'], gearSetId: null, recipeId: 'recipe', state: 'saved', outcome: 'normal', occurredAt: meta.createdAt, timeZone: 'Asia/Hong_Kong', lateEntry: false, observedStocktakeId: null, target: {}, settings: {}, actual: { doseMg: 18000, yieldMg: 0 }, equipmentSnapshot: [equipment()], recipeSnapshot: recipe(), fieldSnapshots: [], ratingHalf: null, sensory: {}, tags: [], defects: [], notes: 'Selected brew note', nextTry: '', favorite: false, ...overrides })
const data = (overrides: Partial<AppData> = {}): AppData => ({ coffees: [coffee(), coffee({ id: 'private', name: 'UNSELECTED COFFEE' })], bags: [bag(), bag({ id: 'private', coffeeId: 'private', name: 'UNSELECTED BAG' })], equipment: [equipment(), equipment({ id: 'private', name: 'UNSELECTED EQUIPMENT' })], recipes: [recipe(), recipe({ id: 'private', name: 'UNSELECTED RECIPE' })], brews: [brew(), brew({ id: 'private', bagId: 'private', notes: 'UNSELECTED BREW' })], gearSets: [], adjustments: [], stocktakes: [], attachments: [], settings: [{ key: 'private', value: 'PRIVATE SETTINGS' }], ...overrides })
const selection = (overrides: Partial<AdvisorSelection> = {}): AdvisorSelection => ({ bagId: 'bag', equipmentIds: ['grinder'], brewIds: ['brew'], recipeId: '', goal: 'Reduce astringency', method: 'espresso', ...overrides })
const candidate = () => ({ facts: ['history:1'], possibleCauses: ['Extraction may be uneven'], nextParameters: { target: { targetDoseMg: 18000, targetYieldMg: 36000 }, settings: { grind: '4.5' } }, uncertainties: ['Only one selected sample'] })
// Reserved host and dummy key. fetch is mocked for every test; no live API calls.
const config = (): AISettings => ({ baseUrl: 'https://advisor.invalid/gateway', apiKey: 'test-only-advisor-token', model: 'shared-default', visionModel: '' })
const response = (value: unknown) => Response.json({ choices: [{ message: { content: typeof value === 'string' ? value : JSON.stringify(value) } }] })
const fetchMock = vi.fn<typeof fetch>()

beforeEach(async () => {
  vi.stubGlobal('fetch', fetchMock.mockReset().mockImplementation(async () => response(candidate())))
  await clearAISettings()
  await saveAISettings(config())
  await db.transaction('rw', db.tables, async () => { for (const table of db.tables) await table.clear() })
})
afterEach(async () => { vi.useRealTimers(); await clearAISettings(); vi.unstubAllGlobals() })
afterAll(async () => { await db.delete() })

describe('minimum selected context', () => {
  it.each(['zh', 'en'] as const)('renders %s with no preselected data or automatic request', lang => {
    const html = renderToStaticMarkup(createElement(UIContext.Provider, { value: { lang, tx: (zh, en) => lang === 'zh' ? zh : en, notify: () => {}, navigate: () => {} } }, createElement(AdvisorPage, { data: data() })))
    expect(html).toContain(lang === 'zh' ? '手动基础调参指南' : 'Manual tuning guide')
    expect(html).not.toContain('checked=""')
    expect(html).not.toContain('Selected brew note')
    expect(html).not.toContain('PRIVATE SETTINGS')
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it('never sends unrelated inventory, credentials, settings or hidden metadata', async () => {
    const result = await requestAdvice(data(), selection(), 'en')
    expect(result.facts[0]).toContain('Selected brew note')
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://advisor.invalid/gateway/v1/chat/completions')
    expect(init).toMatchObject({ redirect: 'error', credentials: 'omit', cache: 'no-store' })
    const body = JSON.parse(String(init!.body))
    expect(body.model).toBe('shared-default')
    expect(body.messages[0].content).toContain('Selected grinder')
    expect(body.messages[0].content).toContain('Selected brew note')
    expect(body.messages[0].content).not.toContain('UNSELECTED')
    expect(body.messages[0].content).not.toContain('PRIVATE')
    expect(String(init!.body)).not.toContain(config().apiKey)
    expect(String(init!.body)).not.toContain('datasetId')
    expect(body.messages[0].content).not.toContain('Selected recipe')
  })
  it('selects no bag, equipment, history or recipe by default and states no-history uncertainty', async () => {
    fetchMock.mockResolvedValue(response({ ...candidate(), facts: [], uncertainties: [] }))
    const chosen = selection({ bagId: '', equipmentIds: [], brewIds: [] })
    const context = advisorContext(data(), chosen)
    expect(context.context).toMatchObject({ bag: null, coffee: null, equipment: [], history: [], recipe: null })
    const result = await requestAdvice(data(), chosen, 'zh')
    expect(result.facts).toEqual([])
    expect(result.uncertainties.join(' ')).toContain('No selected history')
    expect(String(fetchMock.mock.calls[0][1]!.body)).not.toContain('Selected bag')
  })
  it('only includes the explicitly selected reference recipe and never mutations', () => {
    const input = data(), before = structuredClone(input)
    const context = advisorContext(input, selection({ recipeId: 'recipe' }))
    expect(context.context.recipe?.target).toEqual({ targetDoseMg: 18000 })
    expect(input).toEqual(before)
  })
  it.each([
    { brewIds: ['private'] }, { brewIds: ['missing'] }, { equipmentIds: ['missing'] },
    { recipeId: 'missing' }, { bagId: 'missing' }, { goal: '' }, { brewIds: ['brew', 'brew'] },
    { equipmentIds: ['grinder', 'grinder'] }, { brewIds: Array.from({ length: 13 }, (_, i) => String(i)) },
  ])('rejects stale, unrelated, duplicated or oversized selection %j', async change => {
    await expect(requestAdvice(data(), selection(change), 'en')).rejects.toThrow()
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it.each([{ state: 'draft' }, { deletedAt: meta.createdAt }, { method: 'pour_over' }])('does not use invalid history %j', change => {
    expect(() => advisorContext(data({ brews: [brew(change as Partial<Brew>)] }), selection())).toThrow()
  })
})

describe('untrusted AI draft validation', () => {
  it('resolves fact IDs to actual recorded values, including real zero and null', () => {
    const result = parseAdvisorDraft(candidate(), advisorContext(data(), selection()), 'espresso')
    expect(result.facts[0]).toContain('"yieldMg":0')
    expect(result.facts[0]).toContain('"ratingHalf":null')
    expect(result.uncertainties.join(' ')).toContain('Correlation does not establish cause')
  })
  it('rejects invented facts and extra top-level instructions', () => {
    const source = advisorContext(data(), selection())
    expect(() => parseAdvisorDraft({ ...candidate(), facts: ['10 successful prior samples'] }, source, 'espresso')).toThrow()
    expect(() => parseAdvisorDraft({ ...candidate(), execute: 'write inventory' }, source, 'espresso')).toThrow()
    expect(() => parseAdvisorDraft({ ...candidate(), possibleCauses: 'not an array' }, source, 'espresso')).toThrow()
    expect(() => parseAdvisorDraft({ ...candidate(), uncertainties: [config().apiKey, 4] }, source, 'espresso')).toThrow()
  })
  it.each([
    { target: { doseMg: 18000 }, settings: {} },
    { target: { targetDoseMg: '18000' }, settings: {} },
    { target: { targetDoseMg: 18.5 }, settings: {} },
    { target: { targetDoseMg: -1 }, settings: {} },
    { target: { targetDoseMg: 1e9 + 1 }, settings: {} },
    { target: { targetDoseMg: Infinity }, settings: {} },
    { target: { targetWaterMg: 250000 }, settings: {} },
    { target: {}, settings: { doseMg: 18000 } },
    { target: {}, settings: { custom: 1 } },
    { target: {}, settings: { grind: 4.5 } },
    { target: {}, settings: { grind: 'bad\ntext' } },
    { target: {}, settings: {}, actual: { doseMg: 18000 } },
  ])('rejects invalid parameter sections, methods, types or units %j', nextParameters => {
    expect(() => parseAdvisorDraft({ ...candidate(), nextParameters }, advisorContext(data(), selection()), 'espresso')).toThrow()
  })
  it('preserves null/zero, and validates edited display units strictly', () => {
    expect(advisorParameters({ targetDoseMg: 0, targetYieldMg: null }, 'target', 'espresso')).toEqual({ targetDoseMg: 0, targetYieldMg: null })
    expect(advisorParameters({ targetDoseMg: '18.001', targetDurationMs: '30.5', targetYieldMg: '' }, 'target', 'espresso', true)).toEqual({ targetDoseMg: 18001, targetDurationMs: 30500, targetYieldMg: null })
    expect(() => advisorParameters({ targetDoseMg: '18.0001' }, 'target', 'espresso', true)).toThrow()
    expect(() => advisorParameters({ targetDoseMg: '1e3' }, 'target', 'espresso', true)).toThrow()
  })
})

describe('shared guarded text transport', () => {
  it('accepts fenced JSON but rejects malformed objects and echoed credentials', async () => {
    fetchMock.mockResolvedValueOnce(response('```json\n{"safe":true}\n```'))
    await expect(requestTextJSON(config(), 'Return JSON')).resolves.toEqual({ safe: true })
    for (const body of ['[]', 'null', 'not JSON', { leaked: config().apiKey }]) {
      fetchMock.mockResolvedValueOnce(response(body))
      await expect(requestTextJSON(config(), 'Return JSON')).rejects.toThrow('AI_PARSE')
    }
  })
  it('does not send unconfigured, empty or oversized requests', async () => {
    await expect(requestTextJSON({ ...config(), apiKey: '' }, 'Test')).rejects.toThrow('AI_CONFIG')
    await expect(requestTextJSON(config(), '')).rejects.toThrow('AI_REQUEST')
    await expect(requestTextJSON(config(), 'a'.repeat(64001))).rejects.toThrow('AI_REQUEST')
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it.each([401, 403, 400, 415, 422, 500])('returns sanitized HTTP %i errors', async status => {
    fetchMock.mockResolvedValue(new Response(`secret diagnostic ${config().apiKey}`, { status }))
    try { await requestAdvice(data(), selection(), 'en'); throw new Error('Expected rejection') }
    catch (error) { expect(String(error)).toContain(`_${status}`); expect(String(error)).not.toContain(config().apiKey); expect(String(error)).not.toContain('secret diagnostic') }
  })
  it('reports network access failures without claiming to diagnose CORS', async () => {
    fetchMock.mockRejectedValue(new TypeError(`diagnostic ${config().apiKey}`))
    await expect(requestAdvice(data(), selection(), 'en')).rejects.toThrow('AI_NETWORK')
  })
  it('times out even when transport ignores AbortSignal', async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementation(() => new Promise(() => {}))
    const result = requestTextJSON(config(), 'Test')
    const expectation = expect(result).rejects.toThrow('AI_TIMEOUT')
    await vi.advanceTimersByTimeAsync(30001)
    await expectation
  })
  it('clearing credentials cancels text requests and rejects late replies', async () => {
    let finish!: (value: Response) => void
    fetchMock.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    const input = config()
    const pending = requestTextJSON(input, 'Test')
    const expectation = expect(pending).rejects.toThrow('AI_ABORT')
    await clearAISettings()
    expect(input.apiKey).toBe('')
    finish(response(candidate()))
    await expectation
    await expect(requestTextJSON(config(), 'Test')).rejects.toThrow('AI_CONFIG')
  })
})

describe('confirmed new recipe only', () => {
  const draft = (): AdvisorDraft => ({ facts: [], possibleCauses: ['Hypothesis'], nextParameters: { target: { targetDoseMg: '18.5' }, settings: { grind: '4' } }, uncertainties: ['Unverified'] })
  it('never reuses an existing identity or accepts an empty/invalid plan', () => {
    expect(() => advisorRecipe({ ...meta, id: 'recipe', revision: 0 }, data(), selection(), draft(), 'New')).toThrow()
    expect(() => advisorRecipe({ ...meta, id: 'new', revision: 1 }, data(), selection(), draft(), 'New')).toThrow()
    expect(() => advisorRecipe({ ...meta, id: 'new', revision: 0 }, data(), selection(), { ...draft(), nextParameters: { target: {}, settings: {} } }, 'New')).toThrow()
    expect(() => advisorRecipe({ ...meta, id: 'new', revision: 0 }, data(), selection(), draft(), '')).toThrow()
  })
  it('persists only a fresh non-default recipe, preserving history, inventory and existing recipe', async () => {
    await db.settings.put({ key: 'datasetId', value: 'dataset' })
    const c = await saveCoffee(coffee({ revision: 0 }))
    const b = await saveBag(bag({ revision: 0 }))
    const e = await saveEquipment(equipment({ revision: 0 }))
    const r = await saveRecipe(recipe({ revision: 0 }))
    const history = await saveBrew(brew({ revision: 0 }))
    const local = data({ coffees: [c], bags: [b], equipment: [e], recipes: [r], brews: [history] })
    const snapshot = structuredClone(local)
    const newRecipe = advisorRecipe(await entity(), local, selection(), draft(), 'Next attempt')
    expect(newRecipe).toMatchObject({ scope: 'combination', coffeeId: 'coffee', equipmentIds: ['grinder'], isDefault: false, target: { targetDoseMg: 18500 } })
    await saveRecipe(newRecipe)
    expect(await db.recipes.count()).toBe(2)
    expect(await db.recipes.get(r.id)).toEqual(r)
    expect(await db.brews.toArray()).toEqual([history])
    expect(await db.bags.toArray()).toEqual([b])
    expect(await db.adjustments.count()).toBe(0)
    expect(await db.stocktakes.count()).toBe(0)
    expect(local).toEqual(snapshot)
  })
})
