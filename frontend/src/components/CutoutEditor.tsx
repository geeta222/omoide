import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  autoMask,
  brush,
  cutOut,
  fullMask,
  hasTransparency,
  keptShare,
  lassoMask,
  trimBox,
  type Mask,
  type Pixels,
} from '../lib/cutout'
import { encodePicture, placeSticker, readPicture, uploadSticker } from '../lib/stickers'
import { useBookUi } from '../store/bookUi'

type Tool = 'lasso' | 'erase' | 'restore'

/** How see-through the parts you cut away are shown (so you can see what Restore brings back). */
const GHOST = 0.16

/**
 * Turn a picture into a sticker. The background is removed automatically when it's plain;
 * then you can tidy up by hand: draw around what you want (lasso), rub out (eraser) or bring
 * back (restore). Everything happens on this device.
 */
export function CutoutEditor() {
  const job = useBookUi((s) => s.cutout)
  if (!job) return null
  return <Editor key={`${job.pageId}:${job.file.size}:${job.file.type}`} file={job.file} pageId={job.pageId} />
}

function Editor({ file, pageId }: { file: Blob; pageId: string }) {
  const close = useCallback(() => useBookUi.getState().setCutout(null), [])
  const qc = useQueryClient()
  const [px, setPx] = useState<Pixels | null>(null)
  const mask = useRef<Mask | null>(null)
  const history = useRef<Mask[]>([])
  const [, setVersion] = useState(0)
  const [tool, setTool] = useState<Tool>('lasso')
  const [brushSize, setBrushSize] = useState(4) // % of the picture's longest side
  const [note, setNote] = useState<string>('Opening the picture…')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [lasso, setLasso] = useState<[number, number][] | null>(null)
  const [cursor, setCursor] = useState<[number, number] | null>(null)
  const last = useRef<[number, number] | null>(null)

  const changed = () => setVersion((v) => v + 1)
  const remember = () => {
    if (!mask.current) return
    history.current.push(mask.current.slice())
    if (history.current.length > 25) history.current.shift()
  }

  const runAuto = useCallback((img: Pixels, first: boolean) => {
    if (hasTransparency(img)) {
      mask.current = fullMask(img.width, img.height)
      setNote('This picture is already cut out. Tidy it up if you like.')
      return
    }
    const auto = autoMask(img)
    if (auto && keptShare(auto) > 0.02) {
      mask.current = auto
      setNote('Background removed. Tidy it up with the tools below if you like.')
    } else {
      if (first) mask.current = fullMask(img.width, img.height)
      setNote('No plain background to remove automatically. Draw around what you want with the lasso.')
    }
  }, [])

  // Read the picture, then try the automatic cut-out.
  useEffect(() => {
    let live = true
    readPicture(file)
      .then((img) => {
        if (!live) return
        runAuto(img, true)
        setPx(img)
      })
      .catch((err: Error) => live && setError(err.message))
    return () => {
      live = false
    }
  }, [file, runAuto])

  // Draw the picture with the mask applied (cut parts faint).
  useEffect(() => {
    const canvas = canvasRef.current
    const m = mask.current
    if (!canvas || !px || !m) return
    const frame = requestAnimationFrame(() => {
      const out = new ImageData(px.width, px.height)
      const d = out.data
      const s = px.data
      for (let p = 0, i = 0; p < m.length; p++, i += 4) {
        d[i] = s[i]
        d[i + 1] = s[i + 1]
        d[i + 2] = s[i + 2]
        d[i + 3] = (s[i + 3] * (m[p] + (255 - m[p]) * GHOST)) / 255
      }
      canvas.getContext('2d')!.putImageData(out, 0, 0)
    })
    return () => cancelAnimationFrame(frame)
  })

  // Esc closes without making a sticker.
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && !busy && close()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [busy, close])

  const at = (e: React.PointerEvent): [number, number] => {
    const box = canvasRef.current!.getBoundingClientRect()
    return [((e.clientX - box.left) * px!.width) / box.width, ((e.clientY - box.top) * px!.height) / box.height]
  }
  const radius = px ? (Math.max(px.width, px.height) * brushSize) / 100 : 10

  const finish = async () => {
    const m = mask.current
    if (!px || !m) return
    const box = trimBox(m, px.width, px.height)
    if (!box) {
      setError('Nothing is left of the picture. Bring some back with Restore, or start over.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const cut = cutOut(px, m, box)
      const blob = await encodePicture(cut)
      const src = await uploadSticker(blob, cut.width, cut.height)
      void qc.invalidateQueries({ queryKey: ['stickers'] })
      if (!placeSticker(pageId, src, cut.height / cut.width)) {
        setError('Saved to My stickers, but this page can’t take it right now.')
        setBusy(false)
        return
      }
      close()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The sticker couldn’t be saved.')
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-3" onPointerDown={(e) => e.target === e.currentTarget && !busy && close()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Make a sticker"
        className="rise flex max-h-[96dvh] w-[min(40rem,100%)] flex-col gap-3 rounded-2xl bg-paper p-4 shadow-2xl"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-heading text-2xl">Make a sticker</h2>
          <button className="btn btn-ghost px-2.5 py-1" onClick={close} disabled={busy} aria-label="Cancel">
            ✕
          </button>
        </div>
        <p className="text-sm text-muted" aria-live="polite">
          {note}
        </p>

        <div className="cutout-stage relative grid min-h-0 flex-1 place-items-center overflow-hidden rounded-xl">
          {px ? (
            <div className="relative">
              <canvas
                ref={canvasRef}
                width={px.width}
                height={px.height}
                className="cutout-canvas block max-h-[55dvh] max-w-full touch-none"
                data-testid="cutout-canvas"
                style={{ cursor: tool === 'lasso' ? 'crosshair' : 'none' }}
                onPointerDown={(e) => {
                  if (e.button !== 0 || busy) return
                  e.currentTarget.setPointerCapture(e.pointerId)
                  const p = at(e)
                  remember()
                  if (tool === 'lasso') setLasso([p])
                  else {
                    last.current = p
                    brush(mask.current!, px.width, px.height, p[0], p[1], p[0], p[1], radius, tool === 'restore')
                    changed()
                  }
                }}
                onPointerMove={(e) => {
                  const p = at(e)
                  setCursor(p)
                  if (tool === 'lasso') {
                    if (lasso) setLasso([...lasso, p])
                  } else if (last.current && e.buttons & 1) {
                    const [x0, y0] = last.current
                    brush(mask.current!, px.width, px.height, x0, y0, p[0], p[1], radius, tool === 'restore')
                    last.current = p
                    changed()
                  }
                }}
                onPointerUp={() => {
                  last.current = null
                  if (lasso) {
                    if (lasso.length > 2) mask.current = lassoMask(mask.current!, px.width, px.height, lasso)
                    else history.current.pop() // a tap, not a lasso
                    setLasso(null)
                    changed()
                  }
                }}
                onPointerLeave={() => setCursor(null)}
              />
              <svg
                className="pointer-events-none absolute inset-0 h-full w-full"
                viewBox={`0 0 ${px.width} ${px.height}`}
                preserveAspectRatio="none"
                aria-hidden
              >
                {lasso && (
                  <polyline
                    points={lasso.map((p) => p.join(',')).join(' ')}
                    className="cutout-lasso"
                    vectorEffect="non-scaling-stroke"
                  />
                )}
                {cursor && tool !== 'lasso' && (
                  <circle cx={cursor[0]} cy={cursor[1]} r={radius} className="cutout-brush" vectorEffect="non-scaling-stroke" />
                )}
              </svg>
            </div>
          ) : (
            !error && <p className="p-10 text-sm text-muted">Opening the picture…</p>
          )}
        </div>

        {px && (
          <div className="flex flex-wrap items-center gap-2">
            <div role="radiogroup" aria-label="Cut-out tool" className="flex gap-1 rounded-full bg-bg2 p-1">
              {(
                [
                  ['lasso', 'Lasso', 'Draw around what you want to keep'],
                  ['erase', 'Erase', 'Rub out parts you don’t want'],
                  ['restore', 'Restore', 'Bring back parts that were cut'],
                ] as const
              ).map(([id, label, hint]) => (
                <button
                  key={id}
                  role="radio"
                  aria-checked={tool === id}
                  title={hint}
                  onClick={() => setTool(id)}
                  className={`rounded-full px-3 py-1 text-sm transition-colors ${tool === id ? 'bg-accent text-accent-ink' : ''}`}
                >
                  {label}
                </button>
              ))}
            </div>
            {tool !== 'lasso' && (
              <label className="flex items-center gap-2 text-sm">
                <span className="text-muted">Brush</span>
                <input
                  type="range"
                  min={1}
                  max={12}
                  value={brushSize}
                  onChange={(e) => setBrushSize(Number(e.target.value))}
                  aria-label="Brush size"
                  className="w-24 accent-[var(--c-accent)]"
                />
              </label>
            )}
            <span className="flex-1" />
            <button
              className="btn btn-ghost px-3 py-1"
              onClick={() => {
                const prev = history.current.pop()
                if (prev) {
                  mask.current = prev
                  changed()
                }
              }}
              disabled={!history.current.length || busy}
            >
              Undo
            </button>
            <button
              className="btn btn-ghost px-3 py-1"
              onClick={() => {
                remember()
                runAuto(px, false)
                changed()
              }}
              disabled={busy}
              title="Remove a plain background automatically"
            >
              Auto
            </button>
            <button
              className="btn btn-ghost px-3 py-1"
              onClick={() => {
                remember()
                mask.current = fullMask(px.width, px.height)
                setNote('The whole picture is back.')
                changed()
              }}
              disabled={busy}
            >
              Start over
            </button>
          </div>
        )}

        {error && (
          <p className="text-sm text-accent" role="alert">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button className="btn btn-ghost" onClick={close} disabled={busy}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={() => void finish()} disabled={!px || busy}>
            {busy ? 'Saving…' : 'Add sticker'}
          </button>
        </div>
      </div>
    </div>
  )
}
