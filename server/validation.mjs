import { isRecord, canonicalJSON } from '../shared/protocol.mjs';
import { createHash } from 'node:crypto';
import sharp from 'sharp';

export class InputError extends Error { constructor(message, status = 400) { super(message); this.status = status; } }
export const check = (ok, message) => { if (!ok) throw new InputError(message); };
const text = v => typeof v === 'string' && v.length <= 20000;
const id = v => text(v) && v.trim().length > 0 && v.length <= 200;
const nullable = fn => v => v === null || fn(v);
const int = (lo, hi) => v => Number.isSafeInteger(v) && v >= lo && v <= hi;
const bool = v => typeof v === 'boolean';
const list = fn => v => Array.isArray(v) && v.length <= 1000 && v.every(fn);
const ids = v => list(id)(v) && new Set(v).size === v.length;
const choice = (...values) => v => values.includes(v);
export function date(v) {
  if (typeof v !== 'string' || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const n = Date.parse(v + 'T00:00:00Z');
  return Number.isFinite(n) && new Date(n).toISOString().slice(0, 10) === v;
}
export function instant(v) {
  if (typeof v !== 'string' || !/^(?!0000)\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(v) || !date(v.slice(0, 10))) return false;
  const time = v.slice(11).match(/^(\d{2}):(\d{2}):(\d{2})/);
  const offset = v.match(/[+-](\d{2}):(\d{2})$/);
  return +time[1] < 24 && +time[2] < 60 && +time[3] < 60 && (!offset || (+offset[1] <= 23 && +offset[2] < 60)) && Number.isFinite(Date.parse(v));
}
const mg = int(0, 1e9), ms = int(0, 2678400000), money = nullable(int(0, 1e12));
const parameterText = new Set(['grind', 'waterType', 'basket', 'distribution', 'tamping', 'flowLevel', 'flowState', 'filter', 'pourStyle', 'stages']);
const numeric = {
  doseMg: mg, waterMg: mg, yieldMg: mg, targetDoseMg: mg, targetWaterMg: mg, targetYieldMg: mg,
  continuousMg: mg, bloomMg: mg, durationMs: ms, targetDurationMs: ms, preinfusionMs: ms,
  pauseMs: ms, firstDropMs: ms, continuousMs: ms, bloomMs: ms,
  temperatureDeci: int(-1000, 3000), setTemperatureDeci: int(-1000, 3000), ambientDeci: int(-1000, 3000),
  pressureCenti: int(0, 10000), humidityDeci: int(0, 1000),
};
function params(v) {
  return isRecord(v) && Object.keys(v).length <= 200 && Object.entries(v).every(([k, x]) =>
    Object.hasOwn(numeric,k) ? x === null || numeric[k](x) : parameterText.has(k) && (x === null || text(x)));
}
const meta = { id, datasetId: id, revision: int(0, Number.MAX_SAFE_INTEGER - 1), createdAt: instant, updatedAt: instant };
const optional = { deletedAt: nullable(instant), factId: id };
const texts = keys => Object.fromEntries(keys.split(' ').map(k => [k, text]));
const currency = v => typeof v === 'string' && /^[A-Z]{3}$/.test(v) && (() => { try { return new Intl.NumberFormat('en', { style: 'currency', currency: v }).resolvedOptions().maximumFractionDigits <= 4; } catch { return false; } })();
const layout = { defaults: params, hiddenFields: ids, fieldOrder: ids };
const method = choice('pour_over', 'espresso');
const fieldType = choice('number','text','select','boolean');
const fieldKey = v => typeof v === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,99}$/.test(v) && !['__proto__','constructor','prototype'].includes(v);
const short = v => text(v) && v.length <= 200;
function exact(value,rules,optionalRules={}) {
  return isRecord(value) && Object.entries(rules).every(([k,f])=>f(value[k])) && Object.entries(value).every(([k,v])=>Object.hasOwn(rules,k) ? rules[k](v) : Object.hasOwn(optionalRules,k) && optionalRules[k](v));
}
function decimal(v) {
  if(typeof v !== 'string' || !/^-?(?:0|[1-9]\d*)(?:\.\d{1,6})?$/.test(v) || v === '-0' || /\.\d*0$/.test(v)) return false;
  return Math.abs(Number(v)) <= 1e9 && v.replace(/[-.]/g,'').replace(/^0+/,'').length <= 15;
}
const customValue = v => v === null || typeof v === 'boolean' || text(v);
function customSnapshot(s) {
  if(!exact(s,{definitionId:id,key:fieldKey,label:v=>short(v)&&!!v.trim(),labelEn:short,unit:short,type:fieldType,options:ids,value:customValue})) return false;
  if(s.options.length > 100 || (s.type === 'select' ? !s.options.length : !!s.options.length)) return false;
  if(s.value === null) return true;
  return s.type === 'number' ? decimal(s.value) : s.type === 'boolean' ? bool(s.value) : s.type === 'select' ? s.options.includes(s.value) : text(s.value);
}
function timer(t) {
  if(!exact(t,{brewId:id,method,status:choice('running','paused','finished'),mode:choice('count_up','count_down'),elapsedMs:ms,runningSince:nullable(int(0,8640000000000000)),targetDurationMs:nullable(ms),stages:list(isRecord),marks:list(isRecord),finalWeightMg:nullable(mg)})) return false;
  if((t.status === 'running') !== (t.runningSince !== null) || (t.mode === 'count_down' && !(t.targetDurationMs > 0)) || t.stages.length > 50) return false;
  const stages=new Set(),marks=new Set();
  for(const s of t.stages) {
    if(!exact(s,{id,label:v=>text(v)&&v.length<=200,targetMs:nullable(ms),targetWaterMg:nullable(mg)}) || stages.has(s.id)) return false;
    stages.add(s.id);
  }
  let last=-1;
  for(const m of t.marks) {
    if(!exact(m,{id,kind:choice('mark','first_drop','continuous','stage'),elapsedMs:ms,weightMg:nullable(mg)},{stageId:id}) || marks.has(m.id)) return false;
    if((m.kind === 'stage' ? !stages.has(m.stageId) : m.stageId !== undefined) || m.elapsedMs < last || (t.status === 'finished' && m.elapsedMs > t.elapsedMs)) return false;
    last=m.elapsedMs;marks.add(m.id);
  }
  return true;
}
const schema = {
  coffees: { ...texts('name roaster country region farm altitude variety process roast merchantFlavor link notes experience nextTry'), favorite: bool, ratingHalf: nullable(int(2, 10)), buyAgain: nullable(bool) },
  bags: { coffeeId: text, name: text, initialMg: nullable(mg), priceMinor: money, currency, purchaseDate: nullable(date), roastDate: nullable(date), openDate: nullable(date), ...texts('channel storage'), restDays: nullable(int(0, 365000)), drinkDays: nullable(int(0, 365000)), archived: bool, favorite: bool, attachmentId: nullable(id), activeStocktakeId: nullable(id) },
  equipment: { ...texts('name brand model notes'), kind: choice('grinder', 'machine', 'dripper', 'basket', 'kettle', 'scale', 'other'), purchaseDate: nullable(date), priceMinor: money, currency, attachmentId: nullable(id), archived: bool, ...layout },
  gearSets: { name: text, equipmentIds: ids, archived: bool, ...layout },
  recipes: { ...texts('name roast process notes steps'), method, target: params, settings: params, equipmentIds: ids, coffeeId: nullable(id), scope: choice('general', 'coffee', 'equipment', 'combination', 'attributes'), favorite: bool, isDefault: bool, archived: bool },
  brews: { bagId: text, method, equipmentIds: ids, gearSetId: nullable(id), recipeId: nullable(id), state: choice('draft', 'saved'), outcome: choice('normal', 'failed', 'dial_in'), occurredAt: instant, timeZone: v => { try { if (!id(v)) return false; new Intl.DateTimeFormat('en', { timeZone: v }); return true; } catch { return false; } }, lateEntry: bool, observedStocktakeId: nullable(id), target: params, settings: params, actual: params, equipmentSnapshot: list(isRecord), recipeSnapshot: nullable(isRecord), fieldSnapshots: list(isRecord), ratingHalf: nullable(int(2, 10)), sensory: v => isRecord(v) && Object.entries(v).every(([k,x]) => ['acidity','sweetness','bitterness','astringency','body','aroma'].includes(k) && nullable(int(1,5))(x)), tags: ids, defects: ids, notes: text, nextTry: text, favorite: bool },
  adjustments: { bagId: id, amountMg: int(-1e9,1e9), notes: text, lateEntry: bool, observedStocktakeId: nullable(id) },
  stocktakes: { bagId: id, absoluteMg: mg, notes: text, coverage: isRecord, relations: isRecord },
  attachments: { ownerType: choice('bag','equipment'), ownerId: id, mime: choice('image/png','image/jpeg','image/webp'), size: int(1,10*1024*1024), sha256: v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v), base64: v => typeof v === 'string' && v.length <= 13981016 },
  fieldDefinitions: {key:fieldKey,label:v=>short(v)&&!!v.trim(),labelEn:short,unit:short,type:fieldType,options:ids,methods:v=>list(method)(v)&&new Set(v).size===v.length,equipmentIds:ids,hidden:bool,order:int(-1000000,1000000)},
};
export function validateRow(table, row) {
  const rules = schema[table];
  check(rules, 'Unknown row schema');
  check(isRecord(row), 'Invalid row');
  for (const [key, test] of Object.entries({ ...meta, ...rules })) check(test(row[key]), table + '.' + key + ' invalid');
  for (const [key, value] of Object.entries(row)) {
    const beta = table === 'brews' ? {timer,customValues:v=>isRecord(v)&&Object.keys(v).length<=100&&Object.entries(v).every(([k,x])=>fieldKey(k)&&customValue(x)),customSnapshots:v=>list(customSnapshot)(v)&&v.length<=100} : {};
    const test = Object.hasOwn(meta,key) ? meta[key] : Object.hasOwn(rules,key) ? rules[key] : Object.hasOwn(optional,key) ? optional[key] : Object.hasOwn(beta,key) ? beta[key] : undefined;
    check(test && test(value), table + '.' + key + ' invalid or unknown');
  }
  if (['coffees','equipment','gearSets','recipes'].includes(table)) check(row.name.trim().length > 0, 'Name is required');
  if(table === 'fieldDefinitions') check(row.options.length <= 100 && (row.type === 'select' ? row.options.length : !row.options.length),'Invalid custom field options');
  if (table === 'recipes') {
    check(!['coffee','combination'].includes(row.scope) || row.coffeeId, 'Recipe requires coffee');
    check(!['equipment','combination'].includes(row.scope) || row.equipmentIds.length, 'Recipe requires equipment');
    check(row.scope !== 'attributes' || row.roast.trim() || row.process.trim(), 'Recipe attributes required');
  }
  if (table === 'brews') {
    const {firstDropMs,continuousMs,durationMs}=row.actual;
    check(firstDropMs == null || continuousMs == null || firstDropMs <= continuousMs,'First drop must precede continuous flow');
    for(const key of ['firstDropMs','continuousMs']) check(row.actual[key] == null || durationMs == null || row.actual[key] <= durationMs,'Mark exceeds total duration');
    if(row.timer) {
      check(row.timer.brewId === row.id && row.timer.method === row.method,'Timer identity mismatch');
      check(row.state !== 'saved' || row.timer.status === 'finished','Saved brew timer must be finished');
    }
    const customKeys=new Set();
    for(const s of row.customSnapshots ?? []) {
      check(!customKeys.has(s.key),'Duplicate custom snapshot');customKeys.add(s.key);
      check(!row.customValues || !Object.hasOwn(row.customValues,s.key) || row.customValues[s.key] === s.value,'Custom snapshot value mismatch');
    }
    for(const key of Object.keys(row.customValues ?? {})) check(customKeys.has(key),'Custom value requires explanatory snapshot');
    check(row.state !== 'saved' || row.bagId, 'Saved brew requires bag');
    for (const snap of row.equipmentSnapshot) validateRow('equipment', snap);
    if (row.recipeSnapshot) validateRow('recipes', row.recipeSnapshot);
    const keys = new Set();
    for (const f of row.fieldSnapshots) {
      check(Object.keys(f).every(k => ['key','label','labelEn','unit','type','value'].includes(k)) && id(f.key) && text(f.label) && text(f.labelEn) && text(f.unit) && choice('number','text')(f.type), 'Invalid field snapshot');
      check(Object.hasOwn(numeric,f.key) ? f.type === 'number' : parameterText.has(f.key) && f.type === 'text','Snapshot field/type mismatch');
      check(!keys.has(f.key), 'Duplicate field snapshot'); keys.add(f.key);
      check(f.value === null || (f.type === 'number' ? Object.hasOwn(numeric,f.key) && numeric[f.key](f.value) : text(f.value)), 'Invalid snapshot value');
    }
  }
  if (table === 'stocktakes') {
    for (const kind of ['coverage','relations']) {
      check(Object.keys(row[kind]).length <= 10000, 'Too many causal facts');
      for (const [key, value] of Object.entries(row[kind])) {
        check(/^(brew|adjustment):.+$/.test(key) && isRecord(value) && int(1,Number.MAX_SAFE_INTEGER-1)(value.revision), 'Invalid causal fact');
        check(Object.keys(value).every(k => ['revision','factId',kind === 'coverage' ? 'amountMg' : 'relation'].includes(k)), 'Unknown causal field');
        check(value.factId === undefined || id(value.factId), 'Invalid factId');
        check(kind === 'coverage' ? int(-1e9,1e9)(value.amountMg) : choice('included','excluded')(value.relation), 'Invalid causal value');
      }
    }
  }
  canonicalJSON(row);
}

export async function prepareAttachments(changes) {
  const blobs = new Map();
  let total = 0;
  for (const { table, id: key, data } of changes) {
    validateRow(table, data);
    if (table !== 'attachments') continue;
    check(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(data.base64), 'Invalid base64');
    const bytes = Buffer.from(data.base64,'base64');
    check(bytes.toString('base64') === data.base64 && bytes.length === data.size, 'Attachment size/base64 mismatch');
    total += bytes.length; check(total <= 64*1024*1024, 'Atomic group media limit exceeded');
    check(createHash('sha256').update(bytes).digest('hex') === data.sha256, 'Attachment hash mismatch');
    const signature = data.mime === 'image/png' ? bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')) : data.mime === 'image/jpeg' ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 : bytes.subarray(0,4).toString() === 'RIFF' && bytes.subarray(8,12).toString() === 'WEBP';
    check(signature, 'Attachment signature mismatch');
    try {
      const image = sharp(bytes, { limitInputPixels: 40000000, failOn: 'warning', animated: false });
      const m = await image.metadata();
      check(m.width > 0 && m.height > 0 && m.width <= 12000 && m.height <= 12000 && (m.pages ?? 1) === 1, 'Image dimensions/pages invalid');
      check(({ png:'image/png', jpeg:'image/jpeg', webp:'image/webp' })[m.format] === data.mime, 'Image format mismatch');
      await image.raw().toBuffer(); // Fully decode, not just trust a magic header.
    } catch (e) { if (e instanceof InputError) throw e; throw new InputError('Image decoding failed'); }
    blobs.set(key, bytes);
  }
  return blobs;
}
