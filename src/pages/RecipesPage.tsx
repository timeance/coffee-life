import { inspectRecipe, recipeFile, recipeText } from '../lib/recipeShare'
import { download } from '../lib/format'
import { useRef, useState } from 'react'
import type { Brew, Method, ParamMap, Recipe } from '../lib/models'
import { entity } from '../lib/db'
import { parseScaled } from '../lib/domain'
import { displayParam, fields, methodName } from '../lib/fields'
import { saveRecipe } from '../lib/repository'
import { useUI } from '../lib/state'
import { Button, Empty, ErrorText, Field, Form, Modal, PageHeader, ParamEditor, type PageProps } from '../components/ui'

const scopes: [Recipe['scope'], string, string][] = [
  ['general', '通用', 'General'], ['coffee', '指定豆款', 'Coffee'], ['equipment', '指定设备', 'Equipment'],
  ['combination', '豆款 + 设备', 'Coffee + equipment'], ['attributes', '烘焙度 / 处理法', 'Roast / process'],
]
// Original, deliberately simple plans; nothing is inserted into an empty library automatically.
const classics = [
  {
    zh: '经典三段手冲 · 15g', en: 'Three-pour classic · 15g',
    dose: 15000, water: 240000, bloom: 40000,
    stepsZh: '1. 计时从第一次注水开始。注入 40g 水，闷蒸至 30 秒。\n2. 缓慢注水至累计 140g。\n3. 水位下降后，继续注水至累计 240g，等待滤完。实际结束时间另记。',
    stepsEn: '1. Start timing with the first pour. Add 40g of water and bloom until 30 seconds.\n2. Pour slowly to 140g total.\n3. As the water level falls, pour to 240g total and let it drain. Record the actual finish time separately.',
  },
  {
    zh: '经典三段手冲 · 20g', en: 'Three-pour classic · 20g',
    dose: 20000, water: 300000, bloom: 60000,
    stepsZh: '1. 计时从第一次注水开始。注入 60g 水，闷蒸至 30 秒。\n2. 平稳注水至累计 180g。\n3. 水位下降后，补水至累计 300g，等待滤完。按实际口感调整研磨与水温。',
    stepsEn: '1. Start timing with the first pour. Add 60g of water and bloom until 30 seconds.\n2. Pour steadily to 180g total.\n3. As the water level falls, pour to 300g total and let it drain. Adjust grind and temperature to your taste.',
  },
]

function storedParams(value: ParamMap, section: 'target' | 'settings', method: Method, tx: (zh: string, en: string) => string): ParamMap {
  const result: ParamMap = {}
  for (const [key, input] of Object.entries(value)) {
    const def = fields.find(f => f.key === key && f.section === section && (!f.methods || f.methods.includes(method)))
    if (!def) continue
    if (input === null || def.text) { result[key] = input === '' ? null : input; continue }
    try {
      if (typeof input === 'number') {
        if (!Number.isSafeInteger(input) || input < def.min || input > def.max) throw new Error()
        result[key] = input
      } else result[key] = parseScaled(input, def.scale, def.min, def.max)
    } catch {
      throw new InputError(tx(`${def.zh}：请检查数值范围和小数位数。`, `${def.en}: check the range and decimal precision.`))
    }
  }
  return result
}

function summary(brews: Brew[]) {
  const normal = brews.filter(b => b.outcome === 'normal')
  const rated = normal.filter(b => b.ratingHalf !== null)
  return { uses: brews.length, success: normal.length, mean: rated.length ? rated.reduce((sum, b) => sum + b.ratingHalf!, 0) / rated.length / 2 : null }
}

function persistRecipe(recipe: Recipe) {
  return saveRecipe({ ...recipe, isDefault: recipe.isDefault && !recipe.archived })
}

export function RecipesPage({ data, onBrew }: PageProps) {
  const { lang, tx, notify, navigate } = useUI()
  const [draft, setDraft] = useState<Recipe | null>(null)
  const [share, setShare] = useState<Recipe | null>(null)
  const [history, setHistory] = useState<Recipe | null>(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'favorite' | 'default' | 'frequent' | 'archived'>('all')
  const [methodFilter, setMethodFilter] = useState<Method | ''>('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const locked = useRef(false)
  const recipes = data.recipes.filter(r => !r.deletedAt)
  const equipment = data.equipment.filter(e => !e.deletedAt)
  const coffees = data.coffees.filter(c => !c.deletedAt)
  const savedBrews = data.brews.filter(b => !b.deletedAt && b.state === 'saved')
  const related = (id: string) => savedBrews.filter(b => b.recipeId === id)
  const failure = tx('保存失败。输入已保留；若记录已在别处修改，请关闭后重新打开核对。', 'Could not save. Your input is retained; if the record changed elsewhere, close and reopen it to review.')

  async function run(action: () => Promise<void>) {
    if (locked.current) return
    locked.current = true; setBusy(true); setError('')
    try { await action() } catch (cause) { setError(cause instanceof InputError ? cause.message : failure) }
    finally { locked.current = false; setBusy(false) }
  }
  async function create(classic?: typeof classics[number], copy?: Recipe) {
    await run(async () => {
      const base: Recipe = {
        ...await entity(), name: '', method: 'pour_over', target: {}, settings: {}, equipmentIds: [], coffeeId: null,
        scope: 'general', roast: '', process: '', notes: '', steps: '', favorite: false, isDefault: false, archived: false,
      }
      if (copy) {
        const original = structuredClone(copy)
        setDraft({ ...original, ...base, name: `${original.name} ${tx('（副本）', '(copy)')}`, method: original.method,
          target: original.target, settings: original.settings, equipmentIds: original.equipmentIds, coffeeId: original.coffeeId,
          scope: original.scope, roast: original.roast, process: original.process, notes: original.notes, steps: original.steps })
      } else if (classic) {
        setDraft({ ...base, name: tx(classic.zh, classic.en), target: { targetDoseMg: classic.dose, targetWaterMg: classic.water },
          settings: { bloomMs: 30000, bloomMg: classic.bloom }, steps: tx(classic.stepsZh, classic.stepsEn),
          notes: tx('自编分段起点，非器具推荐参数；请按豆款和口味调整。', 'An original starting plan, not equipment-specific settings. Adjust for your coffee and taste.') })
      } else setDraft(base)
    })
  }
  function update(value: Partial<Recipe>) { setDraft(current => current ? { ...current, ...value } : null) }
  function close() { if (!locked.current) { setDraft(null); setError('') } }
  async function save() {
    if (!draft) return
    await run(async () => {
      if (!draft.name.trim()) throw new InputError(tx('请输入配方名称。', 'Enter a recipe name.'))
      const needsCoffee = draft.scope === 'coffee' || draft.scope === 'combination'
      const needsEquipment = draft.scope === 'equipment' || draft.scope === 'combination'
      if (needsCoffee && (!draft.coffeeId || !coffees.some(c => c.id === draft.coffeeId))) throw new InputError(tx('请选择有效豆款。', 'Select an available coffee.'))
      if (needsEquipment && (!draft.equipmentIds.length || draft.equipmentIds.some(id => !equipment.some(e => e.id === id)))) throw new InputError(tx('请选择有效设备；已删除的设备引用需要移除。', 'Select available equipment and remove deleted references.'))
      if (draft.scope === 'attributes' && !draft.roast.trim() && !draft.process.trim()) throw new InputError(tx('请至少填写烘焙度或处理法。', 'Enter a roast level or processing method.'))
      await persistRecipe({ ...draft, name: draft.name.trim(),
        target: storedParams(draft.target, 'target', draft.method, tx), settings: storedParams(draft.settings, 'settings', draft.method, tx),
        coffeeId: needsCoffee ? draft.coffeeId : null, equipmentIds: needsEquipment ? draft.equipmentIds : [],
        roast: draft.scope === 'attributes' ? draft.roast.trim() : '', process: draft.scope === 'attributes' ? draft.process.trim() : '',
      })
      setDraft(null); notify(tx('配方已保存', 'Recipe saved'))
    })
  }
  async function change(recipe: Recipe, value: Partial<Recipe>) {
    await run(async () => {
      await persistRecipe({ ...recipe, ...value })
      notify(tx('已保存', 'Saved'))
    })
  }
  function scopeLabel(recipe: Recipe) {
    const scope = scopes.find(s => s[0] === recipe.scope)!
    const parts = [tx(scope[1], scope[2])]
    if (recipe.scope === 'coffee' || recipe.scope === 'combination') parts.push(coffees.find(c => c.id === recipe.coffeeId)?.name ?? tx('豆款已删除', 'Coffee deleted'))
    if (recipe.scope === 'equipment' || recipe.scope === 'combination') parts.push(...recipe.equipmentIds.map(id => equipment.find(e => e.id === id)?.name ?? tx('设备已删除', 'Equipment deleted')))
    if (recipe.scope === 'attributes') parts.push(...[recipe.roast, recipe.process].filter(Boolean))
    return parts.join(' · ')
  }
  function occurredAt(brew: Brew) {
    try { return new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: brew.timeZone }).format(new Date(brew.occurredAt)) }
    catch { return brew.occurredAt }
  }
  const rows = recipes.filter(r => r.archived === (filter === 'archived')
    && (!methodFilter || r.method === methodFilter)
    && (filter !== 'favorite' || r.favorite) && (filter !== 'default' || r.isDefault)
    && (filter !== 'frequent' || related(r.id).length > 0)
    && `${r.name} ${r.notes} ${scopeLabel(r)}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
    .sort((a, b) => filter === 'frequent' ? related(b.id).length - related(a.id).length || a.name.localeCompare(b.name, lang) : Number(b.isDefault) - Number(a.isDefault) || Number(b.favorite) - Number(a.favorite) || b.updatedAt.localeCompare(a.updatedAt))

  return <>
    <PageHeader eyebrow={tx('保留值得再做的设定', 'Keep the settings worth repeating')} title={tx('配方', 'Recipes')}>
      <Button onClick={() => navigate('history')}>{tx('冲煮历史', 'Brew history')}</Button>
      <label className="button file-button">{tx('导入配方','Import recipe')}<input type="file" accept=".json,application/json" disabled={busy} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void run(async()=>{let plan;try{plan=await inspectRecipe(file)}catch(e){throw new InputError(e instanceof Error?e.message:'Invalid recipe')}setDraft({...await entity(),...plan,equipmentIds:[],coffeeId:null,scope:'general',favorite:false,isDefault:false,archived:false})})}}/></label><Button className="primary" disabled={busy} onClick={() => { void create() }}>{tx('空白新建', 'New blank recipe')}</Button>
    </PageHeader>
    <div className="toolbar"><Field label={tx('搜索配方与适用条件', 'Search recipes and scope')}><input type="search" value={query} onChange={e => setQuery(e.target.value)} /></Field>
      <Field label={tx('查看', 'View')}><select value={filter} onChange={e => setFilter(e.target.value as typeof filter)}>
        <option value="all">{tx('全部', 'All')}</option><option value="favorite">{tx('收藏', 'Favorites')}</option><option value="default">{tx('默认', 'Defaults')}</option><option value="frequent">{tx('常用（按实际次数）', 'Frequent (by actual uses)')}</option><option value="archived">{tx('已归档', 'Archived')}</option>
      </select></Field><Field label={tx('冲煮方式', 'Method')}><select value={methodFilter} onChange={e => setMethodFilter(e.target.value as Method | '')}><option value="">{tx('全部方式', 'All methods')}</option><option value="pour_over">{methodName('pour_over', lang)}</option><option value="espresso">{methodName('espresso', lang)}</option></select></Field></div>
    {!draft && <ErrorText message={error} />}
    <details><summary>{tx('添加自编经典手冲配方', 'Add an original classic pour-over plan')}</summary><p className="muted">{tx('自编三段式起点。打开后可修改，确认保存才会加入配方库。', 'Original three-pour starting plans. Review and edit them before saving to your library.')}</p><div className="actions">{classics.map(c => <Button key={c.dose} disabled={busy} onClick={() => { void create(c) }}>{tx(c.zh, c.en)}</Button>)}</div></details>
    <p className="muted">{tx('使用次数包含正常、失败与调磨；成功次数仅正常冲煮；均分仅正常且有评分记录，草稿不计。', 'Uses include normal, failed and dial-in brews. Successes count normal brews; averages include only rated normal brews. Drafts are excluded.')}</p>
    <div className="card-grid">{rows.map(r => {
      const stats = summary(related(r.id))
      return <article className="card" key={r.id}>
        <p className="eyebrow">{methodName(r.method, lang)}{r.isDefault && ` · ${tx('默认', 'Default')}`}{r.favorite && ` · ${tx('已收藏', 'Favorite')}`}</p><h2>{r.name}</h2><p className="muted">{scopeLabel(r)}</p>
        <dl>{Object.entries(r.target).filter(([, v]) => v !== null && v !== '').map(([key, value]) => {
          const f = fields.find(f => f.key === key)
          return <div key={key}><dt>{f ? tx(f.zh, f.en) : key}</dt><dd>{displayParam(key, value)}</dd></div>
        })}</dl>
        <p>{tx('使用', 'Uses')} {stats.uses} · {tx('成功', 'Successes')} {stats.success} · {tx('正常均分', 'Normal average')} {stats.mean === null ? tx('未评分', 'Unrated') : `${stats.mean.toFixed(2)} / 5`}</p>
        {r.notes && <p style={{ whiteSpace: 'pre-wrap' }}>{r.notes}</p>}
        <div className="actions">
          {!r.archived && <Button className="primary" disabled={busy} onClick={() => onBrew(undefined, r.id)}>{tx('使用配方', 'Use recipe')}</Button>}
          <Button disabled={busy} onClick={() => { setDraft(structuredClone(r)); setError('') }}>{tx('查看 / 编辑', 'View / edit')}</Button>
          <Button disabled={busy} onClick={() => { void create(undefined, r) }}>{tx('复制', 'Copy')}</Button><Button onClick={()=>setShare(r)}>{tx('导出 / 分享','Export / share')}</Button>
          <Button disabled={busy} aria-pressed={r.favorite} onClick={() => { void change(r, { favorite: !r.favorite }) }}>{r.favorite ? tx('取消收藏', 'Unfavorite') : tx('收藏', 'Favorite')}</Button>
          {!r.archived && <Button disabled={busy} aria-pressed={r.isDefault} onClick={() => { void change(r, { isDefault: !r.isDefault }) }}>{r.isDefault ? tx('取消默认', 'Unset default') : tx('设为默认', 'Set default')}</Button>}
          <Button disabled={busy} onClick={() => { setHistory(r); setError('') }}>{tx('关联历史', 'Related history')}</Button>
          <Button disabled={busy} onClick={() => { void change(r, { archived: !r.archived, ...(r.archived ? {} : { isDefault: false }) }) }}>{r.archived ? tx('恢复', 'Restore') : tx('归档', 'Archive')}</Button>
        </div>
      </article>
    })}</div>
    {!rows.length && <Empty title={recipes.length ? tx('没有匹配配方', 'No matching recipes') : tx('保存你的第一份配方', 'Save your first recipe')} detail={tx('可以空白新建，也可以主动添加上方的手冲起点。配方目标与实际结果分别保存。', 'Create a blank recipe or add a starting plan above. Planned targets and measured results are kept separately.')} />}
    {draft && <Modal title={tx('配方编辑', 'Recipe editor')} onClose={close}><Form onSubmit={save}>
      <fieldset disabled={busy}><legend>{tx('基础信息', 'Basics')}</legend>
        <Field label={tx('配方名称', 'Recipe name')}><input autoFocus required value={draft.name} onChange={e => update({ name: e.target.value })} /></Field>
        <Field label={tx('冲煮方式', 'Method')}><select value={draft.method} onChange={e => update({ method: e.target.value as Method })}><option value="pour_over">{methodName('pour_over', lang)}</option><option value="espresso">{methodName('espresso', lang)}</option></select></Field>
        <Field label={tx('适用范围', 'Applies to')}><select value={draft.scope} onChange={e => update({ scope: e.target.value as Recipe['scope'] })}>{scopes.map(s => <option key={s[0]} value={s[0]}>{tx(s[1], s[2])}</option>)}</select></Field>
        {(draft.scope === 'coffee' || draft.scope === 'combination') && <Field label={tx('指定豆款', 'Coffee')}><select required value={draft.coffeeId ?? ''} onChange={e => update({ coffeeId: e.target.value || null })}><option value="">{tx('请选择豆款', 'Select a coffee')}</option>{draft.coffeeId && !coffees.some(c => c.id === draft.coffeeId) && <option value={draft.coffeeId}>{tx('原豆款已删除，请重新选择', 'Original coffee deleted; select another')}</option>}{coffees.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
        {(draft.scope === 'equipment' || draft.scope === 'combination') && <fieldset><legend>{tx('指定设备', 'Equipment')}</legend>
          {!equipment.length && <p>{tx('请先在设备页添加器具。', 'Add a tool on the Equipment page first.')}</p>}
          {equipment.filter(e => !e.archived || draft.equipmentIds.includes(e.id)).map(e => <label className="check" key={e.id}><input type="checkbox" checked={draft.equipmentIds.includes(e.id)} onChange={event => update({ equipmentIds: event.target.checked ? [...draft.equipmentIds, e.id] : draft.equipmentIds.filter(id => id !== e.id) })} />{e.name}{e.archived && ` · ${tx('已归档', 'Archived')}`}</label>)}
          {draft.equipmentIds.filter(id => !equipment.some(e => e.id === id)).map(id => <label className="check" key={id}><input type="checkbox" checked onChange={() => update({ equipmentIds: draft.equipmentIds.filter(key => key !== id) })} />{tx('已删除设备（取消勾选以移除）', 'Deleted equipment (uncheck to remove)')}</label>)}
        </fieldset>}
        {draft.scope === 'attributes' && <div className="form-grid"><Field label={tx('烘焙度', 'Roast level')}><input value={draft.roast} onChange={e => update({ roast: e.target.value })} /></Field><Field label={tx('处理法', 'Processing method')}><input value={draft.process} onChange={e => update({ process: e.target.value })} /></Field></div>}
        <h3>{tx('目标参数', 'Targets')}</h3><ParamEditor method={draft.method} value={draft.target} onChange={target => update({ target })} section="target" />
        <h3>{tx('设备设定', 'Equipment settings')}</h3><p className="muted">{tx('研磨设置只适用于配方中的磨豆机，不跨机比较刻度。', 'Grind settings apply only to the recipe’s grinder; scales are not comparable across grinders.')}</p><ParamEditor method={draft.method} value={draft.settings} onChange={settings => update({ settings })} section="settings" />
        <details><summary>{tx('高级目标与设定', 'Advanced targets & settings')}</summary><ParamEditor method={draft.method} value={draft.target} onChange={target => update({ target })} section="target" advanced /><ParamEditor method={draft.method} value={draft.settings} onChange={settings => update({ settings })} section="settings" advanced /></details>
        <Field label={tx('分段计划 / 步骤', 'Planned stages / steps')} hint={tx('描述目标时间和累计注水量；实际结果在冲煮时另记。', 'Describe planned times and cumulative pours; record measurements separately when brewing.')}><textarea rows={5} value={draft.steps} onChange={e => update({ steps: e.target.value })} /></Field>
        <Field label={tx('备注', 'Notes')}><textarea rows={3} value={draft.notes} onChange={e => update({ notes: e.target.value })} /></Field>
        <div className="actions"><label className="check"><input type="checkbox" checked={draft.favorite} onChange={e => update({ favorite: e.target.checked })} />{tx('收藏', 'Favorite')}</label><label className="check"><input type="checkbox" disabled={draft.archived} checked={draft.isDefault} onChange={e => update({ isDefault: e.target.checked })} />{tx('作为此适用范围与方式的默认配方', 'Default for this scope and method')}</label></div>
        <p className="muted">{tx('修改只影响之后的使用，过去冲煮的参数快照保留。', 'Changes apply to future use; existing brew snapshots are retained.')}</p>
      </fieldset><ErrorText message={error} /><div className="actions"><Button type="submit" className="primary" disabled={busy}>{busy ? tx('保存中…', 'Saving…') : tx('保存配方', 'Save recipe')}</Button><Button disabled={busy} onClick={close}>{tx('取消', 'Cancel')}</Button></div>
    </Form></Modal>}
    {share&&<Modal title={tx('分享配方','Share recipe')} onClose={()=>setShare(null)}><p className="muted">{tx('仅包含配方文字、目标和设定，不包含本机豆款、设备 ID 或历史。','Includes recipe text, targets and settings; excludes local coffee/equipment IDs and history.')}</p><Field label={tx('可复制的配方文字','Recipe text to copy')}><textarea rows={12} readOnly value={recipeText(share,lang)}/></Field><div className="actions"><Button onClick={()=>download(recipeFile(share),'coffee-life-recipe.json')}>{tx('下载配方 JSON','Download recipe JSON')}</Button><Button onClick={()=>download(new Blob([recipeText(share,lang)],{type:'text/plain;charset=utf-8'}),'coffee-life-recipe.txt')}>{tx('下载文字','Download text')}</Button><Button onClick={()=>void run(async()=>{try{await navigator.clipboard.writeText(recipeText(share,lang));notify(tx('已复制','Copied'))}catch{throw new InputError(tx('请在上方文字框中手动复制。','Copy from the text box above.'))}})}>{tx('复制文字','Copy text')}</Button></div><ErrorText message={error}/></Modal>}
    {history && <Modal title={tx(`“${history.name}”的冲煮历史`, `Brew history for “${history.name}”`)} onClose={() => setHistory(null)}>
      <p className="muted">{tx('以下目标、设定与设备取自当时快照，草稿不列入。', 'Targets, settings and equipment below come from historical snapshots. Drafts are excluded.')}</p>
      {!related(history.id).length ? <Empty title={tx('还没有正式使用记录', 'No saved uses yet')} /> : <ol className="history-list">{related(history.id).sort((a, b) => Date.parse(b.occurredAt)-Date.parse(a.occurredAt)).map(b => <li key={b.id}>
        <h3><time dateTime={b.occurredAt}>{occurredAt(b)}</time></h3><p>{b.recipeSnapshot?.name ?? tx('无配方快照', 'No recipe snapshot')} · {methodName(b.method, lang)} · {b.outcome === 'normal' ? tx('正常', 'Normal') : b.outcome === 'failed' ? tx('失败', 'Failed') : tx('调磨', 'Dial-in')} · {b.ratingHalf === null ? tx('未评分', 'Unrated') : `${b.ratingHalf / 2} / 5`}</p>
        <p>{tx('当时设备', 'Equipment at the time')}: {b.equipmentSnapshot.map(e => e.name).join(' · ') || tx('未记录', 'Not recorded')}</p>
        <details><summary>{tx('查看当时参数与备注', 'View historical parameters & notes')}</summary><dl>{(['target', 'settings', 'actual'] as const).map(section => <div key={section}><dt>{section === 'target' ? tx('目标', 'Targets') : section === 'settings' ? tx('设定', 'Settings') : tx('实测', 'Measured')}</dt><dd>{Object.entries(b[section]).filter(([, value]) => value !== null && value !== '').map(([key, value]) => {
          const snapshot = b.fieldSnapshots.find(f => f.key === key)
          const def = fields.find(f => f.key === key)
          const label = snapshot ? tx(snapshot.label, snapshot.labelEn) : def ? tx(def.zh, def.en) : key
          return <p key={key}>{label}: {displayParam(key, value)}</p>
        })}</dd></div>)}</dl>{b.notes && <p style={{ whiteSpace: 'pre-wrap' }}>{b.notes}</p>}</details>
      </li>)}</ol>}
      <Button onClick={() => setHistory(null)}>{tx('关闭', 'Close')}</Button>
    </Modal>}
  </>
}

class InputError extends Error {}
