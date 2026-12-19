import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useMe, useUpdateSettings } from '../lib/hooks'
import { dropAll, flushAll } from '../lib/pageDocs'
import { useAuth } from '../store/auth'
import { useBookUi } from '../store/bookUi'
import { usePrefs } from '../store/prefs'

function Toggle({ label, hint, on, onChange }: { label: string; hint: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl px-2 py-2 hover:bg-bg2">
      <span>
        <span className="block font-semibold">{label}</span>
        <span className="block text-xs text-muted">{hint}</span>
      </span>
      <input type="checkbox" role="switch" className="peer sr-only" checked={on} onChange={(e) => onChange(e.target.checked)} />
      <span
        aria-hidden
        className="relative h-6 w-11 shrink-0 rounded-full bg-border transition-colors peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-accent after:absolute after:top-0.5 after:left-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-5"
      />
    </label>
  )
}

export function SettingsMenu() {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const me = useMe()
  const update = useUpdateSettings()
  const night = usePrefs((s) => s.nightMode)
  const calm = usePrefs((s) => s.calmMode)
  const logout = useAuth((s) => s.logout)
  const setQuoteOpen = useBookUi((s) => s.setQuoteOpen)
  const qc = useQueryClient()

  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  const reminder = me.data?.settings.reminder_time?.slice(0, 5) ?? ''

  const signOut = async () => {
    await flushAll()
    dropAll()
    logout()
    qc.clear()
  }

  return (
    <div className="relative" ref={ref}>
      <button className="icon-btn" aria-label="Settings" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        ⚙︎
      </button>
      {open && (
        <div className="rise absolute top-full right-0 z-40 border border-border bg-paper mt-2 w-[min(88vw,20rem)] rounded-2xl p-2 text-sm shadow-xl">
          {me.data && (
            <p className="truncate px-2 pt-1 pb-2 text-xs text-muted">
              Signed in as <span className="font-semibold text-ink">{me.data.display_name || me.data.email}</span>
            </p>
          )}
          <Toggle
            label="🌙 Night mode"
            hint="A darker version of every theme"
            on={night}
            onChange={(v) => update.mutate({ night_mode: v })}
          />
          <Toggle
            label="🍃 Calm mode"
            hint="No falling petals or animations"
            on={calm}
            onChange={(v) => update.mutate({ calm_mode: v })}
          />
          <div className="rounded-xl px-2 py-2">
            <label htmlFor="reminder" className="block font-semibold">
              ✿ Daily quote
            </label>
            <span className="block text-xs text-muted">A gentle quote at this time each day</span>
            <div className="mt-2 flex gap-2">
              <input
                id="reminder"
                type="time"
                className="field py-1.5"
                value={reminder}
                onChange={(e) =>
                  update.mutate({
                    reminder_time: e.target.value ? `${e.target.value}:00` : null,
                    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                  })
                }
              />
              {reminder && (
                <button className="btn btn-ghost" onClick={() => update.mutate({ reminder_time: null })}>
                  Off
                </button>
              )}
            </div>
            <button className="mt-2 text-xs text-accent underline" onClick={() => setQuoteOpen(true)}>
              Show me one now
            </button>
          </div>
          <hr className="my-1 border-border" />
          <button className="w-full rounded-xl px-2 py-2 text-left hover:bg-bg2" onClick={signOut}>
            Sign out
          </button>
        </div>
      )}
    </div>
  )
}
