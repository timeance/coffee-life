export type Lang = 'zh' | 'en'
export type Method = 'pour_over' | 'espresso'
export type ParamMap = Record<string, string | number | null>
export type Relation = 'included' | 'excluded'
export interface Entity { id: string; datasetId: string; revision: number; createdAt: string; updatedAt: string; deletedAt?: string | null; factId?: string }
export interface Coffee extends Entity {
  name: string; roaster: string; country: string; region: string; farm: string; altitude: string;
  variety: string; process: string; roast: string; merchantFlavor: string; link: string;
  notes: string; experience: string; nextTry: string; favorite: boolean; ratingHalf: number | null; buyAgain: boolean | null
}
export interface Bag extends Entity {
  coffeeId: string; name: string; initialMg: number | null; priceMinor: number | null; currency: string;
  purchaseDate: string | null; roastDate: string | null; openDate: string | null;
  channel: string; storage: string; restDays: number | null; drinkDays: number | null;
  archived: boolean; favorite: boolean; attachmentId: string | null; activeStocktakeId: string | null
}
export interface Equipment extends Entity {
  name: string; kind: 'grinder' | 'machine' | 'dripper' | 'basket' | 'kettle' | 'scale' | 'other';
  brand: string; model: string; purchaseDate: string | null; priceMinor: number | null; currency: string;
  notes: string; attachmentId: string | null; archived: boolean; defaults: ParamMap; hiddenFields: string[]; fieldOrder: string[]
}
export interface GearSet extends Entity { name: string; equipmentIds: string[]; defaults: ParamMap; hiddenFields: string[]; fieldOrder: string[]; archived: boolean }
export interface Recipe extends Entity {
  name: string; method: Method; target: ParamMap; settings: ParamMap; equipmentIds: string[];
  coffeeId: string | null; scope: 'general' | 'coffee' | 'equipment' | 'combination' | 'attributes';
  roast: string; process: string; notes: string; steps: string; favorite: boolean; isDefault: boolean; archived: boolean
}
export interface FieldSnapshot { key: string; label: string; labelEn: string; unit: string; type: 'number' | 'text'; value: string | number | null }
export type CustomFieldType = 'number' | 'text' | 'select' | 'boolean'
// Numbers are canonical decimal strings, never binary floating point values.
export type CustomValue = string | boolean | null
export interface FieldDefinition extends Entity {
  key: string; label: string; labelEn: string; unit: string; type: CustomFieldType;
  options: string[]; methods: Method[]; equipmentIds: string[]; hidden: boolean; order: number
}
export interface CustomSnapshot {
  definitionId: string; key: string; label: string; labelEn: string; unit: string;
  type: CustomFieldType; options: string[]; value: CustomValue
}
export interface TimerStage { id: string; label: string; targetMs: number | null; targetWaterMg: number | null }
export interface TimerMark {
  id: string; kind: 'mark' | 'first_drop' | 'continuous' | 'stage';
  elapsedMs: number; weightMg: number | null; stageId?: string
}
export interface BrewTimerSession {
  brewId: string; method: Method; status: 'running' | 'paused' | 'finished';
  mode: 'count_up' | 'count_down'; elapsedMs: number; runningSince: number | null;
  targetDurationMs: number | null; stages: TimerStage[]; marks: TimerMark[];
  finalWeightMg: number | null
}
export interface Brew extends Entity {
  bagId: string; method: Method; equipmentIds: string[]; gearSetId: string | null; recipeId: string | null;
  state: 'draft' | 'saved'; outcome: 'normal' | 'failed' | 'dial_in'; occurredAt: string; timeZone: string;
  lateEntry: boolean; observedStocktakeId: string | null;
  target: ParamMap; settings: ParamMap; actual: ParamMap;
  equipmentSnapshot: Equipment[]; recipeSnapshot: Recipe | null; fieldSnapshots: FieldSnapshot[];
  ratingHalf: number | null; sensory: Record<string, number | null>; tags: string[]; defects: string[];
  notes: string; nextTry: string; favorite: boolean
  timer?: BrewTimerSession
  customValues?: Record<string, CustomValue>
  customSnapshots?: CustomSnapshot[]
}
export interface InventoryAdjustment extends Entity { bagId: string; amountMg: number; notes: string; lateEntry: boolean; observedStocktakeId: string | null }
export interface Stocktake extends Entity {
  bagId: string; absoluteMg: number; notes: string;
  coverage: Record<string, { revision: number; amountMg: number; factId?: string }>;
  relations: Record<string, { revision: number; relation: Relation; factId?: string }>
}
export interface Attachment extends Entity { ownerType: 'bag' | 'equipment'; ownerId: string; mime: string; size: number; sha256: string; blob: Blob }
export interface Setting { key: string; value: unknown }
export interface ConflictArchive { id: string; createdAt: string; table: string; entityId: string; base: Record<string, unknown> | null; local: Record<string, unknown> | null; remote: Record<string, unknown> }
export interface InventoryResult { balanceMg: number | null; uncertain: { key: string; label: string; amountMg: number; revision: number; factId?: string }[]; negative: boolean }
export interface AppData { coffees: Coffee[]; bags: Bag[]; equipment: Equipment[]; gearSets: GearSet[]; recipes: Recipe[]; brews: Brew[]; adjustments: InventoryAdjustment[]; stocktakes: Stocktake[]; attachments: Attachment[]; settings: Setting[]; fieldDefinitions?: FieldDefinition[]; conflictArchive?: ConflictArchive[] }
export interface AISettings { baseUrl: string; apiKey: string; model: string; visionModel: string }
