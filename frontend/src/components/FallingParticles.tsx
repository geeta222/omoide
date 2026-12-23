import { useEffect, useRef } from 'react'
import { usePrefs } from '../store/prefs'
import { getTheme, type ThemeConfig } from '../themes'
import { useCalm } from '../useCalm'

/**
 * Falling petals / leaves, all drawn on ONE canvas (not hundreds of DOM nodes),
 * so it stays smooth on cheap phones. Pauses when the tab is hidden.
 */

// Shapes in a ~20-unit box centered on 0,0.
const SHAPES = {
  petal: 'M0 10 C-9 4 -8 -7 -2 -10 L0 -7.6 L2 -10 C8 -7 9 4 0 10Z',
  leaf: 'M0 -10 L1.7 -5.7 L4.8 -7.1 L3.8 -2.9 L8.1 -3.8 L6.2 -0.5 L9 1 L4.3 2.4 L5.2 5.2 L1 3.8 L0.5 7.1 L0 9.5 L-0.5 7.1 L-1 3.8 L-5.2 5.2 L-4.3 2.4 L-9 1 L-6.2 -0.5 L-8.1 -3.8 L-3.8 -2.9 L-4.8 -7.1 L-1.7 -5.7Z',
}
const VEIN = 'M0 9.5 L0 -7 M0 2 L-4.5 -1.5 M0 2 L4.5 -1.5'

interface Particle {
  x: number
  y: number
  size: number
  vy: number
  amp: number
  freq: number
  phase: number
  rot: number
  vrot: number
  flip: number
  vflip: number
  color: string
  alpha: number
}

const rand = (a: number, b: number) => a + Math.random() * (b - a)

export function FallingParticles({ theme, night, className = 'fixed inset-0 z-0' }: { theme: ThemeConfig; night: boolean; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return

    const { kind, density, speed } = theme.particles
    const colors = night ? theme.particles.colors.night : theme.particles.colors.day
    const shape = new Path2D(SHAPES[kind])
    const vein = kind === 'leaf' ? new Path2D(VEIN) : null
    const [minSize, maxSize] = kind === 'leaf' ? [11, 20] : [7, 13]
    const parts: Particle[] = []
    let w = 0
    let h = 0

    const spawn = (anywhere: boolean): Particle => {
      const size = rand(minSize, maxSize)
      return {
        x: rand(-0.1 * w, 1.05 * w),
        y: anywhere ? rand(-h, h) : -size * 2,
        size,
        vy: speed * rand(0.55, 1.25) * (size / maxSize + 0.4),
        amp: rand(14, 48),
        freq: rand(0.25, 0.8),
        phase: rand(0, Math.PI * 2),
        rot: rand(0, Math.PI * 2),
        vrot: rand(-1.1, 1.1),
        flip: rand(0, Math.PI * 2),
        vflip: rand(1, 3),
        color: colors[Math.floor(Math.random() * colors.length)],
        alpha: night ? rand(0.35, 0.65) : rand(0.6, 0.95),
      }
    }

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      w = window.innerWidth
      h = window.innerHeight
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      canvas.style.width = `${w}px`
      canvas.style.height = `${h}px`
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const target = Math.min(55, Math.max(8, Math.round(((w * h) / 100_000) * density)))
      while (parts.length < target) parts.push(spawn(true))
      parts.length = target
    }

    let raf = 0
    let last = performance.now()
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      ctx.clearRect(0, 0, w, h)
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i]
        p.y += p.vy * dt
        p.x += 10 * dt // a gentle breeze
        p.phase += p.freq * dt * Math.PI * 2
        p.rot += p.vrot * dt
        p.flip += p.vflip * dt
        if (p.y > h + p.size * 2 || p.x > w + 60) {
          parts[i] = spawn(false)
          continue
        }
        const s = p.size / 10
        ctx.save()
        ctx.translate(p.x + Math.sin(p.phase) * p.amp, p.y)
        ctx.rotate(p.rot)
        ctx.scale(s, s * Math.cos(p.flip)) // fake 3D flutter
        ctx.globalAlpha = p.alpha
        ctx.fillStyle = p.color
        ctx.fill(shape)
        if (vein) {
          ctx.globalAlpha = p.alpha * 0.45
          ctx.strokeStyle = 'rgba(60,20,0,0.8)'
          ctx.lineWidth = 0.6
          ctx.stroke(vein)
        }
        ctx.restore()
      }
      raf = requestAnimationFrame(frame)
    }

    const onVisibility = () => {
      cancelAnimationFrame(raf)
      if (!document.hidden) {
        last = performance.now()
        raf = requestAnimationFrame(frame)
      }
    }

    resize()
    raf = requestAnimationFrame(frame)
    window.addEventListener('resize', resize)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [theme, night])

  return <canvas ref={ref} aria-hidden className={`pointer-events-none ${className}`} />
}

/**
 * The petals or leaves of the current theme, unless calm mode is on. `className` places the
 * canvas: inside a diary it sits between the background picture and the book.
 */
export function ThemeParticles({ className }: { className?: string }) {
  const themeId = usePrefs((s) => s.themeId)
  const night = usePrefs((s) => s.nightMode)
  const calm = useCalm()
  if (calm) return null
  return <FallingParticles theme={getTheme(themeId)} night={night} className={className} />
}
