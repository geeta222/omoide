import { useQueryClient } from '@tanstack/react-query'
import { useMemo, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { useAi } from '../lib/ai/client'
import { moodByDay, readAllPages, useMoodIndex } from '../lib/ai/moodIndex'
import { MOODS, moodOf, type MoodId } from '../lib/ai/moods'
import { api, type Book, type Page } from '../lib/api'
import { keys, useBooks } from '../lib/hooks'
import { usePrefs } from '../store/prefs'

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
const monthName = (y: number, m: number, style: 'long' | 'short' = 'long') =>
  new Date(y, m, 1).toLocaleDateString(undefined, { month: style, year: style === 'long' ? 'numeric' : undefined })

/** Colours as CSS variables, day or night (see moods.ts: checked for colour-blind safety). */
function moodVars(night: boolean): CSSProperties {
  return Object.fromEntries(MOODS.map((m) => [`--mood-${m.id}`, night ? m.color.night : m.color.day])) as CSSProperties
}

/** Your moods: a calendar of how each day felt, and how the months compare. */
export function MoodsRoute() {
  const aiOn = usePrefs((s) => s.aiOn)
  const setAiOn = usePrefs((s) => s.setAiOn)
  const night = usePrefs((s) => s.nightMode)
  const ai = useAi()
  const index = useMoodIndex()
  const books = useBooks()
  const qc = useQueryClient()
  const today = new Date()
  const [month, setMonth] = useState({ y: today.getFullYear(), m: today.getMonth() })

  const pages = useMemo(() => Object.values(index.pages), [index.pages])
  const days = useMemo(() => moodByDay(pages), [pages])

  if (!aiOn) {
    return (
      <div className="mx-auto max-w-xl px-4 pt-8 pb-16 text-center">
        <h1 className="font-heading text-3xl">Your moods</h1>
        <p className="mt-3 text-muted">
          Switch on mood &amp; smart search to see how your days felt. It runs on this device only: your writing never leaves it.
        </p>
        <button className="btn btn-primary mt-6" onClick={() => setAiOn(true)}>
          Switch it on
        </button>
      </div>
    )
  }

  const readAll = () =>
    void readAllPages(books.data ?? [], (bookId) =>
      qc.fetchQuery<Page[]>({ queryKey: keys.pages(bookId), queryFn: () => api<Page[]>(`/books/${bookId}/pages`) }),
    )

  const shift = (by: number) =>
    setMonth(({ y, m }) => {
      const d = new Date(y, m + by, 1)
      return { y: d.getFullYear(), m: d.getMonth() }
    })
  const isThisMonth = month.y === today.getFullYear() && month.m === today.getMonth()

  return (
    <div className="mx-auto max-w-[1100px] px-4 pt-4 pb-16" style={moodVars(night)}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link to="/" className="text-sm text-muted hover:text-accent">
            ← Your shelf
          </Link>
          <h1 className="font-heading text-3xl sm:text-4xl">Your moods</h1>
          <p className="mt-1 text-sm text-muted">Read from your own diaries, on this device only. A guess, not a judgement.</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <button className="btn btn-ghost" onClick={readAll} disabled={!!index.scan || ai.status !== 'ready'}>
            {index.scan ? `Reading… ${index.scan.done} of ${index.scan.total}` : 'Read all my pages'}
          </button>
          {ai.status === 'loading' && <span className="text-xs text-muted">Getting the models ready… {Math.round(ai.progress * 100)}%</span>}
          {ai.status === 'error' && <span className="text-xs text-accent">{ai.error}</span>}
        </div>
      </div>

      <MoodLegend />

      <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <section aria-labelledby="cal-heading" className="glass rounded-3xl p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between">
            <button className="icon-btn h-9 w-9" onClick={() => shift(-1)} aria-label="Previous month">
              ‹
            </button>
            <h2 id="cal-heading" className="font-heading text-2xl">
              {monthName(month.y, month.m)}
            </h2>
            <button className="icon-btn h-9 w-9" onClick={() => shift(1)} disabled={isThisMonth} aria-label="Next month">
              ›
            </button>
          </div>
          <Calendar y={month.y} m={month.m} days={days} books={books.data ?? []} />
          <MonthSummary y={month.y} m={month.m} days={days} />
        </section>

        <section aria-labelledby="trend-heading" className="glass rounded-3xl p-4 sm:p-5">
          <h2 id="trend-heading" className="font-heading text-2xl">
            Month by month
          </h2>
          <p className="mb-3 text-xs text-muted">Days you wrote, by how they felt. Last six months.</p>
          <MonthlyMix endY={month.y} endM={month.m} days={days} />
        </section>
      </div>

      {!pages.length && ai.status === 'ready' && (
        <p className="mt-6 text-center text-sm text-muted">
          Nothing read yet. Write a little, or press “Read all my pages” to read the pages you already wrote.
        </p>
      )}
    </div>
  )
}

function MoodLegend() {
  return (
    <ul className="mt-5 flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label="Moods">
      {MOODS.map((m) => (
        <li key={m.id} className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-full" style={{ background: `var(--mood-${m.id})` }} aria-hidden />
          <span aria-hidden>{m.emoji}</span>
          {m.label}
        </li>
      ))}
    </ul>
  )
}

type Days = ReturnType<typeof moodByDay>

function Calendar({ y, m, days, books }: { y: number; m: number; days: Days; books: Book[] }) {
  const first = new Date(y, m, 1)
  const offset = (first.getDay() + 6) % 7 // Monday first
  const count = new Date(y, m + 1, 0).getDate()
  const titleOf = (bookId: string) => books.find((b) => b.id === bookId)?.title ?? 'A diary'
  const todayIso = iso(new Date().getFullYear(), new Date().getMonth(), new Date().getDate())

  return (
    <div role="grid" aria-label={`Moods in ${monthName(y, m)}`} className="grid grid-cols-7 gap-1.5 text-center">
      {WEEKDAYS.map((d) => (
        <div key={d} role="columnheader" className="pb-1 text-xs font-semibold text-muted">
          {d}
        </div>
      ))}
      {Array.from({ length: offset }, (_, i) => (
        <div key={`pad${i}`} aria-hidden />
      ))}
      {Array.from({ length: count }, (_, i) => {
        const date = iso(y, m, i + 1)
        const day = days.get(date)
        const mood = day ? moodOf(day.mood)! : null
        const label = mood
          ? `${new Date(y, m, i + 1).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}: ${mood.label}, ${day!.pages.length} ${day!.pages.length === 1 ? 'page' : 'pages'}`
          : undefined
        const cell = (
          <>
            <span className={`text-[0.7rem] ${date === todayIso ? 'font-bold text-accent' : 'text-muted'}`}>{i + 1}</span>
            {mood && (
              <span className="text-lg leading-none sm:text-xl" aria-hidden>
                {mood.emoji}
              </span>
            )}
          </>
        )
        const style = mood ? ({ '--c': `var(--mood-${mood.id})` } as CSSProperties) : undefined
        return mood ? (
          <Link
            key={date}
            role="gridcell"
            to={`/books/${day!.pages[0].bookId}?page=${day!.pages[0].pageId}`}
            className="mood-day has-mood"
            style={style}
            aria-label={label}
            title={`${label} · ${titleOf(day!.pages[0].bookId)}`}
          >
            {cell}
          </Link>
        ) : (
          <div key={date} role="gridcell" className="mood-day">
            {cell}
          </div>
        )
      })}
    </div>
  )
}

function MonthSummary({ y, m, days }: { y: number; m: number; days: Days }) {
  const prefix = iso(y, m, 1).slice(0, 7)
  const inMonth = [...days].filter(([d]) => d.startsWith(prefix))
  if (!inMonth.length) return <p className="mt-4 text-sm text-muted">No pages read for this month yet.</p>
  const counts = new Map<MoodId, number>()
  for (const [, d] of inMonth) counts.set(d.mood, (counts.get(d.mood) ?? 0) + 1)
  const [top, n] = [...counts].sort((a, b) => b[1] - a[1])[0]
  const mood = moodOf(top)!
  return (
    <p className="mt-4 text-sm">
      Most days felt <span className="font-semibold">{mood.emoji} {mood.label.toLowerCase()}</span>{' '}
      <span className="text-muted">
        ({n} of {inMonth.length} {inMonth.length === 1 ? 'day' : 'days'} you wrote)
      </span>
    </p>
  )
}

/** Stacked bars: for each of the last six months, how many days you wrote felt each way. */
function MonthlyMix({ endY, endM, days }: { endY: number; endM: number; days: Days }) {
  const [hover, setHover] = useState<{ month: number; mood: MoodId | null } | null>(null)
  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(endY, endM - 5 + i, 1)
    const prefix = iso(d.getFullYear(), d.getMonth(), 1).slice(0, 7)
    const counts = Object.fromEntries(MOODS.map((mo) => [mo.id, 0])) as Record<MoodId, number>
    for (const [date, day] of days) if (date.startsWith(prefix)) counts[day.mood]++
    return { label: monthName(d.getFullYear(), d.getMonth(), 'short'), full: monthName(d.getFullYear(), d.getMonth()), counts }
  })
  const totals = months.map((mo) => MOODS.reduce((n, x) => n + mo.counts[x.id], 0))
  const max = Math.max(4, ...totals)
  const H = 180
  const GAP = 2 // a thin line of background between segments
  const nDays = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`

  return (
    <div>
      <div className="relative flex h-[220px] items-end gap-3 border-b border-border pt-6 pl-6 sm:gap-5" role="img" aria-label="Days by mood for the last six months (see the table below)">
        {/* light grid lines and their numbers, in a gutter of their own: recessive */}
        {[0.5, 1].map((f) => (
          <div key={f} className="pointer-events-none absolute right-0 left-0 border-t border-dashed border-border/70" style={{ bottom: f * H }} aria-hidden>
            <span className="absolute -top-2 left-0 text-[0.65rem] leading-none text-muted">{Math.round(f * max)}</span>
          </div>
        ))}
        {months.map((mo, i) => {
          const on = hover?.month === i
          // The whole column is the hover target (thin segments are hard to hit), and it can be focused.
          const show = (mood: MoodId | null) => setHover({ month: i, mood })
          return (
            <div
              key={mo.label}
              className="relative flex h-full flex-1 flex-col items-center justify-end outline-none"
              tabIndex={totals[i] ? 0 : -1}
              onPointerEnter={() => show(null)}
              onPointerLeave={() => setHover(null)}
              onFocus={() => show(null)}
              onBlur={() => setHover(null)}
            >
              {totals[i] > 0 && <span className="mb-1 text-xs text-muted">{totals[i]}</span>}
              <div
                className={`flex w-full max-w-[2.75rem] flex-col-reverse overflow-hidden rounded-t transition-shadow ${on ? 'ring-2 ring-accent/40 ring-offset-2 ring-offset-transparent' : ''}`}
                style={{ gap: GAP }}
              >
                {MOODS.map((x) => {
                  const n = mo.counts[x.id]
                  if (!n) return null
                  const dim = on && hover.mood !== null && hover.mood !== x.id
                  return (
                    <div
                      key={x.id}
                      className="mood-seg"
                      style={{ height: Math.max(3, (n / max) * H - GAP), background: `var(--mood-${x.id})`, opacity: dim ? 0.4 : 1 }}
                      onPointerEnter={() => show(x.id)}
                    />
                  )
                })}
              </div>
              {on && totals[i] > 0 && (
                <div className="mood-tip" role="status" style={i >= 3 ? { right: 'calc(50% + 1.6rem)' } : { left: 'calc(50% + 1.6rem)' }}>
                  <strong className="block pb-1">
                    {mo.full} · {nDays(totals[i])}
                  </strong>
                  {[...MOODS].reverse().map((x) =>
                    mo.counts[x.id] ? (
                      <span key={x.id} className={`flex items-center gap-1.5 ${hover.mood === x.id ? 'font-semibold' : ''}`}>
                        <span className="h-2.5 w-2.5 rounded-full" style={{ background: `var(--mood-${x.id})` }} aria-hidden />
                        {x.emoji} {x.label}: {nDays(mo.counts[x.id])}
                      </span>
                    ) : null,
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
      <div className="mt-1 flex gap-3 pl-6 sm:gap-5">
        {months.map((mo) => (
          <span key={mo.label} className="flex-1 text-center text-xs text-muted">
            {mo.label}
          </span>
        ))}
      </div>

      <details className="mt-4 text-sm">
        <summary className="cursor-pointer text-muted">Show as a table</summary>
        <table className="mt-2 w-full text-left text-xs">
          <thead>
            <tr>
              <th className="py-1 font-semibold">Month</th>
              {MOODS.map((x) => (
                <th key={x.id} className="py-1 text-right font-semibold">
                  {x.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {months.map((mo) => (
              <tr key={mo.label} className="border-t border-border">
                <td className="py-1">{mo.full}</td>
                {MOODS.map((x) => (
                  <td key={x.id} className="py-1 text-right tabular-nums">
                    {mo.counts[x.id]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  )
}

