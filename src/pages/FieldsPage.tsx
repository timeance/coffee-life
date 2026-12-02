import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, entity, write } from '../lib/db'
import type { AppData, FieldDefinition, Method } from '../lib/models'
import { validateFieldDefinition } from '../lib/customFields'
import { errorMessage } from '../lib/format'
import { methodName } from '../lib/fields'
import { useUI } from '../lib/state'
import { Button, Empty, ErrorText, Field, Form, PageHeader } from '../components/ui'

/** All checks and the mutation run inside the host's shared outbox transaction. */
export async function saveFieldDefinition(value: FieldDefinition, deleting = false): Promise<FieldDefinition> {
  const input = structuredClone(value)
  validateFieldDefinition(input)
  if (input.deletedAt) throw Error('Deleted fields cannot be edited')
  return write(async () => {
    const table = db.table<FieldDefinition, string>('fieldDefinitions')
    const dataset = await db.settings.get('datasetId')
    if (!dataset || dataset.value !== input.datasetId) throw Error('Stale dataset: reload before saving')
    const previous = await table.get(input.id)
    if (input.revision !== (previous?.revision ?? 0) || previous?.deletedAt || previous && previous.datasetId !== input.datasetId) throw Error('Revision conflict: reload before saving')
    if (previous && previous.factId !== input.factId) throw Error('Fact conflict: reload before saving')
    if (previous && previous.key !== input.key) throw Error('A field key cannot change')
    if ((await table.toArray()).some(d => d.datasetId === input.datasetId && d.key === input.key && d.id !== input.id)) throw Error('Field keys must remain unique, including deleted fields')
    if (!deleting) for (const id of input.equipmentIds) {
      const equipment = await db.equipment.get(id)
      // Preserve an existing association when an old device has since been deleted.
      if ((!equipment || equipment.deletedAt || equipment.datasetId !== input.datasetId) && !previous?.equipmentIds.includes(id)) throw Error('Associated equipment is unavailable')
    }
    const now = new Date(Math.max(Date.now(), previous ? Date.parse(previous.updatedAt) + 1 : 0)).toISOString()
    const saved: FieldDefinition = { ...input, factId: crypto.randomUUID(), revision: input.revision + 1, createdAt: previous?.createdAt ?? input.createdAt, updatedAt: now, deletedAt: deleting ? now : null }
    await table.put(saved)
    return saved
  })
}

export function FieldsPage({ data }: { data: AppData }) {
  const { tx, lang, notify } = useUI()
  const [form, setForm] = useState<FieldDefinition>(), [options, setOptions] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const result = useLiveQuery(async () => {
    try {
      const dataset = await db.settings.get('datasetId')
      const rows = await db.table<FieldDefinition, string>('fieldDefinitions').toArray()
      return { rows: rows.filter(d => !d.deletedAt && d.datasetId === dataset?.value).sort((a, b) => a.order - b.order || a.key.localeCompare(b.key)), error: '' }
    } catch (e) { return { rows: [] as FieldDefinition[], error: errorMessage(e) } }
  }, [])
  const patch = (value: Partial<FieldDefinition>) => setForm(f => f ? { ...f, ...value } : f)
  const edit = (value: FieldDefinition) => { setForm(structuredClone(value)); setOptions(value.options.join('\n')); setError('') }
  const create = async () => {
    try { edit({ ...await entity(), key: `cf_${crypto.randomUUID().replaceAll('-', '')}`, label: '', labelEn: '', unit: '', type: 'number', options: [], methods: [], equipmentIds: [], hidden: false, order: result?.rows.length ?? 0 }) }
    catch (e) { setError(errorMessage(e)) }
  }
  const save = async () => {
    if (!form) return
    setBusy(true); setError('')
    try {
      await saveFieldDefinition({ ...form, options: form.type === 'select' ? options.split('\n').map(s => s.trim()).filter(Boolean) : [] })
      setForm(undefined); notify(tx('字段已保存，旧冲煮快照保持原义。', 'Field saved. Existing brew snapshots keep their original meaning.'))
    } catch (e) { setError(errorMessage(e)) } finally { setBusy(false) }
  }
  const remove = async (value: FieldDefinition) => {
    if (!window.confirm(tx('删除此字段？旧冲煮仍保留原快照。', 'Delete this field? Existing brews keep their snapshots.'))) return
    setBusy(true); setError('')
    try { await saveFieldDefinition(value, true); if (form?.id === value.id) setForm(undefined) } catch (e) { setError(errorMessage(e)) } finally { setBusy(false) }
  }
  return <><PageHeader eyebrow="YOUR BREW, YOUR DETAILS" title={tx('自定义字段', 'Custom fields')}><Button className="primary" disabled={busy} onClick={() => void create()}>{tx('添加字段', 'Add field')}</Button></PageHeader>
    <p className="muted">{tx('四类轻量参数。留空表示未知；方法留空适用于全部方式，设备留空适用于全部设备，选择多个设备时匹配其中任一。', 'Four simple parameter types. Blank means unknown. Empty methods or equipment apply to all; multiple devices match any selected device.')}</p>
    <ErrorText message={error || result?.error || ''}/>
    {form && <section className="panel"><h2>{form.revision ? tx('编辑字段', 'Edit field') : tx('新字段', 'New field')}</h2><Form onSubmit={save}><div className="form-grid">
      <Field label={tx('名称 *', 'Label *')}><input required maxLength={200} value={form.label} onChange={e => patch({ label: e.target.value })}/></Field>
      <Field label={tx('英文名称（选填）', 'English label (optional)')}><input maxLength={200} value={form.labelEn} onChange={e => patch({ labelEn: e.target.value })}/></Field>
      <Field label={tx('类型', 'Type')}><select value={form.type} onChange={e => patch({ type: e.target.value as FieldDefinition['type'], options: [] })}>{[['number', tx('数值', 'Number')], ['text', tx('文本', 'Text')], ['select', tx('单选', 'Select')], ['boolean', tx('布尔', 'Boolean')]].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
      <Field label={tx('单位（选填）', 'Unit (optional)')}><input maxLength={200} value={form.unit} onChange={e => patch({ unit: e.target.value })}/></Field>
      <Field label={tx('顺序（较小优先）', 'Order (lower first)')}><input type="number" step="1" min="-1000000" max="1000000" required value={form.order} onChange={e => patch({ order: Number(e.target.value) })}/></Field>
      {form.type === 'select' && <Field label={tx('选项（每行一个）*', 'Options (one per line) *')}><textarea required value={options} onChange={e => setOptions(e.target.value)}/></Field>}
    </div><div className="chips">{(['espresso', 'pour_over'] as Method[]).map(method => <label className="choice" key={method}><input type="checkbox" checked={form.methods.includes(method)} onChange={e => patch({ methods: e.target.checked ? [...form.methods, method] : form.methods.filter(m => m !== method) })}/>{methodName(method, lang)}</label>)}</div>
      <div className="chips">{data.equipment.filter(e => !e.deletedAt || form.equipmentIds.includes(e.id)).map(equipment => <label className="choice" key={equipment.id}><input type="checkbox" checked={form.equipmentIds.includes(equipment.id)} onChange={e => patch({ equipmentIds: e.target.checked ? [...form.equipmentIds, equipment.id] : form.equipmentIds.filter(id => id !== equipment.id) })}/>{equipment.name}</label>)}</div>
      <label className="check"><input type="checkbox" checked={form.hidden} onChange={e => patch({ hidden: e.target.checked })}/>{tx('隐藏于新冲煮表单', 'Hide from new brew forms')}</label>
      <p className="muted">{tx('改名、单位或类型只影响新值；旧冲煮编辑继续使用当时快照。', 'Label, unit and type changes affect new values. Historical edits continue using their original snapshots.')}</p>
      <div className="actions"><Button disabled={busy} onClick={() => setForm(undefined)}>{tx('取消', 'Cancel')}</Button><Button type="submit" className="primary" disabled={busy}>{tx('保存字段', 'Save field')}</Button></div>
    </Form></section>}
    {!result ? <p>{tx('加载中…', 'Loading…')}</p> : !result.rows.length ? <Empty title={tx('尚无自定义字段', 'No custom fields yet')} detail={tx('按需要添加参数即可，所有字段都可留空。', 'Add only parameters you need. Every custom value is optional.')}/> : result.rows.map(definition => <section className="panel" key={definition.id}><div className="section-title"><div><h2>{tx(definition.label, definition.labelEn || definition.label)}{definition.unit ? ` (${definition.unit})` : ''}</h2><small>{tx('类型', 'Type')}: {({ number: tx('数值', 'Number'), text: tx('文本', 'Text'), select: tx('单选', 'Select'), boolean: tx('布尔', 'Boolean') })[definition.type]} · {tx('顺序', 'Order')}: {definition.order}{definition.hidden ? ` · ${tx('已隐藏', 'Hidden')}` : ''}</small></div><div className="actions"><Button disabled={busy} onClick={() => edit(definition)}>{tx('编辑', 'Edit')}</Button><Button disabled={busy} onClick={() => void remove(definition)}>{tx('删除', 'Delete')}</Button></div></div></section>)}
  </>
}
