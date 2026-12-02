import { afterEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
// The service is deliberately plain Node ESM; browser code does not import it.
// @ts-expect-error Node ESM service has no browser declaration
import { createApp } from '../server/app.mjs'
import { CoffeeDB } from '../src/lib/db'
import { SyncClient } from '../src/lib/sync'
import type { Bag, Brew, Coffee } from '../src/lib/models'
import { snapshots } from '../src/lib/fields'
import { createTimer, finishTimer } from '../src/lib/timer'
import { inventory } from '../src/lib/domain'

const databases: CoffeeDB[] = [], servers: { close: () => Promise<void> }[] = [], directories: string[] = []
const password = 'synthetic-test-password-only'
const coffee = (id: string, datasetId: string, name = id): Coffee => ({ id, datasetId, revision: 1, factId: crypto.randomUUID(), createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', deletedAt: null, name, roaster: '', country: '', region: '', farm: '', altitude: '', variety: '', process: '', roast: '', merchantFlavor: '', link: '', notes: '', experience: '', nextTry: '', favorite: false, ratingHalf: null, buyAgain: null })
function cleanBag(id:string,datasetId:string):Bag { const {id:_id,datasetId:_dataset,revision,factId,createdAt,updatedAt,deletedAt}=coffee(id,datasetId);return {id,datasetId,revision,factId,createdAt,updatedAt,deletedAt,coffeeId:'',name:'',initialMg:100000,priceMinor:null,currency:'CNY',purchaseDate:null,roastDate:null,openDate:null,channel:'',storage:'',restDays:null,drinkDays:null,archived:false,favorite:false,attachmentId:null,activeStocktakeId:null} }
function brew(id:string,datasetId:string,bagId:string):Brew { const m=coffee(id,datasetId);const value:Brew={id,datasetId,revision:m.revision,factId:m.factId,createdAt:m.createdAt,updatedAt:m.updatedAt,deletedAt:null,bagId,method:'espresso',equipmentIds:[],gearSetId:null,recipeId:null,state:'saved',outcome:'normal',occurredAt:m.createdAt,timeZone:'Asia/Hong_Kong',lateEntry:false,observedStocktakeId:null,target:{},settings:{},actual:{doseMg:7000,yieldMg:14000,durationMs:20000},equipmentSnapshot:[],recipeSnapshot:null,fieldSnapshots:[],ratingHalf:null,sensory:{},tags:[],defects:[],notes:'',nextTry:'',favorite:false};value.fieldSnapshots=snapshots(value,value.method);value.timer=finishTimer(createTimer(value,'count_up',null,[],1000),14000,21000);return value }
async function database() {
  const database = new CoffeeDB('sync-test-' + crypto.randomUUID()); databases.push(database)
  await database.settings.put({ key: 'datasetId', value: crypto.randomUUID() }); return database
}
async function server() {
  const root = resolve('.test-data', 'sync'); await mkdir(root, { recursive: true })
  const directory = await mkdtemp(resolve(root, 'sync-'))
  directories.push(directory)
  const app = await createApp({ dbPath: resolve(directory, 'coffee.sqlite'), password, secureCookies: false, allowedOrigins: ['http://127.0.0.1:4173'] }); servers.push(app)
  await new Promise<void>(r => app.server.listen(0, '127.0.0.1', r))
  return { app, url: `http://127.0.0.1:${app.server.address().port}` }
}
function transport(hook?: (path: string, response: Response) => Promise<Response>) {
  let cookie = ''
  return (async (input, init) => {
    const headers = new Headers(init?.headers); headers.set('Origin', 'http://127.0.0.1:4173'); if (cookie) headers.set('Cookie', cookie)
    const response = await fetch(input, { ...init, headers })
    const setCookie = response.headers.get('set-cookie'); if (setCookie) cookie = setCookie.split(';')[0]
    return hook ? hook(new URL(String(input)).pathname, response) : response
  }) as typeof fetch
}
async function edit(database: CoffeeDB, id: string, name: string) {
  return database.write(async () => { const row = (await database.coffees.get(id))!; const next = { ...row, name, revision: row.revision + 1, factId: crypto.randomUUID(), updatedAt: new Date().toISOString() }; await database.coffees.put(next); return next })
}
afterEach(async () => { for (const app of servers.splice(0)) await app.close(); for (const db of databases.splice(0)) await db.delete(); const { rm } = await import('node:fs/promises'); for(const directory of directories.splice(0)) await rm(directory,{recursive:true,force:true}) })

describe('atomic local sync intent', () => {
  it('rolls back business changes when the outbox write fails', async () => {
    const db = await database(), datasetId = (await db.settings.get('datasetId'))!.value as string
    await db.syncState.put({ key: 'binding', url: 'http://localhost', epoch: 'epoch', serverDatasetId: 'server', localDatasetId: datasetId, generation: 'generation', cursor: 0, paused: false })
    const fail = () => { throw Error('simulated outbox failure') }; db.syncOutbox.hook('creating', fail)
    await expect(db.write(async () => { await db.coffees.put(coffee('a', datasetId)) })).rejects.toThrow(/outbox/)
    expect(await db.coffees.count()).toBe(0); expect(await db.syncOutbox.count()).toBe(0)
    db.syncOutbox.hook('creating').unsubscribe(fail)
    await db.write(async () => { await db.coffees.put(coffee('a', datasetId)); await db.write(async () => { await db.coffees.put(coffee('b', datasetId)) }) })
    expect(await db.syncOutbox.count()).toBe(1); expect((await db.syncOutbox.toArray())[0].changes).toHaveLength(2)
  })
  it('binds sequential offline edits to immutable predecessor operations', async () => {
    const db = await database(), datasetId = (await db.settings.get('datasetId'))!.value as string
    await db.syncState.put({ key: 'binding', url: 'http://localhost', epoch: 'epoch', serverDatasetId: 'server', localDatasetId: datasetId, generation: 'generation', cursor: 0, paused: true })
    await db.write(async () => { await db.coffees.put(coffee('a', datasetId)) }); await edit(db, 'a', 'edited')
    const queue = await db.syncOutbox.toArray()
    expect(queue[1].changes[0].baseOpId).toBe(queue[0].opId); expect(queue[0].changes[0].data.name).toBe('a')
  })
})
describe('real HTTP SQLite multi-device sync', () => {
  it('migrates five bags, ten timed brews and actual image bytes, then retries without duplicates', async()=>{
    const {url}=await server(),a=await database(),b=await database(),datasetId=(await a.settings.get('datasetId'))!.value as string
    const bytes=await readFile(resolve('public/icon-192.png')),blob=new Blob([bytes],{type:'image/png'}),sha256=Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex')
    for(let n=0;n<5;n++){const value=cleanBag('bag-'+n,datasetId);if(n===0)value.attachmentId='image';await a.bags.put(value);for(let j=0;j<2;j++)await a.brews.put(brew(`brew-${n}-${j}`,datasetId,value.id))}
    const m=coffee('image',datasetId);await a.attachments.put({id:m.id,datasetId,revision:1,factId:m.factId,createdAt:m.createdAt,updatedAt:m.updatedAt,deletedAt:null,ownerId:'bag-0',ownerType:'bag',mime:'image/png',size:bytes.length,sha256,blob})
    const ca=new SyncClient(a,transport()),cb=new SyncClient(b,transport());await ca.bind(url,password,true);await ca.run();await cb.bind(url,password,true)
    expect(await b.bags.count()).toBe(5);expect(await b.brews.count()).toBe(10);expect(new Uint8Array(await (await b.attachments.get('image'))!.blob.arrayBuffer())).toEqual(new Uint8Array(bytes))
    expect(inventory((await b.bags.get('bag-0'))!,await b.brews.toArray(),[],[]).balanceMg).toBe(86000)
  })
  it('cancels an in-flight initial binding if local data was restored meanwhile',async()=>{
    const {url,app}=await server(),a=await database();let release!:()=>void,reached!:()=>void
    const gate=new Promise<void>(r=>release=r),ready=new Promise<void>(r=>reached=r)
    const client=new SyncClient(a,transport(async(path,response)=>{if(path==='/api/login'){reached();await gate}return response}))
    const binding=client.bind(url,password,true);await ready
    await a.transaction('rw',a.tables,async()=>{for(const table of a.tables)await table.clear();await a.settings.put({key:'datasetId',value:'restored'});await a.coffees.put(coffee('restored','restored'))})
    release();await expect(binding).rejects.toThrow(/changed|变/);expect(await a.syncState.count()).toBe(0);expect(app.store.get('coffees','restored')).toBeNull()
  })
  it.each(['remote','local'] as const)('resolves deletion versus modification explicitly with %s choice',async choice=>{
    const {url,app}=await server(),a=await database(),b=await database(),datasetId=(await a.settings.get('datasetId'))!.value as string
    await a.bags.put(cleanBag('bag',datasetId));await a.brews.put(brew('brew',datasetId,'bag'))
    const ca=new SyncClient(a,transport()),cb=new SyncClient(b,transport());await ca.bind(url,password,true);await cb.bind(url,password,true)
    await a.write(async()=>{const row=(await a.brews.get('brew'))!;await a.brews.put({...row,revision:row.revision+1,factId:crypto.randomUUID(),deletedAt:new Date().toISOString()})})
    await b.write(async()=>{const row=(await b.brews.get('brew'))!;await b.brews.put({...row,revision:row.revision+1,factId:crypto.randomUUID(),notes:'offline edit'})})
    await ca.run();await expect(cb.run()).rejects.toThrow();const conflict=(await b.syncConflicts.toArray())[0];await cb.resolve({[conflict.id]:choice})
    expect(app.store.get('brews','brew').data.deletedAt).toBeTruthy();expect(await b.syncConflicts.count()).toBe(0);expect(await b.conflictArchive.count()).toBe(1)
    const live=(await b.brews.toArray()).filter(x=>!x.deletedAt);expect(live).toHaveLength(choice==='local'?1:0);if(choice==='local')expect(live[0]).toMatchObject({state:'draft',notes:'offline edit'})
  })
  it('advances a long history while limiting unique entities rather than journal entries',async()=>{
    const a=await database(),datasetId=(await a.settings.get('datasetId'))!.value as string,row=coffee('a',datasetId)
    await a.syncState.put({key:'binding',url:'http://localhost',epoch:'epoch',serverDatasetId:'server',localDatasetId:datasetId,generation:'generation',cursor:0,paused:false})
    const request=(async(input:RequestInfo|URL)=>{const u=new URL(String(input));if(u.pathname==='/api/session')return Response.json({epoch:'epoch',datasetId:'server'});const cursor=Number(u.searchParams.get('cursor'));const end=Math.min(cursor+100,20001);return Response.json({epoch:'epoch',watermark:20001,cursor:end,hasMore:end<20001,changes:Array.from({length:end-cursor},(_,n)=>({seq:cursor+n+1,table:'coffees',id:'a',serverRevision:cursor+n+1,data:row}))})}) as typeof fetch
    await new SyncClient(a,request).run();expect((await a.syncState.get('binding'))?.cursor).toBe(20001);expect(await a.coffees.count()).toBe(1)
  })
  it.each([75000,72000])('keeps concurrent absolute stocktakes absolute after choosing %i mg',async amount=>{
    const {url}=await server(),a=await database(),b=await database(),datasetId=(await a.settings.get('datasetId'))!.value as string
    await a.bags.put({...cleanBag('bag',datasetId),initialMg:80000})
    const ca=new SyncClient(a,transport()),cb=new SyncClient(b,transport());await ca.bind(url,password,true);await cb.bind(url,password,true)
    async function count(database:CoffeeDB,value:number){await database.write(async()=>{const bag=(await database.bags.get('bag'))!,now=new Date().toISOString(),id=crypto.randomUUID();await database.stocktakes.add({id,datasetId:bag.datasetId,revision:1,factId:crypto.randomUUID(),createdAt:now,updatedAt:now,deletedAt:null,bagId:bag.id,absoluteMg:value,notes:'',coverage:{},relations:{}});await database.bags.put({...bag,activeStocktakeId:id,revision:bag.revision+1,factId:crypto.randomUUID(),updatedAt:now})})}
    await count(a,75000);await count(b,amount);await ca.run();await expect(cb.run()).rejects.toThrow();const conflicts=await b.syncConflicts.toArray();await cb.resolve(Object.fromEntries(conflicts.map(c=>[c.id,'local'])));await ca.run()
    for(const database of [a,b])expect(inventory((await database.bags.get('bag'))!,[],[],await database.stocktakes.toArray()).balanceMg).toBe(amount)
  })
  it('migrates both local collections without replacing either and survives several offline edits', async () => {
    const { url } = await server(), a = await database(), b = await database()
    await a.coffees.put(coffee('local-a', (await a.settings.get('datasetId'))!.value as string)); await b.coffees.put(coffee('local-b', (await b.settings.get('datasetId'))!.value as string))
    const clientA = new SyncClient(a, transport()), clientB = new SyncClient(b, transport())
    await clientA.bind(url, password, true); await clientB.bind(url, password, true); await clientA.run()
    expect(await a.coffees.count()).toBe(2); expect(await b.coffees.count()).toBe(2)
    await clientA.pause(true); await edit(a, 'local-a', 'step-1'); await edit(a, 'local-a', 'step-2'); await clientA.pause(false); await clientB.run()
    expect((await b.coffees.get('local-a'))?.name).toBe('step-2'); expect(await a.syncOutbox.where('status').equals('pending').count()).toBe(0)
    expect((await a.syncState.get('binding'))?.lastSuccess).toBeTruthy()
  })
  it('retries the same immutable operation after an applied response is lost', async () => {
    const { app, url } = await server(), a = await database(); let lose = true
    await a.coffees.put(coffee('a', (await a.settings.get('datasetId'))!.value as string))
    const client = new SyncClient(a, transport(async (path, response) => { if (path === '/api/sync' && response.ok && lose) { lose = false; await response.text(); throw Error('response lost') } return response }))
    await expect(client.bind(url, password, true)).rejects.toThrow(/lost/)
    const original = (await a.syncOutbox.toArray())[0]
    await client.run()
    expect((await a.syncOutbox.toArray())[0].opId).toBe(original.opId)
    expect(app.store.get('coffees', 'a').serverRevision).toBe(1)
  })
  it('preserves both edits at equal local revisions until explicit resolution', async () => {
    const { url } = await server(), a = await database(), b = await database()
    await a.coffees.put(coffee('shared', (await a.settings.get('datasetId'))!.value as string))
    const ca = new SyncClient(a, transport()), cb = new SyncClient(b, transport())
    await ca.bind(url, password, true); await cb.bind(url, password, true)
    await edit(a, 'shared', 'from-a'); await edit(b, 'shared', 'from-b'); await ca.run()
    await expect(cb.run()).rejects.toThrow(/核对|review/)
    const conflict = (await b.syncConflicts.toArray())[0]
    expect(conflict.local?.name).toBe('from-b'); expect(conflict.remote.name).toBe('from-a')
    expect((await b.coffees.get('shared'))?.name).toBe('from-b')
    await cb.resolve({ [conflict.id]: 'local' }); await ca.run()
    expect((await a.coffees.get('shared'))?.name).toBe('from-b')
  })
  it('rejects a late pull after a successful local reset and keeps old data out', async () => {
    const { url } = await server(), a = await database(), b = await database()
    await a.coffees.put(coffee('a', (await a.settings.get('datasetId'))!.value as string))
    const ca = new SyncClient(a, transport()); await ca.bind(url, password, true)
    let blocked = false, release!: () => void, reached!: () => void
    const reachedPromise = new Promise<void>(r => { reached = r }), gate = new Promise<void>(r => { release = r })
    const cb = new SyncClient(b, transport(async (path, response) => { if (path === '/api/changes' && blocked) { reached(); await gate } return response }))
    await cb.bind(url, password, true); await edit(a, 'a', 'remote-update'); await ca.run()
    blocked = true; const running = cb.run(); await reachedPromise
    await b.transaction('rw', b.tables, async () => { for (const table of b.tables) await table.clear(); await b.settings.put({ key: 'datasetId', value: 'new-dataset' }) })
    release(); await expect(running).rejects.toThrow(/Binding|绑定/)
    expect(await b.coffees.count()).toBe(0); expect(await b.syncState.count()).toBe(0)
  })
  it('keeps the queue and blocks upload after the server epoch changes', async () => {
    const { app, url } = await server(), a = await database(); const ca = new SyncClient(a, transport())
    await ca.bind(url, password, true); await a.write(async () => { await a.coffees.put(coffee('new', (await a.settings.get('datasetId'))!.value as string)) })
    app.store.db.prepare('UPDATE meta SET value=? WHERE key=?').run(crypto.randomUUID(), 'epoch')
    await expect(ca.run()).rejects.toThrow(/数据集|dataset/); expect(await a.syncOutbox.where('status').equals('pending').count()).toBe(1)
  })
})
