import type { CSSProperties } from 'react'
import { getCover } from '../lib/decor'
import { themeStyle, type ThemeConfig } from '../themes'

interface Props {
  theme: ThemeConfig
  night: boolean
  title: string
  /** A cover from the collection (lib/decor.ts). Missing or "theme" = the theme's own cover. */
  cover?: string
  size?: 'xs' | 'sm' | 'lg'
  className?: string
  locked?: boolean
}

/** The front of a diary book. Colours come from the book's theme, or from its chosen cover. */
export function BookCover({ theme, night, title, cover, size = 'lg', className = '', locked = false }: Props) {
  const def = getCover(cover)
  const big = size === 'lg'
  const tiny = size === 'xs'
  const style = {
    ...themeStyle(theme, night),
    '--cover-texture': theme.cover.texture,
    ...(def.spine ? { '--c-cover-spine': def.spine } : {}),
    ...(def.image
      ? { background: `url("${def.image}") ${def.position ?? 'center'} / cover no-repeat` }
      : def.background
        ? { background: def.background }
        : {}),
  } as CSSProperties

  if (def.id === 'theme') {
    return (
      <div className={`book-cover ${className}`} style={style} data-cover="theme">
        <div className="absolute inset-[7%] left-[12%] rounded-md border border-current/25" />
        <div className="relative flex h-full flex-col items-center justify-center gap-[6%] px-[16%] pl-[20%] text-center">
          <div
            className={`emblem ${big ? 'w-[38%]' : 'w-[42%]'} opacity-90`}
            aria-hidden
            dangerouslySetInnerHTML={{ __html: theme.cover.emblem }}
          />
          {!tiny && (
            <div className={`font-hand leading-tight ${big ? 'text-[clamp(1.6rem,6vw,2.6rem)]' : 'text-[1.35rem]'}`}>
              {title}
            </div>
          )}
          {!tiny && <div className={`tracking-[0.4em] opacity-70 ${big ? 'text-sm' : 'text-[0.6rem]'}`}>思い出</div>}
          {locked && <LockedTag big={big} />}
        </div>
      </div>
    )
  }

  // Picture and fabric covers: the title sits on a paper label, so it reads on any picture.
  const place = { top: 'justify-start pt-[14%]', middle: 'justify-center', bottom: 'justify-end pb-[14%]' }[def.label]
  return (
    <div
      className={`book-cover has-art ${def.pixel ? 'is-pixel' : ''} ${className}`}
      style={style}
      data-cover={def.id}
    >
      {def.id === 'denim' && <div className="cover-stitch" aria-hidden />}
      <div className={`relative flex h-full flex-col items-center gap-2 px-[12%] pl-[18%] text-center ${place}`}>
        {!tiny && (
          <div className={`cover-label ${big ? 'px-6 py-3' : 'px-3 py-1.5'}`}>
            <div className={`font-hand leading-tight ${big ? 'text-[clamp(1.5rem,5.5vw,2.4rem)]' : 'text-[1.2rem]'}`}>
              {title}
            </div>
            <div className={`tracking-[0.4em] opacity-60 ${big ? 'text-xs' : 'text-[0.5rem]'}`}>思い出</div>
          </div>
        )}
        {locked && <LockedTag big={big} solid />}
      </div>
    </div>
  )
}

function LockedTag({ big, solid = false }: { big: boolean; solid?: boolean }) {
  return (
    <div
      className={`rounded-full border px-3 py-0.5 tracking-[0.25em] uppercase ${
        solid ? 'border-transparent bg-black/45 text-white' : 'border-current/40 opacity-80'
      } ${big ? 'text-xs' : 'text-[0.55rem]'}`}
    >
      Locked
    </div>
  )
}
