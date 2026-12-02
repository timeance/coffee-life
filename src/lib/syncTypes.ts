import type { Entity } from './models'

export const domainTables = ['coffees', 'bags', 'equipment', 'gearSets', 'recipes', 'brews', 'adjustments', 'stocktakes', 'attachments', 'fieldDefinitions'] as const
export type DomainTable = typeof domainTables[number]
export type DomainRow = Entity & Record<string, unknown>
export interface SyncChange { table: DomainTable; id: string; baseRevision: number; baseOpId?: string; data: DomainRow }
export interface OutboxEntry { seq?: number; opId: string; changes: SyncChange[]; status: 'pending' | 'acknowledged' | 'conflict' | 'superseded'; createdAt: string }
export interface SyncBinding { key: 'binding'; url: string; epoch: string; serverDatasetId: string; localDatasetId: string; generation: string; cursor: number; paused: boolean; lastSuccess?: string; error?: string }
export interface SyncShadow { key: string; table: DomainTable; id: string; serverRevision: number; data: DomainRow }
export interface SyncConflict { id: string; table: DomainTable; entityId: string; opId?: string; base: DomainRow | null; local: DomainRow | null; remote: DomainRow; serverRevision: number; createdAt: string }
export interface WireChange { table: DomainTable; id: string; serverRevision: number; data: Record<string, unknown>; seq?: number }
export const rowKey = (table: string, id: string) => `${table}:${id}`
