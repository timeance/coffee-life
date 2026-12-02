import type { ParamMap, Coffee, Bag } from './models'
import { fields } from './fields'
import { parseScaled } from './domain'
export function normalizeParams(value:ParamMap):ParamMap {
  const result:ParamMap={}
  for (const [key,v] of Object.entries(value)) {
    const f=fields.find(f=>f.key===key)
    if(!f)continue
    if(f.text)result[key]=v==null?null:String(v).trim()
    else {try{result[key]=typeof v==='number'?v:parseScaled(v==null?'':String(v),f.scale,f.min,f.max)}catch{throw Error(`${f.zh} / ${f.en}: 请检查范围与小数位数 / Check range and decimal precision`)}}
  }
  return result
}
export const grams = (mg:number|null|undefined)=>mg==null?'—':`${new Intl.NumberFormat(undefined,{maximumFractionDigits:3}).format(mg/1000)} g`
export const moneyScale = (currency:string)=>10**(new Intl.NumberFormat('en',{style:'currency',currency}).resolvedOptions().maximumFractionDigits??2)
export const amount = (minor:number|null|undefined,currency='CNY')=>minor==null?'—':new Intl.NumberFormat(undefined,{style:'currency',currency}).format(minor/moneyScale(currency))
export const dateText = (value:string|null|undefined)=>value||'—'
export function errorMessage(e:unknown) {
  const message=e instanceof Error?e.message:'保存失败 / Could not save'
  if(/Revision conflict|Stale dataset/.test(message))return '数据已在其他页面修改或恢复，请保留当前输入并重新打开核对。 / Data changed or was restored elsewhere. Keep your input and reopen to review.'
  if(typeof document==='undefined'||!document.documentElement.lang.startsWith('en')||!message.startsWith('AI_'))return message
  const code=message.split(':')[0]
  const descriptions:Record<string,string>={AI_BASE_URL:'Use an HTTPS API root (HTTP is allowed on loopback), without credentials, query, fragment or chat/completions.',AI_CONFIG:'Configure an API key and default model, then save the settings.',AI_STORAGE:'Local AI settings could not be read or saved.',AI_TIMEOUT:'The request timed out. Retry or enter the fields manually.',AI_ABORT:'The request was cancelled.',AI_PARSE:'The response is too large or could not be parsed. Continue manually.',AI_NETWORK:'A network or browser restriction prevented access; the exact cause is unknown. Check HTTPS and browser access support, or continue manually.',AI_IMAGE:'Choose a valid PNG/JPEG/WebP image, up to 10 MB.'}
  const description=descriptions[code]||(code.startsWith('AI_AUTH_')?'Check the credential and endpoint permissions.':code.startsWith('AI_REQUEST_')?'Check the model and request format; image input may be unsupported. Continue manually.':code.startsWith('AI_HTTP_')?'The endpoint is unavailable. Retry later.':'The AI request failed. Continue manually.')
  return `${code}: ${description}`
}
export const coffeeName = (bag:Bag|undefined,coffees:Coffee[])=>bag?(coffees.find(c=>c.id===bag.coffeeId)?.name||bag.name):'—'
export const calendarDays = (date:string|null)=>date?Math.floor((Date.UTC(new Date().getFullYear(),new Date().getMonth(),new Date().getDate())-Date.parse(date+'T00:00:00Z'))/86400000):null
export const localDateTime = (date:string)=>{const d=new Date(date);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16)}
export const listText = (value:string)=>[...new Set(value.split(/[,，\n]/).map(s=>s.trim()).filter(Boolean))]
export function download(blob:Blob,name:string){const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
