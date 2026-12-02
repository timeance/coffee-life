import Dexie, { type EntityTable, type Transaction } from 'dexie'
import type { Coffee, Bag, Equipment, GearSet, Recipe, Brew, InventoryAdjustment, Stocktake, Attachment, Setting, FieldDefinition, ConflictArchive } from './models'
import { domainTables, rowKey, type DomainRow, type DomainTable, type OutboxEntry, type SyncBinding, type SyncConflict, type SyncShadow } from './syncTypes'

const writes = new WeakMap<Transaction, Map<string, { table: DomainTable; id: string; old?: DomainRow }>>()

export class CoffeeDB extends Dexie {
  coffees!: EntityTable<Coffee, 'id'>; bags!: EntityTable<Bag, 'id'>; equipment!: EntityTable<Equipment, 'id'>
  gearSets!: EntityTable<GearSet, 'id'>; recipes!: EntityTable<Recipe, 'id'>; brews!: EntityTable<Brew, 'id'>
  adjustments!: EntityTable<InventoryAdjustment, 'id'>; stocktakes!: EntityTable<Stocktake, 'id'>
  attachments!: EntityTable<Attachment, 'id'>; settings!: EntityTable<Setting, 'key'>
  fieldDefinitions!: EntityTable<FieldDefinition, 'id'>
  syncOutbox!: EntityTable<OutboxEntry, 'seq'>; syncShadow!: EntityTable<SyncShadow, 'key'>
  syncState!: EntityTable<SyncBinding, 'key'>; syncConflicts!: EntityTable<SyncConflict, 'id'>
  conflictArchive!: EntityTable<ConflictArchive, 'id'>
  constructor(name = 'coffee-life') {
    super(name)
    this.version(1).stores({ coffees: 'id, datasetId', bags: 'id, coffeeId, datasetId', equipment: 'id, datasetId', gearSets: 'id, datasetId', recipes: 'id, coffeeId, datasetId', brews: 'id, bagId, state, datasetId', adjustments: 'id, bagId, datasetId', stocktakes: 'id, bagId, datasetId', attachments: 'id, ownerId, datasetId', settings: 'key' })
    this.version(2).stores({ fieldDefinitions: 'id, datasetId, key', syncOutbox: '++seq, &opId, status', syncShadow: 'key', syncState: 'key', syncConflicts: 'id, table, entityId, opId' })
    this.version(3).stores({ conflictArchive: 'id, createdAt' })
    for (const name of domainTables) {
      const table = this.table(name)
      const track = (id: string, old: DomainRow | undefined, tx: Transaction) => {
        const changes = writes.get(tx)
        if (changes && !changes.has(rowKey(name, id))) changes.set(rowKey(name, id), { table: name, id, old })
      }
      table.hook('creating', (key, row, tx) => { track(String(key ?? row.id), undefined, tx) })
      table.hook('updating', (_changes, key, old, tx) => { track(String(key), old as DomainRow, tx) })
      table.hook('deleting', (key, old, tx) => { track(String(key), old as DomainRow, tx) })
    }
  }
  /** Business mutation and its immutable transport intent commit together. */
  async write<T>(fn: () => Promise<T>): Promise<T> {
    const parent = Dexie.currentTransaction
    if (parent && writes.has(parent)) return fn()
    const result = await this.transaction('rw', this.tables, async tx => {
      const touched = new Map<string, { table: DomainTable; id: string; old?: DomainRow }>()
      writes.set(tx, touched)
      const result = await fn()
      const binding = await this.syncState.get('binding')
      if (binding && touched.size) {
        const pending = await this.syncOutbox.where('status').equals('pending').sortBy('seq')
        const changes: OutboxEntry['changes'] = []
        for (const [key, value] of touched) {
          let row = await this.table(value.table).get(value.id) as DomainRow | undefined
          // Physical attachment cleanup is represented by a tombstone on the wire.
          if (!row && value.old) row = { ...value.old, revision: value.old.revision + 1, updatedAt: new Date().toISOString(), deletedAt: new Date().toISOString(), factId: crypto.randomUUID() }
          if (!row) continue
          const prior = [...pending].reverse().find(op => op.changes.some(c => rowKey(c.table, c.id) === key))
          const shadow = await this.syncShadow.get(key)
          changes.push({ table: value.table, id: value.id, baseRevision: shadow?.serverRevision ?? 0, ...(prior ? { baseOpId: prior.opId } : {}), data: structuredClone(row) })
        }
        if (changes.length) await this.syncOutbox.add({ opId: crypto.randomUUID(), changes, status: 'pending', createdAt: new Date().toISOString() })
      }
      return result
    })
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('coffee-data-written'))
    return result
  }
}
export const db = new CoffeeDB()
export const write = <T>(fn: () => Promise<T>) => db.write(fn)
export const active = <T extends { deletedAt?: string | null }>(rows: T[]) => rows.filter(x => !x.deletedAt)
export async function initialize() {
  await db.transaction('rw', db.settings, async () => {
    if (!await db.settings.get('datasetId')) await db.settings.put({ key: 'datasetId', value: crypto.randomUUID() })
    if (!await db.settings.get('deviceId')) await db.settings.put({ key: 'deviceId', value: crypto.randomUUID() })
  })
}
export async function entity() {
  await initialize()
  const datasetId = (await db.settings.get('datasetId'))!.value as string
  const now = new Date().toISOString()
  return { id: crypto.randomUUID(), datasetId, revision: 0, createdAt: now, updatedAt: now, deletedAt: null }
}
