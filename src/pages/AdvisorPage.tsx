import { useEffect, useRef, useState } from 'react'
import { Button, ErrorText, Field, PageHeader, ParamEditor } from '../components/ui'
import { useUI } from '../lib/state'
import type { AppData, Method } from '../lib/models'
import { advisorContext, advisorRecipe, requestAdvice, type AdvisorDraft, type AdvisorSelection } from '../lib/advisor'
import { entity } from '../lib/db'
import { saveRecipe } from '../lib/repository'
import { coffeeName, errorMessage } from '../lib/format'
import { methodName } from '../lib/fields'

export function AdvisorPage({ data }: { data: AppData }) {
  const { tx, lang, notify, navigate } = useUI()
  const [selection, setSelection] = useState<AdvisorSelection>({ bagId: '', equipmentIds: [], brewIds: [], recipeId: '', goal: '', method: 'pour_over' })
  const [draft, setDraft] = useState<AdvisorDraft | null>(null)
  const [name, setName] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const locked = useRef(false), alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const bags = data.bags.filter(b => !b.deletedAt)
  const equipment = data.equipment.filter(e => !e.deletedAt)
  const recipes = data.recipes.filter(r => !r.deletedAt && r.method === selection.method)
  const history = data.brews.filter(b => !b.deletedAt && b.state === 'saved' && b.bagId === selection.bagId && b.method === selection.method)
    .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))
  function choose(change: Partial<AdvisorSelection>) {
    if (locked.current) return
    setSelection(s => ({ ...s, ...change })); setDraft(null); setConfirmed(false); setSaved(false); setError('')
  }
  function edit(change: Partial<AdvisorDraft>) { setDraft(d => d ? { ...d, ...change } : null); setConfirmed(false); setError('') }
  function toggle(key: 'equipmentIds' | 'brewIds', id: string, checked: boolean) {
    choose({ [key]: checked ? [...selection[key], id] : selection[key].filter(value => value !== id) })
  }
  async function generate() {
    if (locked.current) return
    locked.current = true; setBusy(true); setError(''); setDraft(null); setConfirmed(false); setSaved(false)
    try {
      const result = await requestAdvice(data, selection, lang)
      if (alive.current) setDraft(result)
    } catch (cause) { if (alive.current) setError(errorMessage(cause)) }
    finally { locked.current = false; if (alive.current) setBusy(false) }
  }
  function manual() {
    setDraft({ facts: [], possibleCauses: [], nextParameters: { target: {}, settings: {} }, uncertainties: [tx('手动草稿，尚未经过本次冲煮验证。', 'Manual draft, not yet validated by a brew.')] })
    setConfirmed(false); setSaved(false); setError('')
  }
  async function persist() {
    if (locked.current || !draft || !confirmed || saved) return
    locked.current = true; setBusy(true); setError('')
    try {
      const newRecipe = advisorRecipe(await entity(), data, { ...selection, goal: selection.goal || tx('手动调参计划', 'Manual tuning plan') }, draft, name)
      await saveRecipe(newRecipe)
      if (alive.current) { setSaved(true); setConfirmed(false); notify(tx('已另存为新配方', 'Saved as a new recipe')) }
    } catch (cause) { if (alive.current) setError(errorMessage(cause)) }
    finally { locked.current = false; if (alive.current) setBusy(false) }
  }
  let preview = ''
  try { preview = JSON.stringify(advisorContext(data, { ...selection, goal: selection.goal || tx('尚未填写目标', 'Goal not entered') }).context, null, 2) } catch { /* Selection errors are shown when requesting; no request is sent. */ }
  return <>
    <PageHeader eyebrow={tx('每次尝试，只改少量变量', 'Make small changes between brews')} title={tx('基础调参辅助', 'Tuning advisor')}><Button onClick={() => navigate('history')}>{tx('历史对比', 'Compare history')}</Button><Button onClick={() => navigate('settings')}>{tx('AI 设置', 'AI settings')}</Button></PageHeader>
    <section className="panel"><h2>{tx('选择这次的上下文', 'Choose context for this request')}</h2><p className="muted">{tx('AI 为可选功能。豆袋、设备、配方与历史均需主动选择，勾选最多 12 台设备和 12 条同袋历史。', 'AI is optional. Explicitly select a bag, equipment, recipe and history; up to 12 tools and 12 brews from the same bag.')}</p>
      <fieldset disabled={busy}><legend>{tx('相关数据', 'Relevant data')}</legend><div className="form-grid">
        <Field label={tx('冲煮方式', 'Brew method')}><select value={selection.method} onChange={e => choose({ method: e.target.value as Method, brewIds: [], recipeId: '' })}><option value="pour_over">{methodName('pour_over', lang)}</option><option value="espresso">{methodName('espresso', lang)}</option></select></Field>
        <Field label={tx('相关豆袋（选填）', 'Relevant bag (optional)')}><select value={selection.bagId} onChange={e => choose({ bagId: e.target.value, brewIds: [] })}><option value="">{tx('不发送豆档', 'Do not send coffee details')}</option>{bags.map(b => <option key={b.id} value={b.id}>{coffeeName(b, data.coffees)} · {b.name}{b.archived ? tx('（归档）', ' (archived)') : ''}</option>)}</select></Field>
        <Field label={tx('参考配方（选填）', 'Reference recipe (optional)')}><select value={selection.recipeId} onChange={e => choose({ recipeId: e.target.value })}><option value="">{tx('不发送配方', 'Do not send a recipe')}</option>{recipes.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>
      </div><fieldset><legend>{tx('相关设备（不默认勾选）', 'Relevant equipment (none selected by default)')}</legend>{!equipment.length && <p className="muted">{tx('暂无设备；可不发送设备。', 'No equipment; you can continue without it.')}</p>}{equipment.map(e => <label className="check" key={e.id}><input type="checkbox" checked={selection.equipmentIds.includes(e.id)} disabled={!selection.equipmentIds.includes(e.id) && selection.equipmentIds.length >= 12} onChange={event => toggle('equipmentIds', e.id, event.target.checked)} />{e.name}{e.archived && tx('（归档）', ' (archived)')}</label>)}</fieldset>
      <details><summary>{tx('主动选择同袋历史', 'Select history from this bag')} · {selection.brewIds.length}/12</summary><p className="muted">{tx('只发送勾选条目，包括其备注、评价、目标、实测与当时设备快照。跨设备时研磨刻度不作直接比较。', 'Only checked entries are sent, including notes, ratings, targets, measurements and historical equipment snapshots. Grind scales are not comparable across equipment.')}</p>{!history.length && <p>{tx('没有相关历史；AI 必须说明不确定性。', 'No relevant history; AI must state the uncertainty.')}</p>}{history.map(b => <label className="check" key={b.id}><input type="checkbox" checked={selection.brewIds.includes(b.id)} disabled={!selection.brewIds.includes(b.id) && selection.brewIds.length >= 12} onChange={e => toggle('brewIds', b.id, e.target.checked)} />{new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-US', { dateStyle: 'short', timeStyle: 'short', timeZone: b.timeZone }).format(new Date(b.occurredAt))} · {b.outcome === 'normal' ? tx('正常', 'Normal') : b.outcome === 'failed' ? tx('失败', 'Failed') : tx('调磨', 'Dial-in')} · {b.ratingHalf === null ? tx('未评分', 'Unrated') : `${b.ratingHalf / 2}/5`}</label>)}</details>
      <Field label={tx('这次想改善什么？', 'What would you like to improve?')} hint={tx('例如：减少涩感；每次只改变一到两个设定。', 'For example: reduce astringency; change only one or two settings at a time.')}><textarea rows={3} maxLength={1000} value={selection.goal} onChange={e => choose({ goal: e.target.value })} /></Field></fieldset>
      <div className="notice"><p>{tx('发送范围', 'Sending scope')}: {selection.bagId ? tx('1 袋及其豆档', '1 bag and its coffee profile') : tx('无豆档', 'No coffee profile')} · {selection.equipmentIds.length} {tx('台设备', 'tools')} · {selection.brewIds.length} {tx('条历史（含当时设备）', 'brews (with historical equipment)')} · {selection.recipeId ? '1' : '0'} {tx('份配方', 'recipes')} · {tx('改进目标', 'goal')}</p><p>{tx('点击下方按钮才会由客户端发送至你在设置中配置的外部端点，使用默认文本模型。请使用可信端点及受限令牌；同源脚本可访问本地凭据。', 'Click below to send from this client to your configured external endpoint, using the default text model. Use a trusted endpoint and restricted token; same-origin scripts can access local credentials.')}</p></div>
      <details><summary>{tx('核对实际发送的业务数据', 'Review the business data to be sent')}</summary><pre className="table-scroll">{preview || tx('当前选择无效，请重新选择。', 'Invalid selection; choose the context again.')}</pre></details>
      <div className="actions"><Button className="primary" disabled={busy || !selection.goal.trim() || !preview} onClick={() => { void generate() }}>{busy ? tx('处理中…', 'Working…') : tx('发送选中数据，生成 AI 草稿', 'Send selected data & generate AI draft')}</Button><Button disabled={busy} onClick={manual}>{tx('手动创建参数草稿', 'Create a manual parameter draft')}</Button></div>
      <p className="muted">{tx('无配置、断网或访问受限时仍可手动调参。可选择支持浏览器 CORS 的可信兼容网关；不需要咖啡服务器代理。', 'Continue manually without configuration, offline or when access is restricted. A trusted compatible endpoint with browser CORS support may help; a coffee-server proxy is optional.')}</p>
    </section>
    <ErrorText message={error} />
    {draft && <section className="panel"><h2>{tx('待确认草稿', 'Draft for review')}</h2><p className="notice">{tx('AI 内容可能有误。逐项核对参数与设备适用性；以下事实来自选中数据，可能原因仅为假设。', 'AI content can be wrong. Check every parameter and equipment constraint. Facts below come from selected records; possible causes are hypotheses.')}</p>
      <fieldset disabled={busy || saved}><legend>{tx('编辑并确认', 'Edit and confirm')}</legend>
        <Field label={tx('已记录事实', 'Recorded facts')}><textarea rows={5} value={draft.facts.join('\n')} onChange={e => edit({ facts: e.target.value.split('\n') })} /></Field>
        <Field label={tx('可能原因（非确定因果）', 'Possible causes (not proven)')}><textarea rows={4} value={draft.possibleCauses.join('\n')} onChange={e => edit({ possibleCauses: e.target.value.split('\n') })} /></Field>
        <h3>{tx('下次目标参数', 'Next targets')}</h3><ParamEditor method={selection.method} section="target" value={draft.nextParameters.target} onChange={target => edit({ nextParameters: { ...draft.nextParameters, target } })} />
        <h3>{tx('设备设定', 'Equipment settings')}</h3><ParamEditor method={selection.method} section="settings" value={draft.nextParameters.settings} onChange={settings => edit({ nextParameters: { ...draft.nextParameters, settings } })} />
        <details><summary>{tx('高级参数', 'Advanced parameters')}</summary><ParamEditor method={selection.method} section="target" advanced value={draft.nextParameters.target} onChange={target => edit({ nextParameters: { ...draft.nextParameters, target } })} /><ParamEditor method={selection.method} section="settings" advanced value={draft.nextParameters.settings} onChange={settings => edit({ nextParameters: { ...draft.nextParameters, settings } })} /></details>
        <Field label={tx('不确定性', 'Uncertainties')}><textarea rows={4} value={draft.uncertainties.join('\n')} onChange={e => edit({ uncertainties: e.target.value.split('\n') })} /></Field>
        <Field label={tx('新配方名称', 'New recipe name')}><input value={name} maxLength={300} onChange={e => { setName(e.target.value); setConfirmed(false) }} /></Field>
        <label className="check"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />{tx('我已核对草稿和单位，确认仅另存为新配方。', 'I checked the draft and units and confirm saving it as a new recipe.')}</label>
      </fieldset><p className="muted">{tx('确认后仅创建新配方；原历史、库存和既有配方保留。新配方可在配方页用于下一次冲煮。', 'Confirmation creates a new recipe. History, inventory and existing recipes are preserved. Use the new recipe from Recipes for your next brew.')}</p>
      <div className="actions"><Button className="primary" disabled={busy || !confirmed || !name.trim() || saved} onClick={() => { void persist() }}>{saved ? tx('已另存新配方', 'New recipe saved') : tx('确认并另存新配方', 'Confirm & save new recipe')}</Button>{saved && <Button onClick={() => navigate('recipes')}>{tx('前往配方开始下一杯', 'Open Recipes for the next cup')}</Button>}</div>
    </section>}
    <section className="panel"><h2>{tx('手动基础调参指南', 'Manual tuning guide')}</h2><p>{tx('先固定豆袋、设备、粉量、水和计时起点，保留真实实测与感受。一次改变一个变量，再用同袋历史比较。', 'Keep the bag, equipment, dose, water and timer start consistent. Record real measurements and taste. Change one variable at a time and compare brews from the same bag.')}</p><ul className="plain-list"><li>{tx('偏酸或薄：也可能来自豆款、水或萃取不均。可尝试稍细研磨，或小幅增加接触时间；不要同时大幅改变。', 'Sour or thin: coffee, water or uneven extraction may contribute. Try a slightly finer grind or a small increase in contact time, one at a time.')}</li><li>{tx('偏苦或涩：先检查水温、萃取均匀性与注水扰动，再尝试略粗研磨或缩短接触；不能仅凭味道认定原因。', 'Bitter or astringent: review temperature, extraction evenness and agitation, then try a slightly coarser grind or less contact time. Taste alone does not prove the cause.')}</li><li>{tx('手冲粉水比 = 实际注水 g ÷ 实际粉量 g；意式粉液比 = 实际出液 g ÷ 实际粉量 g。粉量未知或为 0 时不计算比例。', 'Pour-over ratio = water in g ÷ measured dose g. Espresso ratio = beverage out g ÷ measured dose g. Do not calculate when dose is unknown or zero.')}</li><li>{tx('不同磨豆机刻度不直接比较；失败与调磨也记录实际耗豆，未测量保持空白。', 'Grind scales differ across grinders. Record actual consumption for failed and dial-in brews; leave unmeasured values blank.')}</li></ul></section>
  </>
}
