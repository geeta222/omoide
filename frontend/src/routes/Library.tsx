import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { BookCover } from '../components/BookCover'
import type { ThemeId } from '../lib/api'
import { useBooks, useCreateBook, useDeleteBook, useMe } from '../lib/hooks'
import { usePrefs } from '../store/prefs'
import { getTheme, THEME_LIST } from '../themes'

function greeting() {
  const h = new Date().getHours()
  if (h < 5) return 'Still up'
  if (h < 12) return 'Good morning'
  if (h < 18) return 'Good afternoon'
  return 'Good evening'
}

/** Your bookshelf: every diary book you own. */
export function Library() {
  const me = useMe()
  const books = useBooks()
  const night = usePrefs((s) => s.nightMode)
  const [creating, setCreating] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const del = useDeleteBook()

  const name = me.data?.display_name

  return (
    <div className="mx-auto max-w-[1100px] px-4 pt-4 pb-16">
      <h1 className="font-hand text-4xl sm:text-5xl">
        {greeting()}
        {name ? `, ${name}` : ''} ✿
      </h1>
      <p className="mt-1 mb-8 text-muted">Pick a book to write in, or start a new one.</p>

      {books.isLoading && <p className="text-muted">Dusting off your shelf…</p>}
      {books.isError && <p>Couldn’t load your books. {books.error.message}</p>}

      <ul className="grid grid-cols-2 gap-x-5 gap-y-8 sm:grid-cols-3 lg:grid-cols-4">
        {books.data?.map((b) => (
          <li key={b.id} className="group relative rise">
            <Link to={`/books/${b.id}`} className="block transition-transform hover:-translate-y-1 focus-visible:-translate-y-1">
              <BookCover theme={getTheme(b.theme)} night={night} title={b.title} size="sm" />
            </Link>
            <div className="mt-2 flex items-start justify-between gap-2 px-1">
              <div className="min-w-0">
                <p className="truncate font-semibold">{b.title}</p>
                <p className="text-xs text-muted">
                  {getTheme(b.theme).emoji} {b.page_count} {b.page_count === 1 ? 'page' : 'pages'}
                </p>
              </div>
              {confirmDelete === b.id ? (
                <span className="flex shrink-0 gap-1 text-xs">
                  <button
                    className="rounded-full bg-accent px-2 py-1 text-accent-ink"
                    onClick={() => del.mutate(b.id, { onSettled: () => setConfirmDelete(null) })}
                  >
                    Delete
                  </button>
                  <button className="rounded-full px-2 py-1" onClick={() => setConfirmDelete(null)}>
                    Keep
                  </button>
                </span>
              ) : (
                <button
                  className="shrink-0 rounded-full px-2 text-muted opacity-60 hover:opacity-100 focus-visible:opacity-100"
                  aria-label={`Delete ${b.title}`}
                  title="Delete book"
                  onClick={() => setConfirmDelete(b.id)}
                >
                  🗑
                </button>
              )}
            </div>
          </li>
        ))}

        <li>
          {creating ? (
            <NewBookForm onDone={() => setCreating(false)} />
          ) : (
            <button
              onClick={() => setCreating(true)}
              className="grid aspect-[3/4] w-full place-items-center rounded-xl border-2 border-dashed border-border text-muted transition-colors hover:border-accent hover:text-accent"
            >
              <span className="text-center">
                <span className="block text-4xl">+</span>
                <span className="font-semibold">New book</span>
              </span>
            </button>
          )}
        </li>
      </ul>
    </div>
  )
}

function NewBookForm({ onDone }: { onDone: () => void }) {
  const [title, setTitle] = useState('')
  const [theme, setTheme] = useState<ThemeId>('sakura')
  const create = useCreateBook()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    create.mutate({ title: title.trim() || 'My Diary', theme }, { onSuccess: onDone })
  }

  return (
    <form onSubmit={submit} className="glass rise flex aspect-[3/4] w-full flex-col gap-3 rounded-xl p-3 text-sm">
      <input
        autoFocus
        className="field"
        placeholder="College Life"
        aria-label="Book title"
        maxLength={120}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <div role="radiogroup" aria-label="Theme" className="grid flex-1 grid-cols-1 gap-2">
        {THEME_LIST.map((t) => (
          <button
            type="button"
            key={t.id}
            role="radio"
            aria-checked={theme === t.id}
            onClick={() => setTheme(t.id)}
            className={`rounded-lg border-2 px-2 text-left ${theme === t.id ? 'border-accent bg-bg2' : 'border-border'}`}
          >
            <span className="font-semibold">
              {t.emoji} {t.name}
            </span>
            <span className="block text-xs text-muted">{t.tagline}</span>
          </button>
        ))}
      </div>
      {create.isError && <p className="text-xs">{create.error.message}</p>}
      <div className="flex gap-2">
        <button type="button" className="btn btn-ghost flex-1" onClick={onDone}>
          Cancel
        </button>
        <button className="btn btn-primary flex-1" disabled={create.isPending}>
          Create
        </button>
      </div>
    </form>
  )
}
