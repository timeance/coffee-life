import { useEffect, useRef, useState } from 'react'
import type { Brew, BrewTimerSession, ParamMap, TimerMark, TimerStage } from '../lib/models'
import { addMark, clockDrifted, createTimer, editTimerMark, elapsedMs, finishTimer, formatTimer, MAX_TIMER_MS, pauseTimer, resumeTimer, timerDisplay, timerDraftPatch, timerMeasurements, validateTimer } from '../lib/timer'
import { errorMessage } from '../lib/format'
import { useUI } from '../lib/state'
import { Button, ErrorText, Field } from './ui'

// Stage seconds/grams have three decimal places, matching the existing ms/mg storage.
function scaled(value: string, max: number): number | null {
  if (!value.trim()) return null
  if (!/^\d+(?:\.\d{1,3})?$/.test(value.trim())) throw Error('Use a nonnegative decimal with at most three decimal places / 请输入非负数，最多三位小数')
  const [whole, fraction = ''] = value.trim().split('.')
  const result = Number(whole) * 1000 + Number(fraction.padEnd(3, '0'))
  if (!Number.isSafeInteger(result) || result > max) throw Error('Value is outside the allowed range / 数值超出范围')
  return result
}
const fromParam = (value: ParamMap[string]): string => value == null ? '' : typeof value === 'number' ? String(value / 1000) : value
type StageInput = { id: string; label: string; seconds: string; grams: string }

export function BrewTimer({ brew, onChange, disabled = false }: { brew: Brew; onChange: (patch: Partial<Brew>) => void; disabled?: boolean }) {
  const { tx } = useUI()
  const session = brew.timer
  const [now, setNow] = useState(Date.now), [error, setError] = useState(''), [clockWarning, setClockWarning] = useState(false)
  const [mode, setMode] = useState<BrewTimerSession['mode']>(session?.mode ?? 'count_up')
  const [targetSeconds, setTargetSeconds] = useState(session?.targetDurationMs == null ? fromParam(brew.target.targetDurationMs) : String(session.targetDurationMs / 1000))
  const [stages, setStages] = useState<StageInput[]>(session?.stages.map(s => ({ id: s.id, label: s.label, seconds: s.targetMs === null ? '' : String(s.targetMs / 1000), grams: s.targetWaterMg === null ? '' : String(s.targetWaterMg / 1000) })) ?? [])
  const [weight, setWeight] = useState('')
  const lastClock = useRef({ wall: Date.now(), mono: performance.now() })
  useEffect(() => {
    const refresh = () => {
      const wall = Date.now(), mono = performance.now()
      if (clockDrifted(wall - lastClock.current.wall, mono - lastClock.current.mono)) setClockWarning(true)
      lastClock.current = { wall, mono }; setNow(wall)
    }
    const interval = window.setInterval(refresh, 100)
    document.addEventListener('visibilitychange', refresh)
    return () => { window.clearInterval(interval); document.removeEventListener('visibilitychange', refresh) }
  }, [])
  let invalid = ''
  if (session) try { validateTimer(session, brew.id, brew.method) } catch (e) { invalid = errorMessage(e) }
  const run = (operation: () => void): boolean => { setError(''); try { operation(); return true } catch (e) { setError(errorMessage(e)); return false } }
  const change = (timer: BrewTimerSession) => onChange({ timer })
  const start = () => run(() => {
    const plan: TimerStage[] = stages.map(s => ({ id: s.id, label: s.label, targetMs: scaled(s.seconds, MAX_TIMER_MS), targetWaterMg: scaled(s.grams, 1e9) }))
    change(createTimer(brew, mode, scaled(targetSeconds, MAX_TIMER_MS), brew.method === 'pour_over' ? plan : []))
    setWeight('')
  })
  const finish = () => run(() => {
    if (!session || brew.state !== 'draft') return
    const timer = finishTimer(session, scaled(weight, 1e9))
    onChange(timerDraftPatch(brew, timer))
    setWeight('')
  })
  const mark = (kind: TimerMark['kind'], stageId?: string) => run(() => {
    if (session) { change(addMark(session, kind, scaled(weight, 1e9), stageId)); setWeight('') }
  })
  const editMark = (id: string, field: 'elapsedMs' | 'weightMg', value: string) => run(() => {
    if (!session) return
    const amount = scaled(value, field === 'elapsedMs' ? MAX_TIMER_MS : 1e9)
    if (field === 'elapsedMs' && amount === null) throw Error(tx('实际时间不能为空；零秒请填 0。', 'Actual time cannot be empty; enter 0 for zero seconds.'))
    const timer = editTimerMark(session, id, field, amount)
    onChange(timer.status === 'finished' ? timerDraftPatch(brew, timer) : { timer })
  })
  const reset = () => {
    if (!window.confirm(tx('重置计时及打点？请核对已回填的实测。', 'Reset timer and marks? Review measurements already filled in.'))) return
    const actual = { ...brew.actual }
    if (session?.status === 'finished') for (const key of Object.keys(timerMeasurements(session))) actual[key] = null
    onChange({ timer: undefined, actual }); setWeight(''); setError(''); setClockWarning(false)
  }
  const display = session && !invalid ? timerDisplay(session, now) : null
  const markLabel = (mark: TimerMark) => mark.kind === 'first_drop' ? tx('首滴', 'First drop') : mark.kind === 'continuous' ? tx('连续出液', 'Continuous flow') : mark.kind === 'stage' ? session?.stages.find(s => s.id === mark.stageId)?.label || tx('分段', 'Stage') : tx('打点', 'Mark')
  const currentStage = session?.stages.find(s => !session.marks.some(m => m.stageId === s.id))
  const targetWeight = fromParam(brew.method === 'espresso' ? brew.target.targetYieldMg : brew.target.targetWaterMg)
  const editable = brew.state === 'draft' && !disabled
  return <section className="panel"><div className="section-title"><h2>{tx('实时冲煮', 'Live brew')}</h2>{session && <span className="pill">{session.status === 'running' ? tx('计时中', 'Running') : session.status === 'paused' ? tx('已暂停', 'Paused') : tx('已结束 · 待保存', 'Ended · save when ready')}</span>}</div>
    <p className="muted">{tx('后台可能停止刷新屏幕，返回后按时间锚点补算运行时长；暂停期间不计时。刷新后依据系统时钟恢复，请核对跨时钟调整的时长。无声音或震动提醒。', 'Screen updates may stop in the background. Running time is recovered from the time anchor; paused time is excluded. Reload uses the system clock; verify elapsed time after clock changes. No sound or vibration alerts.')}</p>
    {clockWarning || session?.status === 'running' && session.runningSince! > now ? <p className="notice" role="status">{tx('检测到或疑似系统时钟偏差。请核对计时，结束后可手动修正实际总时间。', 'A system clock change was detected or suspected. Check elapsed time and correct the measured duration after ending.')}</p> : null}
    <ErrorText message={error || invalid}/>{invalid && brew.state==='draft' && !disabled && <Button onClick={()=>onChange({timer:undefined})}>{tx('清除无效计时会话', 'Clear invalid timer session')}</Button>}
    {targetWeight && <p>{tx(brew.method === 'espresso' ? '目标出液' : '目标注水', brew.method === 'espresso' ? 'Target beverage' : 'Target water')}: {targetWeight} g</p>}
    {!session && editable && <><div className="form-grid"><Field label={tx('显示方式', 'Display mode')}><select value={mode} onChange={e => setMode(e.target.value as BrewTimerSession['mode'])}><option value="count_up">{tx('正计时', 'Count up')}</option><option value="count_down">{tx('倒计时', 'Count down')}</option></select></Field><Field label={tx('目标总时间（秒，倒计时必填）', 'Target duration (s; required for countdown)')}><input type="text" inputMode="decimal" value={targetSeconds} onChange={e => setTargetSeconds(e.target.value)}/></Field></div>
      {brew.method === 'pour_over' && <details><summary>{tx('分段目标（累计时间 / 累计注水）', 'Stage targets (cumulative time / water)')}</summary><p className="muted">{tx('每段以开始冲煮为时间起点；目标不等于实测，实际打点独立记录。', 'Each target is measured from brew start. Planned time and water are independent of actual marks.')}</p>{stages.map((stage, index) => <div className="panel" key={stage.id}><div className="form-grid"><Field label={tx('阶段名称', 'Stage name')}><input maxLength={200} value={stage.label} onChange={e => setStages(rows => rows.map(s => s.id === stage.id ? { ...s, label: e.target.value } : s))}/></Field><Field label={tx('目标累计秒数', 'Target cumulative seconds')}><input inputMode="decimal" value={stage.seconds} onChange={e => setStages(rows => rows.map(s => s.id === stage.id ? { ...s, seconds: e.target.value } : s))}/></Field><Field label={tx('目标累计注水（g）', 'Target cumulative water (g)')}><input inputMode="decimal" value={stage.grams} onChange={e => setStages(rows => rows.map(s => s.id === stage.id ? { ...s, grams: e.target.value } : s))}/></Field></div><Button onClick={() => setStages(rows => rows.filter(s => s.id !== stage.id))}>{tx('移除阶段', 'Remove stage')} {index + 1}</Button></div>)}<Button disabled={stages.length >= 50} onClick={() => setStages(rows => [...rows, { id: crypto.randomUUID(), label: `${tx('阶段', 'Stage')} ${rows.length + 1}`, seconds: '', grams: '' }])}>{tx('添加阶段', 'Add stage')}</Button></details>}
      <Button className="primary" onClick={start}>{tx('开始计时', 'Start timer')}</Button>
    </>}
    {session && !invalid && <><div className="section-title"><strong className="ratio" style={{ fontSize: 'clamp(2.5rem, 12vw, 5rem)', fontVariantNumeric: 'tabular-nums' }} aria-label={tx('计时显示', 'Timer display')}>{display?.overdue ? '+' : ''}{formatTimer(display!.milliseconds)}</strong>{display?.overdue && <span role="status">{tx('超过目标，继续记录', 'Past target; still recording')}</span>}</div>
      <small>{tx('实际经过', 'Actual elapsed')}: {formatTimer(elapsedMs(session, now))} · {tx('目标', 'Target')}: {session.targetDurationMs === null ? '—' : formatTimer(session.targetDurationMs)}</small>
      {editable && session.status !== 'finished' && <><Field label={tx(brew.method === 'espresso' ? '当前累计出液（g，选填，打点或结束时记录）' : '当前累计注水（g，选填，打点或结束时记录）', brew.method === 'espresso' ? 'Current cumulative beverage (g; optional, captured on mark or end)' : 'Current cumulative water (g; optional, captured on mark or end)')}><input type="text" inputMode="decimal" value={weight} onChange={e => setWeight(e.target.value)}/></Field><div className="actions">
        <Button onClick={() => run(() => change(session.status === 'running' ? pauseTimer(session) : resumeTimer(session)))}>{session.status === 'running' ? tx('暂停', 'Pause') : tx('继续', 'Resume')}</Button>
        <Button onClick={() => mark('mark')}>{tx('打点 Mark', 'Mark')}</Button>
        {brew.method === 'espresso' && <><Button disabled={session.marks.some(m => m.kind === 'first_drop')} onClick={() => mark('first_drop')}>{tx('标记首滴', 'First drop')}</Button><Button disabled={session.marks.some(m => m.kind === 'continuous')} onClick={() => mark('continuous')}>{tx('标记连续出液', 'Continuous flow')}</Button></>}
        <Button className="primary" onClick={finish}>{tx('结束并回填实测', 'End & fill measurements')}</Button>
      </div></>}
      {session.stages.length > 0 && <div>{currentStage && session.status !== 'finished' && <p role="status">{tx('下一阶段', 'Next stage')}: {currentStage.label}{currentStage.targetMs !== null && elapsedMs(session, now) >= currentStage.targetMs ? ` · ${tx('已到目标时间', 'Target time reached')}` : ''}</p>}{session.stages.map(stage => {
        const marks = session.marks.filter(m => m.stageId === stage.id)
        return <div className="panel" key={stage.id}><h3>{stage.label}</h3><p>{tx('目标', 'Target')}: {stage.targetMs === null ? '—' : `${stage.targetMs / 1000} s`} · {stage.targetWaterMg === null ? '—' : `${stage.targetWaterMg / 1000} g`}</p><p>{tx('实测', 'Measured')}: {marks.length ? marks.map(m => `${m.elapsedMs / 1000} s · ${m.weightMg === null ? '—' : `${m.weightMg / 1000} g`}`).join(' / ') : tx('未记录', 'Not recorded')}</p>{editable && session.status !== 'finished' && <Button onClick={() => mark('stage', stage.id)}>{tx('记录本段实测', 'Record stage measurement')}</Button>}</div>
      })}</div>}
      {session.marks.length > 0 && <details><summary>{tx('实际打点 / 事后修正', 'Actual marks / corrections')} ({session.marks.length})</summary>{session.marks.map(mark => <div key={mark.id} className="form-grid"><Field label={`${markLabel(mark)} · ${tx('累计秒数', 'Cumulative seconds')}`}><input disabled={!editable} key={`${mark.id}-time-${mark.elapsedMs}`} inputMode="decimal" defaultValue={mark.elapsedMs / 1000} onChange={e=>e.currentTarget.setCustomValidity('')} onBlur={e => {const valid=editMark(mark.id, 'elapsedMs', e.target.value);e.currentTarget.setCustomValidity(valid?'':tx('请修正实际秒数。','Correct the measured seconds.'))}}/></Field><Field label={tx('实际累计重量（g，选填）', 'Actual cumulative weight (g; optional)')}><input disabled={!editable} key={`${mark.id}-weight-${mark.weightMg}`} inputMode="decimal" defaultValue={mark.weightMg === null ? '' : mark.weightMg / 1000} onChange={e=>e.currentTarget.setCustomValidity('')} onBlur={e => {const valid=editMark(mark.id, 'weightMg', e.target.value);e.currentTarget.setCustomValidity(valid?'':tx('请修正实际重量。','Correct the measured weight.'))}}/></Field></div>)}</details>}
      {editable && <Button onClick={reset}>{tx('重置计时与打点', 'Reset timer & marks')}</Button>}
      {session.status === 'finished' && <p className="notice">{tx('计时已结束，仅回填当前草稿。请核对实测、失败/调磨状态，再主动保存这杯；不会另建记录。', 'Timer ended and filled this draft only. Review measurements and outcome, then save the brew yourself. No separate brew was created.')}</p>}
    </>}
    {!editable && brew.state === 'saved' && <p className="muted">{tx('历史记录使用下方实测表单事后补录；实时计时用于新草稿。', 'Use the measured fields below for historical corrections. Live timing is available on drafts.')}</p>}
  </section>
}
