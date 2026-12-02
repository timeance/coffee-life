import { describe, expect, it } from 'vitest'
import { inspectRecipe, recipeFile, recipeText } from '../src/lib/recipeShare'
import type { Recipe } from '../src/lib/models'
const recipe = { name:'私家配方',method:'espresso',target:{targetDoseMg:18000,targetYieldMg:36000},settings:{grind:'3 turns'},roast:'',process:'',steps:'30s',notes:'Review',id:'private-id',datasetId:'private-dataset',coffeeId:'private-coffee',equipmentIds:['private-gear'],favorite:true,isDefault:true } as unknown as Recipe
describe('portable recipe exchange',()=>{
  it('exports a new-plan format without local identities, defaults or history',async()=>{
    const file=recipeFile(recipe),text=await file.text(),plan=await inspectRecipe(file)
    expect(text).not.toMatch(/private-|favorite|isDefault/);expect(plan.target.targetDoseMg).toBe(18000)
    expect(recipeText(recipe,'zh')).toContain('目标粉量: 18 g');expect(recipeText(recipe,'en')).toContain('Target dose: 18 g')
  })
  it('rejects unknown fields and measured quantities before opening a review draft',async()=>{
    const raw=JSON.parse(await recipeFile(recipe).text());raw.recipe.target={doseMg:18000}
    await expect(inspectRecipe(new Blob([JSON.stringify(raw)]))).rejects.toThrow(/parameter/)
    raw.recipe.target={targetDoseMg:18000};raw.recipe.apiKey='not-allowed'
    await expect(inspectRecipe(new Blob([JSON.stringify(raw)]))).rejects.toThrow(/fields/)
  })
})
