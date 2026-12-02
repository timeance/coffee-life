import { describe, expect, it } from 'vitest'
import type { Brew, Coffee, Recipe } from '../src/lib/models'
import { recipeApplicability, recipePlan, reuseBrewPlan, usualRecipes } from '../src/lib/recipes'

const meta = { id: 'recipe', datasetId: 'dataset', revision: 1, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z' }
const coffee = { id: 'coffee', roast: 'Light', process: 'Washed' } satisfies Pick<Coffee, 'id' | 'roast' | 'process'>
const context = { coffee, method: 'espresso' as const, equipmentIds: ['grinder', 'machine', 'scale'] }
const recipe = (changes: Partial<Recipe> = {}): Recipe => ({
  ...meta, name: 'Plan', method: 'espresso', scope: 'general', coffeeId: null, equipmentIds: [],
  roast: '', process: '', target: { targetDoseMg: 18000 }, settings: { grind: '5' },
  notes: '', steps: '', favorite: false, isDefault: false, archived: false, ...changes,
})
const brew = (changes: Partial<Brew> = {}): Brew => ({
  ...meta, id: 'brew', bagId: 'bag', method: 'espresso', equipmentIds: ['grinder', 'machine', 'scale'],
  gearSetId: 'set', recipeId: 'recipe', state: 'saved', outcome: 'failed', occurredAt: meta.createdAt,
  timeZone: 'Asia/Hong_Kong', lateEntry: true, observedStocktakeId: 'stocktake',
  target: { targetDoseMg: 20000 }, settings: { grind: '3' }, actual: { doseMg: 19000, yieldMg: 32000 },
  equipmentSnapshot: [], recipeSnapshot: recipe(), fieldSnapshots: [], ratingHalf: 7, sensory: { acidity: 3 },
  tags: ['berry'], defects: ['sour'], notes: 'Measured cup', nextTry: 'Grind finer', favorite: true, ...changes,
})

describe('shared recipe applicability', () => {
  it.each([
    { scope: 'general', coffeeId: 'other', equipmentIds: ['other'], roast: 'Dark' },
    { scope: 'coffee', coffeeId: 'coffee', equipmentIds: ['other'] },
    { scope: 'equipment', equipmentIds: ['machine', 'grinder'], coffeeId: 'other' },
    { scope: 'combination', coffeeId: 'coffee', equipmentIds: ['machine', 'grinder'] },
    { scope: 'attributes', roast: ' light ', process: ' WASHED ', coffeeId: 'other' },
    { scope: 'attributes', roast: 'Light' },
    { scope: 'attributes', process: 'Washed' },
  ] satisfies Partial<Recipe>[])('matches only conditions belonging to scope: %j', changes => {
    expect(recipeApplicability(recipe(changes), context)).toBe('match')
  })

  it.each([
    { scope: 'coffee', coffeeId: 'other' },
    { scope: 'coffee', coffeeId: null },
    { scope: 'equipment', equipmentIds: [] },
    { scope: 'equipment', equipmentIds: ['missing'] },
    { scope: 'combination', coffeeId: 'other', equipmentIds: ['machine'] },
    { scope: 'combination', coffeeId: 'coffee', equipmentIds: ['missing'] },
    { scope: 'attributes', roast: 'Light', process: 'Natural' },
    { scope: 'attributes', roast: 'Dark', process: 'Washed' },
    { scope: 'attributes' },
    { method: 'pour_over' },
    { archived: true },
    { deletedAt: meta.createdAt },
  ] satisfies Partial<Recipe>[])('does not silently match: %j', changes => {
    expect(recipeApplicability(recipe(changes), context)).toBe('mismatch')
  })

  it('does not invent missing coffee attributes or a coffee selection', () => {
    expect(recipeApplicability(recipe({ scope: 'attributes', roast: 'Light' }), { coffee: { ...coffee, roast: '' } })).toBe('mismatch')
    expect(recipeApplicability(recipe({ scope: 'coffee', coffeeId: 'coffee' }), { equipmentIds: [] })).toBe('mismatch')
  })

  it('shows equipment conditions in bean details without claiming they already match', () => {
    const r = recipe({ scope: 'combination', coffeeId: 'coffee', equipmentIds: ['grinder'] })
    expect(recipeApplicability(r, { coffee })).toBe('needs-equipment')
    expect(recipeApplicability(r, { coffee, equipmentIds: [] })).toBe('mismatch')
    expect(recipeApplicability(r, context)).toBe('match')
    expect(recipeApplicability(r, { coffee: { ...coffee, id: 'other' } })).toBe('mismatch')
  })
})

describe('usual recipe ranking', () => {
  it('ranks defaults first, then actual saved uses, excluding draft, deleted and other bags', () => {
    const recipes = [recipe({ id: 'draft-heavy', isDefault: true }), recipe({ id: 'used', isDefault: true }), recipe({ id: 'non-default' })]
    const brews = [
      brew({ id: 'draft', recipeId: 'draft-heavy', state: 'draft' }),
      brew({ id: 'deleted', recipeId: 'draft-heavy', deletedAt: meta.createdAt }),
      brew({ id: 'other-bag', recipeId: 'draft-heavy', bagId: 'other' }),
      brew({ id: 'normal', recipeId: 'used', outcome: 'normal' }),
      brew({ id: 'failed', recipeId: 'used' }),
      ...Array.from({ length: 4 }, (_, i) => brew({ id: `frequent-${i}`, recipeId: 'non-default' })),
    ]
    expect(usualRecipes(recipes, brews, context, 'bag').map(r => r.id)).toEqual(['used', 'draft-heavy', 'non-default'])
    expect(recipes[0].id).toBe('draft-heavy')
  })

  it('never falls back to an inapplicable default or deleted recipe', () => {
    const recipes = [recipe({ id: 'wrong', scope: 'combination', coffeeId: 'other', equipmentIds: ['machine'], isDefault: true }), recipe({ id: 'deleted', deletedAt: meta.createdAt }), recipe({ id: 'match' })]
    expect(usualRecipes(recipes, [], context, 'bag').map(r => r.id)).toEqual(['match'])
    expect(usualRecipes(recipes.slice(0, 2), [], context, 'bag')).toEqual([])
  })
})

describe('applying plans without losing observations', () => {
  it('keeps chosen equipment and its set when loading an equipment-free general recipe', () => {
    const original = brew()
    const loaded = { ...original, ...recipePlan(original, recipe()) }
    expect(loaded.equipmentIds).toEqual(original.equipmentIds)
    expect(loaded.equipmentIds).not.toBe(original.equipmentIds)
    expect(loaded.gearSetId).toBe('set')
    expect(loaded.target).toEqual({ targetDoseMg: 18000 })
  })

  it('clears an incompatible equipment set, but keeps a set when IDs only change order', () => {
    expect(recipePlan(brew(), recipe({ equipmentIds: ['new-grinder'] }))).toMatchObject({ equipmentIds: ['new-grinder'], gearSetId: null })
    expect(recipePlan(brew(), recipe({ equipmentIds: ['scale', 'machine', 'grinder'] })).gearSetId).toBe('set')
  })

  it.each(['saved', 'draft'] as const)('preserves existing %s measurements, review, snapshots and outcome on recipe selection', state => {
    const original = brew({ state })
    const loaded = { ...original, ...recipePlan(original, recipe({ id: 'new-recipe' })) }
    expect(loaded).toMatchObject({
      state, outcome: original.outcome, actual: original.actual, notes: original.notes, nextTry: original.nextTry,
      ratingHalf: original.ratingHalf, sensory: original.sensory, tags: original.tags, defects: original.defects,
      favorite: true, equipmentSnapshot: original.equipmentSnapshot, recipeSnapshot: original.recipeSnapshot,
    })
  })

  it('next-brew reuse copies only plans and resets every observation without copying state or metadata', () => {
    const original = brew()
    const plan = reuseBrewPlan(original)
    expect(plan).toMatchObject({ target: original.target, settings: original.settings, actual: {}, outcome: 'normal', ratingHalf: null, sensory: {}, tags: [], defects: [], notes: '', nextTry: '', favorite: false })
    for (const key of ['state', 'id', 'revision', 'occurredAt', 'lateEntry', 'observedStocktakeId', 'recipeSnapshot', 'equipmentSnapshot', 'fieldSnapshots']) expect(plan).not.toHaveProperty(key)
    expect(plan.target).not.toBe(original.target)
    expect(plan.settings).not.toBe(original.settings)
    expect(plan.equipmentIds).not.toBe(original.equipmentIds)
    expect({ ...brew({ state: 'draft' }), ...plan }.state).toBe('draft')
  })

  it('blank starts remove planned and measured values without inventing a zero dose', () => {
    const blank = { ...brew({ state: 'draft' }), ...reuseBrewPlan() }
    expect(blank).toMatchObject({ target: {}, settings: {}, actual: {}, recipeId: null, ratingHalf: null, notes: '' })
    expect(blank.actual).not.toHaveProperty('doseMg')
  })
})
