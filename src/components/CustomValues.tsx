import type { Brew, CustomSnapshot, FieldDefinition } from '../lib/models'
import { applicableFields, normalizeCustomNumber } from '../lib/customFields'
import { useUI } from '../lib/state'
import { Field } from './ui'

export function CustomValues({ brew, definitions, onChange }: { brew: Brew; definitions: readonly FieldDefinition[]; onChange: (patch: Partial<Brew>) => void }) {
  const { tx } = useUI()
  const originals = brew.customSnapshots ?? []
  const rows: CustomSnapshot[] = [...originals]
  if (brew.state !== 'saved') for (const definition of applicableFields(definitions.filter(d => d.datasetId === brew.datasetId), brew.method, brew.equipmentIds)) {
    if (!rows.some(s => s.key === definition.key)) rows.push({ definitionId: definition.id, key: definition.key, label: definition.label, labelEn: definition.labelEn, unit: definition.unit, type: definition.type, options: [...definition.options], value: null })
  }
  if (!rows.length) return null
  const update = (snapshot: CustomSnapshot, value: string | boolean | null) => {
    const next = { ...snapshot, value }
    const snapshots = originals.some(s => s.key === snapshot.key) ? originals.map(s => s.key === snapshot.key ? next : s) : [...originals, next]
    onChange({ customValues: { ...brew.customValues, [snapshot.key]: value }, customSnapshots: snapshots })
  }
  return <section className="panel"><h2>{tx('自定义参数', 'Custom parameters')}</h2>
    {brew.state === 'saved' && <p className="muted">{tx('按这杯保存时的定义编辑，保留原标签、单位和选项。', 'Editing with the original labels, units and options saved with this cup.')}</p>}
    <div className="form-grid">{rows.map(snapshot => {
      const value = Object.hasOwn(brew.customValues ?? {}, snapshot.key) ? brew.customValues![snapshot.key] : snapshot.value
      let error = ''
      if (snapshot.type === 'number' && typeof value === 'string') try { normalizeCustomNumber(value) } catch { error = tx('请输入十进制数：最多 15 位有效数字、6 位小数，绝对值 ≤ 10⁹。', 'Use a decimal: at most 15 significant digits, 6 decimal places, absolute value ≤ 10⁹.') }
      return <Field key={snapshot.key} label={`${tx(snapshot.label, snapshot.labelEn || snapshot.label)}${snapshot.unit ? ` (${snapshot.unit})` : ''}`} hint={error || undefined}>
        {snapshot.type === 'select' ? <select value={typeof value === 'string' ? value : ''} onChange={e => update(snapshot, e.target.value || null)}><option value="">{tx('未记录', 'Not recorded')}</option>{snapshot.options.map(option => <option key={option} value={option}>{option}</option>)}</select>
          : snapshot.type === 'boolean' ? <select value={value === null || value === undefined ? '' : String(value)} onChange={e => update(snapshot, e.target.value === '' ? null : e.target.value === 'true')}><option value="">{tx('未记录', 'Not recorded')}</option><option value="true">{tx('是', 'Yes')}</option><option value="false">{tx('否', 'No')}</option></select>
            : <input type="text" inputMode={snapshot.type === 'number' ? 'decimal' : 'text'} maxLength={snapshot.type === 'number' ? 100 : 20000} aria-invalid={!!error} value={typeof value === 'string' ? value : ''} onChange={e => update(snapshot, e.target.value === '' ? null : e.target.value)} onBlur={() => { if (snapshot.type === 'number' && typeof value === 'string') try { update(snapshot, normalizeCustomNumber(value)) } catch { /* Keep invalid input visible. Persistence reports the issue. */ } }}/>}
      </Field>
    })}</div></section>
}
