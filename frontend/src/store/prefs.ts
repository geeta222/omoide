import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { ThemeId } from '../lib/api'
import { DEFAULT_LASER_COLOR, isLaserColor } from '../lib/laser'

interface PrefsState {
  /** Theme shown right now (the open book's theme, or the last one used). */
  themeId: ThemeId
  nightMode: boolean
  calmMode: boolean
  /** The laser pen's colour (a hex colour). */
  laserColor: string
  setTheme: (themeId: ThemeId) => void
  setNightMode: (on: boolean) => void
  setCalmMode: (on: boolean) => void
  setLaserColor: (color: string) => void
}

// A local copy of the look, so the first paint is already in the right theme.
// The server copy (settings table) wins once /me has loaded.
export const usePrefs = create<PrefsState>()(
  persist(
    (set) => ({
      themeId: 'sakura',
      nightMode: false,
      calmMode: false,
      laserColor: DEFAULT_LASER_COLOR,
      setTheme: (themeId) => set({ themeId }),
      setNightMode: (nightMode) => set({ nightMode }),
      setCalmMode: (calmMode) => set({ calmMode }),
      setLaserColor: (color) => isLaserColor(color) && set({ laserColor: color.toLowerCase() }),
    }),
    { name: 'omoide-prefs' },
  ),
)
