import { resolve } from 'node:path';
import { createApp } from './app.mjs';
import { backupDatabase } from './maintenance.mjs';
import { fileURLToPath } from 'node:url';

const env=process.env;
process.umask(0o077);
const dbPath=resolve(env.COFFEE_DB ?? './data/coffee.sqlite');
let app;
try {
  if(env.COFFEE_INSECURE_LOCAL === '1' && env.NODE_ENV === 'production') throw new Error('Insecure cookies are forbidden in production');
  app=await createApp({dbPath,distDir:resolve(env.COFFEE_DIST ?? fileURLToPath(new URL('../dist',import.meta.url))),allowedOrigins:(env.COFFEE_ORIGIN ?? '').split(',').filter(Boolean),secureCookies:env.COFFEE_INSECURE_LOCAL !== '1',passwordFile:env.COFFEE_PASSWORD_FILE});
  const port=Number(env.PORT ?? 3000),host=env.HOST ?? '127.0.0.1';
  if(!Number.isSafeInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');
  await new Promise((resolve,reject)=>{app.server.once('error',reject);app.server.listen(port,host,resolve);});
  process.stdout.write('Coffee Life server listening.\n');
  const interval=Number(env.COFFEE_BACKUP_INTERVAL_MS ?? 86400000);
  if(!Number.isSafeInteger(interval) || interval < 60000 || interval > 2147483647) throw new Error('Invalid backup interval');
  const backupDir=resolve(env.COFFEE_BACKUP_DIR ?? './data/backups');
  let backupRunning=false;
  const timer=setInterval(async()=>{
    if(backupRunning) return;backupRunning=true;
    try {await backupDatabase(app.store.db,resolve(backupDir,'coffee-'+new Date().toISOString().replace(/[:.]/g,'-')+'.sqlite'));}
    catch {process.stderr.write('Automatic backup failed; check backup destination and available space.\n');}
    finally {backupRunning=false;}
  },interval);timer.unref();
  let stopping=false;
  for(const signal of ['SIGINT','SIGTERM']) process.on(signal,async()=>{
    if(stopping)return;stopping=true;clearInterval(timer);
    while(backupRunning) await new Promise(resolve=>setTimeout(resolve,25));
    await app.close();
  });
} catch {if(app) await app.close();process.stderr.write('Server startup failed; check origin, password initialization, paths, port and lock.\n');process.exitCode=1;}
