import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { BackdropId, ThemeId } from '../lib/api'
import type { InkSize } from '../lib/ink'
import { DEFAULT_LASER_COLOR, isLaserColor } from '../lib/laser'

interface PrefsState {
  /** Theme shown right now (the open book's theme, or the last one used). */
  themeId: ThemeId
  nightMode: boolean
  calmMode: boolean
  /** The laser pen's colour (a hex colour). */
  laserColor: string
  /** The drawing pen's colour and size (the highlighter shares them). */
  inkColor: string
  inkSize: InkSize
  /** The picture behind the book (synced from your account settings). */
  backdrop: BackdropId
  backdropSoften: number
  setTheme: (themeId: ThemeId) => void
  setNightMode: (on: boolean) => void
  setCalmMode: (on: boolean) => void
  setLaserColor: (color: string) => void
  setInk: (ink: { color?: string; size?: InkSize }) => void
  setBackdrop: (backdrop: BackdropId, soften?: number) => void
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
      inkColor: '#2b2b2b',
      inkSize: 'medium',
      backdrop: 'theme',
      backdropSoften: 25,
      setTheme: (themeId) => set({ themeId }),
      setNightMode: (nightMode) => set({ nightMode }),
      setCalmMode: (calmMode) => set({ calmMode }),
      setBackdrop: (backdrop, soften) => set((s) => ({ backdrop, backdropSoften: soften ?? s.backdropSoften })),
      setInk: ({ color, size }) =>
        set((s) => ({
          inkColor: color && /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : s.inkColor,
          inkSize: size ?? s.inkSize,
        })),
      setLaserColor: (color) => isLaserColor(color) && set({ laserColor: color.toLowerCase() }),
    }),
    { name: 'omoide-prefs' },
  ),
)
