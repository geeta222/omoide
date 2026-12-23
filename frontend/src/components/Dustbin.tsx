import { useEffect, useRef, useState } from 'react'
import { tearIntoBin } from './tearFx'

export interface BinPage {
  id: string
  /** Page number (1-based). */
  number: number
  /** Which edge of the page is bound into the book. */
  spine: 'left' | 'right'
  /** The other side of the same sheet of paper, if it has one. */
  backOf: { id: string; number: number } | null
}

interface Props {
  /** The pages on screen right now, which are the ones you can tear out. */
  pages: BinPage[]
  calm: boolean
  onTear: (pageIds: string[]) => Promise<unknown>
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * A little dustbin beside the diary. Pick a page, choose whether to tear out the whole sheet
 * (its front and back) or only that side, and it rips out of the book into the bin.
 */
export function Dustbin({ pages, calm, onTear }: Props) {
  const [asking, setAsking] = useState(false)
  const [picked, setPicked] = useState<BinPage | null>(null)
  const [lid, setLid] = useState<'closed' | 'open' | 'bump'>('closed')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const binRef = useRef<HTMLButtonElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)

  const close = () => {
    setAsking(false)
    setPicked(null)
  }

  useEffect(() => {
    if (!asking) return
    const away = (e: PointerEvent) => !boxRef.current?.contains(e.target as Node) && close()
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && close()
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('keydown', esc)
    }
  }, [asking])

  const tear = async (page: BinPage, wholeSheet: boolean) => {
    close()
    setError(null)
    setBusy(true)
    const ids = wholeSheet && page.backOf ? [page.id, page.backOf.id] : [page.id]
    // Every torn side that's on screen rips out (the back of a sheet usually isn't).
    const onScreen = pages.filter((p) => ids.includes(p.id))
    const papers = onScreen.map((p) => document.querySelector<HTMLElement>(`[data-page-id="${p.id}"] .paper`))
    try {
      if (!calm && binRef.current && papers.every(Boolean)) {
        const bin = binRef.current
        await Promise.all(
          onScreen.map((p, i) =>
            tearIntoBin(papers[i]!, p.spine, bin, {
              onToss: () => setLid('open'),
              onLand: () => setLid('bump'),
            }),
          ),
        )
      } else {
        setLid('open')
        await wait(250)
        setLid('bump')
      }
      await onTear(ids)
      await wait(350)
    } catch (err) {
      papers.forEach((p) => p && (p.style.visibility = ''))
      setError(err instanceof Error ? err.message : 'Could not tear out the page')
    } finally {
      setLid('closed')
      setBusy(false)
    }
  }

  const sideName = (p: BinPage) => (pages.length === 2 ? (p === pages[0] ? 'Left page' : 'Right page') : 'This page')

  return (
    <div className="relative" ref={boxRef}>
      <button
        ref={binRef}
        className={`bin bin-${lid}`}
        aria-label="Tear out a page"
        aria-expanded={asking}
        title="Tear out a page"
        disabled={busy}
        onClick={() => (asking ? close() : setAsking(true))}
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
          aria-label="Tear out a page"
          className="rise absolute right-0 bottom-full z-[70] mb-3 w-72 rounded-2xl border border-border bg-paper p-3 text-sm shadow-xl"
        >
          {!picked ? (
            <>
              <p className="font-semibold">Tear out a page?</p>
              <p className="mb-3 text-xs text-muted">Its writing is gone for good.</p>
              <div className="flex flex-col gap-2">
                {pages.map((p) => (
                  <button key={p.id} className="btn btn-ghost justify-start" onClick={() => setPicked(p)}>
                    {sideName(p)} ({p.number})
                  </button>
                ))}
                <button className="btn btn-ghost" onClick={close}>
                  Keep it
                </button>
              </div>
            </>
          ) : picked.backOf ? (
            <>
              <p className="font-semibold">Tear out both sides?</p>
              <p className="mb-3 text-xs text-muted">
                Pages {Math.min(picked.number, picked.backOf.number)} and {Math.max(picked.number, picked.backOf.number)} are the
                front and back of the same sheet. Tearing the sheet out takes both.
              </p>
              <div className="flex flex-col gap-2">
                <button className="btn btn-primary justify-start" onClick={() => tear(picked, true)}>
                  Tear out the whole sheet (pages {Math.min(picked.number, picked.backOf.number)} and{' '}
                  {Math.max(picked.number, picked.backOf.number)})
                </button>
                <button className="btn btn-ghost justify-start" onClick={() => tear(picked, false)}>
                  Only page {picked.number}
                </button>
                <button className="btn btn-ghost" onClick={close}>
                  Keep it
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="font-semibold">Tear out page {picked.number}?</p>
              <p className="mb-3 text-xs text-muted">Its writing is gone for good.</p>
              <div className="flex flex-col gap-2">
                <button className="btn btn-primary justify-start" onClick={() => tear(picked, false)}>
                  Tear it out
                </button>
                <button className="btn btn-ghost" onClick={close}>
                  Keep it
                </button>
              </div>
            </>
          )}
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
