import { useEffect, useState } from 'react'
import type { Page } from '../lib/api'

function parseLocalDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d)
}

function useNow(enabled: boolean) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    if (!enabled) return
    const id = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(id)
  }, [enabled])
  return now
}

/** Date and time bar at the top of every page. */
export function DateTimeBar({ page }: { page: Page }) {
  const date = parseLocalDate(page.entry_date)
  // Live edits update updated_at; snapshots alone used to (before Milestone 3).
  const written = page.last_seq > 0 || page.snapshot_at ? new Date(page.updated_at) : null
  const now = useNow(!written)
  const time = written ?? now

  const weekday = date.toLocaleDateString(undefined, { weekday: 'long' })
  const day = date.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
  const clock = time.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

  return (
    <header className="flex items-baseline justify-between gap-2 border-b border-dashed border-line px-[1.4rem] pt-4 pb-1.5 font-ui text-[0.72rem] tracking-wide text-muted uppercase select-none">
      <span>
        <span className="font-semibold text-ink/80">{weekday}</span> · {day}
      </span>
      <time dateTime={time.toISOString()} title={written ? 'Last written' : 'Now'}>
        {written ? 'Written ' : ''}
        {clock}
      </time>
    </header>
  )
}
