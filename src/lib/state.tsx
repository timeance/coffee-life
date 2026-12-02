import { createContext, useContext } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, active } from './db'
import type { AppData, Lang } from './models'
export interface UIContextValue { lang:Lang; tx:(zh:string,en:string)=>string; notify:(message:string)=>void; navigate:(page:string)=>void }
export const UIContext = createContext<UIContextValue>({lang:'zh',tx:(a)=>a,notify:()=>{},navigate:()=>{}})
export const useUI = ()=>useContext(UIContext)
export function useData():AppData|undefined {
  return useLiveQuery(async()=>db.transaction('r',db.tables, async()=>({coffees:active(await db.coffees.toArray()),bags:active(await db.bags.toArray()),equipment:active(await db.equipment.toArray()),gearSets:active(await db.gearSets.toArray()),recipes:active(await db.recipes.toArray()),brews:active(await db.brews.toArray()),adjustments:active(await db.adjustments.toArray()),stocktakes:active(await db.stocktakes.toArray()),attachments:active(await db.attachments.toArray()),fieldDefinitions:active(await db.fieldDefinitions.toArray()),settings:await db.settings.toArray()})))
}
