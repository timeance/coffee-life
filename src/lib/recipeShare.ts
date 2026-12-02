import type { Method, ParamMap, Recipe } from './models'
import { validateParams } from './domain'
import { displayParam, fields } from './fields'

/** Keep only the built-in parameters applicable to this method and section. */
export function applicableParams(value: ParamMap, method: Method, section: 'target' | 'settings' | 'actual'): ParamMap {
  return Object.fromEntries(Object.entries(value).filter(([key]) => fields.some(f => f.key === key && f.section === section && (!f.methods || f.methods.includes(method)))))
}

export function recipeFile(recipe: Recipe): Blob {
  return new Blob([JSON.stringify({ format: 'coffee-life-recipe', version: 1, recipe: { name: recipe.name, method: recipe.method, target: recipe.target, settings: recipe.settings, roast: recipe.roast, process: recipe.process, steps: recipe.steps, notes: recipe.notes } }, null, 2)], { type: 'application/json' })
}
export function recipeText(recipe: Recipe, lang: 'zh' | 'en'): string {
  const tx = (zh: string, en: string) => lang === 'zh' ? zh : en
  return [recipe.name, recipe.method === 'espresso' ? tx('意式', 'Espresso') : tx('手冲', 'Pour-over'), ...(['target', 'settings'] as const).flatMap(section => Object.entries(recipe[section]).filter(([, v]) => v !== null && v !== '').map(([key, value]) => { const f = fields.find(f => f.key === key); return `${f ? tx(f.zh, f.en) : key}: ${displayParam(key, value)}` })), recipe.steps, recipe.notes].filter(Boolean).join('\n')
}
export async function inspectRecipe(file: Blob): Promise<Pick<Recipe, 'name' | 'method' | 'target' | 'settings' | 'roast' | 'process' | 'steps' | 'notes'>> {
  if (file.size > 128 * 1024) throw Error('配方文件超过 128 KB / Recipe file exceeds 128 KB')
  const raw = JSON.parse(await file.text())
  const keys = ['name', 'method', 'target', 'settings', 'roast', 'process', 'steps', 'notes']
  if (!raw || raw.format !== 'coffee-life-recipe' || raw.version !== 1 || Object.keys(raw).some(k => !['format', 'version', 'recipe'].includes(k)) || !raw.recipe || typeof raw.recipe !== 'object' || Array.isArray(raw.recipe)) throw Error('配方格式无效 / Invalid recipe format')
  const value = raw.recipe
  if (Object.keys(value).length !== keys.length || keys.some(k => !Object.hasOwn(value, k)) || !['pour_over', 'espresso'].includes(value.method)) throw Error('配方字段无效 / Invalid recipe fields')
  for (const key of ['name', 'roast', 'process', 'steps', 'notes']) if (typeof value[key] !== 'string' || value[key].length > 20000 || key === 'name' && !value[key].trim()) throw Error('配方文字无效 / Invalid recipe text')
  for (const section of ['target', 'settings']) {
    validateParams(value[section])
    for (const key of Object.keys(value[section])) if (!fields.some(f => f.key === key && f.section === section && (!f.methods || f.methods.includes(value.method)))) throw Error('配方参数无效 / Invalid recipe parameter')
  }
  return value
}
