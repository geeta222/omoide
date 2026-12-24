import { Palette } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { BackdropId, Book } from '../lib/api'
import { BACKDROPS, COVERS } from '../lib/decor'
import { useSetOwnCover, useUpdateBook, useUpdateSettings } from '../lib/hooks'
import { forgetOwnBackdrop, saveOwnBackdrop, useOwnBackdrop } from '../lib/ownBackdrop'
import { useOwnCover } from '../lib/ownCover'
import { usePrefs } from '../store/prefs'
import { getTheme } from '../themes'
import { BookCover } from './BookCover'

type Tab = 'background' | 'cover'

/**
 * Make the diary yours: the picture behind the book (just for you) and, for the owner,
 * the diary's cover (everyone sees it). Paper is picked per page in the style bar.
 */
export function DecoratePanel({ book, up = false }: { book: Book; /** open upwards (button near the bottom) */ up?: boolean }) {
  const [open, setOpen] = useState(false)
  const owner = book.role === 'owner'
  const [tab, setTab] = useState<Tab>('background')
  const ref = useRef<HTMLDivElement>(null)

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

  return (
    <div className="relative" ref={ref}>
      <button className="icon-tool" aria-label="Decorate" data-tip="Decorate" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Palette size={18} aria-hidden />
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Decorate"
          className={`tool-pop rise absolute z-40 w-[min(94vw,30rem)] ${up ? 'bottom-full left-1/2 mb-2 -translate-x-1/2' : 'top-full left-0 mt-2'} rounded-2xl border border-border bg-paper p-4 text-sm shadow-xl`}
        >
          {owner && (
            <div role="tablist" aria-label="Decorate" className="mb-3 flex gap-1 rounded-full bg-bg2 p-1">
              {(['background', 'cover'] as const).map((t) => (
                <button
                  key={t}
                  role="tab"
                  aria-selected={tab === t}
                  onClick={() => setTab(t)}
                  className={`flex-1 rounded-full px-3 py-1.5 transition-colors ${tab === t ? 'bg-paper shadow-sm' : 'text-muted'}`}
                >
                  {t === 'background' ? 'Background' : 'Cover'}
                </button>
              ))}
            </div>
          )}
          {owner && tab === 'cover' ? <CoverTab book={book} /> : <BackgroundTab />}
        </div>
      )}
    </div>
  )
}

function CoverTab({ book }: { book: Book }) {
  const update = useUpdateBook(book.id)
  const night = usePrefs((s) => s.nightMode)
  const theme = getTheme(book.theme)
  const chosen = update.isPending ? update.variables?.cover : book.cover
  const own = useOwnCover(book)
  const setOwn = useSetOwnCover(book)
  const fileRef = useRef<HTMLInputElement>(null)
  const error = setOwn.error ?? update.error

  const upload = (file: File | undefined) => {
    if (file) setOwn.mutate(file)
    if (fileRef.current) fileRef.current.value = ''
  }
  return (
    <>
      <p className="mb-3 text-xs text-muted">Everyone who can see this diary sees its cover on their shelf.</p>
      <div role="radiogroup" aria-label="Diary cover" className="grid max-h-[60vh] grid-cols-4 gap-3 overflow-y-auto p-1">
        {COVERS.map((c) => (
          <button
            key={c.id}
            role="radio"
            aria-checked={chosen === c.id}
            aria-label={`${c.name} cover`}
            disabled={setOwn.isPending}
            onClick={() => (c.id === 'own' && !book.own_cover ? fileRef.current?.click() : update.mutate({ cover: c.id }))}
            className={`rounded-xl p-1.5 text-center text-xs transition-colors hover:bg-bg2 ${
              chosen === c.id ? 'bg-bg2 ring-2 ring-accent' : ''
            }`}
          >
            {c.id === 'own' && !own ? (
              <span className="grid aspect-[3/4] place-items-center rounded-lg border border-dashed border-border text-lg text-muted" aria-hidden>
                +
              </span>
            ) : (
              <BookCover theme={theme} cover={c.id} picture={own} night={night} title={book.title} size="xs" />
            )}
            <span className="mt-1.5 block truncate">{c.id === 'own' && setOwn.isPending ? 'Saving…' : c.name}</span>
          </button>
        ))}
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        aria-label="Choose your own cover picture"
        onChange={(e) => upload(e.target.files?.[0])}
      />
      {error && <p className="mt-2 text-xs text-accent">Couldn’t change the cover. {error.message}</p>}
      {book.own_cover && (
        <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted">
          <span>Encrypted. Friends who have the whole diary see it too.</span>
          <span className="flex shrink-0 gap-1">
            <button className="btn btn-ghost py-1 text-xs" disabled={setOwn.isPending} onClick={() => fileRef.current?.click()}>
              Change
            </button>
            <button className="btn btn-ghost py-1 text-xs" disabled={setOwn.isPending} onClick={() => setOwn.mutate(null)}>
              Remove
            </button>
          </span>
        </div>
      )}
    </>
  )
}

function BackgroundTab() {
  const backdrop = usePrefs((s) => s.backdrop)
  const soften = usePrefs((s) => s.backdropSoften)
  const save = useUpdateSettings()
  const own = useOwnBackdrop()
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const softenTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const pick = (id: BackdropId) => {
    if (id === 'own' && !own) {
      fileRef.current?.click()
      return
    }
    save.mutate({ backdrop: id })
  }

  const upload = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    setError(null)
    try {
      await saveOwnBackdrop(file)
      save.mutate({ backdrop: 'own' })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That picture couldn’t be used.')
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  // The slider moves the picture live; the server copy is saved once you stop dragging.
  const setSoften = (v: number) => {
    usePrefs.getState().setBackdrop(usePrefs.getState().backdrop, v)
    clearTimeout(softenTimer.current)
    softenTimer.current = setTimeout(() => save.mutate({ backdrop_soften: v }), 400)
  }

  return (
    <>
      <p className="mb-3 text-xs text-muted">What’s behind your diary while you write. Only you see it.</p>
      <div role="radiogroup" aria-label="Background" className="grid max-h-[50vh] grid-cols-3 gap-2 overflow-y-auto p-1">
        {BACKDROPS.map((b) => {
          const image = b.id === 'own' ? own : b.image
          return (
            <button
              key={b.id}
              role="radio"
              aria-checked={backdrop === b.id}
              aria-label={`${b.name} background`}
              onClick={() => pick(b.id)}
              className={`rounded-xl p-1.5 text-center text-xs transition-colors hover:bg-bg2 ${
                backdrop === b.id ? 'bg-bg2 ring-2 ring-accent' : ''
              }`}
            >
              <span
                className={`grid aspect-[16/10] place-items-center overflow-hidden rounded-lg border border-border bg-cover bg-center text-lg text-muted ${
                  b.pixel ? '[image-rendering:pixelated]' : ''
                }`}
                style={
                  image
                    ? { backgroundImage: `url("${image}")` }
                    : b.id === 'theme'
                      ? { background: 'linear-gradient(135deg, var(--c-bg2), var(--c-bg))' }
                      : undefined
                }
                aria-hidden
              >
                {b.id === 'own' && !own ? '+' : ''}
              </span>
              <span className="mt-1 block truncate">{b.id === 'own' && busy ? 'Saving…' : b.name}</span>
            </button>
          )
        })}
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        aria-label="Choose your own background picture"
        onChange={(e) => void upload(e.target.files?.[0])}
      />
      {error && <p className="mt-2 text-xs text-accent">{error}</p>}

      <div className="mt-3 space-y-3 border-t border-border pt-3">
        <label className="flex items-center gap-3">
          <span className="w-16 shrink-0">Soften</span>
          <input
            type="range"
            min={0}
            max={80}
            step={5}
            value={soften}
            disabled={backdrop === 'theme'}
            onChange={(e) => setSoften(Number(e.target.value))}
            className="flex-1 accent-[var(--c-accent)]"
            aria-label="Soften the background"
          />
          <span className="w-9 text-right text-xs text-muted tabular-nums">{soften}%</span>
        </label>
        {own && (
          <div className="flex items-center justify-between gap-2 text-xs text-muted">
            <span>Your picture is kept on this device only.</span>
            <span className="flex gap-1">
              <button className="btn btn-ghost py-1 text-xs" onClick={() => fileRef.current?.click()}>
                Change
              </button>
              <button
                className="btn btn-ghost py-1 text-xs"
                onClick={() => {
                  void forgetOwnBackdrop()
                  if (backdrop === 'own') save.mutate({ backdrop: 'theme' })
                }}
              >
                Remove
              </button>
            </span>
          </div>
        )}
      </div>
    </>
  )
}
