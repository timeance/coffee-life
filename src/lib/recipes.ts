import type { Brew, Coffee, Method, Recipe } from './models'

export interface RecipeContext {
  method?: Method
  coffee?: Pick<Coffee, 'id' | 'roast' | 'process'>
  equipmentIds?: readonly string[]
}

// An absent equipment context (bean details) is different from choosing no equipment.
export function recipeApplicability(recipe: Recipe, context: RecipeContext): 'match' | 'needs-equipment' | 'mismatch' {
  if (recipe.deletedAt || recipe.archived || (context.method && recipe.method !== context.method)) return 'mismatch'
  if (recipe.scope === 'coffee' || recipe.scope === 'combination') {
    if (!recipe.coffeeId || recipe.coffeeId !== context.coffee?.id) return 'mismatch'
  }
  if (recipe.scope === 'attributes') {
    const normalize = (value: string) => value.trim().toLowerCase()
    if (!recipe.roast.trim() && !recipe.process.trim()) return 'mismatch'
    if (recipe.roast.trim() && normalize(recipe.roast) !== normalize(context.coffee?.roast ?? '')) return 'mismatch'
    if (recipe.process.trim() && normalize(recipe.process) !== normalize(context.coffee?.process ?? '')) return 'mismatch'
  }
  if (recipe.scope === 'equipment' || recipe.scope === 'combination') {
    if (!recipe.equipmentIds.length) return 'mismatch'
    if (!context.equipmentIds) return 'needs-equipment'
    if (!recipe.equipmentIds.every(id => context.equipmentIds!.includes(id))) return 'mismatch'
  }
  return 'match'
}

export function usualRecipes(recipes: Recipe[], brews: Brew[], context: RecipeContext, bagId: string): Recipe[] {
  const counts = new Map<string, number>()
  for (const brew of brews) {
    if (!brew.deletedAt && brew.state === 'saved' && brew.bagId === bagId && brew.recipeId) {
      counts.set(brew.recipeId, (counts.get(brew.recipeId) ?? 0) + 1)
    }
  }
  return recipes.filter(recipe => recipeApplicability(recipe, context) === 'match')
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0))
}

// Applying a recipe only changes the plan; measurements and review belong to this cup.
export function recipePlan(brew: Brew, recipe: Recipe): Partial<Brew> {
  const equipmentIds = recipe.equipmentIds.length ? [...recipe.equipmentIds] : [...brew.equipmentIds]
  const unchanged = equipmentIds.length === brew.equipmentIds.length && equipmentIds.every(id => brew.equipmentIds.includes(id))
  return {
    recipeId: recipe.id, method: recipe.method, target: { ...recipe.target }, settings: { ...recipe.settings },
    equipmentIds, gearSetId: unchanged ? brew.gearSetId : null,
  }
}

// Copy only plans into the next cup; never copy an observation or a previous outcome.
export function reuseBrewPlan(source?: Brew): Partial<Brew> {
  return {
    target: { ...source?.target }, settings: { ...source?.settings },
    ...(source ? { equipmentIds: [...source.equipmentIds], gearSetId: source.gearSetId, recipeId: source.recipeId } : { recipeId: null }),
    actual: {}, outcome: 'normal', ratingHalf: null, sensory: {}, tags: [], defects: [], notes: '', nextTry: '', favorite: false,
  }
}
