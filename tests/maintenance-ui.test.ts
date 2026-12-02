import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactElement, ReactNode } from 'react'
import { CoffeeDB, db } from '../src/lib/db'
import { SyncClient, syncClient } from '../src/lib/sync'
import { beginLocalMaintenance } from '../src/lib/localMaintenance'
import { exportBackup, inspectBackup, restoreBackup } from '../src/lib/backup'
import { clearAISettings } from '../src/lib/ai'
import { SettingsPage } from '../src/pages/SettingsPage'
import { Button, Modal } from '../src/components/ui'
import type { AppData } from '../src/lib/models'

// Exercise the page's real handlers without adding a DOM/UI framework. This does
// not claim native dialog, inert, file-picker or focus/browser-event coverage.
const hooks = vi.hoisted(() => ({
  states: [] as unknown[], refs: [] as { current: unknown }[],
  effects: [] as { deps?: readonly unknown[]; cleanup?: () => void }[],
  pending: [] as (() => void)[], stateIndex: 0, refIndex: 0, effectIndex: 0,
  lang: 'en', summary: { bound: true, pending: 2, conflicts: 1 },
}))
vi.mock('react', async original => ({
  ...await original<typeof import('react')>(),
  useState: (initial: unknown) => {
    const i = hooks.stateIndex++
    if (!(i in hooks.states)) hooks.states[i] = typeof initial === 'function' ? initial() : initial
    return [hooks.states[i], (value: unknown) => { hooks.states[i] = typeof value === 'function' ? value(hooks.states[i]) : value }]
  },
  useRef: (initial: unknown) => hooks.refs[hooks.refIndex++] ?? (hooks.refs[hooks.refIndex - 1] = { current: initial }),
  useEffect: (effect: () => (() => void) | undefined, deps?: readonly unknown[]) => {
    const i = hooks.effectIndex++, previous = hooks.effects[i]
    if (previous && deps && previous.deps?.length === deps.length && deps.every((v, n) => Object.is(v, previous.deps![n]))) return
    hooks.pending.push(() => { previous?.cleanup?.(); hooks.effects[i] = { deps, cleanup: effect() } })
  },
}))
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: () => hooks.summary }))
vi.mock('../src/lib/state', () => ({ useUI: () => ({
  tx: (zh: string, en: string) => hooks.lang === 'zh' ? zh : en,
  lang: hooks.lang, notify: vi.fn(), navigate: vi.fn(),
}) }))
vi.mock('../src/lib/backup', async original => {
  const actual = await original<typeof import('../src/lib/backup')>()
  return { ...actual, inspectBackup: vi.fn(actual.inspectBackup), restoreBackup: vi.fn(actual.restoreBackup) }
})

const databases: CoffeeDB[] = []
async function seed(database: CoffeeDB, paused = false) {
  await database.settings.put({ key: 'datasetId', value: 'local' })
  await database.syncState.put({ key: 'binding', generation: 'original', localDatasetId: 'local', serverDatasetId: 'server', epoch: 'epoch', url: 'https://synthetic.invalid', cursor: 0, paused })
  await database.syncOutbox.add({ opId: 'pending-evidence', changes: [], status: 'pending', createdAt: '2026-12-02T00:00:00Z' })
}
async function isolated(paused = false) {
  const database = new CoffeeDB('maintenance-' + crypto.randomUUID()); databases.push(database)
  await seed(database, paused)
  const request = vi.fn<typeof fetch>().mockRejectedValue(Error('unexpected synthetic network'))
  return { database, request, client: new SyncClient(database, request) }
}
function unmount() { for (const effect of hooks.effects) effect?.cleanup?.() }
function render() {
  hooks.stateIndex = hooks.refIndex = hooks.effectIndex = 0
  const tree = SettingsPage({ data: { settings: [] } as unknown as AppData, onBrew: () => {} })
  for (const effect of hooks.pending.splice(0)) effect()
  return tree
}
function nodes(node: ReactNode): ReactElement<Record<string, any>>[] {
  if (Array.isArray(node)) return node.flatMap(nodes)
  if (!node || typeof node !== 'object' || !('props' in node)) return []
  const element = node as ReactElement<Record<string, any>>
  return [element, ...nodes(element.props.children)]
}
function text(node: ReactNode): string {
  if (Array.isArray(node)) return node.map(text).join('')
  if (node && typeof node === 'object' && 'props' in node) return text((node as ReactElement<{children?: ReactNode}>).props.children)
  return typeof node === 'string' || typeof node === 'number' ? String(node) : ''
}
function button(label: string) { return nodes(render()).find(n => n.type === Button && text(n.props.children) === label)! }
function acknowledgeRestore() {
  const modal = nodes(render()).find(n => n.type === Modal)!
  nodes(modal).find(n => n.type === 'input' && n.props.type === 'checkbox')!.props.onChange({ target: { checked: true } })
  expect(button('Replace & restore').props.disabled).toBe(false)
}
function choose(file: Blob) {
  nodes(render()).find(n => n.type === 'input' && n.props.type === 'file')!.props.onChange({ target: { files: [file], value: 'synthetic.zip' } })
}
async function ready() { await vi.waitFor(() => expect(button(hooks.lang === 'en' ? 'Download full backup' : '下载完整备份').props.disabled).toBe(false)) }
beforeEach(async () => {
  hooks.states = []; hooks.refs = []; hooks.effects = []; hooks.pending = []
  hooks.lang = 'en'; hooks.summary = { bound: true, pending: 2, conflicts: 1 }
  vi.stubGlobal('navigator', { storage: {} })
  vi.spyOn(syncClient, 'run').mockResolvedValue(undefined)
  await db.open()
  await db.transaction('rw', db.tables, async () => { for (const table of db.tables) await table.clear() })
  await seed(db); await clearAISettings()
})
afterEach(async () => {
  unmount(); await Promise.all(hooks.refs.map(ref => ref.current instanceof Promise ? ref.current.then(lease => lease.cancel?.()).catch(() => {}) : undefined))
  for (const database of databases.splice(0)) await database.delete()
  await clearAISettings(); await db.delete(); vi.restoreAllMocks(); vi.unstubAllGlobals()
})

describe('temporary local maintenance pause', () => {
  it.each([false, true])('preserves queue and original paused=%s on cancellation', async paused => {
    const { database, client, request } = await isolated(paused)
    const lease = await beginLocalMaintenance(database, client)
    expect((await database.syncState.get('binding'))?.paused).toBe(true)
    await client.run(); expect(request).not.toHaveBeenCalled()
    expect(await database.syncOutbox.count()).toBe(1)
    const run = vi.spyOn(client, 'run').mockResolvedValue(undefined)
    await lease.cancel(); await lease.cancel()
    expect((await database.syncState.get('binding'))?.paused).toBe(paused)
    expect(await database.syncOutbox.count()).toBe(1)
    expect(run).toHaveBeenCalledTimes(paused ? 0 : 1)
  })
  it('aborts an in-flight request before inspection', async () => {
    const { database } = await isolated()
    let signal: AbortSignal | undefined, reached!: () => void
    const started = new Promise<void>(resolve => { reached = resolve })
    const client = new SyncClient(database, vi.fn(async (_input, init) => {
      signal = init?.signal as AbortSignal; reached()
      return new Promise<Response>((_resolve, reject) => signal!.addEventListener('abort', () => reject(Error('synthetic abort'))))
    }))
    const running = client.run().catch(() => {})
    await started
    const lease = await beginLocalMaintenance(database, client)
    expect(signal?.aborted).toBe(true); await running
    vi.spyOn(client, 'run').mockResolvedValue(undefined); await lease.cancel()
  })
  it.each([false, true])('rolls back failed replacement and restores paused=%s', async paused => {
    const { database, client } = await isolated(paused)
    vi.spyOn(client, 'run').mockResolvedValue(undefined)
    const lease = await beginLocalMaintenance(database, client)
    await expect(lease.replace(async () => { await database.syncOutbox.clear(); throw Error('synthetic restore failure') })).rejects.toThrow('synthetic restore failure')
    expect(await database.syncOutbox.count()).toBe(1)
    expect((await database.syncState.get('binding'))?.paused).toBe(paused)
  })
  it.each(['binding', 'dataset'] as const)('does not resume or replace a changed %s', async change => {
    const { database, client } = await isolated()
    const run = vi.spyOn(client, 'run').mockResolvedValue(undefined)
    const lease = await beginLocalMaintenance(database, client)
    if (change === 'binding') await database.syncState.update('binding', { generation: 'new-binding', paused: true })
    else await database.settings.put({ key: 'datasetId', value: 'new-dataset' })
    const action = vi.fn(async () => {})
    await expect(lease.replace(action)).rejects.toThrow(/changed/)
    await lease.cancel()
    expect(action).not.toHaveBeenCalled(); expect(run).not.toHaveBeenCalled()
    expect((await database.syncState.get('binding'))?.paused).toBe(true)
  })
  it('waits for a failed replacement before unmount cleanup resumes sync', async () => {
    const { database, client } = await isolated()
    const run = vi.spyOn(client, 'run').mockResolvedValue(undefined)
    const lease = await beginLocalMaintenance(database, client)
    const outcome = lease.replace(async () => { await database.syncOutbox.clear(); throw Error('synthetic failure') }).catch(() => {})
    const cleanup = lease.cancel()
    await outcome; await cleanup
    expect(run).toHaveBeenCalledTimes(1); expect(await database.syncOutbox.count()).toBe(1)
  })
  it('never resumes the old binding when unmount overlaps successful replacement', async () => {
    const { database, client } = await isolated()
    const run = vi.spyOn(client, 'run').mockResolvedValue(undefined)
    const lease = await beginLocalMaintenance(database, client)
    const outcome = lease.replace(async () => {
      for (const table of database.tables) await table.clear()
      await database.settings.put({ key: 'datasetId', value: 'independent' })
    })
    const cleanup = lease.cancel()
    await outcome; await cleanup
    expect(await database.syncState.get('binding')).toBeUndefined()
    expect((await database.settings.get('datasetId'))?.value).toBe('independent')
    expect(run).not.toHaveBeenCalled()
  })
})

describe('Settings recovery and AI handlers', () => {
  it('pauses before ZIP inspection, ignores repeated selection, and restores on cancel', async () => {
    const file = await exportBackup()
    vi.mocked(inspectBackup).mockImplementationOnce(async blob => {
      expect((await db.syncState.get('binding'))?.paused).toBe(true)
      return (await vi.importActual<typeof import('../src/lib/backup')>('../src/lib/backup')).inspectBackup(blob)
    })
    const count = vi.mocked(inspectBackup).mock.calls.length
    choose(file); choose(file)
    await ready()
    expect(vi.mocked(inspectBackup).mock.calls.length - count).toBe(1)
    expect(nodes(render()).find(n => n.props.inert === true)).toBeDefined()
    expect(await db.syncOutbox.count()).toBe(1)
    button('Cancel').props.onClick(); await ready()
    expect((await db.syncState.get('binding'))?.paused).toBe(false)
  })
  it.each([false, true])('restores original paused=%s after a bad ZIP', async paused => {
    await db.syncState.update('binding', { paused })
    choose(new Blob(['bad ZIP'])); await ready()
    expect((await db.syncState.get('binding'))?.paused).toBe(paused)
    expect(await db.syncOutbox.count()).toBe(1)
  })
  it('restores the pause after a restore failure and leaves the queue intact', async () => {
    choose(await exportBackup()); await ready()
    vi.mocked(restoreBackup).mockRejectedValueOnce(Error('synthetic write failure'))
    acknowledgeRestore(); button('Replace & restore').props.onClick(); await ready()
    expect((await db.syncState.get('binding'))?.paused).toBe(false)
    expect(await db.syncOutbox.count()).toBe(1)
    expect(nodes(render()).some(n => n.props.message === 'synthetic write failure')).toBe(true)
  })
  it('finishes a real ZIP restore as independent local data', async () => {
    choose(await exportBackup()); await ready()
    acknowledgeRestore(); button('Replace & restore').props.onClick(); await ready()
    expect(await db.syncState.get('binding')).toBeUndefined()
    expect(await db.syncOutbox.count()).toBe(0)
    expect((await db.settings.get('datasetId'))?.value).not.toBe('local')
    expect(syncClient.run).not.toHaveBeenCalled()
  })
  it('does not let unmounted inspection restore a new binding', async () => {
    let release!: () => void, reached!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    const started = new Promise<void>(resolve => { reached = resolve })
    vi.mocked(inspectBackup).mockImplementationOnce(async () => { reached(); await gate; throw Error('late inspection failure') })
    choose(new Blob(['synthetic'])); await started
    await db.syncState.update('binding', { generation: 'new-binding', paused: true })
    unmount(); release()
    await vi.waitFor(() => expect(vi.mocked(inspectBackup).mock.results.at(-1)?.value).rejects.toThrow('late inspection failure'))
    expect((await db.syncState.get('binding'))?.generation).toBe('new-binding')
    expect((await db.syncState.get('binding'))?.paused).toBe(true)
    expect(syncClient.run).not.toHaveBeenCalled()
  })
  it.each(['en', 'zh'])('shows reset protection and keeps successful reset local (%s)', async lang => {
    hooks.lang = lang
    button(lang === 'en' ? 'Reset local data…' : '重置本地数据…').props.onClick(); await ready()
    const modal = nodes(render()).find(n => n.type === Modal)!
    expect(text(modal)).toContain(lang === 'en' ? 'Pending: 2' : '待同步: 2')
    expect(text(modal)).toContain(lang === 'en' ? 'Conflicts: 1' : '冲突: 1')
    expect(text(modal)).toContain(lang === 'en' ? 'server data stays' : '服务器数据保留')
    expect(button(lang === 'en' ? 'Reset now' : '确认重置').props.disabled).toBe(true)
    const inputs = nodes(modal).filter(n => n.type === 'input')
    inputs.find(n => n.props.type === undefined)!.props.onChange({ target: { value: 'RESET' } })
    inputs.find(n => n.props.type === 'checkbox' && n.props.checked === false)!.props.onChange({ target: { checked: true } })
    expect(button(lang === 'en' ? 'Reset now' : '确认重置').props.disabled).toBe(false)
    button(lang === 'en' ? 'Reset now' : '确认重置').props.onClick(); await ready()
    expect(await db.syncState.get('binding')).toBeUndefined()
    expect(await db.syncOutbox.count()).toBe(0)
    expect(syncClient.run).not.toHaveBeenCalled()
  })
  it('explains saving AI settings again after clearing, including sync-panel clearing', async () => {
    button('Clear local AI credentials').props.onClick(); await ready()
    expect(text(render())).toContain('Save AI settings again before testing.')
    nodes(render()).find(n => n.type === 'input' && n.props.type === 'url')!.props.onChange({ target: { value: 'https://synthetic.invalid/v1' } })
    nodes(render()).find(n => n.type === 'input' && n.props.type === 'password')!.props.onChange({ target: { value: 'synthetic-key' } })
    nodes(render()).find(n => n.type === 'input' && n.props.type === undefined && n.props.autoComplete === 'off')!.props.onChange({ target: { value: 'synthetic-model' } })
    button('Save AI settings').props.onClick(); await ready()
    expect(text(render())).not.toContain('Save AI settings again before testing.')
    nodes(render()).find(n => typeof n.props.onClearAI === 'function')!.props.onClearAI()
    expect(text(render())).toContain('Save AI settings again before testing.')
  })
})
