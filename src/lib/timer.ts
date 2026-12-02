import type { Brew, BrewTimerSession, Method, ParamMap, TimerMark, TimerStage } from './models'

export const MAX_TIMER_MS = 2_678_400_000
const MAX_WEIGHT_MG = 1e9

function integer(value: unknown, max: number, name: string): asserts value is number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > max) throw Error(`${name}: invalid nonnegative integer`)
}
function id(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !value.trim() || value.length > 200) throw Error('Timer: invalid ID')
}
function object(value: unknown): asserts value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Timer: object required')
}
function shape(value: Record<string, unknown>, names: string): void {
  const allowed = new Set(names.split(' '))
  if (Object.keys(value).some(k => !allowed.has(k))) throw Error('Unexpected timer property')
}

export function validateTimer(value: unknown, brewId?: string, method?: Method): asserts value is BrewTimerSession {
  object(value)
  shape(value, 'brewId method status mode elapsedMs runningSince targetDurationMs stages marks finalWeightMg')
  id(value.brewId)
  if (brewId !== undefined && value.brewId !== brewId) throw Error('Timer belongs to another brew')
  if (!['espresso', 'pour_over'].includes(String(value.method)) || (method !== undefined && value.method !== method)) throw Error('Timer method mismatch')
  if (!['running', 'paused', 'finished'].includes(String(value.status)) || !['count_up', 'count_down'].includes(String(value.mode))) throw Error('Invalid timer state')
  integer(value.elapsedMs, MAX_TIMER_MS, 'elapsedMs')
  if (value.status === 'running') integer(value.runningSince, 8_640_000_000_000_000, 'runningSince')
  else if (value.runningSince !== null) throw Error('A stopped timer cannot have a running anchor')
  if (value.targetDurationMs !== null) integer(value.targetDurationMs, MAX_TIMER_MS, 'targetDurationMs')
  if (value.mode === 'count_down' && !(typeof value.targetDurationMs === 'number' && value.targetDurationMs > 0)) throw Error('Countdown needs a positive target duration')
  if (value.finalWeightMg !== null) integer(value.finalWeightMg, MAX_WEIGHT_MG, 'finalWeightMg')
  if (!Array.isArray(value.stages) || value.stages.length > 50 || !Array.isArray(value.marks) || value.marks.length > 1000) throw Error('Too many timer stages or marks')
  const stageIds = new Set<string>(), markIds = new Set<string>()
  for (const stage of value.stages) {
    object(stage); id(stage.id)
    shape(stage, 'id label targetMs targetWaterMg')
    if (stageIds.has(stage.id)) throw Error('Duplicate timer stage')
    stageIds.add(stage.id)
    if (typeof stage.label !== 'string' || stage.label.length > 200) throw Error('Invalid stage label')
    if (stage.targetMs !== null) integer(stage.targetMs, MAX_TIMER_MS, 'stage.targetMs')
    if (stage.targetWaterMg !== null) integer(stage.targetWaterMg, MAX_WEIGHT_MG, 'stage.targetWaterMg')
  }
  let lastMarkMs = -1
  for (const mark of value.marks) {
    object(mark); id(mark.id)
    shape(mark, 'id kind elapsedMs weightMg stageId')
    if (markIds.has(mark.id)) throw Error('Duplicate timer mark')
    markIds.add(mark.id)
    if (!['mark', 'first_drop', 'continuous', 'stage'].includes(String(mark.kind))) throw Error('Invalid mark kind')
    integer(mark.elapsedMs, MAX_TIMER_MS, 'mark.elapsedMs')
    if (mark.elapsedMs < lastMarkMs) throw Error('Timer marks must be ordered by elapsedMs')
    lastMarkMs = mark.elapsedMs
    if (mark.weightMg !== null) integer(mark.weightMg, MAX_WEIGHT_MG, 'mark.weightMg')
    if (mark.kind === 'stage') {
      if (typeof mark.stageId !== 'string' || !stageIds.has(mark.stageId)) throw Error('Mark references a missing stage')
    } else if (mark.stageId !== undefined) throw Error('Only a stage mark can reference a stage')
    if (value.status === 'finished' && mark.elapsedMs > value.elapsedMs) throw Error('Mark is after timer end')
  }
}

// Display ticks never mutate this value. A persisted wall-clock anchor survives reload.
export function elapsedMs(session: BrewTimerSession, now = Date.now()): number {
  const delta = session.status === 'running' && session.runningSince !== null ? Math.max(0, now - session.runningSince) : 0
  return Math.min(MAX_TIMER_MS, session.elapsedMs + delta)
}

export function createTimer(brew: Pick<Brew, 'id' | 'method'>, mode: BrewTimerSession['mode'] = 'count_up', targetDurationMs: number | null = null, stages: TimerStage[] = [], now = Date.now()): BrewTimerSession {
  const session: BrewTimerSession = { brewId: brew.id, method: brew.method, status: 'running', mode, elapsedMs: 0, runningSince: now, targetDurationMs, stages: structuredClone(stages), marks: [], finalWeightMg: null }
  validateTimer(session, brew.id, brew.method)
  return session
}

export function pauseTimer(session: BrewTimerSession, now = Date.now()): BrewTimerSession {
  if (session.status !== 'running') return session
  return { ...session, elapsedMs: elapsedMs(session, now), runningSince: null, status: 'paused' }
}

export function resumeTimer(session: BrewTimerSession, now = Date.now()): BrewTimerSession {
  if (session.status !== 'paused') return session
  return { ...session, runningSince: now, status: 'running' }
}

export function finishTimer(session: BrewTimerSession, finalWeightMg: number | null = null, now = Date.now()): BrewTimerSession {
  if (session.status === 'finished') return session
  const finished: BrewTimerSession = { ...session, elapsedMs: elapsedMs(session, now), runningSince: null, status: 'finished', finalWeightMg }
  validateTimer(finished)
  return finished
}

export function addMark(session: BrewTimerSession, kind: TimerMark['kind'], weightMg: number | null = null, stageId?: string, now = Date.now()): BrewTimerSession {
  if (session.status === 'finished') throw Error('Timer has ended; edit measurements manually')
  const mark: TimerMark = { id: crypto.randomUUID(), kind, elapsedMs: elapsedMs(session, now), weightMg, ...(stageId ? { stageId } : {}) }
  const next = { ...session, marks: [...session.marks, mark].sort((a, b) => a.elapsedMs - b.elapsedMs) }
  validateTimer(next)
  return next
}

export function editTimerMark(session: BrewTimerSession, markId: string, field: 'elapsedMs' | 'weightMg', amount: number | null): BrewTimerSession {
  const next = { ...session, marks: session.marks.map(mark => mark.id === markId ? { ...mark, [field]: amount } : mark).sort((a, b) => a.elapsedMs - b.elapsedMs) }
  validateTimer(next)
  return next
}

// This patch contains measurements only, never an entity, state change or inventory write.
export function timerMeasurements(session: BrewTimerSession): ParamMap {
  if (session.status !== 'finished') throw Error('Finish the timer before applying measurements')
  validateTimer(session)
  const result: ParamMap = { durationMs: session.elapsedMs }
  if (session.finalWeightMg !== null) result[session.method === 'espresso' ? 'yieldMg' : 'waterMg'] = session.finalWeightMg
  const firstDrop = session.marks.find(m => m.kind === 'first_drop')
  const continuous = session.marks.find(m => m.kind === 'continuous')
  if (session.method === 'espresso') {
    if (firstDrop) result.firstDropMs = firstDrop.elapsedMs
    if (continuous) {
      result.continuousMs = continuous.elapsedMs
      if (continuous.weightMg !== null) result.continuousMg = continuous.weightMg
    }
  } else {
    const actualStages = session.marks.filter(m => m.kind === 'stage').map(m => ({ stage: session.stages.find(s => s.id === m.stageId)!.label, elapsedMs: m.elapsedMs, waterMg: m.weightMg }))
    if (actualStages.length) result.stages = JSON.stringify(actualStages)
  }
  return result
}

/** Only the owning draft may receive timer results. Clearing a mark weight clears
 * its earlier derived measurement as well, rather than leaving stale numbers. */
export function timerDraftPatch(brew: Pick<Brew, 'id' | 'method' | 'state' | 'actual' | 'timer'>, session: BrewTimerSession): Pick<Brew, 'timer' | 'actual'> {
  if (brew.state !== 'draft') throw Error('Timer results can only fill a draft')
  validateTimer(session, brew.id, brew.method)
  const actual = { ...brew.actual }
  if (brew.timer?.status === 'finished') for (const key of Object.keys(timerMeasurements(brew.timer))) actual[key] = null
  return { timer: session, actual: { ...actual, ...timerMeasurements(session) } }
}

export function timerDisplay(session: BrewTimerSession, now = Date.now()): { milliseconds: number; overdue: boolean } {
  const elapsed = elapsedMs(session, now)
  const remaining = (session.targetDurationMs ?? 0) - elapsed
  return session.mode === 'count_down' ? { milliseconds: Math.abs(remaining), overdue: remaining < 0 } : { milliseconds: elapsed, overdue: false }
}

export function formatTimer(ms: number): string {
  const seconds = Math.floor(ms / 1000)
  return `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}.${Math.floor(ms % 1000 / 100)}`
}

export function clockDrifted(wallDelta: number, monotonicDelta: number): boolean {
  return wallDelta < 0 || Math.abs(wallDelta - monotonicDelta) > 2000
}
