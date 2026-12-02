import type { AppData, Brew } from './models'
import { unitCost } from './domain'

export interface MoneyGroup {
  currency: string
  knownMinor: number
  knownCount: number
  unknownCount: number
  normalKnownMinor: number
  normalKnownCount: number
}
export interface Usage {
  id: string | null
  name: string
  uses: number
  success: number
  ratedCount: number
  mean: number | null
}
export interface PeriodStats {
  cups: number
  attempts: number
  ratedCount: number
  mean: number | null
  consumedMg: number
  unknownDoseCount: number
  purchases: MoneyGroup[]
  consumption: MoneyGroup[]
}

/** Use calendar dates rather than UTC slices or fixed-length month/week durations. */
export function calendarKey(instant: string | Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(instant))
  const part = (type: string) => parts.find(p => p.type === type)!.value
  return `${part('year')}-${part('month')}-${part('day')}`
}

function groups(): Map<string, MoneyGroup> { return new Map() }
function addMoney(rows: Map<string, MoneyGroup>, currency: string, value: number | null, normal = false) {
  const key = currency || 'UNKNOWN'
  const row = rows.get(key) ?? { currency: key, knownMinor: 0, knownCount: 0, unknownCount: 0, normalKnownMinor: 0, normalKnownCount: 0 }
  if (value === null) row.unknownCount++
  else {
    row.knownMinor += value
    row.knownCount++
    if (normal) { row.normalKnownMinor += value; row.normalKnownCount++ }
  }
  rows.set(key, row)
}
const values = (rows: Map<string, MoneyGroup>) => [...rows.values()].sort((a, b) => a.currency.localeCompare(b.currency))
const saved = (brew: Brew) => !brew.deletedAt && brew.state === 'saved'

function usage(data: AppData, kind: 'equipment' | 'recipes'): Usage[] {
  const rows = new Map<string | null, Usage & { ratingSum: number }>()
  for (const item of data[kind].filter(x => !x.deletedAt)) rows.set(item.id, { id: item.id, name: item.name, uses: 0, success: 0, ratedCount: 0, mean: null, ratingSum: 0 })
  for (const brew of data.brews.filter(saved)) {
    const ids: (string | null)[] = kind === 'equipment' ? [...new Set(brew.equipmentIds)] : [brew.recipeId]
    if (!ids.length) ids.push(null)
    for (const id of ids) {
      const snapshot = kind === 'equipment' ? brew.equipmentSnapshot.find(e => e.id === id) : brew.recipeSnapshot
      const row = rows.get(id) ?? { id, name: snapshot?.name ?? '', uses: 0, success: 0, ratedCount: 0, mean: null, ratingSum: 0 }
      row.uses++
      if (brew.outcome === 'normal') {
        row.success++
        if (brew.ratingHalf !== null) { row.ratedCount++; row.ratingSum += brew.ratingHalf / 2 }
      }
      rows.set(id, row)
    }
  }
  return [...rows.values()].map(({ ratingSum, ...row }) => ({ ...row, mean: row.ratedCount ? ratingSum / row.ratedCount : null }))
    .sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name))
}

export function statistics(data: AppData, now = new Date(), timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  const today = calendarKey(now, timeZone)
  const date = new Date(`${today}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7)
  const weekStart = date.toISOString().slice(0, 10)
  date.setUTCDate(date.getUTCDate() + 7)
  const weekEnd = date.toISOString().slice(0, 10)
  const month = today.slice(0, 7), year = today.slice(0, 4)
  const brews = data.brews.filter(saved).map(brew => ({ brew, day: calendarKey(brew.occurredAt, brew.timeZone) }))
  const bags = new Map(data.bags.filter(b => !b.deletedAt).map(bag => [bag.id, bag]))
  const inPeriod = (day: string, period: 'week' | 'month' | 'year' | 'all') => period === 'all' || (period === 'week' ? day >= weekStart && day < weekEnd : day.startsWith(period === 'month' ? month : year))
  function periodStats(period: 'week' | 'month' | 'year' | 'all'): PeriodStats {
    let cups = 0, attempts = 0, ratedCount = 0, ratingSum = 0, consumedMg = 0, unknownDoseCount = 0
    const purchases = groups(), consumption = groups()
    for (const bag of bags.values()) if (bag.purchaseDate ? inPeriod(bag.purchaseDate, period) : period === 'all') addMoney(purchases, bag.currency, bag.priceMinor)
    for (const { brew, day } of brews) {
      if (!inPeriod(day, period)) continue
      attempts++
      const normal = brew.outcome === 'normal'
      if (normal) {
        cups++
        if (brew.ratingHalf !== null) { ratedCount++; ratingSum += brew.ratingHalf / 2 }
      }
      const dose = typeof brew.actual.doseMg === 'number' ? brew.actual.doseMg : null
      if (dose === null) unknownDoseCount++
      else consumedMg += dose
      const bag = bags.get(brew.bagId)
      addMoney(consumption, bag?.currency ?? 'UNKNOWN', bag ? unitCost(bag, dose) : null, normal)
    }
    return { cups, attempts, ratedCount, mean: ratedCount ? ratingSum / ratedCount : null, consumedMg, unknownDoseCount, purchases: values(purchases), consumption: values(consumption) }
  }
  return { today, timeZone, weekStart, weekEnd, monthKey: month, yearKey: year,
    week: periodStats('week'), month: periodStats('month'), year: periodStats('year'), all: periodStats('all'),
    undatedPurchases: data.bags.filter(b => !b.deletedAt && !b.purchaseDate).length,
    equipment: usage(data, 'equipment'), recipes: usage(data, 'recipes') }
}
