import Database from 'better-sqlite3';
import { open, mkdir, rename, unlink, lstat, realpath } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { canonicalJSON, SYNC_TABLES } from '../shared/protocol.mjs';
import { prepareAttachments, check } from './validation.mjs';
import { openStore } from './store.mjs';

export async function acquireLock(filename) {
  const path = resolve(filename)+'.lock';
  await mkdir(dirname(path),{recursive:true});
  let handle;
  try {handle=await open(path,'wx',0o600);}
  catch {throw new Error('Database service/restore lock exists; stop the service first. After a crash verify no process is using the database before removing its .lock file.');}
  await handle.writeFile(String(process.pid));
  return async()=>{await handle.close();await unlink(path);};
}
export async function backupDatabase(db,destination) {
  const output=resolve(destination),stage=output+'.partial-'+randomUUID();
  await mkdir(dirname(output),{recursive:true});
  if (await lstat(output).catch(()=>null)) throw new Error('Backup destination exists');
  try {
    await db.backup(stage);
    const copy=new Database(stage);
    try {
      if (copy.pragma('integrity_check',{simple:true}) !== 'ok') throw new Error('Backup integrity check failed');
      copy.exec('DELETE FROM sessions; DELETE FROM auth; PRAGMA journal_mode=DELETE; VACUUM;');
    } finally {copy.close();}
    // No clobber: reserve the final filename before replacing the reservation.
    const reservation=await open(output,'wx',0o600);await reservation.close();
    try {await rename(stage,output);} catch(e){await unlink(output);throw e;}
    return output;
  } finally {await unlink(stage).catch(()=>{});}
}
export async function restoreDatabase(source,destination,{replace=false}={}) {
  const input=await realpath(source),output=resolve(destination);
  if (input === output || (await realpath(output).catch(()=>null)) === input) throw new Error('Restore source and destination must differ');
  const release=await acquireLock(output);
  const stage=output+'.restore-'+randomUUID();
  try {
    if ((await lstat(output).catch(()=>null)) && !replace) throw new Error('Restore target exists; use --replace after stopping service');
    for (const suffix of ['-wal','-shm']) if (await lstat(output+suffix).catch(()=>null)) throw new Error('SQLite sidecar exists; stop service and checkpoint before restoring');
    const origin=new Database(input,{readonly:true,fileMustExist:true});
    try {
      if (origin.pragma('user_version',{simple:true}) !== 1 || origin.pragma('integrity_check',{simple:true}) !== 'ok') throw new Error('Invalid backup schema/integrity');
      await origin.backup(stage);
    } finally {origin.close();}
    const restored=openStore(stage);
    let epoch;
    try {
      const changes=[];
      for (const row of restored.db.prepare('SELECT * FROM entities').all()) {
        check(SYNC_TABLES.includes(row.kind),'Unknown backup entity');
        const data=JSON.parse(row.data);
        if(row.kind === 'attachments') {check(row.bytes !== null,'Missing backup attachment');data.base64=row.bytes.toString('base64');}
        changes.push({table:row.kind,id:row.id,baseRevision:0,data});
      }
      // Each group is bounded; validate every decoded attachment and complete row before replacing anything.
      for(let i=0;i<changes.length;i+=1) await prepareAttachments(changes.slice(i,i+1));
      // Validate relational completeness using a separate scratch database and the same transactional writer.
      const scratch=openStore(':memory:');
      try {
        // Restore can be larger than one wire batch. Seed all rows for reference checks, then replay batches with CAS.
        const insert=scratch.db.prepare('INSERT INTO entities(kind,id,revision,data,bytes,default_key) VALUES (?,?,?,?,?,?)');
        for(const row of restored.db.prepare('SELECT * FROM entities').all()) insert.run(row.kind,row.id,row.revision,row.data,row.bytes,row.default_key);
        // Integrity function below checks references directly, including all unaffected rows.
        scratch.validateReferences();
      } finally {scratch.close();}
      epoch=randomUUID();
      restored.db.transaction(()=>{
        restored.db.prepare("UPDATE meta SET value=? WHERE key='epoch'").run(epoch);
        restored.db.exec('DELETE FROM receipts; DELETE FROM sessions; DELETE FROM auth; DELETE FROM changes;');
        for(const c of changes) {
          const revision=restored.db.prepare('SELECT revision FROM entities WHERE kind=? AND id=?').get(c.table,c.id).revision;
          restored.db.prepare('INSERT INTO changes(kind,id,revision,data) VALUES (?,?,?,?)').run(c.table,c.id,revision,canonicalJSON(c.data));
        }
      }).immediate();
      restored.db.pragma('wal_checkpoint(TRUNCATE)');
      restored.db.pragma('journal_mode=DELETE');
    } finally {restored.close();}
    let previous;
    if (await lstat(output).catch(()=>null)) {previous=output+'.before-restore-'+randomUUID();await rename(output,previous);}
    try {await rename(stage,output);} catch(e){if(previous) await rename(previous,output);throw e;}
    return {epoch,previous};
  } finally {
    for(const suffix of ['','-wal','-shm']) await unlink(stage+suffix).catch(()=>{});
    await release();
  }
}
