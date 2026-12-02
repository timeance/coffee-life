export type SyncTable = 'coffees' | 'bags' | 'equipment' | 'gearSets' | 'recipes' | 'brews' | 'adjustments' | 'stocktakes' | 'attachments' | 'fieldDefinitions';
export interface SyncChange { table: SyncTable; id: string; baseRevision: number; baseOpId?: string; data: Record<string, unknown> }
export interface SyncEnvelope { protocol: 1; epoch: string; opId: string; changes: SyncChange[] }
export interface ServerChange { table: SyncTable; id: string; serverRevision: number; data: Record<string, unknown> }
export interface SyncReceipt { status: 'applied' | 'conflict'; opId: string; epoch: string; changes: ServerChange[]; conflict?: { reason: string; candidates: SyncChange[] } }
export interface ChangesPage { epoch: string; watermark: number; cursor: number; hasMore: boolean; changes: (ServerChange & { seq: number })[] }
export const SYNC_TABLES: readonly SyncTable[];
export function canonicalJSON(value: unknown): string;
export function validateEnvelope(value: unknown): SyncEnvelope;
export function isRecord(value: unknown): value is Record<string, unknown>;
