import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { AppData, Bag, Brew, Coffee, Equipment, Recipe } from '../src/lib/models'

// Exercise actual JSX callbacks without a DOM package or production test exports.
// Effects run only when a test explicitly invokes them; native dialog behavior is not simulated.
const hooks = vi.hoisted(() => ({
  states: [] as any[], refs: [] as any[], effects: [] as (() => any)[], cursor: 0, refCursor: 0,
  lang: 'en', data: undefined as AppData | undefined, root: undefined as any,
  notify: vi.fn(), navigate: vi.fn(),
}))
vi.mock('react', async importOriginal => ({
  ...await importOriginal<typeof import('react')>(),
  useState: (initial: any) => { const i = hooks.cursor++; if (!(i in hooks.states)) hooks.states[i] = typeof initial === 'function' ? initial() : initial; return [hooks.states[i], (next: any) => { hooks.states[i] = typeof next === 'function' ? next(hooks.states[i]) : next }] },
  useRef: (initial: any) => { const i = hooks.refCursor++; return hooks.refs[i] ??= { current: initial } },
  useEffect: (effect: () => any) => { hooks.effects.push(effect) },
}))
vi.mock('../src/lib/state', () => ({
  useUI: () => ({ lang: hooks.lang, tx: (zh: string, en: string) => hooks.lang === 'zh' ? zh : en, notify: hooks.notify, navigate: hooks.navigate }),
  useData: () => hooks.data,
  UIContext: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('../src/lib/sync', () => ({ startSync: vi.fn() }))
vi.mock('react-dom/client', () => ({ createRoot: () => ({ render: (node: any) => { hooks.root = node } }) }))

import { BeansPage } from '../src/pages/BeansPage'
import { BrewPage } from '../src/pages/BrewPage'
import { HistoryPage } from '../src/pages/HistoryPage'
import { RecipesPage } from '../src/pages/RecipesPage'
import { Button, Modal } from '../src/components/ui'
import { db, entity, initialize } from '../src/lib/db'
import { saveBag, saveBrew, saveEquipment } from '../src/lib/repository'
import { inspectRecipe, recipeFile } from '../src/lib/recipeShare'

const data = (): AppData => ({ coffees: [], bags: [], brews: [], recipes: [], equipment: [], gearSets: [], attachments: [], adjustments: [], stocktakes: [], settings: [], fieldDefinitions: [] })
async function bag(): Promise<Bag> {
  return saveBag({ ...await entity(), coffeeId: '', name: 'Independent bag', initialMg: 100000, priceMinor: 10000, currency: 'CNY', purchaseDate: null, roastDate: null, openDate: null, channel: '', storage: '', restDays: null, drinkDays: null, archived: false, favorite: false, attachmentId: null, activeStocktakeId: null })
}
async function brew(b: Bag, changes: Partial<Brew> = {}): Promise<Brew> {
  return { ...await entity(), bagId: b.id, method: 'espresso', equipmentIds: [], gearSetId: null, recipeId: null, state: 'saved', outcome: 'normal', occurredAt: '2026-12-01T10:00:00+08:00', timeZone: 'Asia/Hong_Kong', lateEntry: false, observedStocktakeId: null, target: {}, settings: {}, actual: { doseMg: 18000 }, equipmentSnapshot: [], recipeSnapshot: null, fieldSnapshots: [], ratingHalf: null, sensory: {}, tags: [], defects: [], notes: '', nextTry: '', favorite: false, ...changes }
}
function fresh(states: any[] = []) { hooks.states = states; hooks.refs = []; hooks.effects = []; hooks.cursor = 0; hooks.refCursor = 0 }
function draw(fn: () => any) { hooks.cursor = 0; hooks.refCursor = 0; hooks.effects = []; return fn() }
function nodes(node: any): any[] {
  if (Array.isArray(node)) return node.flatMap(nodes)
  if (!node || typeof node !== 'object' || !node.props) return []
  return [node, ...nodes(node.props.children)]
}
function text(node: any): string {
  if (Array.isArray(node)) return node.map(text).join('')
  if (node == null || typeof node === 'boolean') return ''
  return typeof node === 'object' ? text(node.props?.children) : String(node)
}
function button(tree: any, label: string) { const found = nodes(tree).find(n => n.type === Button && text(n.props.children) === label); expect(found, label).toBeTruthy(); return found }
function child(tree: any, name: string): any { const found = nodes(tree).find(n => n.type?.name === name); expect(found, name).toBeTruthy(); return found }
async function open(b: Bag, d: AppData) {
  fresh(); const page = () => BeansPage({ data: d, onBrew: vi.fn() }); let tree = draw(page)
  nodes(tree).find(n => n.props.className === 'bean-open')!.props.onClick()
  tree = draw(page); return { page, detail: child(tree, 'BagDetail') }
}
async function editBag(b: Bag, d: AppData) {
  const { page, detail } = await open(b, d)
  detail.props.onEdit()
  await vi.waitFor(() => expect(hooks.states[3]).toBeTruthy())
  return child(draw(page), 'BagEditor')
}
function methodForm(value: Brew, d: AppData) {
  fresh([value]); return () => draw(() => BrewPage({ data: d, editId: value.state === 'saved' ? value.id : undefined, onSaved: vi.fn() }))
}

beforeEach(async () => {
  vi.clearAllMocks(); fresh(); hooks.lang = 'en'; hooks.data = undefined
  const target = new EventTarget()
  vi.stubGlobal('window', { dispatchEvent: target.dispatchEvent.bind(target), confirm: vi.fn(() => true), prompt: vi.fn(() => 'From history'), location: { hash: '#beans' } })
  await db.transaction('rw', db.tables, () => Promise.all(db.tables.map(t => t.clear())))
  await initialize()
})
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

describe('review UI regressions using synthetic data', () => {
  it.each(['new', 'existing'] as const)('opens unlinked bag details and confirms %s coffee without changing stock/history', async mode => {
    const b = await bag(); const original = await saveBrew(await brew(b)); const d = data(); d.bags = [b]; d.brews = [original]
    let existing: Coffee | undefined
    if (mode === 'existing') {
      const base = await editBag(b, d); existing = { ...base.props.initial.coffee, name: 'Existing coffee' }
      const { saveCoffee } = await import('../src/lib/repository'); existing = await saveCoffee(existing!); d.coffees = [existing]
    }
    const { detail } = await open(b, d)
    expect(await db.coffees.count()).toBe(mode === 'existing' ? 1 : 0)
    fresh(); const detailTree = draw(() => detail.type(detail.props))
    expect(renderToStaticMarkup(detailTree)).toContain('Independent bag')
    expect(await db.coffees.count()).toBe(mode === 'existing' ? 1 : 0)
    const editor = await editBag(b, d)
    expect(editor.props.initial.coffee.name).toBe(b.name)
    fresh(); const drawEditor = () => draw(() => editor.type(editor.props)); let tree = drawEditor()
    if (existing) {
      nodes(tree).find(n => n.type === 'select' && n.props.value === editor.props.initial.coffee.id)!.props.onChange({ target: { value: existing.id } })
      tree = drawEditor()
    }
    await child(tree, 'Form').props.onSubmit()
    const saved = (await db.bags.get(b.id))!
    expect(saved.coffeeId).toBe(existing?.id ?? editor.props.initial.coffee.id)
    expect(saved.id).toBe(b.id); expect(saved.initialMg).toBe(b.initialMg)
    expect(await db.brews.get(original.id)).toEqual(original)
    expect(await db.bags.count()).toBe(1); expect(await db.coffees.count()).toBe(1)
  })

  it.each(['16.01', '16.001', '16.002', '18.29', '16.29', '18.115', '', '0', '-1', '16.0001', '1000000', '1000000.001', 'invalid'])('reference dose %s displays exact or unknown without a write', async dose => {
    const b = await bag(); const d = data(); d.bags = [b]; const { detail } = await open(b, d)
    fresh(['', '', '', '', dose]); const tree = draw(() => detail.type(detail.props)); const output = text(nodes(tree).find(n => n.type === 'output'))
    const valid = /^\d+(?:\.\d{1,3})?$/.test(dose) && Number(dose) > 0 && Number(dose) <= 1e6
    if (valid) { expect(output).toContain(`${Math.floor(100 / Number(dose))} cups`); expect(output).not.toContain('—') }
    else expect(output).toBe('— cups · —')
    expect(await db.bags.get(b.id)).toEqual(b)
  })

  it.each(['espresso', 'pour_over'] as const)('switches draft from %s with and without timer, preserving common fields', async method => {
    const b = await bag(); const d = data(); d.bags = [b]
    for (const timed of [false, true]) {
      const value = await brew(b, { method, state: 'draft', target: { targetDoseMg: 18000, targetWaterMg: 300000, targetYieldMg: 36000 }, settings: { grind: '5', bloomMs: 30000, pressureCenti: 900 }, actual: { doseMg: 18000, durationMs: 30000, waterMg: 300000, firstDropMs: 6000, stages: 'one', temperatureDeci: 920 } })
      if (timed) value.timer = { brewId: value.id, method, status: 'finished', mode: 'count_up', elapsedMs: 30000, runningSince: null, targetDurationMs: null, stages: [], marks: [], finalWeightMg: null }
      const render = methodForm(value, d); const next = method === 'espresso' ? 'Pour-over' : 'Espresso'; button(render(), next).props.onClick()
      const saved = hooks.states[0] as Brew; expect(saved.timer).toBeUndefined(); expect(saved.actual.doseMg).toBe(18000); expect(saved.actual.temperatureDeci).toBe(920); expect(saved.settings.grind).toBe('5')
      expect(saved.target.targetDoseMg).toBe(18000)
      expect(saved.target[method === 'espresso' ? 'targetYieldMg' : 'targetWaterMg']).toBeUndefined()
      expect(saved.settings[method === 'espresso' ? 'pressureCenti' : 'bloomMs']).toBeUndefined()
      if (timed) expect(saved.actual.durationMs).toBeUndefined(); else expect(saved.actual.durationMs).toBe(30000)
      expect(saved.actual[method === 'espresso' ? 'firstDropMs' : 'waterMg']).toBeUndefined()
      expect((await saveBrew(saved)).method).toBe(saved.method)
    }
  })

  it('locks a saved timer method, while untimed history retains measurements and snapshots', async () => {
    const b = await bag(); const d = data(); d.bags = [b]; const original = await brew(b)
    original.timer = { brewId: original.id, method: 'espresso', status: 'finished', mode: 'count_up', elapsedMs: 30000, runningSince: null, targetDurationMs: null, stages: [], marks: [], finalWeightMg: null }
    let render = methodForm(original, d); let tree = render(); const change = button(tree, 'Pour-over')
    expect(change.props.disabled).toBe(true); expect(text(tree)).toContain('has a saved timer'); change.props.onClick(); expect(hooks.states[0]).toEqual(original)
    const untimed = { ...original, timer: undefined, actual: { doseMg: 18000, firstDropMs: 6000 } }; render = methodForm(untimed, d); tree = render(); button(tree, 'Pour-over').props.onClick()
    expect(hooks.states[0].method).toBe('pour_over'); expect(hooks.states[0].actual).toEqual(untimed.actual); expect(hooks.states[0].equipmentSnapshot).toEqual(untimed.equipmentSnapshot)
  })

  it('saves unlinked history as general, filters invalid plan/equipment and round trips without changing history', async () => {
    const b = await bag(); const active = await saveEquipment({ ...await entity(), name: 'Archived grinder', kind: 'grinder', brand: '', model: '', purchaseDate: null, priceMinor: null, currency: 'CNY', notes: '', attachmentId: null, archived: true, defaults: {}, hiddenFields: [], fieldOrder: [] })
    const deleted: Equipment = { ...active, id: 'deleted', deletedAt: new Date().toISOString() }
    const original = await brew(b, { equipmentIds: [active.id, 'missing', deleted.id], target: { targetDoseMg: 18000, targetWaterMg: 300000 }, settings: { grind: '5', bloomMs: 30000 } })
    const d = data(); d.bags = [b]; d.equipment = [active, deleted]; d.brews = [original]
    fresh(); const tree = draw(() => HistoryPage({ data: d, onBrew: vi.fn() })); button(tree, 'Save as recipe').props.onClick()
    await vi.waitFor(() => expect(hooks.notify).toHaveBeenCalled())
    const r = (await db.recipes.toArray())[0]; expect(r.scope).toBe('general'); expect(r.coffeeId).toBeNull(); expect(r.equipmentIds).toEqual([active.id]); expect(r.target).toEqual({ targetDoseMg: 18000 }); expect(r.settings).toEqual({ grind: '5' })
    expect(await inspectRecipe(recipeFile(r))).toMatchObject({ target: r.target, settings: r.settings }); expect(hooks.notify.mock.calls[0][0]).toContain('unavailable equipment was excluded'); expect(d.brews[0]).toEqual(original)
  })

  it('sorts mixed offsets in all four views and groups dates in each record timezone', async () => {
    const b = await bag(); const a = await brew(b, { notes: 'EARLIER', occurredAt: '2026-12-01T10:00:00+08:00', settings: { grind: 'earlier' }, recipeId: 'r' }); const later = await brew(b, { notes: 'LATER', occurredAt: '2026-12-01T03:00:00Z', settings: { grind: 'later' }, recipeId: 'r' })
    const d = data(); d.bags = [b]; d.brews = [a, later]
    fresh(); const history = draw(() => HistoryPage({ data: d, onBrew: vi.fn() })); const rows = nodes(history).filter(n => n.props.className === 'history-row'); expect(text(rows[0])).toContain('LATER'); expect(text(rows[1])).toContain('EARLIER')
    const { detail } = await open(b, d); fresh(); const detailText = text(draw(() => detail.type(detail.props))); expect(detailText.indexOf('LATER')).toBeLessThan(detailText.indexOf('EARLIER'))
    const draft = await brew(b, { state: 'draft' }); const render = methodForm(draft, d); button(render(), 'Recent').props.onClick(); expect(hooks.states[0].settings).toEqual(later.settings)
    const recipe: Recipe = { ...await entity(), id: 'r', name: 'Test recipe', method: 'espresso', scope: 'general', coffeeId: null, equipmentIds: [], target: {}, settings: {}, notes: '', steps: '', roast: '', process: '', favorite: false, archived: false, isDefault: false }; d.recipes = [recipe]
    fresh(); const recipesPage = () => RecipesPage({ data: d, onBrew: vi.fn() }); let recipeTree = draw(recipesPage)
    button(recipeTree, 'Related history').props.onClick(); recipeTree = draw(recipesPage); const items = nodes(recipeTree).filter(n => n.type === 'li'); expect(text(items[0])).toContain('LATER')
    d.brews = [await brew(b, { occurredAt: '2026-12-01T01:00:00Z', timeZone: 'America/Los_Angeles' }), await brew(b, { occurredAt: '2026-12-01T01:00:00Z', timeZone: 'Asia/Hong_Kong' })]
    fresh(); const zones = draw(() => HistoryPage({ data: d, onBrew: vi.fn() })); const groups = nodes(zones).filter(n => n.props.className === 'history-group'); expect(groups.map(n => n.key)).toEqual(['2026-11-30', '2026-12-01']); expect(text(groups[0])).toContain(new Date(d.brews[0].occurredAt).toLocaleString('en', { timeZone: 'America/Los_Angeles' }))
  })

  it.each([false, true])('prevents native cancel and delegates idle/busy close (busy=%s)', busy => {
    let closed = false; fresh(); const tree = draw(() => Modal({ title: 'Test', children: null, onClose: () => { if (!busy) closed = true } })); const preventDefault = vi.fn(); tree.props.onCancel({ preventDefault }); expect(preventDefault).toHaveBeenCalledOnce(); expect(closed).toBe(!busy)
  })

  it('reports photo partial success and retries with saved revisions without duplicating bag or overwriting an old photo', async () => {
    const b = await bag(); const d = data(); d.bags = [b]; let editor = await editBag(b, d); fresh(); const render = () => draw(() => editor.type(editor.props)); let tree = render()
    const invalid = new Blob(['invalid'], { type: 'image/gif' }); nodes(tree).find(n => n.type === 'input' && n.props.type === 'file')!.props.onChange({ target: { files: [invalid] } }); tree = render(); await child(tree, 'Form').props.onSubmit(); tree = render()
    expect(child(tree, 'ErrorText').props.message).toContain('details were saved; the photo was not saved'); expect(await db.bags.count()).toBe(1); expect(await db.coffees.count()).toBe(1); expect((await db.bags.get(b.id))!.revision).toBe(2)
    // Reuse the synthetic 1x1 PNG fixture already used by repository tests.
    const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0U8AAAAASUVORK5CYII='), x => x.charCodeAt(0))
    nodes(tree).find(n => n.type === 'input' && n.props.type === 'file')!.props.onChange({ target: { files: [new Blob([png], { type: 'image/png' })] } }); tree = render(); await child(tree, 'Form').props.onSubmit(); tree = render()
    expect(child(tree, 'ErrorText').props.message).toBe(''); expect(await db.attachments.count()).toBe(1); expect(await db.bags.count()).toBe(1); expect(await db.coffees.count()).toBe(1)
    const saved = (await db.bags.get(b.id))!; expect(saved.attachmentId).toBeTruthy(); const attachment = await db.attachments.get(saved.attachmentId!)
    d.bags=[saved];d.coffees=await db.coffees.toArray();editor=await editBag(saved,d);fresh();tree=render()
    nodes(tree).find(n => n.type === 'input' && n.props.type === 'file')!.props.onChange({ target: { files: [invalid] } }); tree = render(); await child(tree, 'Form').props.onSubmit()
    expect((await db.bags.get(b.id))!.attachmentId).toBe(saved.attachmentId); expect(await db.attachments.get(saved.attachmentId!)).toEqual(attachment)
    tree=render();button(tree,'Remove selected photo').props.onClick();tree=render();await child(tree,'Form').props.onSubmit();tree=render()
    expect(child(tree,'ErrorText').props.message).toBe('');expect(await db.bags.count()).toBe(1);expect((await db.bags.get(b.id))!.attachmentId).toBe(saved.attachmentId)
  })

  it('uses the current language when the initial SW registration fails after settings arrive or language changes', async () => {
    vi.stubEnv('PROD', true); vi.stubGlobal('location', { hash: '#home' }); vi.stubGlobal('navigator', { onLine: true, serviceWorker: {} }); vi.stubGlobal('document', { getElementById: () => ({}) })
    await import('../src/main'); await vi.waitFor(() => expect(hooks.root).toBeTruthy())
    const app = hooks.root.props.children
    for (const language of ['en', 'zh']) {
      let reject!: (error: Error) => void; const register = vi.fn(() => new Promise((_, failure) => { reject = failure }))
      vi.stubGlobal('navigator', { onLine: true, serviceWorker: { register } }); hooks.data = undefined; fresh(); draw(() => app.type(app.props))
      const effect = hooks.effects.find(fn => fn.toString().includes('serviceWorker.register')); expect(effect).toBeTruthy(); effect!()
      hooks.data = { ...data(), settings: [{ key: 'language', value: language === 'en' ? 'zh' : 'en' }] }; draw(() => app.type(app.props))
      hooks.data.settings = [{ key: 'language', value: language }]; draw(() => app.type(app.props)); reject(Error('synthetic failure')); await vi.waitFor(() => expect(hooks.states[1]).toBe(language === 'en' ? 'Offline cache is not ready. Keep the page open and retry.' : '离线缓存未就绪，请保持页面打开后重试。')); expect(register).toHaveBeenCalledOnce()
    }
  })
})
