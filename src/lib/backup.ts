import { Inflate, strFromU8, strToU8, zipSync } from 'fflate'
import { db, initialize } from './db'
import type { AppData, Attachment, Entity } from './models'
import { calendarDate, currency, instant, integer, MAX_MG, MAX_MONEY, validateBag, validateBrew, validateParams } from './domain'
import { fields } from './fields'
import { validateExtras, validateFieldDefinition } from './customFields'
import { canonicalJSON } from '../../shared/protocol.mjs'

const tables = ['coffees','bags','equipment','gearSets','recipes','brews','adjustments','stocktakes','attachments','fieldDefinitions'] as const
const meta = 'id datasetId revision createdAt updatedAt'
const keys: Record<typeof tables[number], string> = {
  coffees: 'name roaster country region farm altitude variety process roast merchantFlavor link notes experience nextTry favorite ratingHalf buyAgain',
  bags: 'coffeeId name initialMg priceMinor currency purchaseDate roastDate openDate channel storage restDays drinkDays archived favorite attachmentId activeStocktakeId',
  equipment: 'name kind brand model purchaseDate priceMinor currency notes attachmentId archived defaults hiddenFields fieldOrder',
  gearSets: 'name equipmentIds defaults hiddenFields fieldOrder archived',
  recipes: 'name method target settings equipmentIds coffeeId scope roast process notes steps favorite isDefault archived',
  brews: 'bagId method equipmentIds gearSetId recipeId state outcome occurredAt timeZone lateEntry observedStocktakeId target settings actual equipmentSnapshot recipeSnapshot fieldSnapshots ratingHalf sensory tags defects notes nextTry favorite',
  adjustments: 'bagId amountMg notes lateEntry observedStocktakeId',
  stocktakes: 'bagId absoluteMg notes coverage relations',
  attachments: 'ownerType ownerId mime size sha256 file',
  fieldDefinitions: 'key label labelEn unit type options methods equipmentIds hidden order',
}
const optional = (table:string) => 'deletedAt factId' + (table==='brews'?' timer customValues customSnapshots':'')
function fail(): never { throw Error('备份格式、引用或完整性校验失败 / Invalid backup structure, references or integrity') }
function object(v: unknown): asserts v is Record<string, any> { if (!v || typeof v !== 'object' || Array.isArray(v) || Object.getPrototypeOf(v) !== Object.prototype) fail() }
function shape(v: unknown, names: string, optional = '') { object(v); const expected=names.split(' '); const allowed=new Set([...expected,...optional.split(' ').filter(Boolean)]); if(Object.keys(v).some(k=>!allowed.has(k)) || expected.some(k=>!Object.hasOwn(v,k)))fail() }
function text(v: unknown, required=false) { if(typeof v!=='string'||v.length>20000|| (required&&!v.trim()))fail() }
function id(v:unknown, nullable=false) { if(nullable&&v===null)return; if(typeof v!=='string'||!/^[\w-]{1,100}$/.test(v))fail() }
function bool(v:unknown) { if(typeof v!=='boolean')fail() }
function list(v:unknown) { if(!Array.isArray(v)||v.length>1000)fail(); v.forEach(x=>text(x,true)); if(new Set(v).size!==v.length)fail() }
function enumeration(v:unknown, allowed:string[]) { if(!allowed.includes(v as string))fail() }
function entity(v:any, datasetId:string) { id(v.id);if(v.datasetId!==datasetId)fail();integer(v.revision,1,Number.MAX_SAFE_INTEGER,'revision',false);instant(v.createdAt,'createdAt');instant(v.updatedAt,'updatedAt');if(v.deletedAt!=null)instant(v.deletedAt,'deletedAt') }
function params(v:unknown, section?:string) { object(v);validateParams(v);for(const [key,value]of Object.entries(v)){const f=fields.find(f=>f.key===key);if(!f||(section&&f.section!==section))fail();if(typeof value==='string')text(value)} }
function layout(v:any) { params(v.defaults);list(v.hiddenFields);list(v.fieldOrder);for(const key of [...v.hiddenFields,...v.fieldOrder])if(!fields.some(f=>f.key===key))fail() }
function equipment(v:any,datasetId:string) {
  shape(v,`${meta} ${keys.equipment}`,optional('equipment'));entity(v,datasetId);text(v.name,true);['brand','model','notes'].forEach(k=>text(v[k]));enumeration(v.kind,['grinder','machine','dripper','basket','kettle','scale','other']);calendarDate(v.purchaseDate,'purchaseDate');integer(v.priceMinor,0,MAX_MONEY,'priceMinor');currency(v.currency);bool(v.archived);id(v.attachmentId,true);layout(v)
}
function recipe(v:any,datasetId:string) {
  shape(v,`${meta} ${keys.recipes}`,optional('recipes'));entity(v,datasetId);text(v.name,true);['roast','process','notes','steps'].forEach(k=>text(v[k]));enumeration(v.method,['espresso','pour_over']);enumeration(v.scope,['general','coffee','equipment','combination','attributes']);params(v.target,'target');params(v.settings,'settings');list(v.equipmentIds);id(v.coffeeId,true);['favorite','isDefault','archived'].forEach(k=>bool(v[k]));if(['coffee','combination'].includes(v.scope)&&!v.coffeeId)fail();if(['equipment','combination'].includes(v.scope)&&!v.equipmentIds.length)fail()
}
async function sha(bytes:Uint8Array) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes as Uint8Array<ArrayBuffer>))].map(b=>b.toString(16).padStart(2,'0')).join('') }
async function snapshot():Promise<AppData> { await initialize();return db.transaction('r',db.tables,async()=>{const data:any={};for(const table of tables)data[table]=await db.table(table).toArray();data.conflictArchive=[...await db.conflictArchive.toArray(),...(await db.syncConflicts.toArray()).map(c=>({id:crypto.randomUUID(),createdAt:c.createdAt,table:c.table,entityId:c.entityId,base:c.base,local:c.local,remote:c.remote}))];data.settings=(await db.settings.toArray()).filter(s=>['datasetId','language','theme'].includes(s.key)).map(({key,value})=>{text(value,true);if(key==='datasetId')id(value);else enumeration(value,key==='language'?['zh','en']:['light','dark','system']);return {key,value}});return data}) }
function serializable(data:AppData) { return {...data,attachments:data.attachments.map(({blob,...a})=>({...a,file:`media/${a.id}.bin`})),...(data.conflictArchive?.length?{conflictArchive:data.conflictArchive.map(c=>({...c,...Object.fromEntries((['base','local','remote'] as const).map(side=>{const row=c[side];if(row?.blob instanceof Blob){const {blob,...rest}=row;return [side,{...rest,file:`conflicts/${c.id}-${side}.bin`}]}return [side,row]}))}))}: {conflictArchive:[]})} }
export async function exportBackup():Promise<Blob> {
  const data=await snapshot();const entries:Record<string,Uint8Array>={};
  entries['data.json']=strToU8(JSON.stringify({format:'coffee-life-backup',version:1,createdAt:new Date().toISOString(),data:serializable(data)}))
  if(tables.reduce((n,t)=>n+(data[t]?.length??0),0)>20000||entries['data.json'].length>8*1024*1024)throw Error('备份数据超过安全上限（20000 个对象 / 8 MB JSON） / Backup data exceeds safety limits (20000 records / 8 MB JSON)')
  for(const a of data.attachments)entries[`media/${a.id}.bin`]=new Uint8Array(await a.blob.arrayBuffer())
  for(const c of data.conflictArchive??[])for(const side of ['base','local','remote'] as const)if(c[side]?.blob instanceof Blob)entries[`conflicts/${c.id}-${side}.bin`]=new Uint8Array(await (c[side]!.blob as Blob).arrayBuffer())
  const files:Record<string,string>={};for(const [name,bytes]of Object.entries(entries))files[name]=await sha(bytes)
  entries['manifest.json']=strToU8(JSON.stringify({format:'coffee-life-backup',version:1,files}))
  if(entries['manifest.json'].length>2*1024*1024||Object.keys(entries).length>20000||Object.values(entries).reduce((n,b)=>n+b.length,0)>64*1024*1024)throw Error('备份未压缩内容超过安全上限 / Unpacked backup exceeds safety limits')
  const zip=zipSync(entries,{level:6});if(zip.length>32*1024*1024)throw Error('备份超过 32 MB，请分批整理图片 / Backup exceeds 32 MB')
  return new Blob([zip as Uint8Array<ArrayBuffer>],{type:'application/zip'})
}
// This format uses single-disk, unencrypted ZIP entries without data descriptors.
// Check both headers and all declared limits before allocating decoded output.
function unpack(bytes:Uint8Array) {
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const u16=(at:number)=>view.getUint16(at,true),u32=(at:number)=>view.getUint32(at,true)
  let end=bytes.length-22
  while(end>=Math.max(0,bytes.length-65557)&&(u32(end)!==0x06054b50||end+22+u16(end+20)!==bytes.length))end--
  if(end<0||end<bytes.length-65557)fail()
  const count=u16(end+10),directory=u32(end+16)
  if(u16(end+4)||u16(end+6)||count!==u16(end+8)||count>20000||directory+u32(end+12)!==end)fail()
  let cursor=directory,total=0
  const names=new Set<string>()
  const entries:{name:string;size:number;start:number;compressed:number;method:number;local:number}[]=[]
  for(let n=0;n<count;n++){
    if(cursor+46>end||u32(cursor)!==0x02014b50)fail()
    const flags=u16(cursor+8),method=u16(cursor+10),compressed=u32(cursor+20),size=u32(cursor+24),length=u16(cursor+28),local=u32(cursor+42)
    const next=cursor+46+length+u16(cursor+30)+u16(cursor+32)
    if(next>end||u16(cursor+34)||flags&~0x0806||![0,8].includes(method))fail()
    const name=strFromU8(bytes.subarray(cursor+46,cursor+46+length))
    if(names.has(name)||!(/^(data|manifest)\.json$/.test(name)||/^media\/[\w-]{1,100}\.bin$/.test(name)||/^conflicts\/[\w-]{1,100}-(base|local|remote)\.bin$/.test(name)))fail()
    names.add(name);total+=size
    if(total>64*1024*1024||size>(name==='data.json'?8*1024*1024:name==='manifest.json'?2*1024*1024:10*1024*1024))fail()
    if(local+30>directory||u32(local)!==0x04034b50||u16(local+6)!==flags||u16(local+8)!==method||u32(local+14)!==u32(cursor+16)||u32(local+18)!==compressed||u32(local+22)!==size||u16(local+26)!==length)fail()
    const start=local+30+length+u16(local+28)
    if(start+compressed>directory||strFromU8(bytes.subarray(local+30,local+30+length))!==name||(method===0&&compressed!==size))fail()
    entries.push({name,size,start,compressed,method,local});cursor=next
  }
  if(cursor!==end)fail()
  let previous=0
  for(const e of [...entries].sort((a,b)=>a.local-b.local)){if(e.local!==previous)fail();previous=e.start+e.compressed}
  if(previous!==directory)fail()
  const files:Record<string,Uint8Array>=Object.create(null)
  for(const e of entries){
    if(e.method===0){files[e.name]=bytes.slice(e.start,e.start+e.compressed);continue}
    const output=new Uint8Array(e.size);let written=0
    // Small compressed chunks bound transient expansion, even if the archive
    // lies about its inflated size. Never trust a fixed-output truncation.
    const inflater=new Inflate(chunk=>{if(written+chunk.length>e.size)fail();output.set(chunk,written);written+=chunk.length})
    if(!e.compressed)fail()
    for(let offset=0;offset<e.compressed;offset+=1024)inflater.push(bytes.subarray(e.start+offset,e.start+Math.min(offset+1024,e.compressed)),offset+1024>=e.compressed)
    if(written!==e.size)fail();files[e.name]=output
  }
  if(!files['manifest.json']||!files['data.json'])fail();return files
}
async function validateData(raw:any, files:Record<string,Uint8Array>):Promise<AppData> {
  // Alpha archives predate custom fields. Missing is empty, never fabricated data.
  shape(raw,[...tables.filter(t=>t!=='fieldDefinitions'),'settings'].join(' '),'fieldDefinitions conflictArchive');raw={...raw,fieldDefinitions:raw.fieldDefinitions??[],conflictArchive:raw.conflictArchive??[]};if(!Array.isArray(raw.settings)||raw.settings.length>3)fail()
  const settings=new Map<string,string>();for(const setting of raw.settings){shape(setting,'key value');if(!['datasetId','language','theme'].includes(setting.key)||settings.has(setting.key))fail();text(setting.value,true);settings.set(setting.key,setting.value)}
  const datasetId=settings.get('datasetId');id(datasetId);if(settings.has('language'))enumeration(settings.get('language'),['zh','en']);if(settings.has('theme'))enumeration(settings.get('theme'),['light','dark','system'])
  const maps:Record<string,Map<string,any>>={};let count=0
  for(const table of tables){if(!Array.isArray(raw[table])||(count+=raw[table].length)>20000)fail();const map=new Map();maps[table]=map;for(const row of raw[table]){shape(row,`${meta} ${keys[table]}`,optional(table));entity(row,datasetId!);if(row.factId!==undefined)id(row.factId);if(map.has(row.id))fail();map.set(row.id,row)}}
  const ref=(table:string,value:any,nullable=false)=>{if(nullable&&value===null)return;id(value);if(!maps[table].has(value))fail()}
  const refs=(table:string,values:any)=>{list(values);values.forEach((v:string)=>ref(table,v))}
  for(const c of raw.coffees){text(c.name,true);for(const k of keys.coffees.split(' ').filter(k=>!['name','favorite','ratingHalf','buyAgain'].includes(k)))text(c[k]);bool(c.favorite);integer(c.ratingHalf,2,10,'ratingHalf');if(c.buyAgain!==null)bool(c.buyAgain)}
  for(const b of raw.bags){validateBag(b);if(b.coffeeId!=='')ref('coffees',b.coffeeId);['name','channel','storage'].forEach(k=>text(b[k]));bool(b.archived);bool(b.favorite);ref('attachments',b.attachmentId,true);ref('stocktakes',b.activeStocktakeId,true);if(b.activeStocktakeId&&maps.stocktakes.get(b.activeStocktakeId).bagId!==b.id)fail()}
  for(const e of raw.equipment){equipment(e,datasetId!);ref('attachments',e.attachmentId,true)}
  for(const s of raw.gearSets){text(s.name,true);bool(s.archived);layout(s);refs('equipment',s.equipmentIds)}
  for(const r of raw.recipes){recipe(r,datasetId!);refs('equipment',r.equipmentIds);ref('coffees',r.coffeeId,true)}
  const fieldKeys=new Set<string>();for(const d of raw.fieldDefinitions){validateFieldDefinition(d);refs('equipment',d.equipmentIds);if(!d.deletedAt){if(fieldKeys.has(d.key))fail();fieldKeys.add(d.key)}}
  for(const b of raw.brews){
    validateBrew(b);if(b.bagId)ref('bags',b.bagId);refs('equipment',b.equipmentIds);ref('gearSets',b.gearSetId,true);ref('recipes',b.recipeId,true);ref('stocktakes',b.observedStocktakeId,true);params(b.target,'target');params(b.settings,'settings');params(b.actual,'actual');['tags','defects'].forEach(k=>list(b[k]));['notes','nextTry'].forEach(k=>text(b[k]));bool(b.favorite)
    if(!Array.isArray(b.equipmentSnapshot)||b.equipmentSnapshot.length>100)fail();for(const e of b.equipmentSnapshot)equipment(e,datasetId!);if(b.recipeSnapshot!==null)recipe(b.recipeSnapshot,datasetId!)
    if(!Array.isArray(b.fieldSnapshots)||b.fieldSnapshots.length>fields.length)fail();const seen=new Set();for(const f of b.fieldSnapshots){shape(f,'key label labelEn unit type value');const def=fields.find(x=>x.key===f.key);if(!def||seen.has(f.key))fail();seen.add(f.key);['label','labelEn','unit'].forEach(k=>text(f[k]));enumeration(f.type,['number','text']);if(f.type!==(def.text?'text':'number'))fail();validateParams({[f.key]:f.value})}
    if(b.observedStocktakeId&&maps.stocktakes.get(b.observedStocktakeId).bagId!==b.bagId)fail()
    validateExtras(b,raw.fieldDefinitions)
  }
  for(const a of raw.adjustments){ref('bags',a.bagId);integer(a.amountMg,-MAX_MG,MAX_MG,'amountMg',false);text(a.notes);bool(a.lateEntry);ref('stocktakes',a.observedStocktakeId,true);if(a.observedStocktakeId&&maps.stocktakes.get(a.observedStocktakeId).bagId!==a.bagId)fail()}
  for(const s of raw.stocktakes){ref('bags',s.bagId);integer(s.absoluteMg,0,MAX_MG,'absoluteMg',false);text(s.notes);object(s.coverage);object(s.relations);for(const group of ['coverage','relations'])for(const [key,value]of Object.entries(s[group])){const match=/^(brew|adjustment):([\w-]{1,100})$/.exec(key);if(!match)fail();ref(match[1]==='brew'?'brews':'adjustments',match[2]);const v:any=value;shape(v,group==='coverage'?'revision amountMg':'revision relation','factId');if(v.factId!==undefined)id(v.factId);integer(v.revision,1,Number.MAX_SAFE_INTEGER,'revision',false);if(group==='coverage')integer(v.amountMg,-MAX_MG,MAX_MG,'amountMg',false);else enumeration(v.relation,['included','excluded'])}}
  const attachments:Attachment[]=[];const used=new Set(['data.json','manifest.json'])
  for(const a of raw.attachments){
    enumeration(a.ownerType,['bag','equipment']);ref(a.ownerType==='bag'?'bags':'equipment',a.ownerId);const owner=maps[a.ownerType==='bag'?'bags':'equipment'].get(a.ownerId);if(!a.deletedAt&&owner.attachmentId!==a.id)fail()
    enumeration(a.mime,['image/png','image/jpeg','image/webp']);integer(a.size,1,10*1024*1024,'size',false);if(!/^[a-f0-9]{64}$/.test(a.sha256)||a.file!==`media/${a.id}.bin`)fail();const bytes=files[a.file];if(!bytes||bytes.length!==a.size||await sha(bytes)!==a.sha256)fail();used.add(a.file)
    const png=bytes.length>=45&&[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v)&&strFromU8(bytes.subarray(12,16))==='IHDR'&&strFromU8(bytes.subarray(-8,-4))==='IEND'
    const jpg=bytes.length>12&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255&&bytes[bytes.length-2]===255&&bytes[bytes.length-1]===217
    const webp=bytes.length>=25&&strFromU8(bytes.subarray(0,4))==='RIFF'&&strFromU8(bytes.subarray(8,12))==='WEBP'&&['VP8 ','VP8L','VP8X'].includes(strFromU8(bytes.subarray(12,16)))&&new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(4,true)+8===bytes.length
    if(!(a.mime==='image/png'?png:a.mime==='image/jpeg'?jpg:webp))fail()
    const blob=new Blob([bytes as Uint8Array<ArrayBuffer>],{type:a.mime});if(typeof createImageBitmap==='function'){const bitmap=await createImageBitmap(blob);if(!bitmap.width||!bitmap.height||bitmap.width*bitmap.height>40_000_000){bitmap.close();fail()}bitmap.close()}
    const {file,...rest}=a;attachments.push({...rest,blob})
  }
  if(!Array.isArray(raw.conflictArchive)||raw.conflictArchive.length>20000)fail();const archiveIds=new Set<string>()
  for(const c of raw.conflictArchive){
    shape(c,'id createdAt table entityId base local remote');id(c.id);id(c.entityId);instant(c.createdAt,'createdAt');if(archiveIds.has(c.id)||!tables.includes(c.table))fail();archiveIds.add(c.id)
    for(const side of ['base','local','remote'] as const){const row=c[side];if(row===null&&side!=='remote')continue;shape(row,`${meta} ${keys[c.table as typeof tables[number]]}`,optional(c.table));id(row.datasetId);entity(row,row.datasetId);if(row.id!==c.entityId)fail();canonicalJSON(row)
      // Archived candidates are inert evidence, never applied to the live tables.
      if(c.table==='attachments'){enumeration(row.mime,['image/png','image/jpeg','image/webp']);integer(row.size,1,10*1024*1024,'size',false);const path=`conflicts/${c.id}-${side}.bin`;if(row.file!==path)fail();const bytes=files[path];if(!bytes||bytes.length!==row.size||await sha(bytes)!==row.sha256)fail();used.add(path);const {file,...rest}=row;c[side]={...rest,blob:new Blob([bytes as Uint8Array<ArrayBuffer>],{type:row.mime})}}
    }
  }
  if(Object.keys(files).some(name=>!used.has(name)))fail()
  return {...raw,attachments} as AppData
}
/** Same validation for network batches and full archives, including actual image bytes. */
export async function validatePortableData(data:AppData):Promise<AppData> {
  const files:Record<string,Uint8Array>={'data.json':new Uint8Array(),'manifest.json':new Uint8Array()}
  for(const a of data.attachments) files[`media/${a.id}.bin`]=new Uint8Array(await a.blob.arrayBuffer())
  for(const c of data.conflictArchive??[])for(const side of ['base','local','remote'] as const)if(c[side]?.blob instanceof Blob)files[`conflicts/${c.id}-${side}.bin`]=new Uint8Array(await (c[side]!.blob as Blob).arrayBuffer())
  return validateData(serializable(data),files)
}
export interface InspectedBackup { readonly createdAt:string; readonly records:number; readonly images:number }
const inspected=new WeakMap<InspectedBackup,AppData>()
export async function inspectBackup(blob:Blob):Promise<InspectedBackup> {
  if(blob.size>32*1024*1024||blob.size<22)fail();const files=unpack(new Uint8Array(await blob.arrayBuffer()));const manifest=JSON.parse(strFromU8(files['manifest.json']));shape(manifest,'format version files');if(manifest.format!=='coffee-life-backup'||manifest.version!==1)fail();object(manifest.files)
  if(Object.keys(manifest.files).length!==Object.keys(files).length-1)fail();for(const [name,hash]of Object.entries(manifest.files)){if(name==='manifest.json'||!files[name]||typeof hash!=='string'||await sha(files[name])!==hash)fail()}
  const envelope=JSON.parse(strFromU8(files['data.json']));shape(envelope,'format version createdAt data');if(envelope.format!=='coffee-life-backup'||envelope.version!==1)fail();instant(envelope.createdAt,'createdAt');const data=await validateData(envelope.data,files)
  const token=Object.freeze({createdAt:envelope.createdAt as string,records:tables.reduce((n,t)=>n+(data[t]?.length??0),0),images:data.attachments.length});inspected.set(token,data);return token
}
export async function restoreBackup(token:InspectedBackup) {
  const original=inspected.get(token);if(!original)fail();const data=structuredClone(original);const datasetId=crypto.randomUUID();const deviceId=crypto.randomUUID()
  for(const table of tables)for(const row of (data[table]??[]) as Entity[]){row.datasetId=datasetId;if(table==='brews'){const b=row as AppData['brews'][number];for(const e of b.equipmentSnapshot)e.datasetId=datasetId;if(b.recipeSnapshot)b.recipeSnapshot.datasetId=datasetId}}
  await db.transaction('rw',db.tables,async()=>{for(const table of db.tables)await table.clear();for(const table of tables)await db.table(table).bulkPut(data[table]??[]);await db.conflictArchive.bulkPut(data.conflictArchive??[]);await db.settings.bulkPut([...data.settings.filter(s=>s.key!=='datasetId'),{key:'datasetId',value:datasetId},{key:'deviceId',value:deviceId}])})
  inspected.delete(token)
}
export async function exportJSON() { const data=await snapshot();return new Blob([JSON.stringify({format:'coffee-life-data',version:1,createdAt:new Date().toISOString(),data:serializable(data)},null,2)],{type:'application/json'}) }
export async function exportCSV() {
  const data=await snapshot();const quote=(v:unknown)=>{let text=v==null?'':String(v);if(/^[\s]*[=+@-]/.test(text)||/^[\t\r\n]/.test(text))text="'"+text;return '"'+text.replaceAll('"','""')+'"'}
  const rows:unknown[][]=[['id','coffee','bag','occurred_at','time_zone','method','outcome','dose_g','water_g','yield_g','duration_s','rating','notes','next_try']]
  for(const b of data.brews.filter(b=>!b.deletedAt&&b.state==='saved')){const bag=data.bags.find(x=>x.id===b.bagId);const coffee=data.coffees.find(x=>x.id===bag?.coffeeId);const n=(key:string)=>typeof b.actual[key]==='number'?Number(b.actual[key])/1000:null;rows.push([b.id,coffee?.name,bag?.name,b.occurredAt,b.timeZone,b.method,b.outcome,n('doseMg'),n('waterMg'),n('yieldMg'),n('durationMs'),b.ratingHalf===null?null:b.ratingHalf/2,b.notes,b.nextTry])}
  return new Blob(['\uFEFF'+rows.map(r=>r.map(quote).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'})
}
