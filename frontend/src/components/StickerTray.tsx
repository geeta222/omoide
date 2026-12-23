import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { api } from '../lib/api'
import { useKeys } from '../lib/keys'
import { PACK, packUrl, placeSticker, trayKey, useMyStickers, type StickerRow } from '../lib/stickers'
import { useBookUi } from '../store/bookUi'
import { StickerImage } from './StickerLayer'

type Tab = 'pack' | 'mine'

/**
 * The sticker button and its tray: the starter pack, your own stickers, and "Add a picture".
 * Tapping a sticker sticks it on the page you're on.
 */
export function StickerTray({ pageId, disabled }: { pageId: string | null; disabled: boolean }) {
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<Tab>('pack')
  const [error, setError] = useState<string | null>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const hasKeys = useKeys((s) => s.status === 'ready')
  const mine = useMyStickers(open && tab === 'mine' && hasKeys)
  const qc = useQueryClient()

  useEffect(() => {
    if (!open) return
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    const outside = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('keydown', esc)
    document.addEventListener('pointerdown', outside)
    return () => {
      document.removeEventListener('keydown', esc)
      document.removeEventListener('pointerdown', outside)
    }
  }, [open])

  const stick = (place: () => boolean) => {
    if (!pageId) return
    if (place()) setOpen(false)
    else setError('This page isn’t ready for stickers yet.')
  }

  const fromTray = async (row: StickerRow) => {
    if (!pageId) return
    try {
      const key = await trayKey(row)
      stick(() => placeSticker(pageId, { img: row.id, key }, row.height / row.width))
    } catch {
      setError('This sticker couldn’t be opened on this device.')
    }
  }

  const removeFromTray = async (row: StickerRow) => {
    await api(`/stickers/${row.id}`, { method: 'DELETE' })
    void qc.invalidateQueries({ queryKey: ['stickers'] })
  }

  return (
    <div ref={boxRef} className="sticker-tray relative flex items-center">
      <button
        className={`glass flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm transition-colors hover:bg-bg2 ${open ? 'ring-2 ring-accent' : ''}`}
        aria-label="Stickers"
        aria-expanded={open}
        aria-haspopup="dialog"
        disabled={disabled}
        title={disabled ? 'You can only look at this page' : 'Stickers'}
        onClick={() => {
          setError(null)
          setOpen((o) => !o)
        }}
      >
        <img src={packUrl('glass-heart')} alt="" className="h-4 w-4" aria-hidden />
        <span className="hidden sm:inline">Stickers</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Stickers"
          className="rise absolute bottom-full left-0 z-40 mb-2 w-[min(22rem,calc(100vw-1.5rem))] rounded-2xl border border-border bg-paper p-3 shadow-xl"
        >
          <div role="tablist" aria-label="Sticker collections" className="mb-3 flex gap-1 rounded-full bg-bg2 p-1">
            {(
              [
                ['pack', 'Starter pack'],
                ['mine', 'My stickers'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={`flex-1 rounded-full px-3 py-1 text-sm transition-colors ${tab === id ? 'bg-paper shadow-sm' : 'text-muted'}`}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === 'pack' && (
            <div className="grid max-h-64 grid-cols-4 gap-2 overflow-y-auto p-0.5">
              {PACK.map((p) => (
                <button
                  key={p.id}
                  className="sticker-pick"
                  aria-label={`${p.label} sticker`}
                  title={p.label}
                  onClick={() => pageId && stick(() => placeSticker(pageId, { pack: p.id }, 1))}
                >
                  <img src={packUrl(p.id)} alt="" />
                </button>
              ))}
            </div>
          )}

          {tab === 'mine' &&
            (!hasKeys ? (
              <p className="text-sm text-muted">Your own stickers need this device to have your keys. Link it to another device first.</p>
            ) : mine.isLoading ? (
              <p className="text-sm text-muted">Opening your stickers…</p>
            ) : mine.isError ? (
              <p className="text-sm text-muted">Your stickers couldn’t be loaded. Check your connection.</p>
            ) : !mine.data?.length ? (
              <p className="text-sm text-muted">Pictures you turn into stickers are kept here, to use again.</p>
            ) : (
              <div className="grid max-h-64 grid-cols-4 gap-2 overflow-y-auto p-0.5">
                {mine.data.map((row) => (
                  <MyStickerButton key={row.id} row={row} onPick={() => void fromTray(row)} onRemove={() => void removeFromTray(row)} />
                ))}
              </div>
            ))}

          <div className="mt-3 border-t border-border pt-3">
            <button className="btn btn-primary w-full" onClick={() => fileRef.current?.click()} disabled={!hasKeys}>
              Make a sticker from a picture…
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              aria-label="Choose a picture to make a sticker"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (!file || !pageId) return
                setOpen(false)
                useBookUi.getState().setCutout({ file, pageId })
              }}
            />
            <p className="mt-2 text-xs text-muted">Or copy a picture anywhere (like Pinterest) and paste it on the page with Ctrl+V.</p>
            {error && (
              <p className="mt-2 text-xs text-accent" role="alert">
                {error}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function MyStickerButton({ row, onPick, onRemove }: { row: StickerRow; onPick: () => void; onRemove: () => void }) {
  const [key, setKey] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    trayKey(row)
      .then((k) => live && setKey(k))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [row])
  return (
    <div className="group relative">
      <button className="sticker-pick" aria-label="Your sticker" onClick={onPick} disabled={!key}>
        {key ? <StickerImage src={{ img: row.id, key }} /> : <span className="sticker-loading" />}
      </button>
      <button
        className="absolute -top-1 -right-1 hidden h-5 w-5 place-items-center rounded-full bg-paper text-xs shadow group-hover:grid group-focus-within:grid"
        aria-label="Remove from my stickers"
        title="Remove from my stickers (pages that use it keep it)"
        onClick={onRemove}
      >
        ×
      </button>
    </div>
  )
}
