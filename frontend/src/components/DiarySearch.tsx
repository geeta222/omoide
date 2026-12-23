import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAi } from '../lib/ai/client'
import { useMoodIndex } from '../lib/ai/moodIndex'
import { moodOf } from '../lib/ai/moods'
import { searchDiary, type Hit } from '../lib/ai/search'
import { useBooks } from '../lib/hooks'

const EXAMPLES = ['when was I stressed about exams?', 'days with my friends', 'times I felt proud']

/** Search your diaries by meaning. Runs on this device, over pages it has read. */
export function DiarySearch() {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<Hit[] | null>(null)
  const [busy, setBusy] = useState(false)
  const ai = useAi()
  const count = useMoodIndex((s) => Object.keys(s.pages).length)
  const books = useBooks()

  const run = async (text: string) => {
    if (!text.trim()) return
    setBusy(true)
    try {
      setHits(await searchDiary(text, Object.values(useMoodIndex.getState().pages)))
    } catch {
      setHits([])
    } finally {
      setBusy(false)
    }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void run(q)
  }
  const title = (id: string) => books.data?.find((b) => b.id === id)?.title ?? 'A diary'

  return (
    <section className="glass mb-10 rounded-3xl p-4 sm:p-5" aria-labelledby="search-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="search-heading" className="font-heading text-2xl">
          Search your diary
        </h2>
        <Link to="/moods" className="btn btn-ghost py-1.5">
          Your moods →
        </Link>
      </div>
      <form onSubmit={submit} className="mt-2 flex gap-2" role="search">
        <input
          className="field flex-1"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={`Try “${EXAMPLES[0]}”`}
          aria-label="Search your diary by meaning"
          autoComplete="off" // or the browser keeps a list of what you searched your diary for
        />
        <button className="btn btn-primary" disabled={busy || ai.status === 'loading' || !q.trim()}>
          {busy ? 'Searching…' : 'Search'}
        </button>
      </form>
      <p className="mt-1.5 text-xs text-muted">
        {ai.status === 'loading'
          ? `Getting the models ready… ${Math.round(ai.progress * 100)}%`
          : ai.status === 'error'
            ? ai.error
            : `Finds pages by meaning, not just words. ${count} ${count === 1 ? 'page' : 'pages'} read on this device.`}
      </p>

      {hits && (
        <ul className="mt-3 space-y-2" aria-label="Search results" aria-live="polite">
          {!hits.length && <li className="text-sm text-muted">Nothing close to that yet.</li>}
          {hits.map((h) => {
            const mood = moodOf(h.page.mood)!
            return (
              <li key={h.page.pageId}>
                <Link
                  to={`/books/${h.page.bookId}?page=${h.page.pageId}`}
                  className="block rounded-2xl bg-paper/70 px-3 py-2 transition-colors hover:bg-bg2"
                  data-testid="search-hit"
                >
                  <span className="flex items-center gap-2 text-xs text-muted">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: `var(--mood-${mood.id})` }} title={mood.label} role="img" aria-label={mood.label} />
                    {new Date(`${h.page.date}T00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })} ·{' '}
                    {title(h.page.bookId)}
                  </span>
                  <span className="mt-0.5 line-clamp-2 block font-heading text-lg leading-snug">{h.snippet}</span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
