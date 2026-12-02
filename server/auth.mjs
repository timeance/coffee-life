import { randomBytes, scrypt as scryptCallback, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { InputError } from './validation.mjs';
const scrypt = promisify(scryptCallback);
const options = { N:32768,r:8,p:1,maxmem:64*1024*1024 };
export async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 12 || Buffer.byteLength(password) > 1024) throw new InputError('Password must contain 12–1024 bytes');
  const salt = randomBytes(16).toString('hex');
  const key = await scrypt(password,salt,64,options);
  return 'scrypt$32768$8$1$'+salt+'$'+key.toString('hex');
}
export async function verifyPassword(password,encoded) {
  if (typeof password !== 'string' || Buffer.byteLength(password) > 1024) return false;
  const parts = encoded?.split('$');
  if (parts?.length !== 6 || parts.slice(0,4).join('$') !== 'scrypt$32768$8$1' || !/^[a-f0-9]{32}$/.test(parts[4]) || !/^[a-f0-9]{128}$/.test(parts[5])) return false;
  const actual = await scrypt(password,parts[4],64,options);
  return timingSafeEqual(actual,Buffer.from(parts[5],'hex'));
}
const digest = token => createHash('sha256').update(token).digest('hex');
export function authentication(db,{secureCookies=true,now=Date.now}={}) {
  const name = secureCookies ? '__Host-coffee-session' : 'coffee-session';
  const attempts = new Map(); let globalWindow = { count:0,until:0 };
  const cookie = (value,age) => `${name}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secureCookies?'; Secure':''}`;
  function token(req) {
    const raw = req.headers.cookie ?? '';
    const item = raw.split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='));
    const value = item?.slice(name.length+1);
    return /^[a-f0-9]{64}$/.test(value ?? '') ? value : null;
  }
  return {
    authorized(req) {
      const t = token(req); if (!t) return false;
      return Boolean(db.prepare('SELECT 1 FROM sessions WHERE hash=? AND expires>?').get(digest(t),now()));
    },
    async login(req,password) {
      const address = req.socket.remoteAddress ?? 'local'; // Never trust forwarded client IP headers.
      const time = now();
      for (const [key,value] of attempts) if (value.until <= time) attempts.delete(key);
      if (globalWindow.until <= time) globalWindow = {count:0,until:time+60000};
      if (++globalWindow.count > 30) throw new InputError('Login rate limit',429);
      const window = attempts.get(address) ?? { count:0,until:time+15*60*1000 };
      attempts.set(address,window);
      if (++window.count > 5) throw new InputError('Login rate limit',429);
      const encoded = db.prepare('SELECT hash FROM auth WHERE id=1').get()?.hash;
      if (!await verifyPassword(password,encoded)) throw new InputError('Invalid credentials',401);
      const t = randomBytes(32).toString('hex');
      db.prepare('DELETE FROM sessions WHERE expires<=?').run(time);
      const old = token(req); if (old) db.prepare('DELETE FROM sessions WHERE hash=?').run(digest(old));
      db.prepare('INSERT INTO sessions VALUES (?,?)').run(digest(t),time+12*60*60*1000);
      return cookie(t,12*60*60);
    },
    logout(req) {
      const t = token(req); if (t) db.prepare('DELETE FROM sessions WHERE hash=?').run(digest(t));
      return cookie('',0);
    },
  };
}
