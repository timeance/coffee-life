import { db, type CoffeeDB } from './db'
import { syncClient, type SyncClient } from './sync'
import type { SyncBinding } from './syncTypes'

/** A temporary pause owns only the binding/dataset captured when it starts. */
export async function beginLocalMaintenance(database: CoffeeDB = db, client: Pick<SyncClient, 'pause' | 'run'> = syncClient) {
  const initial = await database.transaction('rw', [database.syncState, database.settings], async () => {
    const binding = await database.syncState.get('binding')
    const datasetId = (await database.settings.get('datasetId'))?.value
    // pause(true) aborts in-flight requests without clearing transport evidence.
    await client.pause(true)
    return { binding, datasetId }
  })
  let closed = false
  let replacement: Promise<void> | undefined
  const matches = async (binding: SyncBinding | undefined) =>
    binding?.generation === initial.binding?.generation &&
    binding?.localDatasetId === initial.binding?.localDatasetId &&
    (await database.settings.get('datasetId'))?.value === initial.datasetId

  const cancel = async () => {
    // Unmount during a replacement must not resume sync before its outcome.
    await replacement?.catch(() => {})
    if (closed) return
    closed = true
    const resume = await database.transaction('rw', [database.syncState, database.settings], async () => {
      const binding = await database.syncState.get('binding')
      if (!binding || !initial.binding || !await matches(binding)) return false
      await database.syncState.update('binding', { paused: initial.binding.paused })
      return !initial.binding.paused
    })
    if (resume) void client.run().catch(() => {})
  }
  const replace = async (action: () => Promise<void>) => {
    if (closed || replacement) throw Error('恢复操作已结束 / Maintenance already ended')
    replacement = database.transaction('rw', database.tables, async () => {
      const binding = await database.syncState.get('binding')
      if (!await matches(binding)) throw Error('绑定或本地数据已变更，请重新选择 / Binding or local data changed; start again')
      await client.pause(true)
      await action()
    }).then(() => { closed = true })
    try { await replacement } catch (error) { await cancel(); throw error }
  }
  return { cancel, replace }
}

export type LocalMaintenance = Awaited<ReturnType<typeof beginLocalMaintenance>>
