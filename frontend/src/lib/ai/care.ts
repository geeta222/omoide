/**
 * Gentle care: if your writing has been heavy for a while, say so kindly and show where to
 * find support. It's never a diagnosis, it can be dismissed, and it can be switched off.
 */
import type { PageMood } from './moodIndex'

/** Look at this many days back. */
export const CARE_WINDOW_DAYS = 14
/** At least this many days with writing in the window, so one bad day never triggers it. */
export const CARE_MIN_DAYS = 4
/** This share of those days must be heavy. */
export const CARE_SHARE = 0.75
/** A day is heavy when its average valence is at or below this (-1..+1). */
export const HEAVY_DAY = -0.45

/** Average valence per day (YYYY-MM-DD), longer pages counting more. */
export function dayValence(pages: PageMood[]): Map<string, number> {
  const sums = new Map<string, { v: number; w: number }>()
  for (const p of pages) {
    const w = p.chunks.reduce((n, c) => n + c.text.length, 0) || 1
    const s = sums.get(p.date) ?? { v: 0, w: 0 }
    s.v += p.valence * w
    s.w += w
    sums.set(p.date, s)
  }
  return new Map([...sums].map(([d, s]) => [d, s.v / s.w]))
}

function isoDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function needsCare(pages: PageMood[], today = new Date()): boolean {
  const from = new Date(today)
  from.setDate(from.getDate() - (CARE_WINDOW_DAYS - 1))
  const start = isoDay(from)
  const end = isoDay(today)
  const days = [...dayValence(pages)].filter(([d]) => d >= start && d <= end).sort(([a], [b]) => (a < b ? -1 : 1))
  if (days.length < CARE_MIN_DAYS) return false
  const heavy = days.filter(([, v]) => v <= HEAVY_DAY).length
  const lastHeavy = days[days.length - 1][1] <= HEAVY_DAY
  return lastHeavy && heavy / days.length >= CARE_SHARE
}
