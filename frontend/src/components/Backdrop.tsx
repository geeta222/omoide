import type { CSSProperties } from 'react'
import { getBackdrop } from '../lib/decor'
import { useOwnBackdrop } from '../lib/ownBackdrop'
import { usePrefs } from '../store/prefs'

/** The picture you chose to write in front of, or nothing (the theme's colours show through). */
export function useBackdropImage(): { image: string | null; pixel: boolean } {
  const id = usePrefs((s) => s.backdrop)
  const own = useOwnBackdrop()
  const def = getBackdrop(id)
  if (def.id === 'own') return { image: own, pixel: false } // no picture on this device: theme colours
  return { image: def.image ?? null, pixel: !!def.pixel }
}

/**
 * The background behind the open diary. "Soften" blurs the picture and lays the theme's
 * colour over it, so the page and the buttons stand out from a busy picture.
 */
export function Backdrop({ image, pixel }: { image: string | null; pixel: boolean }) {
  const soften = usePrefs((s) => s.backdropSoften)
  if (!image) return null
  const style = {
    '--soften-blur': `${((soften / 80) * 8).toFixed(1)}px`,
    '--soften-veil': (soften / 100).toFixed(2),
  } as CSSProperties
  return (
    <div className={`backdrop ${pixel ? 'is-pixel' : ''}`} style={style} aria-hidden data-testid="backdrop">
      <div className="backdrop-picture" style={{ backgroundImage: `url("${image}")` }} />
      <div className="backdrop-veil" />
    </div>
  )
}
