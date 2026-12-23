import { Settings } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { Book } from '../lib/api'
import { useSetLock, useUpdateBook } from '../lib/hooks'
import { useRollUp } from './ToolBlind'

/** Name your diary, and set / change / remove its lock code. */
export function DiarySettings({ book }: { book: Book }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const rollUp = useRollUp()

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

  // After a save, show "Saved." for a moment, then put everything away.
  const done = () =>
    setTimeout(() => {
      setOpen(false)
      rollUp?.()
    }, 1400)

  return (
    <div className="relative" ref={ref}>
      <button className="icon-tool" aria-label="Diary settings" data-tip="Diary settings" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Settings size={18} aria-hidden />
      </button>
      {open && (
        <div
          data-keep-open
          className="tool-pop rise absolute top-full right-0 z-40 mt-2 w-[min(92vw,22rem)] space-y-4 rounded-2xl border border-border bg-paper p-4 text-sm shadow-xl"
        >
          <NameForm book={book} onDone={done} />
          <hr className="border-border" />
          <LockForm book={book} onDone={done} />
        </div>
      )}
    </div>
  )
}

function NameForm({ book, onDone }: { book: Book; onDone: () => void }) {
  const [title, setTitle] = useState(book.title)
  const update = useUpdateBook(book.id)
  const trimmed = title.trim()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (trimmed && trimmed !== book.title) update.mutate({ title: trimmed }, { onSuccess: onDone })
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <label htmlFor="diary-name" className="block font-semibold">
        Name your diary
      </label>
      <div className="flex gap-2">
        <input
          id="diary-name"
          className="field py-2"
          maxLength={120}
          autoComplete="off" // the browser shouldn't remember diary names
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <button className="btn btn-primary" disabled={!trimmed || trimmed === book.title || update.isPending}>
          Save
        </button>
      </div>
      {update.isSuccess && trimmed === book.title && <p className="text-xs text-muted">Saved.</p>}
      {update.isError && <p className="text-xs">{update.error.message}</p>}
    </form>
  )
}

function LockForm({ book, onDone }: { book: Book; onDone: () => void }) {
  const [current, setCurrent] = useState('')
  const [forgot, setForgot] = useState(false)
  const [code, setCode] = useState('')
  const [confirm, setConfirm] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const setLock = useSetLock(book.id)

  // When the code is forgotten, the "current" box holds the account password instead.
  const proof = () => (forgot ? { password: current } : { current_code: current })

  const reset = () => {
    setForgot(false)
    setCurrent('')
    setCode('')
    setConfirm('')
  }

  const save = (e: FormEvent) => {
    e.preventDefault()
    setMessage(null)
    if (code.length < 4) return setMessage('The code needs at least 4 characters.')
    if (code !== confirm) return setMessage('The two codes don’t match.')
    setLock.mutate(
      { code, ...(book.locked ? proof() : {}) },
      {
        onSuccess: () => {
          reset()
          setMessage(book.locked ? 'Code changed.' : 'Diary locked. It will ask for this code when opened.')
          onDone()
        },
        onError: (err) => setMessage(err.message),
      },
    )
  }

  const remove = () => {
    setMessage(null)
    setLock.mutate(
      { code: null, ...proof() },
      {
        onSuccess: () => {
          reset()
          setMessage('Lock removed.')
          onDone()
        },
        onError: (err) => setMessage(err.message),
      },
    )
  }

  return (
    <form onSubmit={save} className="space-y-2">
      <p className="font-semibold">Lock code</p>
      <p className="text-xs text-muted">
        {book.locked
          ? 'This diary asks for a code before it opens.'
          : 'Set a code (4 to 12 characters) and this diary will ask for it before it opens.'}
      </p>
      {book.locked && (
        <>
          <input
            type="password"
            autoComplete={forgot ? 'current-password' : 'off'}
            aria-label={forgot ? 'Account password' : 'Current code'}
            placeholder={forgot ? 'Your account password' : 'Current code'}
            maxLength={forgot ? 128 : 12}
            className="field py-2"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
          />
          <button
            type="button"
            className="text-xs text-accent underline"
            onClick={() => {
              setForgot((f) => !f)
              setCurrent('')
            }}
          >
            {forgot ? 'Use the current code instead' : 'Forgot the code? Use your account password'}
          </button>
        </>
      )}
      <input
        type="password"
        autoComplete="new-password"
        aria-label={book.locked ? 'New code' : 'Code'}
        placeholder={book.locked ? 'New code' : 'Code'}
        maxLength={12}
        className="field py-2"
        value={code}
        onChange={(e) => setCode(e.target.value)}
      />
      <input
        type="password"
        autoComplete="new-password"
        aria-label="Type the code again"
        placeholder="Type it again"
        maxLength={12}
        className="field py-2"
        value={confirm}
        onChange={(e) => setConfirm(e.target.value)}
      />
      <div className="flex gap-2">
        <button className="btn btn-primary flex-1" disabled={!code || setLock.isPending}>
          {book.locked ? 'Change code' : 'Lock diary'}
        </button>
        {book.locked && (
          <button type="button" className="btn btn-ghost" onClick={remove} disabled={!current || setLock.isPending}>
            Remove lock
          </button>
        )}
      </div>
      {message && (
        <p role="status" className="text-xs text-muted">
          {message}
        </p>
      )}
    </form>
  )
}
