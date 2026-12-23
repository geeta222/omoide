import { useEffect } from 'react'
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { create } from 'zustand'

/** Where we are in this tab's history (react-router numbers each entry), and how far forward goes. */
const useHistorySpot = create<{ idx: number; max: number }>(() => ({ idx: 0, max: 0 }))

/** Keep track of back/forward. Call once, inside the router. */
export function useTrackHistory() {
  const location = useLocation()
  const type = useNavigationType()
  useEffect(() => {
    const idx = Number((window.history.state as { idx?: number } | null)?.idx ?? 0)
    // Going somewhere new drops everything ahead, like a browser.
    useHistorySpot.setState((s) => ({ idx, max: type === 'PUSH' ? idx : Math.max(s.max, idx) }))
  }, [location.key, type])
}

const Arrow = ({ back }: { back?: boolean }) => (
  <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    {back ? <path d="M16 10H4m5-5-5 5 5 5" /> : <path d="M4 10h12m-5-5 5 5-5 5" />}
  </svg>
)

/**
 * ← → like a browser's, inside the app. With nothing to go back to (a link opened straight
 * into a diary), back goes to the shelf.
 */
export function NavArrows() {
  const { idx, max } = useHistorySpot()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const canBack = idx > 0 || pathname !== '/'
  const canForward = idx < max
  const go = (to: number | string) => (typeof to === 'number' ? navigate(to) : navigate(to))
  return (
    <nav className="flex shrink-0 items-center gap-1" aria-label="Back and forward">
      <button className="icon-btn nav-arrow" onClick={() => go(idx > 0 ? -1 : '/')} disabled={!canBack} aria-label="Back" title="Back">
        <Arrow back />
      </button>
      <button className="icon-btn nav-arrow" onClick={() => go(1)} disabled={!canForward} aria-label="Forward" title="Forward">
        <Arrow />
      </button>
    </nav>
  )
}
