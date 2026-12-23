import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type * as Y from 'yjs'
import { usePageDoc } from '../lib/hooks'
import { linkUndo, LOCAL_INK, newId, newUndoStep, UNIT } from '../lib/ink'
import { peekPageDoc } from '../lib/pageDocs'
import { facing } from '../lib/spread'
import {
  isPlaced,
  MAX_WIDTH,
  MIN_WIDTH,
  PACK,
  stickerMap,
  stickerUrl,
  topZ,
  type Placed,
  type StickerSrc,
} from '../lib/stickers'
import { useBookUi } from '../store/bookUi'

/** How often a sticker being dragged is sent to friends (the final spot is always sent). */
const LIVE_MS = 120

function useStickers(doc: Y.Doc) {
  const [items, setItems] = useState<[string, Placed][]>([])
  useEffect(() => {
    const map = stickerMap(doc)
    const read = () => {
      const out: [string, Placed][] = []
      map.forEach((p, id) => isPlaced(p) && out.push([id, p]))
      out.sort((a, b) => a[1].z - b[1].z)
      setItems(out)
    }
    read()
    map.observe(read)
    return () => map.unobserve(read)
  }, [doc])
  return items
}

type Gesture =
  | { kind: 'move'; id: string; start: Placed; px: number; py: number }
  | { kind: 'turn'; id: string; start: Placed; cx: number; cy: number; dist: number; angle: number }

/**
 * Stickers on one page, between the writing and the drawing. Tap one to pick it up: drag to
 * move, drag the round handle to resize and turn, or use the buttons to bring it to the
 * front or peel it off.
 */
export function StickerLayer({ doc, pageId, canEdit }: { doc: Y.Doc; pageId: string; canEdit: boolean }) {
  const items = useStickers(doc)
  const layerRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const drawing = useBookUi((s) => s.drawTool !== null || s.laserOn)
  const selected = useBookUi((s) => {
    const sel = s.selectedSticker
    return sel?.startsWith(`${pageId}/`) ? sel.slice(pageId.length + 1) : null
  })
  const select = useBookUi((s) => s.setSelectedSticker)
  const [moving, setMoving] = useState<{ id: string; p: Placed } | null>(null)
  const gesture = useRef<Gesture | null>(null)
  const lastSent = useRef(0)
  const interactive = canEdit && !drawing

  useEffect(() => {
    const el = layerRef.current
    if (!el) return
    const fit = () => setWidth(el.clientWidth)
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Tapping anywhere else puts the sticker down.
  useEffect(() => {
    if (!selected) return
    const away = (e: PointerEvent) => {
      const t = e.target as Element
      if (!t.closest?.(`[data-sticker-page="${pageId}"]`) && !t.closest?.('.sticker-tray') && !t.closest?.('.tool-blind')) select(null)
    }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [selected, pageId, select])

  // A sticker that vanished (a friend peeled it off, or undo) can't stay selected.
  useEffect(() => {
    if (selected && !items.some(([id]) => id === selected)) select(null)
  }, [items, selected, select])

  if (!canEdit && !items.length) return <div ref={layerRef} className="sticker-layer" aria-hidden />

  const save = (id: string, p: Placed, final: boolean) => {
    const now = performance.now()
    if (!final && now - lastSent.current < LIVE_MS) return
    lastSent.current = now
    doc.transact(() => stickerMap(doc).set(id, p), LOCAL_INK)
  }
  const remove = (id: string) => {
    newUndoStep(doc)
    doc.transact(() => stickerMap(doc).delete(id), LOCAL_INK)
    select(null)
  }
  const toFront = (id: string, p: Placed) => {
    newUndoStep(doc)
    save(id, { ...p, z: topZ(doc) }, true)
  }

  const onMove = (e: React.PointerEvent) => {
    const g = gesture.current
    if (!g || !width) return
    let p: Placed
    if (g.kind === 'move') {
      const dx = ((e.clientX - g.px) / width) * UNIT
      const dy = ((e.clientY - g.py) / width) * UNIT
      const h = layerRef.current ? (layerRef.current.clientHeight / width) * UNIT : UNIT * 1.3
      // Keep at least a corner on the book, so a sticker can't be lost off the edge. With a
      // facing page it can go across the middle onto that page.
      const other = facing(pageId)
      const lo = (other?.side === 'left' ? -UNIT : 0) - g.start.w * 0.35
      const hi = (other?.side === 'right' ? 2 * UNIT : UNIT) + g.start.w * 0.35
      p = {
        ...g.start,
        x: Math.round(Math.min(hi, Math.max(lo, g.start.x + dx))),
        y: Math.round(Math.min(h + 300, Math.max(-300, g.start.y + dy))),
      }
    } else {
      const dist = Math.hypot(e.clientX - g.cx, e.clientY - g.cy)
      const angle = (Math.atan2(e.clientY - g.cy, e.clientX - g.cx) * 180) / Math.PI
      let r = g.start.r + angle - g.angle
      r = ((((r + 180) % 360) + 360) % 360) - 180
      if (Math.abs(r) < 4) r = 0 // easy to set straight again
      const w = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, (g.start.w * dist) / Math.max(1, g.dist)))
      p = { ...g.start, w: Math.round(w), r: Math.round(r) }
    }
    setMoving({ id: g.id, p })
    useBookUi.setState({ dragSticker: { pageId, id: g.id, p } })
    save(g.id, p, false)
  }
  const onUp = () => {
    const g = gesture.current
    gesture.current = null
    useBookUi.setState({ dragSticker: null })
    if (g && moving?.id === g.id) drop(g.id, moving.p)
    setMoving(null)
  }

  /** Put a sticker down: on the facing page if most of it is over there. */
  const drop = (id: string, p: Placed) => {
    const other = facing(pageId)
    const over = other && ((other.side === 'right' && p.x > UNIT) || (other.side === 'left' && p.x < 0))
    const entry = over ? peekPageDoc(other.id) : undefined
    if (!over || !entry || entry.status !== 'ready' || entry.role === 'read' || entry.closed) {
      // Stays on this page (the facing page is read only, or it never went over).
      save(id, { ...p, x: Math.round(Math.min(UNIT + p.w * 0.35, Math.max(-p.w * 0.35, p.x))) }, true)
      return
    }
    const target = entry.doc
    const moved: Placed = { ...p, x: p.x + (other.side === 'right' ? -UNIT : UNIT), z: topZ(target) }
    const newKey = newId()
    newUndoStep(target)
    target.transact(() => stickerMap(target).set(newKey, moved), LOCAL_INK)
    doc.transact(() => stickerMap(doc).delete(id), LOCAL_INK)
    linkUndo([doc, target]) // undo puts it back on this page in one go
    select(`${other.id}/${newKey}`)
  }

  return (
    <div
      ref={layerRef}
      className={`sticker-layer ${interactive ? 'is-live' : ''}`}
      data-sticker-page={pageId}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
    >
      {width > 0 && <FacingStickers pageId={pageId} width={width} />}
      {width > 0 &&
        items.map(([id, stored]) => {
          const p = moving?.id === id ? moving.p : stored
          const w = (p.w / UNIT) * width
          const h = (w * p.a) / 1000
          const isSel = selected === id && interactive
          const style = {
            left: (p.x / UNIT) * width - w / 2,
            top: (p.y / UNIT) * width - h / 2,
            width: w,
            height: h,
            transform: `rotate(${p.r}deg)`,
            zIndex: isSel ? 1000 : undefined,
          } as CSSProperties
          return (
            <div
              key={id}
              className={`sticker ${isSel ? 'is-selected' : ''} ${moving?.id === id ? 'is-moving' : ''}`}
              style={style}
              data-testid="sticker"
              role={interactive ? 'button' : 'img'}
              tabIndex={interactive ? 0 : undefined}
              aria-label={labelOf(p.s)}
              aria-pressed={interactive ? isSel : undefined}
              onPointerDown={(e) => {
                if (!interactive || e.button !== 0) return
                e.preventDefault()
                e.stopPropagation()
                select(`${pageId}/${id}`)
                layerRef.current?.setPointerCapture(e.pointerId)
                newUndoStep(doc) // one drag = one undo
                gesture.current = { kind: 'move', id, start: stored, px: e.clientX, py: e.clientY }
              }}
              onKeyDown={(e) => {
                if (!interactive) return
                const nudge = e.shiftKey ? 200 : 40
                const moves: Record<string, [number, number]> = {
                  ArrowLeft: [-nudge, 0],
                  ArrowRight: [nudge, 0],
                  ArrowUp: [0, -nudge],
                  ArrowDown: [0, nudge],
                }
                if (e.key === 'Delete' || e.key === 'Backspace') remove(id)
                else if (e.key === 'Escape') select(null)
                else if (moves[e.key]) {
                  newUndoStep(doc)
                  save(id, { ...stored, x: stored.x + moves[e.key][0], y: stored.y + moves[e.key][1] }, true)
                }
                else if (e.key === 'Enter' || e.key === ' ') select(isSel ? null : `${pageId}/${id}`)
                else return
                e.preventDefault()
                e.stopPropagation() // arrows here move the sticker, not the page
              }}
            >
              <StickerImage src={p.s} />
              {isSel && (
                <>
                  <button
                    className="sticker-btn sticker-peel"
                    aria-label="Peel off sticker"
                    title="Peel off"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => remove(id)}
                  >
                    ×
                  </button>
                  <button
                    className="sticker-btn sticker-front"
                    aria-label="Bring sticker to front"
                    title="Bring to front"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => toFront(id, stored)}
                  >
                    ⇧
                  </button>
                  <span
                    className="sticker-btn sticker-turn"
                    aria-hidden
                    title="Drag to resize and turn"
                    data-testid="sticker-turn"
                    onPointerDown={(e) => {
                      if (e.button !== 0) return
                      e.preventDefault()
                      e.stopPropagation()
                      const box = e.currentTarget.parentElement!.getBoundingClientRect()
                      const cx = box.left + box.width / 2
                      const cy = box.top + box.height / 2
                      layerRef.current?.setPointerCapture(e.pointerId)
                      newUndoStep(doc)
                      gesture.current = {
                        kind: 'turn',
                        id,
                        start: stored,
                        cx,
                        cy,
                        dist: Math.hypot(e.clientX - cx, e.clientY - cy),
                        angle: (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI,
                      }
                    }}
                  >
                    ↻
                  </span>
                </>
              )}
            </div>
          )
        })}
    </div>
  )
}

/**
 * Stickers on the facing page that reach across the middle of the book: their part that's
 * over this page is drawn here (looked at only; they belong to the other page).
 */
function FacingStickers({ pageId, width }: { pageId: string; width: number }) {
  const spread = useBookUi((s) => s.spread)
  const other = spread.length === 2 && spread.includes(pageId) ? facing(pageId) : null
  if (!other) return null
  return <Overhang facingId={other.id} side={other.side} width={width} />
}

function Overhang({ facingId, side, width }: { facingId: string; side: 'left' | 'right'; width: number }) {
  const { doc, status } = usePageDoc(facingId)
  const items = useStickers(doc)
  const drag = useBookUi((s) => (s.dragSticker?.pageId === facingId ? s.dragSticker : null))
  if (status !== 'ready') return null
  const shift = side === 'right' ? UNIT : -UNIT
  const fold = side === 'right' ? UNIT : 0
  return (
    <>
      {items.map(([id, stored]) => {
        const p = drag?.id === id ? drag.p : stored
        const x = p.x + shift
        const h = (p.w * p.a) / 1000
        if (Math.abs(x - fold) > Math.hypot(p.w, h) / 2) return null // nowhere near this page
        const w = (p.w / UNIT) * width
        const style: CSSProperties = {
          left: (x / UNIT) * width - w / 2,
          top: (p.y / UNIT) * width - (w * p.a) / 1000 / 2,
          width: w,
          height: (w * p.a) / 1000,
          transform: `rotate(${p.r}deg)`,
          zIndex: drag?.id === id ? 1000 : undefined,
        }
        return (
          <div key={`over-${id}`} className="sticker sticker-overhang" style={style} aria-hidden>
            <StickerImage src={p.s} />
          </div>
        )
      })}
    </>
  )
}

function labelOf(src: StickerSrc): string {
  if ('pack' in src) return `${PACK.find((p) => p.id === src.pack)?.label ?? 'A'} sticker`
  return 'Picture sticker'
}

/** The picture of a sticker. Your own pictures are downloaded and decrypted first. */
export function StickerImage({ src }: { src: StickerSrc }) {
  const id = 'pack' in src ? `pack:${src.pack}` : `${src.img}:${src.key}`
  const [state, setState] = useState<{ id: string; url: string | null; failed: boolean }>({ id, url: null, failed: false })
  useEffect(() => {
    let live = true
    stickerUrl(src)
      .then((url) => live && setState({ id, url, failed: false }))
      .catch(() => live && setState({ id, url: null, failed: true }))
    return () => {
      live = false
    }
    // `id` stands for `src` (a new object on every render).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])
  const current = state.id === id ? state : { url: null, failed: false }
  if (current.failed) return <span className="sticker-missing" title="This sticker couldn’t be loaded" />
  if (!current.url) return <span className="sticker-loading" />
  return <img src={current.url} alt="" draggable={false} />
}
