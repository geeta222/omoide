import { useEffect, useState } from 'react'
import { recentMood } from '../lib/ai/moodIndex'
import { moodOf } from '../lib/ai/moods'
import type { Quote } from '../lib/api'
import { fetchRandomQuote, useMe } from '../lib/hooks'
import { useBookUi } from '../store/bookUi'

const SHOWN_KEY = 'omoide-quote-shown-on'

function todayKey() {
  const d = new Date()
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
}

function minutesOf(hhmm: string) {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

/**
 * Daily quote reminder, inside the app (push notifications come in Milestone 6).
 * Shows once a day at the chosen time, or the next time you open the app after it.
 */
export function QuoteReminder() {
  const me = useMe()
  const { quoteOpen, setQuoteOpen } = useBookUi()
  const reminder = me.data?.settings.reminder_time

  useEffect(() => {
    if (!reminder) return
    const check = () => {
      const now = new Date()
      const due = now.getHours() * 60 + now.getMinutes() >= minutesOf(reminder)
      if (due && localStorage.getItem(SHOWN_KEY) !== todayKey()) {
        localStorage.setItem(SHOWN_KEY, todayKey())
        setQuoteOpen(true)
      }
    }
    check()
    const id = setInterval(check, 20_000)
    return () => clearInterval(id)
  }, [reminder, setQuoteOpen])

  return quoteOpen ? <QuoteCard onClose={() => setQuoteOpen(false)} /> : null
}

function QuoteCard({ onClose }: { onClose: () => void }) {
  const [quote, setQuote] = useState<Quote | null>(null)
  const [error, setError] = useState(false)

  const next = () => {
    setError(false)
    // With mood & search on, a quote that fits how your last few days felt.
    const recent = recentMood()
    fetchRandomQuote(recent ? moodOf(recent.mood)?.quote : undefined)
      .then(setQuote)
      .catch(() => setError(true))
  }
  useEffect(next, [])

  return (
    <aside
      role="dialog"
      aria-label="A quote for you"
      className="rise fixed right-4 border border-border bg-paper bottom-[max(1rem,env(safe-area-inset-bottom))] z-50 w-[min(92vw,22rem)] rounded-3xl p-5 shadow-2xl"
    >
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs font-semibold tracking-widest text-muted uppercase">A quote for you</span>
        <button className="icon-btn h-8 w-8" onClick={onClose} aria-label="Close quote">
          ×
        </button>
      </div>
      {error ? (
        <p className="text-sm text-muted">Couldn’t fetch a quote right now.</p>
      ) : quote ? (
        <blockquote>
          <p className="font-heading text-xl leading-snug italic">“{quote.text}”</p>
          {quote.author && <footer className="mt-2 text-right text-sm text-muted">— {quote.author}</footer>}
        </blockquote>
      ) : (
        <p className="text-sm text-muted">…</p>
      )}
      <button className="btn btn-ghost mt-3 w-full" onClick={next}>
        Another one
      </button>
    </aside>
  )
}
