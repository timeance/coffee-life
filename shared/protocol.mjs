/** Wire protocol v1. Browser-safe: no Node imports. Unicode is preserved, not normalized. */
export const SYNC_TABLES = Object.freeze(['coffees', 'bags', 'equipment', 'gearSets', 'recipes', 'brews', 'adjustments', 'stocktakes', 'attachments', 'fieldDefinitions']);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const fail = message => { throw new Error(message); };
export const isRecord = v => v !== null && typeof v === 'object' && !Array.isArray(v) && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
export function canonicalJSON(value) {
  const seen = new Set();
  function visit(v, depth) {
    if (depth > 64) fail('JSON depth exceeded');
    if (v === null || typeof v === 'boolean') return JSON.stringify(v);
    if (typeof v === 'string') {
      if (!v.isWellFormed()) fail('Invalid Unicode');
      return JSON.stringify(v);
    }
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) fail('Non-finite JSON number');
      return JSON.stringify(v); // ECMAScript shortest round-trip; -0 becomes 0.
    }
    if (!Array.isArray(v) && !isRecord(v)) fail('Expected JSON value');
    if (seen.has(v)) fail('Cyclic JSON');
    seen.add(v);
    let result;
    if (Array.isArray(v)) {
      if (Object.keys(v).length !== v.length || Array.from({length:v.length},(_,i)=>i).some(i=>!own(v,i))) fail('Sparse or decorated array');
      result = '[' + v.map(x => visit(x, depth + 1)).join(',') + ']';
    } else {
      result = '{' + Object.keys(v).sort().map(k => {
        if (!k.isWellFormed()) fail('Invalid Unicode key');
        return JSON.stringify(k) + ':' + visit(v[k], depth + 1);
      }).join(',') + '}';
    }
    seen.delete(v);
    return result;
  }
  return visit(value, 0);
}
export function validateEnvelope(value) {
  if (!isRecord(value)) fail('Expected envelope');
  if (Object.keys(value).some(k => !['protocol', 'epoch', 'opId', 'changes'].includes(k))) fail('Unknown envelope field');
  if (value.protocol !== 1) fail('Unsupported protocol');
  for (const key of ['epoch', 'opId']) if (typeof value[key] !== 'string' || !value[key].length || value[key].length > 200) fail('Invalid ' + key);
  if (!Array.isArray(value.changes) || value.changes.length < 1 || value.changes.length > 20000) fail('Invalid changes (1–20000)');
  const keys = new Set();
  for (const change of value.changes) {
    if (!isRecord(change) || Object.keys(change).some(k => !['table', 'id', 'baseRevision', 'baseOpId', 'data'].includes(k))) fail('Invalid change');
    if (!SYNC_TABLES.includes(change.table)) fail('Unknown sync table');
    if (typeof change.id !== 'string' || !change.id.length || change.id.length > 200) fail('Invalid id');
    if (!Number.isSafeInteger(change.baseRevision) || change.baseRevision < 0) fail('Invalid baseRevision');
    if (own(change, 'baseOpId') && (typeof change.baseOpId !== 'string' || !change.baseOpId.length || change.baseOpId.length > 200 || change.baseOpId === value.opId)) fail('Invalid baseOpId');
    if (!isRecord(change.data) || change.data.id !== change.id) fail('Expected complete entity row with matching id');
    const key = change.table + ':' + change.id;
    if (keys.has(key)) fail('Duplicate entity in atomic group');
    keys.add(key);
  }
  canonicalJSON(value);
  return value;
}
