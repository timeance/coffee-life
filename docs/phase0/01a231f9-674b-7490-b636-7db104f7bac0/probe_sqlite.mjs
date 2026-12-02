// Isolated protocol experiment. No application, server, UI, or browser storage.
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = dirname(fileURLToPath(import.meta.url));
const work = mkdtempSync(join(root, 'sqlite-data-'));
const path = join(work, 'protocol.sqlite');
let db = new DatabaseSync(path);
const init = () => db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS entity(id TEXT PRIMARY KEY, rev INTEGER NOT NULL, deleted INTEGER NOT NULL, body TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS receipt(op TEXT PRIMARY KEY, hash TEXT NOT NULL, result TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS changes(seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL, rev INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS conflict(op TEXT PRIMARY KEY, current TEXT, incoming TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS media(id TEXT PRIMARY KEY, bytes BLOB NOT NULL);
 CREATE TABLE IF NOT EXISTS ref(entity TEXT REFERENCES entity(id), media TEXT REFERENCES media(id), PRIMARY KEY(entity,media));`);
init();
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const tests = [];
function test(name, run) { run(); tests.push({ name, result: 'PASS' }); }
// Snapshot CAS is deliberately conservative: conflicting fields are preserved.
function apply(op) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const digest = hash(op);
    const receipt = db.prepare('SELECT * FROM receipt WHERE op=?').get(op.op);
    if (receipt) {
      assert.equal(receipt.hash, digest, 'operation id reused for different content');
      db.exec('COMMIT');
      return JSON.parse(receipt.result);
    }
    const current = db.prepare('SELECT * FROM entity WHERE id=?').get(op.id);
    let result;
    if ((current?.rev ?? 0) !== op.base || current?.deleted && !op.delete) {
      result = { conflict: true, rev: current?.rev ?? 0 };
      db.prepare('INSERT INTO conflict VALUES(?,?,?)').run(op.op, current ? JSON.stringify(current) : null, JSON.stringify(op));
    } else {
      const rev = op.base + 1;
      db.prepare('INSERT INTO entity VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET rev=excluded.rev,deleted=excluded.deleted,body=excluded.body')
        .run(op.id, rev, op.delete ? 1 : 0, JSON.stringify(op.body));
      db.prepare('INSERT INTO changes(id,rev) VALUES(?,?)').run(op.id, rev);
      result = { rev, conflict: false };
    }
    db.prepare('INSERT INTO receipt VALUES(?,?,?)').run(op.op, digest, JSON.stringify(result));
    db.exec('COMMIT');
    return result;
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
const get = id => db.prepare('SELECT * FROM entity WHERE id=?').get(id);
test('S05 response loss/retry and payload binding', () => {
  const op = { op: 'lost-response', id: 'record', base: 0, body: { dose_mg: 7000 } };
  const first = apply(op); // Assume this acknowledgement was lost.
  assert.deepEqual(apply(op), first);
  assert.equal(db.prepare('SELECT count(*) n FROM changes').get().n, 1);
  assert.throws(() => apply({ ...op, body: { dose_mg: 9000 } }));
  assert.equal(get('record').rev, 1);
});
test('S03/S04 stale same/different-field edits preserve both candidates', () => {
  apply({ op: 'edit-a', id: 'record', base: 1, body: { rating_half: 8, note: 'old' } });
  for (const [op, body] of [['edit-b', { rating_half: 9, note: 'old' }], ['edit-c', { rating_half: 8, note: 'new' }]]) {
    assert.equal(apply({ op, id: 'record', base: 1, body }).conflict, true);
  }
  assert.equal(db.prepare('SELECT count(*) n FROM conflict').get().n, 2);
  assert.equal(JSON.parse(get('record').body).rating_half, 8);
});
test('S06 stale edit cannot revive deleted entity', () => {
  apply({ op: 'delete-a', id: 'record', base: 2, body: {}, delete: true });
  assert.equal(apply({ op: 'late-edit', id: 'record', base: 2, body: { note: 'retained conflict' } }).conflict, true);
  assert.equal(get('record').deleted, 1);
});
test('S16 client clocks do not decide revisions', () => {
  apply({ op: 'clock-a', id: 'clock', base: 0, body: { clock: '2099-01-01' } });
  assert.equal(apply({ op: 'clock-b', id: 'clock', base: 0, body: { clock: '1900-01-01' } }).conflict, true);
});
test('X02/S09 stable-id migration of 5 bags and 10 brews is repeatable', () => {
  const data = Array.from({ length: 15 }, (_, i) => ({ op: `migration:${i}`, id: i < 5 ? `bag:${i}` : `brew:${i}`, base: 0, body: { synthetic: true } }));
  data.forEach(apply);
  db.close(); db = new DatabaseSync(path); init();
  data.forEach(apply);
  assert.equal(db.prepare("SELECT count(*) n FROM entity WHERE id LIKE 'bag:%'").get().n, 5);
  assert.equal(db.prepare("SELECT count(*) n FROM entity WHERE id LIKE 'brew:%'").get().n, 10);
});
test('S08 SQLite BLOB/reference transaction rollback and restart', () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aDecAAAAASUVORK5CYII=', 'base64');
  db.exec('BEGIN IMMEDIATE');
  db.prepare('INSERT INTO media VALUES(?,?)').run('packaging', png);
  db.prepare('INSERT INTO ref VALUES(?,?)').run('bag:0', 'packaging');
  db.prepare('INSERT INTO media VALUES(?,?)').run('equipment', png);
  db.prepare('INSERT INTO ref VALUES(?,?)').run('brew:5', 'equipment');
  db.exec('COMMIT');
  db.exec('BEGIN IMMEDIATE');
  assert.throws(() => db.prepare('INSERT INTO ref VALUES(?,?)').run('missing-entity', 'packaging'));
  db.exec('ROLLBACK');
  db.close(); db = new DatabaseSync(path); init();
  assert.equal(db.prepare('SELECT count(*) n FROM ref').get().n, 2);
  assert.equal(hash(Buffer.from(db.prepare('SELECT bytes FROM media WHERE id=?').get('packaging').bytes)), hash(png));
});
test('X03 two SQLite connections enforce write lock', () => {
  const other = new DatabaseSync(path);
  other.exec('PRAGMA busy_timeout=0');
  db.exec('BEGIN IMMEDIATE');
  try { assert.throws(() => other.exec('BEGIN IMMEDIATE'), /locked/); }
  finally { db.exec('ROLLBACK'); other.close(); }
});
// Pure stocktake decision kernel: actual event causality is input, never inferred.
function stock(previous, incoming) {
  if (incoming.base === previous.base && incoming.mg === previous.mg) return { mg: previous.mg, conflict: false };
  return { mg: null, conflict: true };
}
function balance(checkpoint, events) {
  let mg = checkpoint;
  for (const e of events) {
    if (e.relation === 'unknown' || e.changedHistorical) return { mg: null, pending: true };
    if (e.relation === 'excluded') mg += e.delta_mg;
  }
  return { mg, pending: false };
}
test('S07 identical absolute observations coalesce, different values conflict', () => {
  assert.equal(stock({ base: 3, mg: 75000 }, { base: 3, mg: 75000 }).mg, 75000);
  assert.equal(stock({ base: 3, mg: 75000 }, { base: 3, mg: 72000 }).conflict, true);
});
test('S14 known included/excluded and late backfill remain distinct', () => {
  assert.equal(balance(75000, [{ relation: 'included', delta_mg: -15000 }]).mg, 75000);
  assert.equal(balance(75000, [{ relation: 'excluded', delta_mg: -15000 }]).mg, 60000);
  assert.equal(balance(75000, [{ relation: 'unknown', delta_mg: -15000, createdAfterCheckpoint: true }]).pending, true);
  assert.equal(balance(75000, [{ relation: 'included', delta_mg: -1000, changedHistorical: true }]).pending, true);
});
test('S14 resolution command retry is idempotent and stale solve conflicts', () => {
  const op = { op: 'resolve', id: 'resolution', base: 0, body: { checkpoint: 'cp-1', event: 'brew-old', relation: 'included' } };
  assert.deepEqual(apply(op), apply(op));
  assert.equal(apply({ ...op, op: 'competing-solve', body: { ...op.body, relation: 'excluded' } }).conflict, true);
});
const result = { environment: { node: process.version, sqlite: db.prepare('SELECT sqlite_version() v').get().v },
  scope: 'Node SQLite protocol primitive + pure causality kernel; no browser/Dexie, network, account auth, production backup or complete business implementation',
  tests, database: path };
db.close();
writeFileSync(join(root, 'evidence', 'sqlite_probe_result.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
