import { useMemo, useState } from 'react'
import { needsCare } from '../lib/ai/care'
import { useMoodIndex } from '../lib/ai/moodIndex'
import { usePrefs } from '../store/prefs'

const SNOOZE_KEY = 'omoide-care-snoozed-until'
const SNOOZE_DAYS = 7

/**
 * A kind note when your pages have felt heavy for a while. Not a diagnosis: just a nudge
 * towards people who can help. Dismissing it hides it for a week; it can be switched off.
 */
export function CareNote() {
  const on = usePrefs((s) => s.aiOn && s.careOn)
  const pages = useMoodIndex((s) => s.pages)
  const [snoozed, setSnoozed] = useState(() => Number(localStorage.getItem(SNOOZE_KEY) ?? 0) > Date.now())
  const show = useMemo(() => on && !snoozed && needsCare(Object.values(pages)), [on, snoozed, pages])
  if (!show) return null

  const dismiss = () => {
    localStorage.setItem(SNOOZE_KEY, String(Date.now() + SNOOZE_DAYS * 24 * 60 * 60 * 1000))
    setSnoozed(true)
  }

  return (
    <aside className="rise mb-8 rounded-3xl border border-border bg-paper p-5 shadow-sm" aria-labelledby="care-heading" data-testid="care-note">
      <h2 id="care-heading" className="font-heading text-2xl">
        Thinking of you 🌱
      </h2>
      <p className="mt-2 text-sm leading-relaxed">
        Your pages have felt heavy for a little while. That happens, and writing it down is a good thing. If it would help to talk
        to someone, a friend, family, or a helpline can listen.
      </p>
      <ul className="mt-3 space-y-1 text-sm">
        <li>
          <a className="text-accent underline" href="https://findahelpline.com" target="_blank" rel="noreferrer">
            Find a free, confidential helpline in your country
          </a>
        </li>
        <li className="text-muted">If you’re in danger right now, call your local emergency number.</li>
      </ul>
      <div className="mt-4 flex flex-wrap gap-2">
        <button className="btn btn-ghost" onClick={dismiss}>
          Thanks, not now
        </button>
        <button className="btn btn-ghost text-muted" onClick={() => usePrefs.getState().setCareOn(false)}>
          Don’t show these
        </button>
      </div>
      <p className="mt-3 text-xs text-muted">Only this device sees your moods. Nobody else is told.</p>
    </aside>
  )
}
