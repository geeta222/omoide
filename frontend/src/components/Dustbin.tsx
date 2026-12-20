import { useEffect, useRef, useState } from 'react'
import { crumpleIntoBin } from './crumpleFx'

interface Props {
  /** The pages on screen right now, which are the ones you can throw away. */
  pages: { id: string; number: number }[]
  calm: boolean
  onThrow: (pageId: string) => Promise<unknown>
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * A little dustbin beside the diary. Pick a page and it crumples up, flies through the
 * air and drops into the bin.
 */
export function Dustbin({ pages, calm, onThrow }: Props) {
  const [asking, setAsking] = useState(false)
  const [lid, setLid] = useState<'closed' | 'open' | 'bump'>('closed')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const binRef = useRef<HTMLButtonElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!asking) return
    const close = (e: PointerEvent) => !boxRef.current?.contains(e.target as Node) && setAsking(false)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setAsking(false)
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [asking])

  const throwAway = async (pageId: string) => {
    setAsking(false)
    setError(null)
    setBusy(true)
    const paper = document.querySelector<HTMLElement>(`[data-page-id="${pageId}"] .paper`)
    try {
      if (paper && binRef.current && !calm) {
        await crumpleIntoBin(paper, binRef.current, {
          onToss: () => setLid('open'),
          onLand: () => setLid('bump'),
        })
      } else {
        setLid('open')
        await wait(250)
        setLid('bump')
      }
      await onThrow(pageId)
      await wait(350)
    } catch (err) {
      if (paper) paper.style.visibility = ''
      setError(err instanceof Error ? err.message : 'Could not delete the page')
    } finally {
      setLid('closed')
      setBusy(false)
    }
  }

  return (
    <div className="relative" ref={boxRef}>
      <button
        ref={binRef}
        className={`bin bin-${lid}`}
        aria-label="Delete a page"
        aria-expanded={asking}
        title="Delete a page"
        disabled={busy}
        onClick={() => setAsking((a) => !a)}
      >
        <svg viewBox="0 0 40 46" width="34" height="40" aria-hidden>
          <g className="bin-lid">
            <rect x="15" y="2" width="10" height="4" rx="1.5" />
            <rect x="4" y="6" width="32" height="5" rx="2" />
          </g>
          <path className="bin-body" d="M7 14 H33 L30.5 42 a3 3 0 0 1 -3 2.6 H12.5 a3 3 0 0 1 -3 -2.6 Z" />
          <path className="bin-lines" d="M15 20 V38 M20 20 V38 M25 20 V38" />
        </svg>
      </button>

      {asking && (
        <div
          role="dialog"
          aria-label="Delete a page"
          className="rise absolute right-0 bottom-full z-40 mb-3 w-60 rounded-2xl border border-border bg-paper p-3 text-sm shadow-xl"
        >
          <p className="font-semibold">Throw away a page?</p>
          <p className="mb-3 text-xs text-muted">Its writing is gone for good.</p>
          <div className="flex flex-col gap-2">
            {pages.map((p, i) => (
              <button key={p.id} className="btn btn-ghost justify-start" onClick={() => throwAway(p.id)}>
                {pages.length === 2 ? (i === 0 ? 'Left page' : 'Right page') : 'This page'} ({p.number})
              </button>
            ))}
            <button className="btn btn-ghost" onClick={() => setAsking(false)}>
              Keep it
            </button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="absolute right-0 bottom-full mb-2 w-56 rounded-xl bg-paper p-2 text-xs shadow">
          {error}
        </p>
      )}
    </div>
  )
}
