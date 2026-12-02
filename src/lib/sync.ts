import { canonicalJSON } from '../../shared/protocol.mjs'
import type { ChangesPage, SyncReceipt } from '../../shared/protocol.mjs'
import { CoffeeDB, db } from './db'
import { domainTables, rowKey, type DomainRow, type OutboxEntry, type SyncBinding, type SyncConflict, type WireChange } from './syncTypes'
import { validatePortableData } from './backup'
import type { AppData, ConflictArchive } from './models'

export const archiveConflict = (c: SyncConflict): ConflictArchive => ({ id: crypto.randomUUID(), createdAt: new Date().toISOString(), table: c.table, entityId: c.entityId, base: c.base, local: c.local, remote: c.remote })

function serverURL(value: string): string {
  const url = new URL(value, typeof location === 'undefined' ? 'http://localhost' : location.origin)
  if (url.username || url.password || url.search || url.hash || (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))) throw Error('需要 HTTPS 或本机地址 / HTTPS or loopback URL required')
  return url.href.replace(/\/$/, '')
}
async function wire(row: DomainRow): Promise<Record<string, unknown>> {
  const copy = { ...row }
  if (copy.blob instanceof Blob) {
    const bytes = new Uint8Array(await copy.blob.arrayBuffer())
    let binary = ''; for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
    copy.base64 = btoa(binary); delete copy.blob
  }
  return copy
}
function localRow(value: Record<string, unknown>, datasetId: string): DomainRow {
  const row = structuredClone(value) as DomainRow
  row.datasetId = datasetId
  if (Object.hasOwn(row, 'base64')) {
    if (typeof row.base64 !== 'string' || row.base64.length > 14 * 1024 * 1024) throw Error('图片载荷无效 / Invalid image payload')
    const binary = atob(row.base64), bytes = Uint8Array.from(binary, c => c.charCodeAt(0))
    row.blob = new Blob([bytes], { type: String(row.mime) }); delete row.base64
  }
  if (Array.isArray(row.equipmentSnapshot)) for (const e of row.equipmentSnapshot) e.datasetId = datasetId
  if (row.recipeSnapshot && typeof row.recipeSnapshot === 'object') (row.recipeSnapshot as DomainRow).datasetId = datasetId
  return row
}
// Dataset IDs are device-local namespaces. All other fields, including facts and
// snapshots, participate in equality; never compare only a local revision number.
async function equal(a: DomainRow | undefined, b: DomainRow): Promise<boolean> {
  return !!a && canonicalJSON(await wire(localRow(await wire(a), b.datasetId))) === canonicalJSON(await wire(b))
}
export class SyncClient {
  private running?: Promise<void>
  private controller?: AbortController
  private connection?: AbortController
  constructor(private database: CoffeeDB = db, private request: typeof fetch = fetch) {}
  private cancelConnection(): void { this.connection?.abort(); this.connection = undefined }
  private async current(expected: SyncBinding): Promise<SyncBinding> {
    const now = await this.database.syncState.get('binding')
    if (!now || now.generation !== expected.generation || now.localDatasetId !== (await this.database.settings.get('datasetId'))?.value) throw Error('绑定已变更，已忽略旧请求 / Binding changed; stale request ignored')
    if(now.paused)throw Error('同步已暂停 / Sync paused')
    return now
  }
  private async api<T>(binding: Pick<SyncBinding, 'url'>, path: string, body?: unknown, signal = this.controller?.signal): Promise<T> {
    const request = this.request
    const response = await request(binding.url + path, { method: body === undefined ? 'GET' : 'POST', credentials: 'include', headers: body === undefined ? {} : { 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal, cache: 'no-store' })
    if (!response.ok) throw Error(response.status === 401 ? '登录已失效，请重新登录 / Session expired; sign in again' : `同步请求失败 / Sync request failed (${response.status})`)
    return response.json() as Promise<T>
  }
  async bind(url: string, password: string, consent: boolean): Promise<void> {
    if (!consent) throw Error('请确认将本机业务数据迁入该服务器 / Confirm migration first')
    this.cancelConnection()
    const connection = new AbortController(); this.connection = connection
    try {
      if (await this.database.syncState.get('binding')) throw Error('请先解绑当前服务器 / Unbind the current server first')
      const expectedDatasetId = (await this.database.settings.get('datasetId'))?.value
      if (typeof expectedDatasetId !== 'string') throw Error('本地数据未初始化 / Local data is not initialized')
      const endpoint = { url: serverURL(url) }
      connection.signal.throwIfAborted()
      await this.api(endpoint, '/api/login', { password }, connection.signal)
      connection.signal.throwIfAborted()
      const session = await this.api<{ protocol: number; epoch: string; datasetId: string }>(endpoint, '/api/session', undefined, connection.signal)
      connection.signal.throwIfAborted()
      if (session.protocol !== 1 || !session.epoch || !session.datasetId) throw Error('不兼容的同步服务 / Incompatible sync service')
      await this.database.transaction('rw', this.database.tables, async () => {
        connection.signal.throwIfAborted()
        if (await this.database.syncState.get('binding')) throw Error('绑定已变更 / Binding changed')
        const localDatasetId = (await this.database.settings.get('datasetId'))?.value
        if (localDatasetId !== expectedDatasetId) throw Error('本地数据已恢复或重置，已取消旧绑定 / Local dataset changed; old binding canceled')
        await this.database.syncState.put({ key: 'binding', ...endpoint, epoch: session.epoch, serverDatasetId: session.datasetId, localDatasetId, generation: crypto.randomUUID(), cursor: 0, paused: false })
        const changes: OutboxEntry['changes'] = []
        for (const table of domainTables) for (const data of await this.database.table(table).toArray() as DomainRow[]) changes.push({ table, id: data.id, baseRevision: 0, data })
        if (changes.length) await this.database.syncOutbox.add({ opId: crypto.randomUUID(), changes, status: 'pending', createdAt: new Date().toISOString() })
      })
      connection.signal.throwIfAborted()
      await this.run()
    } finally { if (this.connection === connection) this.connection = undefined }
  }
  async login(password: string): Promise<void> {
    this.cancelConnection()
    const connection = new AbortController(); this.connection = connection
    try {
      const b = await this.database.syncState.get('binding'); if (!b) throw Error('尚未绑定 / Not bound')
      connection.signal.throwIfAborted()
      await this.api(b, '/api/login', { password }, connection.signal)
      connection.signal.throwIfAborted()
      const current = await this.database.syncState.get('binding')
      if (current?.generation !== b.generation || current.localDatasetId !== (await this.database.settings.get('datasetId'))?.value) throw Error('绑定已变更，已忽略旧请求 / Binding changed; stale request ignored')
      connection.signal.throwIfAborted()
      await this.run()
    } finally { if (this.connection === connection) this.connection = undefined }
  }
  async pause(paused: boolean): Promise<void> { this.cancelConnection(); this.controller?.abort(); await this.database.syncState.update('binding', { paused }); if (!paused) {await this.running?.catch(()=>{});await this.run()} }
  async unbind(): Promise<void> {
    this.cancelConnection()
    this.controller?.abort()
    const b = await this.database.syncState.get('binding')
    await this.database.transaction('rw', [this.database.syncState, this.database.syncOutbox, this.database.syncShadow, this.database.syncConflicts, this.database.conflictArchive], async () => { for (const c of await this.database.syncConflicts.toArray()) await this.database.conflictArchive.add(archiveConflict(c)); await this.database.syncState.clear(); await this.database.syncOutbox.clear(); await this.database.syncShadow.clear(); await this.database.syncConflicts.clear() })
    if (b) await this.api(b, '/api/logout', {}).catch(() => {})
  }
  run(): Promise<void> {
    if (this.running) return this.running
    this.running = this.perform().finally(() => { this.running = undefined; this.controller = undefined })
    return this.running
  }
  private async perform(): Promise<void> {
    const b = await this.database.syncState.get('binding'); if (!b || b.paused) return
    this.controller = new AbortController()
    try {
      const session = await this.api<{ epoch: string; datasetId: string }>(b, '/api/session')
      await this.current(b)
      if (session.epoch !== b.epoch || session.datasetId !== b.serverDatasetId) throw Error('服务器已恢复或更换数据集；旧队列已暂停，请备份并重新迁入 / Server dataset changed; back up and rebind')
      // Pull first to preserve any remote candidates before attempting writes.
      await this.pull(b)
      if (await this.database.syncConflicts.count()) throw Error('存在待确认的同步冲突 / Review sync conflicts first')
      for (;;) {
        await this.current(b)
        const entry = await this.database.syncOutbox.where('status').equals('pending').first(); if (!entry) break
        const changes = await Promise.all(entry.changes.map(async c => ({ ...c, data: await wire(c.data) })))
        // Image encoding can outlive a local restore or unbind. Check again at
        // the network boundary, before any old intent can leave this device.
        await this.current(b)
        const receipt = await this.api<SyncReceipt>(b, '/api/sync', { protocol: 1, epoch: b.epoch, opId: entry.opId, changes })
        if (receipt.opId !== entry.opId || receipt.epoch !== b.epoch || !['applied', 'conflict'].includes(receipt.status)) throw Error('无效的同步回执 / Invalid sync receipt')
        const rows = receipt.changes.map(c => ({ ...c, data: localRow(c.data, b.localDatasetId) }))
        await this.database.transaction('rw', this.database.tables, async () => {
          await this.current(b)
          await this.database.syncOutbox.update(entry.seq!, { status: receipt.status === 'applied' ? 'acknowledged' : 'conflict' })
          for (const c of rows) {
            if (receipt.status === 'conflict') await this.recordConflict(c, entry.opId)
            await this.database.syncShadow.put({ key: rowKey(c.table, c.id), table: c.table, id: c.id, serverRevision: c.serverRevision, data: c.data })
          }
          if (receipt.status === 'conflict' && !rows.length) {
            // Keep the complete immutable candidate even when no canonical row exists.
            throw Error('服务器拒绝操作；本地数据与队列保留 / Server rejected operation; local data and queue retained')
          }
        })
        if (receipt.status === 'conflict') throw Error('并发修改需要确认 / Concurrent changes need review')
      }
      await this.pull(b)
      await this.database.transaction('rw', [this.database.syncState, this.database.settings], async () => { await this.current(b); await this.database.syncState.update('binding', { lastSuccess: new Date().toISOString(), error: '' }) })
    } catch (error) {
      const message = error instanceof Error ? error.message : '同步失败 / Sync failed'
      await this.database.transaction('rw', [this.database.syncState, this.database.settings], async () => { const current = await this.database.syncState.get('binding'); if (current?.generation === b.generation) await this.database.syncState.update('binding', { error: message }) }).catch(() => {})
      throw error
    }
  }
  private async recordConflict(c: { table: WireChange['table']; id: string; serverRevision: number; data: DomainRow }, opId?: string): Promise<void> {
    const key = rowKey(c.table, c.id), previous = await this.database.syncShadow.get(key)
    const local = await this.database.table(c.table).get(c.id) as DomainRow | undefined
    await this.database.syncConflicts.put({ id: key, table: c.table, entityId: c.id, ...(opId ? { opId } : {}), base: previous?.data ?? null, local: local ?? null, remote: c.data, serverRevision: c.serverRevision, createdAt: new Date().toISOString() })
  }
  private async snapshot(): Promise<AppData> {
    return this.database.transaction('r', this.database.tables, async () => {
      const data: Record<string, unknown> = { settings: (await this.database.settings.toArray()).filter(x => ['datasetId', 'language', 'theme'].includes(x.key)) }
      for (const table of domainTables) data[table] = await this.database.table(table).toArray()
      return data as unknown as AppData
    })
  }
  private async pull(b: SyncBinding): Promise<void> {
    const binding = await this.current(b), latestWire = new Map<string, WireChange>(), sizes = new Map<string, number>()
    let bytes = 0
    let cursor = binding.cursor, watermark: number | undefined
    for (;;) {
      const page = await this.api<ChangesPage>(b, `/api/changes?cursor=${cursor}&limit=100${watermark === undefined ? '' : '&watermark=' + watermark}`)
      if (page.epoch !== b.epoch || !Number.isSafeInteger(page.cursor) || page.cursor < cursor || !Array.isArray(page.changes) || (watermark !== undefined && page.watermark !== watermark) || (page.hasMore && page.cursor === cursor)) throw Error('同步分页无效 / Invalid sync page')
      watermark = page.watermark; cursor = page.cursor
      for(const change of page.changes){const key=rowKey(change.table,change.id),size=JSON.stringify(change).length*2;bytes+=size-(sizes.get(key)??0);sizes.set(key,size);latestWire.set(key,change)}
      if (latestWire.size > 20000 || bytes > 64*1024*1024) throw Error('同步批次超过安全上限 / Sync batch exceeds safety limit')
      if (!page.hasMore) break
    }
    if (!latestWire.size) return
    await this.current(b)
    const latest = new Map([...latestWire].map(([key,c]) => [key, { ...c, data: localRow(c.data, b.localDatasetId) }]))
    const before = await this.snapshot(), projected = structuredClone(before)
    const pending = await this.database.syncOutbox.where('status').anyOf('pending', 'conflict').toArray()
    const pendingKeys = new Set(pending.flatMap(o => o.changes.map(c => rowKey(c.table, c.id))))
    const conflicts: { table: WireChange['table']; id: string; serverRevision: number; data: DomainRow }[] = []
    for (const [key, c] of latest) {
      if (!domainTables.includes(c.table) || c.id !== c.data.id || !Number.isSafeInteger(c.serverRevision) || c.serverRevision < 1) throw Error('无效的同步实体 / Invalid sync entity')
      const rows = projected[c.table] as unknown as DomainRow[]
      const old = rows.find(x => x.id === c.id)
      if (pendingKeys.has(key) && !await equal(old, c.data)) {
        const shadow = await this.database.syncShadow.get(key)
        if (shadow && shadow.serverRevision === c.serverRevision && await equal(shadow.data, c.data)) continue
        conflicts.push(c); continue
      }
      const index = rows.findIndex(x => x.id === c.id); if (index < 0) rows.push(c.data); else rows[index] = c.data
    }
    // A fixed-watermark batch is validated in full before any row or cursor moves.
    if (!conflicts.length) await validatePortableData(projected)
    await this.database.transaction('rw', this.database.tables, async () => {
      await this.current(b)
      // Edits made during network/decode work must not be overwritten.
      for (const table of domainTables) if (canonicalJSON((await this.database.table(table).toArray()).map(({ blob: _blob, ...r }) => r)) !== canonicalJSON((before[table] ?? []).map(r => { const { blob: _blob, ...rest } = r as unknown as Record<string, unknown>; return rest }))) throw Error('同步期间本地记录已变更，请重试 / Local records changed; retry sync')
      for (const c of conflicts) await this.recordConflict(c)
      for (const [key, c] of latest) await this.database.syncShadow.put({ key, table: c.table, id: c.id, serverRevision: c.serverRevision, data: c.data })
      if (!conflicts.length) {
        for (const table of domainTables) await this.database.table(table).bulkPut(projected[table] ?? [])
        await this.database.syncState.update('binding', { cursor })
      }
    })
    if (conflicts.length) throw Error('本机与服务器都有修改，请核对双方数据 / Local and server changes need review')
  }
  async resolve(decisions: Record<string, 'local' | 'remote'>): Promise<void> {
    if (this.running) throw Error('请等待同步请求结束 / Wait for sync to finish')
    const b = await this.database.syncState.get('binding'); if (!b) throw Error('尚未绑定 / Not bound')
    const conflicts = await this.database.syncConflicts.toArray()
    if (!conflicts.length || conflicts.some(c => !['local', 'remote'].includes(decisions[c.id]))) throw Error('请逐项选择保留哪一方 / Choose a version for every conflict')
    const before = await this.snapshot(), chosen = structuredClone(before)
    const shadow = await this.database.syncShadow.toArray()
    const queued = await this.database.syncOutbox.where('status').anyOf('pending', 'conflict').toArray()
    const keys = new Set(queued.flatMap(o => o.changes.map(c => rowKey(c.table, c.id))))
    for (const remote of shadow) {
      const conflict = conflicts.find(c => c.id === remote.key)
      if (keys.has(remote.key) && (!conflict || decisions[remote.key] === 'local')) continue
      const rows = chosen[remote.table] as unknown as DomainRow[], index = rows.findIndex(x => x.id === remote.id)
      if (index < 0) rows.push(remote.data); else rows[index] = remote.data
    }
    for (const c of conflicts) {
      const row = (before[c.table] as unknown as DomainRow[]).find(x => x.id === c.entityId)
      if (!(c.local === null && !row) && !await equal(row, c.local ?? c.remote)) throw Error('待确认数据已改变，请重新同步后核对 / Conflict data changed; sync and review again')
      keys.add(c.id)
      if(decisions[c.id]==='remote')keys.delete(c.id)
      else if(c.remote.deletedAt && c.local && !c.local.deletedAt){
        if(!['brews','fieldDefinitions'].includes(c.table))throw Error('服务器已删除此记录，请采用服务器版本后从冲突备存手动另存 / Accept deletion, then copy from the archive')
        const rows=chosen[c.table] as unknown as DomainRow[],oldIndex=rows.findIndex(r=>r.id===c.entityId),now=new Date().toISOString()
        const copy={...structuredClone(c.local),id:crypto.randomUUID(),factId:crypto.randomUUID(),revision:1,createdAt:now,updatedAt:now,deletedAt:null} as DomainRow
        if(c.table==='brews'){copy.state='draft';if(copy.timer)(copy.timer as {brewId:string}).brewId=copy.id}
        else copy.key='cf_'+crypto.randomUUID().replaceAll('-','')
        if(oldIndex>=0)rows[oldIndex]=c.remote;else rows.push(c.remote)
        rows.push(copy);keys.delete(c.id);keys.add(rowKey(c.table,copy.id))
      }
    }
    // A photo and its owner are one choice. Keep rejected bytes as inert
    // tombstones so full backups still preserve images from superseded intents.
    const pictureOwners = new Set<string>()
    for (const c of conflicts) {
      if (c.table === 'bags' || c.table === 'equipment') pictureOwners.add(rowKey(c.table, c.entityId))
      if (c.table === 'attachments') for (const row of [c.base, c.local, c.remote]) {
        if (row) pictureOwners.add(rowKey(row.ownerType === 'bag' ? 'bags' : 'equipment', String(row.ownerId)))
      }
    }
    const ownerKey = (type: unknown, id: unknown) => rowKey(type === 'bag' ? 'bags' : 'equipment', String(id))
    for (const op of [...queued].reverse()) for (const c of [...op.changes].reverse()) {
      if (c.table === 'attachments' && pictureOwners.has(ownerKey(c.data.ownerType, c.data.ownerId)) && !chosen.attachments.some(a => a.id === c.id)) chosen.attachments.push(structuredClone(c.data) as unknown as AppData['attachments'][number])
    }
    for (const key of pictureOwners) {
      const [table, id] = key.split(':') as ['bags' | 'equipment', string]
      const owner = chosen[table].find(row => row.id === id)
      if (owner && !owner.deletedAt && owner.attachmentId) {
        const index = chosen.attachments.findIndex(a => a.id === owner.attachmentId)
        if (index < 0 || chosen.attachments[index].deletedAt) {
          // Choosing the remote owner may undo a queued physical removal of its
          // old photo. Restore the canonical bytes, and supersede that removal.
          const photo = shadow.find(row => row.table === 'attachments' && row.id === owner.attachmentId)?.data
          if (photo && ownerKey(photo.ownerType, photo.ownerId) === key && photo.deletedAt) {
            // A server tombstone cannot be revived. An explicit choice of an
            // owner still using that photo gets a fresh image identity instead.
            const source = before.attachments.find(a => a.id === photo.id) ?? photo
            const now = new Date(Math.max(Date.now(), Date.parse(owner.updatedAt) + 1)).toISOString()
            const copy = { ...structuredClone(source), id: crypto.randomUUID(), revision: 1, factId: crypto.randomUUID(), createdAt: now, updatedAt: now, deletedAt: null } as AppData['attachments'][number]
            chosen.attachments.push(copy)
            Object.assign(owner, { attachmentId: copy.id, revision: owner.revision + 1, factId: crypto.randomUUID(), updatedAt: now })
            keys.add(key); keys.add(rowKey('attachments', copy.id))
          } else if (photo && !photo.deletedAt && ownerKey(photo.ownerType, photo.ownerId) === key) {
            const canonical = structuredClone(photo) as unknown as AppData['attachments'][number]
            if (index < 0) chosen.attachments.push(canonical); else chosen.attachments[index] = canonical
            keys.delete(rowKey('attachments', canonical.id))
          }
        }
      }
      for (const [index, photo] of chosen.attachments.entries()) {
        const canonical = shadow.find(row => row.table === 'attachments' && row.id === photo.id)?.data
        if (ownerKey(photo.ownerType, photo.ownerId) === key && canonical?.deletedAt) {
          chosen.attachments[index] = structuredClone(canonical) as unknown as AppData['attachments'][number]
          keys.delete(rowKey('attachments', photo.id))
          continue
        }
        if (photo.deletedAt || ownerKey(photo.ownerType, photo.ownerId) !== key || (owner && !owner.deletedAt && owner.attachmentId === photo.id)) continue
        const now = new Date(Math.max(Date.now(), Date.parse(photo.updatedAt) + 1)).toISOString()
        Object.assign(photo, { revision: photo.revision + 1, factId: crypto.randomUUID(), updatedAt: now, deletedAt: now })
        keys.add(rowKey('attachments', photo.id))
      }
    }
    await validatePortableData(chosen)
    await this.database.transaction('rw', this.database.tables, async () => {
      await this.current(b)
      for (const table of domainTables) {
        const actual = await this.database.table(table).toArray()
        if (canonicalJSON(actual.map(({ blob: _blob, ...r }) => r)) !== canonicalJSON((before[table] ?? []).map(r => { const { blob: _blob, ...rest } = r as unknown as Record<string, unknown>; return rest }))) throw Error('本地记录已变更，请重新核对 / Local records changed; review again')
        await this.database.table(table).bulkPut(chosen[table] ?? [])
      }
      // Superseded intents remain stored for audit; only the explicit new choice is sent.
      for (const op of queued) await this.database.syncOutbox.update(op.seq!, { status: 'superseded' })
      const changes: OutboxEntry['changes'] = []
      for (const key of keys) {
        const [table, id] = key.split(':') as [typeof domainTables[number], string]
        const data = (chosen[table] as unknown as DomainRow[]).find(x => x.id === id) ?? [...queued].reverse().flatMap(op=>op.changes).find(c=>c.table===table&&c.id===id&&c.data.deletedAt)?.data
        if (data) changes.push({ table, id, baseRevision: shadow.find(x => x.key === key)?.serverRevision ?? 0, data })
      }
      if (changes.length) await this.database.syncOutbox.add({ opId: crypto.randomUUID(), changes, status: 'pending', createdAt: new Date().toISOString() })
      for (const c of conflicts) await this.database.conflictArchive.add(archiveConflict(c))
      await this.database.syncConflicts.clear()
    })
    await this.run()
  }
}
export const syncClient = new SyncClient()
export function startSync(): () => void {
  const run = () => { if (navigator.onLine && document.visibilityState !== 'hidden') void syncClient.run().catch(() => {}) }
  window.addEventListener('online', run); window.addEventListener('coffee-data-written', run); document.addEventListener('visibilitychange', run)
  const interval = window.setInterval(run, 30000); run()
  return () => { clearInterval(interval); window.removeEventListener('online', run); window.removeEventListener('coffee-data-written', run); document.removeEventListener('visibilitychange', run) }
}
