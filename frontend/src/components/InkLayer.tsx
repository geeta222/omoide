import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type * as Y from 'yjs'
import {
  INK_SIZES,
  inkMap,
  isStroke,
  linkUndo,
  LOCAL_INK,
  makeStroke,
  MAX_STROKES,
  newId,
  newUndoStep,
  pointsOf,
  strokeHit,
  strokePath,
  type Stroke,
} from '../lib/ink'
import { perfectShape } from '../lib/shapes'
import { getLocalUser, peekPageDoc } from '../lib/pageDocs'
import { foldBetween, spotAt } from '../lib/spread'
import { useBookUi } from '../store/bookUi'
import { usePrefs } from '../store/prefs'

/** The drawing is laid out 1000 units across, whatever size the page is shown at. */
const VIEW = 1000
/** How close (in page widths) the eraser must come to a line to rub it out. */
const ERASER_REACH = 0.018

/** Every stroke on the page, kept in step with the page's Yjs document. */
function useStrokes(doc: Y.Doc) {
  const [strokes, setStrokes] = useState<[string, Stroke][]>([])
  useEffect(() => {
    const ink = inkMap(doc)
    const read = () => {
      const out: [string, Stroke][] = []
      ink.forEach((s, id) => isStroke(s) && out.push([id, s]))
      setStrokes(out)
    }
    read()
    ink.observe(read)
    return () => ink.unobserve(read)
  }, [doc])
  return strokes
}

/**
 * Pen and highlighter lines on one page, above the writing. With a drawing tool in hand
 * (on a page you may write on), pressing on the page draws or rubs out instead of placing the
 * cursor. A line can run across the middle of the book onto the facing page: while you draw
 * it's shown over the whole spread (SpreadInk), and when you let go each page keeps its part.
 */
export function InkLayer({ doc, pageId, canEdit }: { doc: Y.Doc; pageId: string; canEdit: boolean }) {
  const strokes = useStrokes(doc)
  const tool = useBookUi((s) => (canEdit ? s.drawTool : null))
  const color = usePrefs((s) => s.inkColor)
  const sizeId = usePrefs((s) => s.inkSize)
  const svgRef = useRef<SVGSVGElement>(null)
  const [height, setHeight] = useState(VIEW * 1.2)
  /** The line being drawn, in screen pixels: [x, y, pressure]. */
  const points = useRef<number[][] | null>(null)
  /** Pages the eraser has been on during this swipe (each gets one undo step). */
  const swiped = useRef(new Set<Y.Doc>())

  // Keep the drawing's coordinate box the same shape as the page.
  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    const fit = () => svg.clientWidth && setHeight((VIEW * svg.clientHeight) / svg.clientWidth)
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(svg)
    return () => ro.disconnect()
  }, [])

  // A path per stroke, worked out once: strokes never change after they're drawn.
  const cache = useRef(new Map<string, string>())
  const paths = useMemo(() => {
    const keep = new Map<string, string>()
    const out = strokes.map(([id, s]) => {
      const d = cache.current.get(id) ?? strokePath(pointsOf(s), s.w, !!s.m, VIEW)
      keep.set(id, d)
      return { id, d, s }
    })
    cache.current = keep
    return out
  }, [strokes])

  const size = INK_SIZES.find((s) => s.id === sizeId) ?? INK_SIZES[1]
  const marker = tool === 'marker'
  const width = marker ? size.marker : size.pen

  const showLive = () => {
    const box = svgRef.current?.getBoundingClientRect()
    if (!points.current || !box) return
    useBookUi.setState({ liveInk: { points: points.current.slice(), color, width, marker, pageWidth: box.width } })
  }

  /** Rub out whatever line is under this spot on screen, on this page or the facing one. */
  const eraseAt = (clientX: number, clientY: number) => {
    const spot = spotAt(pageId, clientX, clientY, '.ink-layer')
    useBookUi.setState({
      eraserAt: { x: clientX, y: clientY, r: ERASER_REACH * (spot?.box.width ?? 0), color },
    })
    const target = spot && writableDoc(spot.pageId, pageId, doc)
    if (!target) return
    if (!swiped.current.has(target)) {
      swiped.current.add(target)
      newUndoStep(target) // one swipe of the eraser = one undo (per page)
    }
    const ink = inkMap(target)
    const hit: string[] = []
    ink.forEach((s, id) => isStroke(s) && strokeHit(s, spot.x, spot.y, ERASER_REACH) && hit.push(id))
    if (hit.length) target.transact(() => hit.forEach((id) => ink.delete(id)), LOCAL_INK)
  }

  const finish = () => {
    const drawn = points.current
    points.current = null
    swiped.current.clear()
    if (!drawn) return
    useBookUi.setState({ liveInk: null })
    // A line, rectangle, triangle, circle or oval becomes a perfect one; anything else stays as drawn.
    // Pen points are screen pixels: shapes are judged in page widths, so the same shape snaps
    // the same way however big the book is shown. (Before the split at the fold, so a shape
    // drawn across both pages is still one shape.)
    const pagePx = svgRef.current?.getBoundingClientRect().width || 0
    const perfect = pagePx ? perfectShape(drawn.map(([x, y, p]) => [x / pagePx, y / pagePx, p])) : null
    const pts = perfect ? perfect.map(([x, y, p]) => [x * pagePx, y * pagePx, p]) : drawn
    const docs: Y.Doc[] = []
    for (const part of splitAtFold(pageId, pts)) {
      const target = writableDoc(part.pageId, pageId, doc)
      if (!target) continue // the facing page is read only: that part of the line isn't kept
      const ink = inkMap(target)
      if (ink.size >= MAX_STROKES) {
        useBookUi.getState().showNotice(part.pageId, 'This page has all the drawing it can hold')
        continue
      }
      const stroke = makeStroke(part.points, color, width, marker, getLocalUser()?.id ?? '', !!perfect)
      if (!stroke) continue
      newUndoStep(target)
      target.transact(() => ink.set(newId(), stroke), LOCAL_INK)
      docs.push(target)
    }
    linkUndo(docs)
  }

  return (
    <svg
      ref={svgRef}
      className={`ink-layer ${tool ? 'is-on' : ''} ${tool === 'eraser' ? 'is-eraser' : ''}`}
      viewBox={`0 0 ${VIEW} ${height}`}
      preserveAspectRatio="xMinYMin meet"
      data-testid="ink-layer"
      aria-label={strokes.length ? `Drawing: ${strokes.length} ${strokes.length === 1 ? 'line' : 'lines'}` : undefined}
      role={strokes.length ? 'img' : undefined}
      onPointerDown={(e) => {
        if (!tool || e.button !== 0) return
        e.preventDefault()
        // Keep getting the pointer when it crosses onto the facing page.
        e.currentTarget.setPointerCapture(e.pointerId)
        if (tool === 'eraser') {
          swiped.current.clear()
          eraseAt(e.clientX, e.clientY)
          return
        }
        points.current = [[e.clientX, e.clientY, e.pointerType === 'pen' ? e.pressure || 0.5 : 0.5]]
        showLive()
      }}
      onPointerMove={(e) => {
        if (!tool) return
        if (tool === 'eraser') {
          if (e.buttons & 1) eraseAt(e.clientX, e.clientY)
          else {
            const box = e.currentTarget.getBoundingClientRect()
            useBookUi.setState({ eraserAt: { x: e.clientX, y: e.clientY, r: ERASER_REACH * box.width, color } })
          }
          return
        }
        if (!points.current) return
        // Fast moves are grouped by the browser: use every point for a smooth line.
        const events = e.nativeEvent.getCoalescedEvents?.() ?? []
        for (const ev of events.length ? events : [e.nativeEvent]) {
          points.current.push([ev.clientX, ev.clientY, e.pointerType === 'pen' ? ev.pressure || 0.5 : 0.5])
        }
        showLive()
      }}
      onPointerUp={finish}
      onPointerCancel={finish}
      onPointerLeave={() => useBookUi.setState({ eraserAt: null })}
    >
      {paths.map(({ id, d, s }) => (
        <path key={id} d={d} fill={s.c} className={s.m ? 'ink-marker' : undefined} />
      ))}
    </svg>
  )
}

/** This page's doc, or the facing page's if you may draw on it there. */
function writableDoc(targetId: string, ownId: string, ownDoc: Y.Doc): Y.Doc | null {
  if (targetId === ownId) return ownDoc
  const e = peekPageDoc(targetId)
  return e && e.status === 'ready' && e.role !== 'read' && !e.closed ? e.doc : null
}

/**
 * Cut a line drawn on screen into a piece per page, in each page's own units. Where it
 * crosses the fold, both pieces get the exact crossing point, so they meet seamlessly.
 */
export function splitAtFold(pageId: string, pts: number[][]): { pageId: string; points: number[][] }[] {
  const parts: { pageId: string; box: DOMRect; points: number[][] }[] = []
  let prev: { p: number[]; box: DOMRect } | null = null
  const local = (box: DOMRect, x: number, y: number, pr: number) => [(x - box.left) / box.width, (y - box.top) / box.width, pr]
  for (const p of pts) {
    const spot = spotAt(pageId, p[0], p[1], '.ink-layer')
    if (!spot) continue
    let cur = parts[parts.length - 1]
    if (!cur || cur.pageId !== spot.pageId) {
      const next = { pageId: spot.pageId, box: spot.box, points: [] as number[][] }
      if (cur && prev) {
        const fold = foldBetween(prev.box, spot.box)
        const t = p[0] === prev.p[0] ? 0 : (fold - prev.p[0]) / (p[0] - prev.p[0])
        const y = prev.p[1] + t * (p[1] - prev.p[1])
        const pr = prev.p[2] + t * (p[2] - prev.p[2])
        cur.points.push(local(cur.box, fold, y, pr))
        next.points.push(local(next.box, fold, y, pr))
      }
      parts.push(next)
      cur = next
    }
    cur.points.push([spot.x, spot.y, p[2]])
    prev = { p, box: spot.box }
  }
  return parts
}

/**
 * The line being drawn and the eraser, over the whole open book (both pages), so a line can
 * run across the middle. Positions come in screen pixels.
 */
export function SpreadInk() {
  const live = useBookUi((s) => s.liveInk)
  const eraser = useBookUi((s) => (s.drawTool === 'eraser' ? s.eraserAt : null))
  const ref = useRef<SVGSVGElement>(null)
  const box = ref.current?.getBoundingClientRect()
  return (
    <svg ref={ref} className="spread-ink" aria-hidden viewBox={box ? `0 0 ${box.width} ${box.height}` : undefined}>
      {box && live && (
        <path
          d={strokePath(
            live.points.map(([x, y, p]) => [(x - box.left) / live.pageWidth, (y - box.top) / live.pageWidth, p]),
            live.width,
            live.marker,
            live.pageWidth,
            false,
          )}
          fill={live.color}
          className={live.marker ? 'ink-marker' : undefined}
        />
      )}
      {box && eraser && (
        <circle
          cx={eraser.x - box.left}
          cy={eraser.y - box.top}
          r={eraser.r}
          className="ink-eraser"
          style={{ '--ink': eraser.color } as CSSProperties}
        />
      )}
    </svg>
  )
}
