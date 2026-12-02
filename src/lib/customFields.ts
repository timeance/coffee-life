import type { Brew, CustomFieldType, CustomSnapshot, CustomValue, FieldDefinition, Method } from './models'
import { validateTimer } from './timer'

const TYPES: CustomFieldType[] = ['number', 'text', 'select', 'boolean']
const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype'])
function record(value: unknown): asserts value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Custom field: object required')
}
function shape(value: Record<string, unknown>, names: string): void {
  const allowed = new Set(names.split(' '))
  if (Object.keys(value).some(k => !allowed.has(k))) throw Error('Unexpected custom field property')
}
function text(value: unknown, name: string, required = false, max = 200): asserts value is string {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) throw Error(`${name}: invalid text`)
}
function key(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_-]{0,99}$/.test(value) || FORBIDDEN.has(value)) throw Error('Invalid stable field key')
}
function strings(value: unknown, name: string, max = 100): asserts value is string[] {
  if (!Array.isArray(value) || value.length > max || new Set(value).size !== value.length) throw Error(`${name}: unique text array required`)
  for (const item of value) text(item, name, true)
}

/** No exponent, rounding or conversion through Number; the returned string is canonical. */
export function normalizeCustomNumber(value: string): string {
  if (typeof value !== 'string' || value.length > 100 || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value.trim())) throw Error('Number: use a decimal, not exponent notation')
  const raw = value.trim(), negative = raw.startsWith('-')
  const [whole = '', fraction = ''] = raw.replace(/^[+-]/, '').split('.')
  const integer = whole.replace(/^0+/, '') || '0'
  const decimal = fraction.replace(/0+$/, '')
  const significant = (integer + decimal).replace(/^0+/, '').length
  if (fraction.length > 6 || significant > 15 || integer.length > 10 || (integer.length === 10 && (integer !== '1000000000' || !!decimal))) throw Error('Number: at most 15 significant digits, 6 decimals and |x| <= 1e9')
  const normalized = integer + (decimal ? `.${decimal}` : '')
  return `${negative && normalized !== '0' ? '-' : ''}${normalized}`
}

export function validateFieldDefinition(value: unknown): asserts value is FieldDefinition {
  record(value)
  shape(value, 'id datasetId revision createdAt updatedAt deletedAt factId key label labelEn unit type options methods equipmentIds hidden order')
  for (const name of ['id', 'datasetId', 'createdAt', 'updatedAt']) text(value[name], name, true)
  if (!Number.isSafeInteger(value.revision) || (value.revision as number) < 0 || (value.revision as number) >= Number.MAX_SAFE_INTEGER) throw Error('Invalid field revision')
  for (const name of ['createdAt', 'updatedAt']) if (!Number.isFinite(Date.parse(value[name] as string))) throw Error('Invalid field timestamp')
  if (value.deletedAt != null && (typeof value.deletedAt !== 'string' || !Number.isFinite(Date.parse(value.deletedAt)))) throw Error('Invalid field deletion timestamp')
  if (value.factId !== undefined) text(value.factId, 'factId', true)
  key(value.key); text(value.label, 'label', true); text(value.labelEn, 'labelEn'); text(value.unit, 'unit')
  if (!TYPES.includes(value.type as CustomFieldType)) throw Error('Invalid custom field type')
  strings(value.options, 'options')
  if (value.type === 'select' ? !value.options.length : !!value.options.length) throw Error('Only select fields need options')
  strings(value.methods, 'methods', 2)
  if (value.methods.some(m => !['espresso', 'pour_over'].includes(m))) throw Error('Invalid field method')
  strings(value.equipmentIds, 'equipmentIds')
  if (typeof value.hidden !== 'boolean' || !Number.isSafeInteger(value.order) || Math.abs(value.order as number) > 1e6) throw Error('Invalid field visibility or order')
}

function validateValue(value: unknown, definition: Pick<CustomSnapshot, 'type' | 'options'>): asserts value is CustomValue {
  if (value === null) return
  if (definition.type === 'boolean') { if (typeof value !== 'boolean') throw Error('Boolean field requires true, false or null'); return }
  text(value, 'value', false, 20000)
  if (definition.type === 'number' && normalizeCustomNumber(value) !== value) throw Error('Custom number must be a canonical decimal string')
  if (definition.type === 'select' && !definition.options.includes(value)) throw Error('Value is not in the original select options')
}

export function validateCustomSnapshot(value: unknown): asserts value is CustomSnapshot {
  record(value); key(value.key); text(value.definitionId, 'definitionId', true)
  shape(value, 'definitionId key label labelEn unit type options value')
  text(value.label, 'label', true); text(value.labelEn, 'labelEn'); text(value.unit, 'unit')
  if (!TYPES.includes(value.type as CustomFieldType)) throw Error('Invalid snapshot type')
  strings(value.options, 'options')
  if (value.type === 'select' ? !value.options.length : !!value.options.length) throw Error('Invalid snapshot options')
  validateValue(value.value, value as unknown as CustomSnapshot)
}

export function applicableFields(definitions: readonly FieldDefinition[], method: Method, equipmentIds: readonly string[]): FieldDefinition[] {
  return definitions.filter(d => !d.deletedAt && !d.hidden && (!d.methods.length || d.methods.includes(method)) && (!d.equipmentIds.length || d.equipmentIds.some(id => equipmentIds.includes(id)))).sort((a, b) => a.order - b.order || a.key.localeCompare(b.key))
}

/** Existing snapshots win, including while editing saved history after deletion/type changes. */
export function captureCustomSnapshots(brew: Brew, definitions: readonly FieldDefinition[], previous?: Brew): CustomSnapshot[] {
  const original = previous?.state === 'saved' ? previous.customSnapshots ?? [] : brew.customSnapshots ?? []
  if (!Array.isArray(original) || original.length > 100) throw Error('Too many custom snapshots')
  const snapshots = new Map<string, CustomSnapshot>()
  for (const snapshot of original) {
    validateCustomSnapshot(snapshot)
    if (snapshots.has(snapshot.key)) throw Error('Duplicate custom snapshot key')
    snapshots.set(snapshot.key, structuredClone(snapshot))
  }
  const values = brew.customValues ?? {}
  record(values)
  if (Object.keys(values).length > 100) throw Error('Too many custom values')
  for (const [fieldKey, value] of Object.entries(values)) {
    key(fieldKey)
    let snapshot = snapshots.get(fieldKey)
    if (!snapshot) {
      // Saved history cannot acquire a new meaning from today's definitions.
      if (previous?.state === 'saved' || brew.state === 'saved' && brew.revision > 0 && !previous) throw Error(`Missing original custom snapshot: ${fieldKey}`)
      const d = definitions.find(d => d.key === fieldKey && d.datasetId === brew.datasetId && !d.deletedAt)
      if (!d) throw Error(`Unknown custom field: ${fieldKey}`)
      validateFieldDefinition(d)
      snapshot = { definitionId: d.id, key: d.key, label: d.label, labelEn: d.labelEn, unit: d.unit, type: d.type, options: [...d.options], value: null }
    }
    validateValue(value, snapshot)
    snapshots.set(fieldKey, { ...snapshot, value })
  }
  return [...snapshots.values()]
}

/** Shared by repository and backup. Alpha objects without extras remain valid. */
export function validateExtras(brew: Brew, definitions: readonly FieldDefinition[] = [], previous?: Brew): void {
  if (brew.customValues !== undefined) record(brew.customValues)
  if (brew.timer !== undefined) {
    validateTimer(brew.timer, brew.id, brew.method)
    if (brew.state === 'saved' && brew.timer.status !== 'finished') throw Error('Finish or reset the timer before saving the brew')
  }
  if (brew.customSnapshots !== undefined) {
    if (!Array.isArray(brew.customSnapshots) || brew.customSnapshots.length > 100) throw Error('Invalid custom snapshots')
    const keys = new Set<string>()
    for (const snapshot of brew.customSnapshots) {
      validateCustomSnapshot(snapshot)
      if (keys.has(snapshot.key)) throw Error('Duplicate custom snapshot key')
      keys.add(snapshot.key)
      // Existing entity edits can update the value map alone; capture refreshes values
      // under the previous metadata. Standalone imported snapshots must agree exactly.
      if (!previous && brew.customValues && Object.hasOwn(brew.customValues, snapshot.key) && brew.customValues[snapshot.key] !== snapshot.value) throw Error('Snapshot and custom value disagree')
    }
  }
  captureCustomSnapshots(brew, definitions, previous)
}
