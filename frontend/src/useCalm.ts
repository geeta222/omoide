import { useSyncExternalStore } from 'react'
import { usePrefs } from './store/prefs'

const query = typeof window !== 'undefined' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null

function subscribe(fn: () => void) {
  query?.addEventListener('change', fn)
  return () => query?.removeEventListener('change', fn)
}

/** Calm mode = the user's switch OR the system "reduce motion" setting. */
export function useCalm(): boolean {
  const calmMode = usePrefs((s) => s.calmMode)
  const reduced = useSyncExternalStore(subscribe, () => query?.matches ?? false)
  return calmMode || reduced
}
