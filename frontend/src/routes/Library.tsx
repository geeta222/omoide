import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { BookCover } from '../components/BookCover'
import { CareNote } from '../components/CareNote'
import { DiarySearch } from '../components/DiarySearch'
import { ApiError, LOCKED, type Book, type CoverId, type ThemeId } from '../lib/api'
import { COVERS } from '../lib/decor'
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
  const aiOn = usePrefs((s) => s.aiOn)
  const [creating, setCreating] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const del = useDeleteBook()

  const name = me.data?.display_name
  const own = books.data?.filter((b) => b.role === 'owner') ?? []
  const shared = books.data?.filter((b) => b.role !== 'owner') ?? []
  const deleteError =
    del.error instanceof ApiError && del.error.status === LOCKED
      ? 'Open this diary with its code first, then you can delete it.'
      : del.error?.message

  return (
    <div className="mx-auto max-w-[1400px] px-4 pt-4 pb-16">
      <h1 className="font-heading text-3xl sm:text-4xl">
        {greeting()}
        {name ? `, ${name}` : ''}
      </h1>
      <p className="mt-1 mb-8 text-muted">Pick a diary to write in, or start a new one.</p>

      <CareNote />
      {aiOn && <DiarySearch />}

      {books.isLoading && <p className="text-muted">Dusting off your shelf…</p>}
      {books.isError && !books.data && <p>Couldn’t load your diaries. {books.error.message}</p>}

      <ul className="grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {own.map((b) => (
          <li key={b.id} className="group relative rise">
            <Link to={`/books/${b.id}`} className="block transition-transform hover:-translate-y-1 focus-visible:-translate-y-1">
              <BookCover theme={getTheme(b.theme)} cover={b.cover} night={night} title={b.title} size="sm" locked={b.locked} />
            </Link>
            <div className="mt-2 flex items-start justify-between gap-2 px-1">
              <div className="min-w-0">
                <p className="truncate font-semibold">{b.title}</p>
                <p className="text-xs text-muted">
                  {getTheme(b.theme).name} · {b.page_count} {b.page_count === 1 ? 'page' : 'pages'}
                  {b.locked ? ' · Locked' : ''}
                  {b.shared ? ' · Shared' : ''}
                </p>
              </div>
              {confirmDelete === b.id ? (
                <span className="flex shrink-0 gap-1 text-xs">
                  <button
                    className="rounded-full bg-accent px-2 py-1 text-accent-ink"
                    onClick={() => del.mutate(b.id, { onSuccess: () => setConfirmDelete(null) })}
                  >
                    Delete
                  </button>
                  <button
                    className="rounded-full px-2 py-1"
                    onClick={() => {
                      setConfirmDelete(null)
                      del.reset()
                    }}
                  >
                    Keep
                  </button>
                </span>
              ) : (
                <button
                  className="shrink-0 rounded-full px-2 py-1 text-xs text-muted opacity-70 hover:opacity-100 focus-visible:opacity-100"
                  aria-label={`Delete ${b.title}`}
                  onClick={() => {
                    del.reset()
                    setConfirmDelete(b.id)
                  }}
                >
                  Delete
                </button>
              )}
            </div>
            {confirmDelete === b.id && deleteError && <p className="mt-1 px-1 text-xs text-muted">{deleteError}</p>}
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
              <span className="text-center font-semibold">New diary</span>
            </button>
          )}
        </li>
      </ul>

      {shared.length > 0 && (
        <section className="mt-14" aria-labelledby="shared-heading">
          <h2 id="shared-heading" className="font-heading text-3xl">
            Shared with you
          </h2>
          <p className="mt-1 mb-6 text-sm text-muted">Diaries and pages friends opened up for you.</p>
          <ul className="grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {shared.map((b) => (
              <li key={b.id} className="rise">
                <Link to={`/books/${b.id}`} className="block transition-transform hover:-translate-y-1 focus-visible:-translate-y-1">
                  <BookCover theme={getTheme(b.theme)} cover={b.cover} night={night} title={b.title} size="sm" />
                </Link>
                <div className="mt-2 px-1">
                  <p className="truncate font-semibold">{b.title}</p>
                  <p className="text-xs text-muted">{sharedLabel(b)}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

function sharedLabel(b: Book): string {
  const from = `From ${b.owner_name ?? 'a friend'}`
  if (b.role === null) return `${from} · ${b.page_count} ${b.page_count === 1 ? 'page' : 'pages'} shared`
  return `${from} · ${b.role === 'write' ? 'Can write' : 'Read only'}`
}

function NewBookForm({ onDone }: { onDone: () => void }) {
  const [title, setTitle] = useState('')
  const [theme, setTheme] = useState<ThemeId>('sakura')
  const [cover, setCover] = useState<CoverId>('theme')
  const night = usePrefs((s) => s.nightMode)
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const create = useCreateBook()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (code && code.length < 4) return setError('A lock code needs at least 4 characters.')
    create.mutate({ title: title.trim() || 'My Diary', theme, cover, code: code || undefined }, { onSuccess: onDone })
  }

  return (
    <form onSubmit={submit} className="rise flex w-full flex-col gap-2 rounded-xl border border-border bg-paper p-3 text-sm">
      <label htmlFor="new-diary-name" className="font-semibold">
        Name your diary
      </label>
      <input
        id="new-diary-name"
        autoFocus
        className="field py-2"
        placeholder="College Life"
        maxLength={120}
        autoComplete="off" // the browser shouldn't remember diary names
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <div role="radiogroup" aria-label="Theme" className="grid grid-cols-2 gap-2">
        {THEME_LIST.map((t) => (
          <button
            type="button"
            key={t.id}
            role="radio"
            aria-checked={theme === t.id}
            onClick={() => setTheme(t.id)}
            className={`rounded-lg border-2 px-2 py-1.5 text-left ${theme === t.id ? 'border-accent bg-bg2' : 'border-border'}`}
          >
            <span className="font-semibold">{t.name}</span>
          </button>
        ))}
      </div>
      <span className="font-semibold">Cover</span>
      <div role="radiogroup" aria-label="Cover" className="-mx-1 flex gap-2 overflow-x-auto px-1 pt-1 pb-2">
        {COVERS.map((c) => (
          <button
            type="button"
            key={c.id}
            role="radio"
            aria-checked={cover === c.id}
            aria-label={`${c.name} cover`}
            title={c.name}
            onClick={() => setCover(c.id)}
            className={`w-11 shrink-0 rounded-md transition-transform ${cover === c.id ? 'scale-105 ring-2 ring-accent ring-offset-2 ring-offset-paper' : 'opacity-85 hover:opacity-100'}`}
          >
            <BookCover theme={getTheme(theme)} cover={c.id} night={night} title="" size="xs" />
          </button>
        ))}
      </div>
      <label htmlFor="new-diary-code" className="font-semibold">
        Lock code <span className="font-normal text-muted">(optional)</span>
      </label>
      <input
        id="new-diary-code"
        type="password"
        autoComplete="new-password"
        className="field py-2"
        placeholder="4 to 12 characters"
        maxLength={12}
        value={code}
        onChange={(e) => setCode(e.target.value)}
      />
      {(error || create.isError) && <p className="text-xs">{error ?? create.error?.message}</p>}
      <div className="mt-1 flex gap-2">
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
