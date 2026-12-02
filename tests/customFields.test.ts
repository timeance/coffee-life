import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { applicableFields, captureCustomSnapshots, normalizeCustomNumber, validateExtras, validateFieldDefinition } from '../src/lib/customFields'
import { db } from '../src/lib/db'
import { saveBrew } from '../src/lib/repository'
import { saveFieldDefinition } from '../src/pages/FieldsPage'
import { addMark, createTimer, finishTimer, timerMeasurements } from '../src/lib/timer'
import type { Bag, Brew, FieldDefinition } from '../src/lib/models'

const meta = { id: 'field', datasetId: 'dataset', revision: 0, createdAt: '2026-12-02T10:00:00Z', updatedAt: '2026-12-02T10:00:00Z' }
const definition = (patch: Partial<FieldDefinition> = {}): FieldDefinition => ({ ...meta, key: 'cf_extraction', label: '萃取', labelEn: 'Extraction', unit: '%', type: 'number', options: [], methods: [], equipmentIds: [], hidden: false, order: 0, ...patch })
const brew = (patch: Partial<Brew> = {}): Brew => ({ ...meta, id: 'brew', bagId: 'bag', method: 'espresso', equipmentIds: [], gearSetId: null, recipeId: null, state: 'draft', outcome: 'normal', occurredAt: meta.createdAt, timeZone: 'Asia/Hong_Kong', lateEntry: false, observedStocktakeId: null, target: {}, settings: {}, actual: {}, equipmentSnapshot: [], recipeSnapshot: null, fieldSnapshots: [], ratingHalf: null, sensory: {}, tags: [], defects: [], notes: '', nextTry: '', favorite: false, ...patch })

describe('exact decimal values', () => {
  it.each([[' +00012.340000 ', '12.34'], ['-.000010', '-0.00001'], ['-0.000000', '0'], ['999999999.999999', '999999999.999999'], ['1000000000', '1000000000'], ['-1000000000', '-1000000000']])('normalizes %s as %s without float rounding', (input, expected) => {
    expect(normalizeCustomNumber(input)).toBe(expected)
  })
  it.each(['1e3', 'NaN', 'Infinity', '0x10', '1,5', '', '1.0000001', '0.0000000', '1000000000.000001', '-1000000001', '9999999999'])('rejects %s', value => {
    expect(() => normalizeCustomNumber(value)).toThrow()
  })
})

describe('custom field semantics', () => {
  it('preserves label/unit/type/options after definitions are edited or deleted', () => {
    const original = definition({ type: 'select', options: ['Fine', 'Coarse'] })
    const current = brew({ customValues: { cf_extraction: 'Fine' } })
    const snapshots = captureCustomSnapshots(current, [original])
    const saved = { ...current, state: 'saved' as const, revision: 1, customSnapshots: snapshots }
    const changed = definition({ label: 'Changed', labelEn: 'Changed', type: 'boolean', options: [], unit: 'bar', deletedAt: meta.updatedAt })
    const edit = { ...saved, customValues: { cf_extraction: 'Coarse' } }
    const next = captureCustomSnapshots(edit, [changed], saved)
    expect(next).toEqual([{ definitionId: 'field', key: 'cf_extraction', label: '萃取', labelEn: 'Extraction', type: 'select', options: ['Fine', 'Coarse'], unit: '%', value: 'Coarse' }])
    expect(saved.customSnapshots[0].value).toBe('Fine')
    expect(() => captureCustomSnapshots({ ...edit, customValues: { cf_extraction: true } }, [changed], saved)).toThrow()
  })
  it('freezes entered draft definitions and does not share options by reference', () => {
    const d = definition({ type: 'select', options: ['A', 'B'] })
    const draft = brew({ customValues: { cf_extraction: 'A' } })
    draft.customSnapshots = captureCustomSnapshots(draft, [d])
    d.label = 'Renamed'; d.options.push('C')
    expect(captureCustomSnapshots(draft, [d])[0]).toMatchObject({ label: '萃取', options: ['A', 'B'], value: 'A' })
  })
  it('keeps null, false and zero distinct and rejects binary floating point numbers', () => {
    const defs = [definition(), definition({ id: 'bool', key: 'flag', type: 'boolean' })]
    const b = brew({ customValues: { cf_extraction: '0', flag: false } })
    expect(captureCustomSnapshots(b, defs).map(s => s.value)).toEqual(['0', false])
    expect(captureCustomSnapshots({ ...b, customValues: { cf_extraction: null, flag: null } }, defs).map(s => s.value)).toEqual([null, null])
    expect(() => validateExtras(brew({ customValues: { cf_extraction: 0 as unknown as string } }), defs)).toThrow()
    expect(() => validateExtras(brew({ customValues: { cf_extraction: '01.0' } }), defs)).toThrow(/canonical/)
  })
  it('filters method/equipment/hidden definitions and orders visible fields', () => {
    const defs = [definition({ key: 'late', order: 9 }), definition({ key: 'early', order: 1, methods: ['espresso'], equipmentIds: ['machine', 'other'] }), definition({ key: 'hidden', hidden: true }), definition({ key: 'pour', methods: ['pour_over'] })]
    expect(applicableFields(defs, 'espresso', ['machine']).map(d => d.key)).toEqual(['early', 'late'])
    expect(applicableFields(defs, 'espresso', []).map(d => d.key)).toEqual(['late'])
  })
  it('accepts Alpha objects, rejects inconsistent imports, and cannot retrofit history without a snapshot', () => {
    expect(() => validateExtras(brew())).not.toThrow()
    const b = brew({ customValues: { cf_extraction: '2' } })
    b.customSnapshots = captureCustomSnapshots(b, [definition()])
    expect(() => validateExtras({ ...b, customValues: { cf_extraction: '3' } }, [definition()])).toThrow(/disagree/)
    expect(() => validateExtras({ ...b, customValues: { cf_extraction: '3' } }, [definition()], b)).not.toThrow()
    expect(() => captureCustomSnapshots(brew({ state: 'saved', revision: 1, customValues: { cf_extraction: '2' }, customSnapshots: [] }), [definition()])).toThrow(/original/)
    expect(() => validateExtras(brew({ customValues: null as unknown as {} }))).toThrow()
  })
  it('rejects invalid definitions and unsafe stable keys', () => {
    expect(() => validateFieldDefinition(definition())).not.toThrow()
    for (const patch of [{ key: '__proto__' }, { methods: ['unknown'] }, { type: 'select', options: [] }, { options: ['unexpected'] }, { equipmentIds: ['same', 'same'] }, { order: 0.5 }]) expect(() => validateFieldDefinition({ ...definition(), ...patch })).toThrow()
    expect(() => validateFieldDefinition({ ...definition(), apiKey: 'must-not-be-kept' })).toThrow(/Unexpected/)
  })
})

beforeEach(async () => {
  await db.transaction('rw', db.tables, async () => { for (const table of db.tables) await table.clear() })
  await db.settings.put({ key: 'datasetId', value: 'dataset' })
})
afterAll(async () => { await db.delete() })

describe('field and brew persistence', () => {
  it('commits the field mutation and its outbox intent together', async () => {
    await db.syncState.put({ key: 'binding', url: 'https://synthetic.invalid', epoch: 'epoch', serverDatasetId: 'server', localDatasetId: 'dataset', generation: 'generation', cursor: 0, paused: false })
    const field = await saveFieldDefinition(definition())
    const pending = await db.syncOutbox.toArray()
    expect(pending).toHaveLength(1)
    expect(pending[0].changes).toHaveLength(1)
    expect(pending[0].changes[0]).toMatchObject({ table: 'fieldDefinitions', id: field.id, data: { key: field.key, revision: 1, factId: field.factId } })
    await expect(saveFieldDefinition({ ...field, revision: 0 })).rejects.toThrow(/Revision/)
    expect(await db.syncOutbox.count()).toBe(1)
  })
  it('enforces CAS/dataset protection, keeps keys stable and never reuses a deleted key', async () => {
    const saved = await saveFieldDefinition(definition())
    expect(saved.revision).toBe(1)
    expect(saved.factId).toBeTruthy()
    await expect(saveFieldDefinition({ ...saved, factId: 'other-device-same-revision' })).rejects.toThrow(/Fact conflict/)
    await expect(saveFieldDefinition({ ...saved, factId: undefined })).rejects.toThrow(/Fact conflict/)
    await expect(saveFieldDefinition({ ...saved, key: 'new_key' })).rejects.toThrow(/cannot change/)
    const changed = await saveFieldDefinition({ ...saved, label: 'Changed' })
    await expect(saveFieldDefinition(saved)).rejects.toThrow(/Revision conflict/)
    await saveFieldDefinition(changed, true)
    await expect(saveFieldDefinition(definition({ id: 'other' }))).rejects.toThrow(/unique/)
    await db.settings.put({ key: 'datasetId', value: 'replacement' })
    await expect(saveFieldDefinition(definition({ id: 'new', key: 'different' }))).rejects.toThrow(/dataset/)
  })
  it('captures first-save values, preserves historical definitions and updates values through repository', async () => {
    const d = await saveFieldDefinition(definition())
    const bag: Bag = { ...meta, id: 'bag', coffeeId: '', name: 'Synthetic bag', initialMg: 100000, priceMinor: null, currency: 'CNY', purchaseDate: null, roastDate: null, openDate: null, channel: '', storage: '', restDays: null, drinkDays: null, archived: false, favorite: false, attachmentId: null, activeStocktakeId: null }
    await db.bags.put(bag)
    const saved = await saveBrew(brew({ state: 'saved', customValues: { cf_extraction: '20.123456' } }))
    expect(saved.customSnapshots?.[0].value).toBe('20.123456')
    await saveFieldDefinition({ ...d, label: 'Changed', unit: 'bar', type: 'boolean' })
    const edited = await saveBrew({ ...saved, customValues: { cf_extraction: '21' } })
    expect(edited.customSnapshots?.[0]).toMatchObject({ label: '萃取', unit: '%', type: 'number', value: '21' })
    expect(await db.brews.count()).toBe(1)
  })
  it('refresh restores one active draft and finishing updates that same draft without making a saved brew', async () => {
    const original = brew({ bagId: '', timer: createTimer({ id: 'brew', method: 'espresso' }, 'count_up', null, [], 1000) })
    const draft = await saveBrew(original)
    const reloaded = (await db.brews.get(draft.id))!
    const marked = addMark(reloaded.timer!, 'first_drop', null, undefined, 6000)
    const timer = finishTimer(marked, 0, 31000)
    const updated = await saveBrew({ ...reloaded, timer, actual: { ...reloaded.actual, ...timerMeasurements(timer) } })
    expect(updated.state).toBe('draft')
    expect(updated.actual).toMatchObject({ durationMs: 30000, yieldMg: 0, firstDropMs: 5000 })
    expect(await db.brews.count()).toBe(1)
  })
})
