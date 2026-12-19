import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { ThemeId } from '../lib/api'

interface PrefsState {
  /** Theme shown right now (the open book's theme, or the last one used). */
  themeId: ThemeId
  nightMode: boolean
  calmMode: boolean
  setTheme: (themeId: ThemeId) => void
  setNightMode: (on: boolean) => void
  setCalmMode: (on: boolean) => void
}

// A local copy of the look, so the first paint is already in the right theme.
// The server copy (settings table) wins once /me has loaded.
export const usePrefs = create<PrefsState>()(
  persist(
    (set) => ({
      themeId: 'sakura',
      nightMode: false,
      calmMode: false,
      setTheme: (themeId) => set({ themeId }),
      setNightMode: (nightMode) => set({ nightMode }),
      setCalmMode: (calmMode) => set({ calmMode }),
    }),
    { name: 'omoide-prefs' },
  ),
)
