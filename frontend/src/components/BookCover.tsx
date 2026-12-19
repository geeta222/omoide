import type { CSSProperties } from 'react'
import { themeStyle, type ThemeConfig } from '../themes'

interface Props {
  theme: ThemeConfig
  night: boolean
  title: string
  size?: 'sm' | 'lg'
  className?: string
  locked?: boolean
}

/** The front of a diary book. Colors come from the book's own theme. */
export function BookCover({ theme, night, title, size = 'lg', className = '', locked = false }: Props) {
  const style = { ...themeStyle(theme, night), '--cover-texture': theme.cover.texture } as CSSProperties
  const big = size === 'lg'
  return (
    <div className={`book-cover ${className}`} style={style}>
      <div className="absolute inset-[7%] left-[12%] rounded-md border border-current/25" />
      <div className="relative flex h-full flex-col items-center justify-center gap-[6%] px-[16%] pl-[20%] text-center">
        <div
          className={`emblem ${big ? 'w-[38%]' : 'w-[42%]'} opacity-90`}
          aria-hidden
          dangerouslySetInnerHTML={{ __html: theme.cover.emblem }}
        />
        <div className={`font-hand leading-tight ${big ? 'text-[clamp(1.6rem,6vw,2.6rem)]' : 'text-[1.35rem]'}`}>
          {title}
        </div>
        <div className={`tracking-[0.4em] opacity-70 ${big ? 'text-sm' : 'text-[0.6rem]'}`}>思い出</div>
        {locked && (
          <div
            className={`rounded-full border border-current/40 px-3 py-0.5 tracking-[0.25em] uppercase opacity-80 ${
              big ? 'text-xs' : 'text-[0.55rem]'
            }`}
          >
            Locked
          </div>
        )}
      </div>
    </div>
  )
}
