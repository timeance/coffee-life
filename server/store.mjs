import Database from 'better-sqlite3';
import { randomUUID, createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { canonicalJSON, validateEnvelope } from '../shared/protocol.mjs';
import { InputError, check, prepareAttachments } from './validation.mjs';

export function openStore(filename) {
  if (filename !== ':memory:') mkdirSync(dirname(resolve(filename)), { recursive: true });
  const db = new Database(filename);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 3000');
  const version = db.pragma('user_version', { simple: true });
  if (version > 1) { db.close(); throw new Error('Unsupported database schema'); }
  db.exec(`
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS entities (
      kind TEXT NOT NULL, id TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision > 0),
      data TEXT NOT NULL CHECK(json_valid(data)), bytes BLOB,
      default_key TEXT UNIQUE, PRIMARY KEY(kind,id));
    CREATE TABLE IF NOT EXISTS changes (
      seq INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, id TEXT NOT NULL,
      revision INTEGER NOT NULL, data TEXT NOT NULL CHECK(json_valid(data)));
    CREATE TABLE IF NOT EXISTS receipts (
      epoch TEXT NOT NULL, op_id TEXT NOT NULL, hash TEXT NOT NULL, response TEXT NOT NULL,
      PRIMARY KEY(epoch,op_id));
    CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS auth (id INTEGER PRIMARY KEY CHECK(id=1), hash TEXT NOT NULL);
    PRAGMA user_version=1;
  `);
  const init = db.transaction(() => {
    const insert = db.prepare('INSERT OR IGNORE INTO meta(key,value) VALUES (?,?)');
    insert.run('epoch', randomUUID()); insert.run('datasetId', randomUUID());
  }); init.immediate();
  const meta = key => db.prepare('SELECT value FROM meta WHERE key=?').get(key).value;
  const get = (table,id) => {
    const row = db.prepare('SELECT revision,data,bytes FROM entities WHERE kind=? AND id=?').get(table,id);
    if (!row) return null;
    const data = JSON.parse(row.data);
    if (table === 'attachments') {
      check(row.bytes !== null, 'Stored attachment unavailable');
      data.base64 = row.bytes.toString('base64');
    }
    return { table, id, serverRevision: row.revision, data };
  };
  function lookupReceipt(opId, hash) {
    const receipt = db.prepare('SELECT hash,response FROM receipts WHERE epoch=? AND op_id=?').get(meta('epoch'),opId);
    if (!receipt) return null;
    if (receipt.hash !== hash) throw new InputError('opId payload mismatch',409);
    return JSON.parse(receipt.response);
  }
  function defaultKey(table,data) {
    if (table === 'fieldDefinitions' && !data.deletedAt) return 'field:'+data.key;
    if (table !== 'recipes' || data.deletedAt || !data.isDefault) return null;
    return canonicalJSON([data.scope,data.method,
      ['coffee','combination'].includes(data.scope) ? data.coffeeId : null,
      ['equipment','combination'].includes(data.scope) ? [...data.equipmentIds].sort() : [],
      data.scope === 'attributes' ? [data.roast.trim(),data.process.trim()] : []]);
  }
  function references(projected) {
    const live = (table,id) => {
      const row = projected.get(table + ':' + id);
      check(row && !row.deletedAt, 'Missing or deleted ' + table + ' reference'); return row;
    };
    for (const [key,row] of projected) {
      if (row.deletedAt) continue;
      const table = key.slice(0,key.indexOf(':'));
      if (table === 'bags' && row.coffeeId) live('coffees',row.coffeeId);
      if (['bags','equipment'].includes(table) && row.attachmentId) {
        const a = live('attachments',row.attachmentId);
        check(a.ownerId === row.id && a.ownerType === (table === 'bags' ? 'bag' : 'equipment'), 'Attachment owner mismatch');
      }
      if (table === 'bags' && row.activeStocktakeId) check(live('stocktakes',row.activeStocktakeId).bagId === row.id, 'Stocktake bag mismatch');
      if (table === 'attachments') {
        const stored = row.base64 ? Buffer.from(row.base64,'base64') : db.prepare('SELECT bytes FROM entities WHERE kind=? AND id=?').get('attachments',row.id)?.bytes;
        check(stored && stored.length === row.size,'Attachment bytes are not ready');
        const owner = live(row.ownerType === 'bag' ? 'bags' : 'equipment',row.ownerId);
        check(owner.attachmentId === row.id, 'Attachment must be linked atomically to owner');
      }
      if (row.equipmentIds) for (const id of row.equipmentIds) live('equipment',id);
      if (table === 'recipes' && row.coffeeId) live('coffees',row.coffeeId);
      if (['brews','adjustments','stocktakes'].includes(table) && row.bagId) live('bags',row.bagId);
      if (table === 'brews') {
        if (row.recipeId) check(live('recipes',row.recipeId).method === row.method, 'Recipe method mismatch');
        if (row.gearSetId) live('gearSets',row.gearSetId);
      }
      if (['brews','adjustments'].includes(table) && row.observedStocktakeId) check(live('stocktakes',row.observedStocktakeId).bagId === row.bagId, 'Observed stocktake bag mismatch');
      if (table === 'stocktakes') {
        for (const facts of [row.coverage,row.relations]) for (const eventKey of Object.keys(facts)) {
          const [kind,...rest] = eventKey.split(':');
          const event = projected.get((kind === 'brew' ? 'brews' : 'adjustments') + ':' + rest.join(':'));
          check(event && event.bagId === row.bagId, 'Invalid stocktake event reference');
          // Historical revisions/factIds remain evidence when the event is edited or tombstoned.
        }
      }
    }
  }
  const transaction = db.transaction((envelope,hash,blobs) => {
    if (envelope.epoch !== meta('epoch')) throw new InputError('Server epoch changed; rebaseline required',409);
    const known = lookupReceipt(envelope.opId,hash); if (known) return known;
    const current = envelope.changes.map(c => get(c.table,c.id));
    let reason;
    for (let n=0;n<envelope.changes.length;n++) {
      const change = envelope.changes[n], previous = current[n];
      let base = change.baseRevision;
      if (change.baseOpId) {
        const raw = db.prepare('SELECT response FROM receipts WHERE epoch=? AND op_id=?').get(envelope.epoch,change.baseOpId);
        const predecessor = raw && JSON.parse(raw.response);
        const entity = predecessor?.changes.find(c => c.table === change.table && c.id === change.id);
        if (predecessor?.status !== 'applied' || !entity) { reason = 'predecessor_not_applied'; break; }
        base = entity.serverRevision;
      }
      if ((previous?.serverRevision ?? 0) !== base) { reason = 'revision_conflict'; break; }
      if (previous?.data.deletedAt) { reason = 'tombstone_protected'; break; }
      if (previous && previous.data.createdAt !== change.data.createdAt) throw new InputError('createdAt is immutable');
      if (previous && change.table === 'attachments' && (previous.data.ownerId !== change.data.ownerId || previous.data.ownerType !== change.data.ownerType)) throw new InputError('Attachment owner is immutable');
      if (previous?.data.state === 'saved' && change.table === 'brews' && change.data.state !== 'saved') throw new InputError('Saved brew cannot become draft');
    }
    const saveReceipt = response => {
      db.prepare('INSERT INTO receipts VALUES (?,?,?,?)').run(envelope.epoch,envelope.opId,hash,canonicalJSON(response));
      return response;
    };
    if (reason) return saveReceipt({ status:'conflict',opId:envelope.opId,epoch:envelope.epoch,changes:current.filter(Boolean),conflict:{reason,candidates:envelope.changes} });
    const projected = new Map(db.prepare('SELECT kind,id,data FROM entities').all().map(r => [r.kind+':'+r.id,JSON.parse(r.data)]));
    for (const change of envelope.changes) projected.set(change.table+':'+change.id,change.data);
    references(projected); // Same write transaction as CAS; another connection cannot invalidate refs.
    const defaults = new Set();
    const defaultRows = new Map();
    for (const [key,data] of projected) {
      const k = defaultKey(key.slice(0,key.indexOf(':')),data);
      if (k !== null) {
        if (defaults.has(k)) {
          const rows=new Map(current.filter(Boolean).map(c=>[c.table+':'+c.id,c]));
          const table=key.slice(0,key.indexOf(':'));
          for(const entity of [{table,id:data.id},defaultRows.get(k)]) {const row=get(entity.table,entity.id);if(row)rows.set(entity.table+':'+entity.id,row);}
          return saveReceipt({status:'conflict',opId:envelope.opId,epoch:envelope.epoch,changes:[...rows.values()],conflict:{reason:table === 'fieldDefinitions'?'custom_field_key_conflict':'default_recipe_conflict',candidates:envelope.changes}});
        }
        defaults.add(k);
        defaultRows.set(k,{table:key.slice(0,key.indexOf(':')),id:data.id});
      }
    }
    // Clear only touched default slots before replacing an atomic default selection.
    for (const c of envelope.changes) if (['recipes','fieldDefinitions'].includes(c.table)) db.prepare('UPDATE entities SET default_key=NULL WHERE kind=? AND id=?').run(c.table,c.id);
    const result = [];
    for (let n=0;n<envelope.changes.length;n++) {
      const c = envelope.changes[n], revision = (current[n]?.serverRevision ?? 0)+1;
      check(Number.isSafeInteger(revision), 'Revision overflow');
      const data = structuredClone(c.data);
      // Local revision is retained; serverRevision is exclusively transport metadata.
      const diskData = { ...data }; if (c.table === 'attachments') delete diskData.base64;
      db.prepare(`INSERT INTO entities(kind,id,revision,data,bytes,default_key) VALUES (?,?,?,?,?,?)
        ON CONFLICT(kind,id) DO UPDATE SET revision=excluded.revision,data=excluded.data,bytes=excluded.bytes,default_key=excluded.default_key`)
        .run(c.table,c.id,revision,canonicalJSON(diskData),blobs.get(c.id) ?? null,defaultKey(c.table,data));
      db.prepare('INSERT INTO changes(kind,id,revision,data) VALUES (?,?,?,?)').run(c.table,c.id,revision,canonicalJSON(data));
      result.push({table:c.table,id:c.id,serverRevision:revision,data});
    }
    return saveReceipt({status:'applied',opId:envelope.opId,epoch:envelope.epoch,changes:result});
  });
  async function sync(raw) {
    let envelope;
    try { envelope = structuredClone(validateEnvelope(raw)); } catch (e) { throw new InputError(e.message); }
    if (envelope.epoch !== meta('epoch')) throw new InputError('Server epoch changed; rebaseline required',409);
    const hash = createHash('sha256').update(canonicalJSON(envelope)).digest('hex');
    const known = lookupReceipt(envelope.opId,hash); if (known) return known;
    const blobs = await prepareAttachments(envelope.changes); // Expensive decoding outside the write lock.
    for (let attempt=0;;attempt++) {
      try { return transaction.immediate(envelope,hash,blobs); }
      catch (e) {
        if (!['SQLITE_BUSY','SQLITE_BUSY_SNAPSHOT'].includes(e.code) || attempt >= 2) throw e;
        await new Promise(resolve => setTimeout(resolve,25*(attempt+1)));
      }
    }
  }
  function changes({cursor=0,limit=100,watermark}={}) {
    check(Number.isSafeInteger(cursor) && cursor >= 0 && Number.isSafeInteger(limit) && limit >= 1 && limit <= 200, 'Invalid cursor/limit');
    // Snapshot upper bound is captured once and must be echoed for subsequent pages.
    const max = db.prepare('SELECT COALESCE(MAX(seq),0) AS n FROM changes').get().n;
    if (cursor > max) throw new InputError('Cursor requires rebaseline',409);
    const upper = watermark ?? max;
    check(Number.isSafeInteger(upper) && upper >= cursor && upper <= max, 'Invalid watermark');
    const rows = db.prepare('SELECT * FROM changes WHERE seq>? AND seq<=? ORDER BY seq LIMIT ?').all(cursor,upper,limit+1);
    const hasMore = rows.length > limit; if (hasMore) rows.pop();
    const next = hasMore ? rows.at(-1).seq : upper;
    return {epoch:meta('epoch'),watermark:upper,cursor:next,hasMore,changes:rows.map(r=>({seq:r.seq,table:r.kind,id:r.id,serverRevision:r.revision,data:JSON.parse(r.data)}))};
  }
  function validateReferences() {
    const rows=db.prepare('SELECT kind,id,data,default_key FROM entities').all();
    references(new Map(rows.map(r=>[r.kind+':'+r.id,JSON.parse(r.data)])));
    const defaults=new Set();
    for(const row of rows) {
      const key=defaultKey(row.kind,JSON.parse(row.data));
      check(key === row.default_key,'Default recipe index mismatch');
      check(key === null || !defaults.has(key),'Duplicate default recipe');
      if(key !== null) defaults.add(key);
    }
  }
  return { db, get, sync, changes, meta, validateReferences, close:()=>db.close() };
}
