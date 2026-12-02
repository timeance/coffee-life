import { readFile } from 'node:fs/promises';
import Database from 'better-sqlite3';
import { resolve } from 'node:path';
import { backupDatabase, restoreDatabase, acquireLock } from './maintenance.mjs';
import { hashPassword } from './auth.mjs';
import { openStore } from './store.mjs';

const [command,...args]=process.argv.slice(2);
process.umask(0o077);
try {
  if (command === 'backup' && args.length === 2) {
    const db=new Database(resolve(args[0]),{readonly:true,fileMustExist:true});
    try {await backupDatabase(db,args[1]);} finally {db.close();}
    process.stdout.write('Consistent backup complete (authentication and sessions excluded).\n');
  } else if (command === 'restore' && (args.length === 2 || (args.length === 3 && args[2] === '--replace'))) {
    const result=await restoreDatabase(args[0],args[1],{replace:args[2] === '--replace'});
    process.stdout.write('Offline restore complete; epoch changed; initialize authentication before start.\n');
    if (result.previous) process.stdout.write('Previous database preserved beside destination.\n');
  } else if (command === 'init' && args.length === 1 && process.env.COFFEE_PASSWORD_FILE) {
    const release=await acquireLock(args[0]);
    try {
      const store=openStore(args[0]);
      try {
        if(store.db.prepare('SELECT 1 FROM auth WHERE id=1').get()) throw new Error('Authentication already initialized');
        const password=(await readFile(process.env.COFFEE_PASSWORD_FILE,'utf8')).replace(/\r?\n$/,'');
        const hash=await hashPassword(password);
        store.db.prepare('INSERT INTO auth VALUES(1,?)').run(hash);
      } finally {store.close();}
    } finally {await release();}
    process.stdout.write('Authentication initialized.\n');
  } else throw new Error('Usage: node server/cli.mjs backup <database> <new-backup> | restore <backup> <database> [--replace] | init <database> (COFFEE_PASSWORD_FILE required)');
} catch(e) {process.stderr.write(e.message+'\n');process.exitCode=1;}
