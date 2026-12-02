import { describe, expect, it } from 'vitest'
import { addMark, clockDrifted, createTimer, editTimerMark, elapsedMs, finishTimer, pauseTimer, resumeTimer, timerDisplay, timerDraftPatch, timerMeasurements, validateTimer } from '../src/lib/timer'
import { validateExtras } from '../src/lib/customFields'
import type { Brew, BrewTimerSession } from '../src/lib/models'
// @ts-expect-error Node ESM service has no browser declaration
import { validateRow } from '../server/validation.mjs'

const cup = { id: 'same-brew', method: 'espresso' as const }
const brewWithTimer = (timer: BrewTimerSession): Brew => ({
  ...cup, datasetId: 'dataset', revision: 1, createdAt: '2026-12-02T00:00:00Z', updatedAt: '2026-12-02T00:00:00Z',
  bagId: '', equipmentIds: [], gearSetId: null, recipeId: null, state: 'draft', outcome: 'normal',
  occurredAt: '2026-12-02T00:00:00Z', timeZone: 'Asia/Hong_Kong', lateEntry: false, observedStocktakeId: null,
  target: {}, settings: {}, actual: {}, equipmentSnapshot: [], recipeSnapshot: null, fieldSnapshots: [],
  ratingHalf: null, sensory: {}, tags: [], defects: [], notes: '', nextTry: '', favorite: false, timer,
})

describe('anchor based brew timing', () => {
  it('recovers running background time from serialized state without any ticks', () => {
    const timer = createTimer(cup, 'count_up', null, [], 1000)
    const reloaded = JSON.parse(JSON.stringify(timer))
    expect(elapsedMs(reloaded, 121_000)).toBe(120_000)
    expect(reloaded.elapsedMs).toBe(0)
  })
  it('excludes a long pause across reload and accumulates only resumed running time', () => {
    const paused = pauseTimer(createTimer(cup, 'count_up', null, [], 1000), 6000)
    const reloaded = JSON.parse(JSON.stringify(paused))
    expect(elapsedMs(reloaded, 800_000)).toBe(5000)
    const resumed = resumeTimer(reloaded, 900_000)
    expect(elapsedMs(resumed, 904_000)).toBe(9000)
    expect(finishTimer(resumed, null, 905_000).elapsedMs).toBe(10000)
  })
  it('countdown continues past target rather than pretending the brew stopped', () => {
    const timer = createTimer(cup, 'count_down', 30000, [], 1000)
    expect(timerDisplay(timer, 11000)).toEqual({ milliseconds: 20000, overdue: false })
    expect(timerDisplay(timer, 36000)).toEqual({ milliseconds: 5000, overdue: true })
    expect(timer.status).toBe('running')
    expect(() => createTimer(cup, 'count_down', null)).toThrow(/positive target/)
  })
  it('finish retains the same owner and returns measurements, not a new brew or save', () => {
    const timer = createTimer(cup, 'count_up', 30000, [], 1000)
    const withDrop = addMark(timer, 'first_drop', null, undefined, 6000)
    const withFlow = addMark(withDrop, 'continuous', 1200, undefined, 10000)
    const done = finishTimer(withFlow, 36000, 31000)
    expect(done.brewId).toBe(cup.id)
    expect(timerMeasurements(done)).toEqual({ durationMs: 30000, yieldMg: 36000, firstDropMs: 5000, continuousMs: 9000, continuousMg: 1200 })
    expect(done.targetDurationMs).toBe(30000)
    expect(timerMeasurements(done)).not.toHaveProperty('state')
    expect(finishTimer(done, 99999, 90000)).toBe(done)
  })
  it('does not infer liquid weight when no measurement was made, including all optional marks', () => {
    const noMarks = finishTimer(createTimer(cup, 'count_up', null, [], 1000), null, 1000)
    expect(timerMeasurements(noMarks)).toEqual({ durationMs: 0 })
    expect(timerMeasurements(finishTimer(createTimer(cup, 'count_up', null, [], 1000), 0, 1000))).toEqual({ durationMs: 0, yieldMg: 0 })
  })
  it('keeps stage targets independent of multiple real measurements', () => {
    const stages = [{ id: 'bloom', label: 'Bloom', targetMs: 30000, targetWaterMg: 50000 }]
    const timer = createTimer({ id: cup.id, method: 'pour_over' }, 'count_up', 180000, stages, 1000)
    stages[0].targetWaterMg = 999000
    const first = addMark(timer, 'stage', null, 'bloom', 23000)
    const second = addMark(first, 'stage', 45000, 'bloom', 28000)
    const finished = finishTimer(second, 250000, 181000)
    expect(finished.stages[0].targetWaterMg).toBe(50000)
    expect(JSON.parse(timerMeasurements(finished).stages as string)).toEqual([
      { stage: 'Bloom', elapsedMs: 22000, waterMg: null },
      { stage: 'Bloom', elapsedMs: 27000, waterMg: 45000 },
    ])
    expect(timerMeasurements(finished).waterMg).toBe(250000)
  })
  it('cannot apply an active timer or attach a timer to another cup/method', () => {
    const timer = createTimer(cup)
    expect(() => timerMeasurements(timer)).toThrow(/Finish/)
    expect(() => validateTimer(timer, 'other')).toThrow(/another brew/)
    expect(() => validateTimer(timer, cup.id, 'pour_over')).toThrow(/method/)
    expect(() => validateExtras({ ...cup, state: 'saved', timer } as Brew)).toThrow(/Finish or reset/)
  })
  it('rejects orphan marks, excessive precision and marks beyond a finished session', () => {
    const timer = createTimer(cup, 'count_up', null, [], 1000)
    expect(() => addMark(timer, 'stage', null, 'missing', 2000)).toThrow(/missing stage/)
    expect(() => addMark(timer, 'mark', 0.1, undefined, 2000)).toThrow(/integer/)
    const mark = addMark(timer, 'mark', null, undefined, 3000)
    expect(() => validateTimer({ ...finishTimer(mark, null, 4000), elapsedMs: 1000 })).toThrow(/after timer end/)
  })
  it('flags clock jumps and never produces negative elapsed time after rollback', () => {
    expect(clockDrifted(-1000, 1000)).toBe(true)
    expect(clockDrifted(60000, 1000)).toBe(true)
    expect(clockDrifted(60000, 60000)).toBe(false)
    expect(elapsedMs(createTimer(cup, 'count_up', null, [], 10000), 1000)).toBe(0)
  })
  it('fills only the owning draft and clears an earlier weight when it becomes unknown', () => {
    const timer = finishTimer(addMark(createTimer(cup, 'count_up', null, [], 1000), 'continuous', 1200, undefined, 3000), 36000, 31000)
    const draft = { ...cup, state: 'draft' as const, actual: { doseMg: 18000 } }
    const patch = timerDraftPatch(draft, timer)
    expect(patch.actual).toMatchObject({ doseMg: 18000, continuousMg: 1200, yieldMg: 36000 })
    const corrected = { ...timer, marks: timer.marks.map(m => ({ ...m, weightMg: null })) }
    expect(timerDraftPatch({ ...draft, ...patch }, corrected).actual).toMatchObject({ doseMg: 18000, continuousMg: null, continuousMs: 2000 })
    expect(() => timerDraftPatch({ ...draft, id: 'other' }, timer)).toThrow(/another brew/)
    expect(() => timerDraftPatch({ ...draft, state: 'saved' }, timer)).toThrow(/draft/)
  })
  it('rejects unrecognized persisted timer properties', () => {
    expect(() => validateTimer({ ...createTimer(cup), apiKey: 'must-not-be-kept' })).toThrow(/Unexpected/)
  })
  it('sorts corrected 25s/20s marks without changing identity, kind or weight and matches server validation', () => {
    const first = addMark(createTimer(cup, 'count_up', null, [], 1000), 'first_drop', 1000, undefined, 11000)
    const original = finishTimer(addMark(first, 'mark', 12000, undefined, 21000), null, 31000)
    const reversed = { ...original, marks: [{ ...original.marks[0], elapsedMs: 25000 }, original.marks[1]] }
    expect(() => validateTimer(reversed)).toThrow(/ordered/)
    expect(() => validateRow('brews', brewWithTimer(reversed))).toThrow(/timer/)
    const corrected = editTimerMark(original, original.marks[0].id, 'elapsedMs', 25000)
    expect(corrected.marks).toEqual([original.marks[1], { ...original.marks[0], elapsedMs: 25000 }])
    expect(original.marks.map(m => m.elapsedMs)).toEqual([10000, 20000])
    expect(timerMeasurements(corrected).firstDropMs).toBe(25000)
    expect(() => validateTimer(corrected)).not.toThrow()
    expect(() => validateRow('brews', brewWithTimer(corrected))).not.toThrow()
  })
  it('allows equal timestamps in stable order, matching the server', () => {
    const first = addMark(createTimer(cup, 'count_up', null, [], 1000), 'mark', null, undefined, 11000)
    const original = addMark(first, 'continuous', 12000, undefined, 21000)
    const corrected = editTimerMark(original, original.marks[0].id, 'elapsedMs', 20000)
    expect(corrected.marks.map(m => m.id)).toEqual(original.marks.map(m => m.id))
    expect(() => validateTimer(corrected)).not.toThrow()
    expect(() => validateRow('brews', brewWithTimer(corrected))).not.toThrow()
  })
  it('keeps stage references and sorts a new mark after an active-session correction', () => {
    const stage = { id: 'stage', label: 'Bloom', targetMs: 30000, targetWaterMg: 50000 }
    const timer = createTimer({ ...cup, method: 'pour_over' }, 'count_up', null, [stage], 1000)
    const marked = addMark(timer, 'stage', 40000, stage.id, 11000)
    const corrected = editTimerMark(marked, marked.marks[0].id, 'elapsedMs', 25000)
    const next = addMark(corrected, 'mark', null, undefined, 21000)
    expect(next.marks.map(m => m.elapsedMs)).toEqual([20000, 25000])
    expect(next.marks[1]).toMatchObject({ id: marked.marks[0].id, kind: 'stage', stageId: 'stage', weightMg: 40000 })
    expect(editTimerMark(next, marked.marks[0].id, 'weightMg', null).marks[1].weightMg).toBeNull()
    expect(() => validateTimer(next)).not.toThrow()
    expect(() => validateRow('brews', { ...brewWithTimer(next), method: 'pour_over' })).not.toThrow()
  })
})
