import { moneyScale, amount } from '../lib/format'
import { useRef, useState } from 'react'
import type { Equipment, GearSet, Method, ParamMap } from '../lib/models'
import { db, entity } from '../lib/db'
import { parseScaled } from '../lib/domain'
import { fields, methodName } from '../lib/fields'
import { saveAttachment, saveEquipment, saveGearSet } from '../lib/repository'
import { useUI } from '../lib/state'
import { Button, Empty, ErrorText, Field, Form, Modal, PageHeader, ParamEditor, Photo, type PageProps } from '../components/ui'

const kinds: [Equipment['kind'], string, string][] = [
  ['machine', '咖啡机', 'Machine'], ['grinder', '磨豆机', 'Grinder'], ['dripper', '滤杯', 'Dripper'],
  ['basket', '粉碗', 'Basket'], ['kettle', '手冲壶', 'Kettle'], ['scale', '电子秤', 'Scale'], ['other', '其他', 'Other'],
]
const templates: { zh: string; en: string; kind: Equipment['kind']; method: Method }[] = [
  { zh: 'PCM03 咖啡机', en: 'PCM03 machine', kind: 'machine', method: 'espresso' },
  { zh: '幻刺 Pro 磨豆机', en: '幻刺 Pro grinder', kind: 'grinder', method: 'espresso' },
  { zh: '意式粉碗', en: 'Espresso basket', kind: 'basket', method: 'espresso' },
  { zh: '手冲滤杯', en: 'Pour-over dripper', kind: 'dripper', method: 'pour_over' },
]

// ParamEditor leaves persisted integers intact and returns decimal text only for edited inputs.
function storedDefaults(value: ParamMap, tx: (zh: string, en: string) => string): ParamMap {
  return Object.fromEntries(Object.entries(value).map(([key, input]) => {
    const def = fields.find(f => f.key === key)
    if (!def || def.text || input === null) return [key, input === '' ? null : input]
    try {
      if (typeof input === 'number') {
        if (!Number.isSafeInteger(input) || input < def.min || input > def.max) throw new Error()
        return [key, input]
      }
      return [key, parseScaled(input, def.scale, def.min, def.max)]
    } catch {
      throw new Error(tx(`${def.zh}：请检查数值范围和小数位数。`, `${def.en}: check the range and decimal precision.`))
    }
  }))
}

type Editor = { type: 'equipment'; value: Equipment } | { type: 'set'; value: GearSet }
type Removal = { type: 'equipment'; value: Equipment } | { type: 'set'; value: GearSet }

export function EquipmentPage({ data, onBrew }: PageProps) {
  const { lang, tx, notify } = useUI()
  const [tab, setTab] = useState<'equipment' | 'sets'>('equipment')
  const [archived, setArchived] = useState(false)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<Editor | null>(null)
  const [method, setMethod] = useState<Method>('espresso')
  const [price, setPrice] = useState('')
  const [photo, setPhoto] = useState<File | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const locked = useRef(false)
  const [removal, setRemoval] = useState<Removal | null>(null)
  const equipment = data.equipment.filter(e => !e.deletedAt)
  const sets = data.gearSets.filter(s => !s.deletedAt)
  const savedBrews = data.brews.filter(b => !b.deletedAt && b.state === 'saved')
  const failure = tx('保存失败。输入已保留；若记录已在别处修改，请关闭后重新打开核对。', 'Could not save. Your input is retained; if the record changed elsewhere, close and reopen it to review.')

  function openEquipment(value: Equipment) {
    setEditor({ type: 'equipment', value: structuredClone(value) })
    setMethod(value.kind === 'dripper' || value.kind === 'kettle' ? 'pour_over' : 'espresso')
    setPrice(value.priceMinor === null ? '' : String(value.priceMinor / moneyScale(value.currency)))
    setPhoto(null); setError('')
  }
  function close() { if (!locked.current) { setEditor(null); setPhoto(null); setError('') } }
  async function run(action: () => Promise<void>) {
    if (locked.current) return
    locked.current = true; setBusy(true); setError('')
    try { await action() } catch (cause) { setError(cause instanceof InputError ? cause.message : failure) }
    finally { locked.current = false; setBusy(false) }
  }
  async function addEquipment(template?: typeof templates[number]) {
    await run(async () => {
      const value: Equipment = {
        ...await entity(), name: template ? tx(template.zh, template.en) : '', kind: template?.kind ?? 'other',
        brand: '', model: '', purchaseDate: null, priceMinor: null, currency: 'CNY', notes: '',
        attachmentId: null, archived: false, defaults: {}, hiddenFields: [], fieldOrder: [],
      }
      openEquipment(value)
      if (template) setMethod(template.method)
    })
  }
  async function addSet() {
    await run(async () => {
      setEditor({ type: 'set', value: { ...await entity(), name: '', equipmentIds: [], defaults: {}, hiddenFields: [], fieldOrder: [], archived: false } })
      setMethod('espresso')
    })
  }
  function update(value: Partial<Equipment> & Partial<GearSet>) {
    setEditor(current => current ? { ...current, value: { ...current.value, ...value } } as Editor : null)
  }
  async function save() {
    if (!editor) return
    await run(async () => {
      if (!editor.value.name.trim()) throw new InputError(tx('请输入名称。', 'Enter a name.'))
      let defaults: ParamMap
      try { defaults = storedDefaults(editor.value.defaults, tx) }
      catch (cause) { throw new InputError((cause as Error).message) }
      if (editor.type === 'set') {
        if (!editor.value.equipmentIds.length) throw new InputError(tx('请至少选择一件设备。', 'Select at least one piece of equipment.'))
        if (editor.value.equipmentIds.some(id => !equipment.some(e => e.id === id))) throw new InputError(tx('请移除已删除的设备引用。', 'Remove deleted equipment references.'))
        await saveGearSet({ ...editor.value, name: editor.value.name.trim(), defaults })
      } else {
        let priceMinor: number | null
        try { priceMinor = parseScaled(price, moneyScale(editor.value.currency), 0, 1_000_000_000_000) }
        catch { throw new InputError(editor.value.currency === 'JPY' ? tx('日元价格须为非负整数。', 'JPY price must be a non-negative whole number.') : tx('价格须为非负金额，最多两位小数。', 'Price must be non-negative with at most two decimal places.')) }
        if (!/^[A-Z]{3}$/.test(editor.value.currency)) throw new InputError(tx('请输入三位大写币种代码。', 'Enter a three-letter uppercase currency code.'))
        if (photo) {
          if (!['image/jpeg', 'image/png', 'image/webp'].includes(photo.type)) throw new InputError(tx('照片支持 JPEG、PNG、WebP。', 'Photos support JPEG, PNG and WebP.'))
          if (!photo.size || photo.size > 10 * 1024 * 1024) throw new InputError(tx('照片不能为空且不能超过 10 MB。', 'A photo must be nonempty and at most 10 MB.'))
        }
        const saved = await saveEquipment({ ...editor.value, name: editor.value.name.trim(), priceMinor, defaults })
        // The attachment command needs a persisted owner and advances its revision itself.
        // A failed attachment transaction leaves this saved revision available for retry.
        setEditor({ type: 'equipment', value: saved })
        if (photo) {
          try { await saveAttachment('equipment', saved.id, photo, saved) }
          catch { throw new InputError(tx('设备信息已保存，照片保存失败。已保留照片，请检查图片后重试，或移除照片。', 'Equipment details were saved, but the photo failed. The selected photo is retained; check it and retry, or remove it.')) }
          setPhoto(null)
          const owner = await db.equipment.get(saved.id)
          if (!owner || owner.deletedAt) throw new Error('Equipment unavailable after photo save')
          setEditor({ type: 'equipment', value: owner })
        }
      }
      setEditor(null); setPhoto(null); notify(tx('已保存', 'Saved'))
    })
  }
  async function archive(item: Removal) {
    await run(async () => {
      if (item.type === 'equipment') await saveEquipment({ ...item.value, archived: !item.value.archived })
      else await saveGearSet({ ...item.value, archived: !item.value.archived })
      notify(item.value.archived ? tx('已恢复', 'Restored') : tx('已归档，历史记录保留', 'Archived; history is retained'))
    })
  }
  async function remove() {
    if (!removal) return
    await run(async () => {
      // Keep live references valid, including archived owners and brew drafts.
      const table = removal.type === 'equipment' ? db.equipment : db.gearSets
      await db.transaction('rw', [db.equipment, db.gearSets, db.recipes, db.brews, db.settings], async () => {
        const dataset = await db.settings.get('datasetId')
        if (dataset && dataset.value !== removal.value.datasetId) throw new Error('Stale dataset')
        const current = await table.get(removal.value.id)
        if (!current || current.deletedAt || current.datasetId !== removal.value.datasetId || current.revision !== removal.value.revision) throw new Error('Revision conflict')
        const brews = await db.brews.where('datasetId').equals(current.datasetId).toArray()
        let referenced = brews.some(b => !b.deletedAt && (removal.type === 'equipment' ? b.equipmentIds.includes(current.id) : b.gearSetId === current.id))
        if (removal.type === 'equipment') {
          const sets = await db.gearSets.where('datasetId').equals(current.datasetId).toArray()
          const recipes = await db.recipes.where('datasetId').equals(current.datasetId).toArray()
          referenced ||= sets.some(s => !s.deletedAt && s.equipmentIds.includes(current.id)) || recipes.some(r => !r.deletedAt && r.equipmentIds.includes(current.id))
        }
        if (referenced) throw new InputError(tx('此项目仍被组合、配方或冲煮记录引用，不能删除。请取消后选择“归档”，以保留引用和历史。', 'This item is still referenced by a set, recipe or brew and cannot be deleted. Cancel and choose Archive to preserve references and history.'))
        const now = new Date(Math.max(Date.now(), Date.parse(current.updatedAt) + 1)).toISOString()
        await table.put({ ...current, revision: current.revision + 1, updatedAt: now, deletedAt: now } as Equipment & GearSet)
      })
      setRemoval(null); notify(tx('已删除，历史快照保留', 'Deleted; historical snapshots are retained'))
    })
  }
  function moveField(key: string, offset: number) {
    if (!editor) return
    const keys = [...new Set([...editor.value.fieldOrder, ...fields.map(f => f.key)])]
    const visible = keys.filter(k => fields.some(f => f.key === k && (!f.methods || f.methods.includes(method))))
    const index = visible.indexOf(key), other = visible[index + offset]
    if (!other) return
    const a = keys.indexOf(key), b = keys.indexOf(other)
    ;[keys[a], keys[b]] = [keys[b], keys[a]]
    update({ fieldOrder: keys })
  }
  const matches = (name: string) => name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())
  const rows = equipment.filter(e => e.archived === archived && matches(`${e.name} ${e.brand} ${e.model}`))
  const setRows = sets.filter(s => s.archived === archived && matches(s.name))
  const orderedFields = editor ? [...fields].filter(f => !f.methods || f.methods.includes(method)).sort((a, b) => {
    const order = editor.value.fieldOrder
    const rank = (key: string) => order.includes(key) ? order.indexOf(key) : order.length + fields.findIndex(f => f.key === key)
    return rank(a.key) - rank(b.key)
  }) : []

  return <>
    <PageHeader eyebrow={tx('日常器具', 'Your daily tools')} title={tx('设备与组合', 'Equipment & sets')}>
      <Button onClick={() => onBrew()}>{tx('开始冲煮', 'Start brewing')}</Button>
      <Button className="primary" disabled={busy} onClick={() => { void (tab === 'equipment' ? addEquipment() : addSet()) }}>{tab === 'equipment' ? tx('添加设备', 'Add equipment') : tx('新建组合', 'New set')}</Button>
    </PageHeader>
    <div className="toolbar">
      <div className="actions" role="group" aria-label={tx('管理对象', 'Manage')}>
        <Button aria-pressed={tab === 'equipment'} onClick={() => setTab('equipment')}>{tx('设备', 'Equipment')}</Button>
        <Button aria-pressed={tab === 'sets'} onClick={() => setTab('sets')}>{tx('设备组合', 'Gear sets')}</Button>
      </div>
      <Field label={tx('搜索名称、品牌或型号', 'Search name, brand or model')}><input type="search" value={query} onChange={e => setQuery(e.target.value)} /></Field>
      <label className="check"><input type="checkbox" checked={archived} onChange={e => setArchived(e.target.checked)} />{tx('查看已归档', 'Show archived')}</label>
    </div>
    {!editor && !removal && <ErrorText message={error} />}
    {tab === 'equipment' && <details><summary>{tx('从设备模板添加', 'Add from an equipment template')}</summary>
      <p className="muted">{tx('模板只填写器具类型和名称；参数请按自己的设备填写。不会自动添加设备。', 'Templates fill in the tool type and name. Enter your own settings; no equipment is added automatically.')}</p>
      <div className="actions">{templates.map(t => <Button key={t.zh} disabled={busy} onClick={() => { void addEquipment(t) }}>{tx(t.zh, t.en)}</Button>)}</div>
    </details>}
    {tab === 'equipment' ? <div className="card-grid">{rows.map(e => {
      const kind = kinds.find(k => k[0] === e.kind)!
      return <article className="card" key={e.id}>
        <Photo blob={data.attachments.find(a => a.id === e.attachmentId && !a.deletedAt)?.blob} alt={e.name} />
        <h2>{e.name}</h2><p className="muted">{tx(kind[1], kind[2])}{[e.brand, e.model].filter(Boolean).length > 0 && ` · ${[e.brand, e.model].filter(Boolean).join(' ')}`}</p>
        <p>{tx('使用次数', 'Uses')}: {savedBrews.filter(b => b.equipmentIds.includes(e.id)).length}</p>
        <dl><dt>{tx('购买价格', 'Purchase price')}</dt><dd>{e.priceMinor === null ? tx('未知', 'Unknown') : amount(e.priceMinor,e.currency)}</dd><dt>{tx('购买日期', 'Purchase date')}</dt><dd>{e.purchaseDate ?? tx('未填写', 'Not recorded')}</dd></dl>
        {e.notes && <p style={{ whiteSpace: 'pre-wrap' }}>{e.notes}</p>}
        <div className="actions"><Button disabled={busy} onClick={() => openEquipment(e)}>{tx('查看 / 编辑', 'View / edit')}</Button><Button disabled={busy} onClick={() => { void archive({ type: 'equipment', value: e }) }}>{e.archived ? tx('恢复', 'Restore') : tx('归档', 'Archive')}</Button><Button disabled={busy} onClick={() => { setRemoval({ type: 'equipment', value: e }); setError('') }}>{tx('删除', 'Delete')}</Button></div>
      </article>
    })}</div> : <div className="card-grid">{setRows.map(s => <article className="card" key={s.id}>
      <h2>{s.name}</h2><ul>{s.equipmentIds.map(id => {
        const e = equipment.find(e => e.id === id)
        return <li key={id}>{e?.name ?? tx('设备已删除', 'Equipment deleted')}{e?.archived && ` · ${tx('已归档', 'Archived')}`}</li>
      })}</ul><p>{tx('使用次数', 'Uses')}: {savedBrews.filter(b => b.gearSetId === s.id).length}</p>
      <div className="actions"><Button disabled={busy} onClick={() => { setEditor({ type: 'set', value: structuredClone(s) }); setMethod('espresso'); setError('') }}>{tx('查看 / 编辑', 'View / edit')}</Button><Button disabled={busy} onClick={() => { void archive({ type: 'set', value: s }) }}>{s.archived ? tx('恢复', 'Restore') : tx('归档', 'Archive')}</Button><Button disabled={busy} onClick={() => { setRemoval({ type: 'set', value: s }); setError('') }}>{tx('删除', 'Delete')}</Button></div>
    </article>)}</div>}
    {(tab === 'equipment' ? !rows.length : !setRows.length) && <Empty title={query ? tx('没有匹配结果', 'No matches') : archived ? tx('没有已归档项目', 'No archived items') : tab === 'equipment' ? tx('从你的第一件器具开始', 'Start with your first tool') : tx('把常用器具组成一套', 'Group your daily tools')} detail={tx('设备与组合只会在你保存后加入列表。', 'Equipment and sets appear only after you save them.')} />}
    {editor && <Modal title={editor.type === 'equipment' ? tx('设备档案', 'Equipment details') : tx('设备组合', 'Gear set')} onClose={close}>
      <Form onSubmit={save}><fieldset disabled={busy}>
        <legend>{tx('基础信息', 'Basics')}</legend>
        <Field label={tx('名称', 'Name')}><input autoFocus required value={editor.value.name} onChange={e => update({ name: e.target.value })} /></Field>
        {editor.type === 'equipment' ? <>
          <Field label={tx('类型', 'Type')}><select value={editor.value.kind} onChange={e => update({ kind: e.target.value as Equipment['kind'] })}>{kinds.map(k => <option key={k[0]} value={k[0]}>{tx(k[1], k[2])}</option>)}</select></Field>
          <div className="form-grid"><Field label={tx('品牌', 'Brand')}><input value={editor.value.brand} onChange={e => update({ brand: e.target.value })} /></Field><Field label={tx('型号', 'Model')}><input value={editor.value.model} onChange={e => update({ model: e.target.value })} /></Field></div>
          <Field label={tx('设备照片', 'Equipment photo')} hint={tx('JPEG / PNG / WebP；仅保存到本地。', 'JPEG / PNG / WebP; stored locally.')}><input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => {
            const file = e.target.files?.[0]
            if (file) { setPhoto(file); setError('') }
          }} /></Field>
          <Photo blob={photo ?? data.attachments.find(a => a.id === editor.value.attachmentId && !a.deletedAt)?.blob} alt={editor.value.name || tx('设备照片预览', 'Equipment photo preview')} />
          {(photo || editor.value.attachmentId) && <Button onClick={() => { setPhoto(null); update({ attachmentId: null }) }}>{tx('移除照片', 'Remove photo')}</Button>}
          <details><summary>{tx('购买与备注', 'Purchase & notes')}</summary><div className="form-grid">
            <Field label={tx('价格', 'Price')}><input type="text" inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} /></Field>
            <Field label={tx('币种代码', 'Currency code')}><input maxLength={3} value={editor.value.currency} onChange={e => update({ currency: e.target.value.toUpperCase() })} /></Field>
            <Field label={tx('购买日期', 'Purchase date')}><input type="date" value={editor.value.purchaseDate ?? ''} onChange={e => update({ purchaseDate: e.target.value || null })} /></Field>
          </div><Field label={tx('备注', 'Notes')}><textarea rows={3} value={editor.value.notes} onChange={e => update({ notes: e.target.value })} /></Field></details>
        </> : <fieldset><legend>{tx('包含的设备（保存引用）', 'Equipment (saved as references)')}</legend>
          {!equipment.length && <p>{tx('先添加设备，再创建组合。', 'Add equipment before creating a set.')}</p>}
          {equipment.filter(e => !e.archived || (editor.type === 'set' && editor.value.equipmentIds.includes(e.id))).map(e => <label className="check" key={e.id}><input type="checkbox" checked={editor.value.equipmentIds.includes(e.id)} onChange={event => update({ equipmentIds: event.target.checked ? [...editor.value.equipmentIds, e.id] : editor.value.equipmentIds.filter(id => id !== e.id) })} />{e.name}{e.archived && ` · ${tx('已归档', 'Archived')}`}</label>)}
          {editor.value.equipmentIds.filter(id => !equipment.some(e => e.id === id)).map(id => <label className="check" key={id}><input type="checkbox" checked onChange={() => update({ equipmentIds: editor.value.equipmentIds.filter(key => key !== id) })} />{tx('已删除的设备引用（取消勾选以移除）', 'Deleted equipment reference (uncheck to remove)')}</label>)}
        </fieldset>}
        <Field label={tx('配置冲煮方式', 'Configure brewing method')} hint={tx('切换只改变当前显示，另一方式的参数会保留。', 'Switching changes the visible fields; settings for the other method are kept.')}><select value={method} onChange={e => setMethod(e.target.value as Method)}><option value="espresso">{methodName('espresso', lang)}</option><option value="pour_over">{methodName('pour_over', lang)}</option></select></Field>
        <p className="muted">{tx('默认值用于目标与设备设定，不填入实测结果。研磨设置只适用于当前磨豆机。', 'Defaults apply to targets and equipment settings, never measured results. Grind settings apply only to the selected grinder.')}</p>
        <h3>{tx('默认目标', 'Default targets')}</h3><ParamEditor method={method} value={editor.value.defaults} onChange={defaults => update({ defaults })} section="target" />
        <h3>{tx('默认设备设定', 'Default settings')}</h3><ParamEditor method={method} value={editor.value.defaults} onChange={defaults => update({ defaults })} section="settings" />
        <details><summary>{tx('高级默认参数', 'Advanced defaults')}</summary><ParamEditor method={method} value={editor.value.defaults} onChange={defaults => update({ defaults })} section="target" advanced /><ParamEditor method={method} value={editor.value.defaults} onChange={defaults => update({ defaults })} section="settings" advanced /></details>
        <details><summary>{tx('冲煮字段显隐与排序', 'Brewing field visibility & order')}</summary><p className="muted">{tx('这里控制冲煮表单；隐藏不会删除已有值。目标、设定和实测仍分区显示。', 'These preferences control the brew form. Hiding retains existing values. Targets, settings and measurements stay in separate sections.')}</p>
          <ol className="field-order">{orderedFields.map((f, index) => <li key={f.key}><label className="check"><input type="checkbox" checked={!editor.value.hiddenFields.includes(f.key)} onChange={e => update({ hiddenFields: e.target.checked ? editor.value.hiddenFields.filter(key => key !== f.key) : [...editor.value.hiddenFields, f.key] })} />{tx(f.zh, f.en)}{f.unit && ` (${f.unit})`}</label><div className="actions"><Button disabled={index === 0} aria-label={tx(`上移${f.zh}`, `Move ${f.en} up`)} onClick={() => moveField(f.key, -1)}>↑</Button><Button disabled={index === orderedFields.length - 1} aria-label={tx(`下移${f.zh}`, `Move ${f.en} down`)} onClick={() => moveField(f.key, 1)}>↓</Button></div></li>)}</ol>
        </details>
      </fieldset><ErrorText message={error} /><div className="actions"><Button type="submit" className="primary" disabled={busy}>{busy ? tx('保存中…', 'Saving…') : tx('保存', 'Save')}</Button><Button disabled={busy} onClick={close}>{tx('取消', 'Cancel')}</Button></div></Form>
    </Modal>}
    {removal && <Modal title={tx('删除确认', 'Confirm deletion')} onClose={() => { if (!locked.current) { setRemoval(null); setError('') } }}><p>{tx(`删除“${removal.value.name}”？仍被组合、配方或冲煮引用的项目不能删除，请使用“归档”。`, `Delete “${removal.value.name}”? Items referenced by sets, recipes or brews cannot be deleted; use Archive.`)}</p><ErrorText message={error} /><div className="actions"><Button disabled={busy} onClick={() => { void remove() }}>{tx('确认删除', 'Delete')}</Button><Button disabled={busy} onClick={() => { setRemoval(null); setError('') }}>{tx('取消', 'Cancel')}</Button></div></Modal>}
  </>
}

class InputError extends Error {}
