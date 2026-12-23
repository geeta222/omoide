import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type * as Y from 'yjs'
import {
  INK_SIZES,
  inkMap,
  isStroke,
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
import { getLocalUser } from '../lib/pageDocs'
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
 * (on a page you may write on), pressing on the page draws or rubs out instead of placing the cursor.
 */
export function InkLayer({ doc, canEdit }: { doc: Y.Doc; canEdit: boolean }) {
  const strokes = useStrokes(doc)
  const tool = useBookUi((s) => (canEdit ? s.drawTool : null))
  const color = usePrefs((s) => s.inkColor)
  const sizeId = usePrefs((s) => s.inkSize)
  const svgRef = useRef<SVGSVGElement>(null)
  const [height, setHeight] = useState(VIEW * 1.2)
  const [live, setLive] = useState<number[][] | null>(null)
  const points = useRef<number[][]>([])
  const [eraserAt, setEraserAt] = useState<{ x: number; y: number } | null>(null)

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

  const toPage = (e: { clientX: number; clientY: number }) => {
    const box = svgRef.current!.getBoundingClientRect()
    return { x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.width }
  }

  const erase = (x: number, y: number) => {
    const ink = inkMap(doc)
    const hit = strokes.filter(([id, s]) => ink.has(id) && strokeHit(s, x, y, ERASER_REACH)).map(([id]) => id)
    if (hit.length) doc.transact(() => hit.forEach((id) => ink.delete(id)), LOCAL_INK)
  }

  const finish = () => {
    if (!live) return
    const pts = points.current
    points.current = []
    setLive(null)
    const ink = inkMap(doc)
    if (ink.size >= MAX_STROKES) {
      useBookUi.getState().showNotice(pageIdOf(svgRef.current), 'This page has all the drawing it can hold')
      return
    }
    const stroke = makeStroke(pts, color, width, marker, getLocalUser()?.id ?? '')
    if (!stroke) return
    newUndoStep(doc)
    doc.transact(() => ink.set(newId(), stroke), LOCAL_INK)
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
        e.currentTarget.setPointerCapture(e.pointerId)
        const { x, y } = toPage(e)
        if (tool === 'eraser') {
          newUndoStep(doc) // one swipe of the eraser = one undo
          setEraserAt({ x, y })
          erase(x, y)
          return
        }
        points.current = [[x, y, e.pointerType === 'pen' ? e.pressure || 0.5 : 0.5]]
        setLive(points.current.slice())
      }}
      onPointerMove={(e) => {
        if (!tool) return
        if (tool === 'eraser') {
          const { x, y } = toPage(e)
          setEraserAt({ x, y })
          if (e.buttons & 1) erase(x, y)
          return
        }
        if (!live) return
        // Fast moves are grouped by the browser: use every point for a smooth line.
        const events = e.nativeEvent.getCoalescedEvents?.() ?? []
        for (const ev of events.length ? events : [e.nativeEvent]) {
          const { x, y } = toPage(ev)
          points.current.push([x, y, e.pointerType === 'pen' ? ev.pressure || 0.5 : 0.5])
        }
        setLive(points.current.slice())
      }}
      onPointerUp={finish}
      onPointerCancel={finish}
      onPointerLeave={() => setEraserAt(null)}
    >
      {paths.map(({ id, d, s }) => (
        <path key={id} d={d} fill={s.c} className={s.m ? 'ink-marker' : undefined} />
      ))}
      {live && <path d={strokePath(live, width, marker, VIEW, false)} fill={color} className={marker ? 'ink-marker' : undefined} />}
      {tool === 'eraser' && eraserAt && (
        <circle
          cx={eraserAt.x * VIEW}
          cy={eraserAt.y * VIEW}
          r={ERASER_REACH * VIEW}
          className="ink-eraser"
          style={{ '--ink': color } as CSSProperties}
        />
      )}
    </svg>
  )
}

function pageIdOf(el: Element | null): string {
  return el?.closest('[data-page-id]')?.getAttribute('data-page-id') ?? ''
}
