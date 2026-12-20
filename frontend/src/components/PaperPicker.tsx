import { useEffect, useRef, useState } from 'react'
import type { Page, PaperStyle } from '../lib/api'
import { PAPERS } from '../lib/decor'
import { usePages, useUpdatePage } from '../lib/hooks'

/** Pick the paper for this page (or every page you can write on). */
export function PaperPicker({ bookId, page }: { bookId: string; page: Page }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const update = useUpdatePage(bookId)
  const pages = usePages(bookId)
  const current = PAPERS.find((p) => p.id === page.paper_style) ?? PAPERS[0]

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

  const writable = (pages.data ?? []).filter((p) => p.role !== 'read')
  const others = writable.filter((p) => p.paper_style !== page.paper_style)

  const pick = (id: PaperStyle) => update.mutate({ id: page.id, paper_style: id })
  const useEverywhere = () => {
    for (const p of others) update.mutate({ id: p.id, paper_style: page.paper_style })
    setOpen(false)
  }

  return (
    <div className="relative" ref={ref}>
      <button
        className="btn btn-ghost gap-2"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        aria-label={`Paper style: ${current.label}`}
      >
        <span className={`paper paper-swatch paper-${current.id} is-left w-5 border border-border`} aria-hidden>
          <span className="paper-body block flex-1" />
        </span>
        <span>{current.label}</span>
        <span aria-hidden>▾</span>
      </button>
      {open && (
        <div className="rise absolute top-full left-1/2 z-40 mt-2 w-[min(92vw,26rem)] -translate-x-1/2 rounded-2xl border border-border bg-paper p-3 shadow-xl">
          <div role="radiogroup" aria-label="Paper style" className="grid grid-cols-4 gap-2">
            {PAPERS.map((p) => (
              <button
                key={p.id}
                role="radio"
                aria-checked={page.paper_style === p.id}
                aria-label={`${p.label} paper`}
                title={p.hint}
                onClick={() => pick(p.id)}
                className={`group rounded-xl p-1.5 text-center text-xs transition-colors hover:bg-bg2 ${
                  page.paper_style === p.id ? 'bg-bg2 ring-2 ring-accent' : ''
                }`}
              >
                <span className={`paper paper-swatch paper-${p.id} is-left border border-border shadow-sm`} aria-hidden>
                  <span className="paper-body block flex-1" />
                </span>
                <span className="mt-1 block truncate">{p.label}</span>
              </button>
            ))}
          </div>
          <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted">
            <span>{current.hint}</span>
            <button className="btn btn-ghost shrink-0 py-1.5 text-sm" onClick={useEverywhere} disabled={!others.length}>
              Use on every page
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
