/**
 * "Throw a page in the bin": the page lifts off the book, gets squeezed into a crinkled
 * paper ball, is tossed in an arc (leaving a little paper dust), and drops into the bin
 * with a puff of scraps. Plain DOM + Web Animations, so React never re-renders mid-flight.
 */

interface Hooks {
  /** The ball is about to be thrown (open the lid). */
  onToss?: () => void
  /** The ball has gone into the bin (bump the bin). */
  onLand?: () => void
}

const LIFT = 300
const CRUMPLE = 760
const TOSS = 640
const SINK = 170

const POINTS = 20 // divisible by 4, so four of them sit exactly on the page's corners
const rand = (a: number, b: number) => a + Math.random() * (b - a)
const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)]

type Pt = [number, number]

/** Matching outlines (same point count, same order) so clip-path can morph between them. */
function outlines() {
  const rect: Pt[] = []
  const ball: Pt[] = []
  for (let i = 0; i < POINTS; i++) {
    const a = (-3 * Math.PI) / 4 + (i / POINTS) * Math.PI * 2
    const c = Math.cos(a)
    const s = Math.sin(a)
    const m = Math.max(Math.abs(c), Math.abs(s))
    rect.push([50 + (50 * c) / m, 50 + (50 * s) / m])
    const r = rand(37, 49)
    ball.push([50 + r * c, 50 + r * s])
  }
  // Halfway shapes: every other point pulled in harder, which reads as a crinkled edge.
  const crinkle = (k: number, jag: number): Pt[] =>
    rect.map(([x, y], i) => {
      const t = Math.min(1, Math.max(0, k + (i % 2 ? -jag : jag) * rand(0.5, 1)))
      return [x + (ball[i][0] - x) * t, y + (ball[i][1] - y) * t]
    })
  const css = (pts: Pt[]) => `polygon(${pts.map(([x, y]) => `${x.toFixed(1)}% ${y.toFixed(1)}%`).join(', ')})`
  return {
    rect: css(rect),
    bent: css(crinkle(0.3, 0.18)),
    crushed: css(crinkle(0.72, 0.22)),
    ball: css(ball),
  }
}

function el(className: string, style: Partial<CSSStyleDeclaration> = {}) {
  const d = document.createElement('div')
  d.className = className
  d.setAttribute('aria-hidden', 'true')
  Object.assign(d.style, style)
  return d
}

export async function crumpleIntoBin(paper: HTMLElement, bin: HTMLElement, hooks: Hooks = {}) {
  const from = paper.getBoundingClientRect()
  const to = bin.getBoundingClientRect()
  const vars = getComputedStyle(bin)
  const color = (name: string, fallback: string) => vars.getPropertyValue(name).trim() || fallback
  const paperColor = color('--c-paper', '#fffaf3')
  const lineColor = color('--c-line', '#d9cfc4')
  const accent = color('--c-accent', '#d4789a')
  const muted = color('--c-muted', '#8a7f76')

  const w = from.width
  const h = from.height
  const ballSize = Math.min(130, Math.max(64, Math.min(w, h) * 0.3))
  const sx = ballSize / w // a different x and y squeeze makes the ball round, not oval
  const sy = ballSize / h
  const shape = outlines()

  // flyer moves sideways (steady), lifter up and down (gravity), spinner spins and shrinks
  // with distance, ghost is the page copy that crumples.
  const flyer = el('crumple-flyer', { left: `${from.left + w / 2}px`, top: `${from.top + h / 2}px` })
  const lifter = el('crumple-lifter')
  const spinner = el('crumple-spinner')
  const ghost = paper.cloneNode(true) as HTMLElement
  ghost.querySelectorAll('[contenteditable]').forEach((n) => n.removeAttribute('contenteditable'))
  ghost.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'))
  ghost.classList.add('paper-ghost')
  ghost.setAttribute('aria-hidden', 'true')
  Object.assign(ghost.style, {
    position: 'absolute',
    left: `${-w / 2}px`,
    top: `${-h / 2}px`,
    width: `${w}px`,
    height: `${h}px`,
    margin: '0',
    clipPath: shape.rect,
  })
  const creases = el('paper-creases')
  const shade = el('paper-ballshade')
  ghost.append(creases, shade)
  spinner.append(ghost)
  lifter.append(spinner)
  flyer.append(lifter)
  document.body.append(flyer)
  paper.style.visibility = 'hidden'

  const fx = el('crumple-fx')
  document.body.append(fx)

  try {
    // ---- 1 + 2: lift off the book, then get squeezed into a ball ----
    const lerp = (k: number) => `${(1 + (sx - 1) * k).toFixed(4)}, ${(1 + (sy - 1) * k).toFixed(4)}`
    const squeeze = (k: number, wobbleX: number, wobbleY: number) =>
      `${((1 + (sx - 1) * k) * wobbleX).toFixed(4)}, ${((1 + (sy - 1) * k) * wobbleY).toFixed(4)}`
    const lift = LIFT / (LIFT + CRUMPLE)
    const crumple = ghost.animate(
      [
        { transform: 'translateY(0) perspective(900px) rotateX(0deg) rotate(0deg) scale(1, 1)', clipPath: shape.rect },
        {
          offset: lift * 0.6,
          transform: 'translateY(-22px) perspective(900px) rotateX(10deg) rotate(-1.5deg) scale(1.04, 1.04)',
          clipPath: shape.rect,
          easing: 'cubic-bezier(0.5, 0, 0.6, 1)',
        },
        {
          offset: lift,
          transform: 'translateY(-18px) perspective(900px) rotateX(4deg) rotate(1deg) scale(1.02, 1.02)',
          clipPath: shape.rect,
          easing: 'cubic-bezier(0.6, 0, 0.4, 1)',
        },
        {
          offset: lift + (1 - lift) * 0.3,
          transform: `translateY(-18px) perspective(900px) rotateY(14deg) rotate(7deg) scale(${squeeze(0.35, 1.12, 0.9)})`,
          clipPath: shape.bent,
          easing: 'cubic-bezier(0.6, 0, 0.4, 1)',
        },
        {
          offset: lift + (1 - lift) * 0.58,
          transform: `translateY(-18px) perspective(900px) rotateX(-12deg) rotate(-9deg) scale(${squeeze(0.7, 0.88, 1.12)})`,
          clipPath: shape.crushed,
          easing: 'cubic-bezier(0.6, 0, 0.4, 1)',
        },
        {
          offset: lift + (1 - lift) * 0.82,
          transform: `translateY(-18px) perspective(900px) rotateY(-6deg) rotate(6deg) scale(${squeeze(0.95, 1.08, 0.93)})`,
          clipPath: shape.ball,
          easing: 'cubic-bezier(0.3, 1.5, 0.5, 1)',
        },
        {
          transform: `translateY(-18px) perspective(900px) rotateX(0deg) rotate(0deg) scale(${lerp(1)})`,
          clipPath: shape.ball,
        },
      ],
      { duration: LIFT + CRUMPLE, fill: 'forwards' },
    )
    creases.animate([{ opacity: 0 }, { opacity: 0, offset: lift + 0.05 }, { opacity: 1, offset: 0.78 }, { opacity: 1 }], {
      duration: LIFT + CRUMPLE,
      fill: 'forwards',
    })
    shade.animate([{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1 }], {
      duration: LIFT + CRUMPLE,
      fill: 'forwards',
    })
    // A few torn corners fall away while it's being squeezed.
    setTimeout(() => {
      const r = ghost.getBoundingClientRect()
      for (let i = 0; i < 4; i++) {
        scrap(fx, r.left + rand(0.1, 0.9) * r.width, r.top + rand(0.2, 0.8) * r.height, {
          paperColor,
          lineColor,
          vx: rand(-70, 70),
          up: rand(5, 30),
          fall: rand(160, 260),
          duration: rand(800, 1100),
          size: rand(7, 12),
        })
      }
    }, LIFT + CRUMPLE * 0.45)
    await crumple.finished

    // ---- 3: toss it in an arc ----
    hooks.onToss?.()
    const dx = to.left + to.width / 2 - (from.left + w / 2)
    const dy = to.top + to.height * 0.3 - (from.top + h / 2 - 18) // land on the rim
    const rise = Math.max(110, Math.min(220, Math.abs(dx) * 0.35)) // how far above the higher end it peaks
    const peak = Math.min(0, dy) - rise
    // Real gravity: the time to the top and down again depend on the two drop heights.
    const up = Math.sqrt(-peak)
    const down = Math.sqrt(dy - peak)
    const apex = up / (up + down)

    flyer.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${dx}px)` }], {
      duration: TOSS,
      easing: 'linear',
      fill: 'forwards',
    })
    lifter.animate(
      [
        { transform: 'translateY(0)', easing: 'cubic-bezier(0.33, 0.67, 0.67, 1)' },
        { offset: apex, transform: `translateY(${peak}px)`, easing: 'cubic-bezier(0.33, 0, 0.67, 0.33)' },
        { transform: `translateY(${dy}px)` },
      ],
      { duration: TOSS, fill: 'forwards' },
    )
    const endScale = Math.min(1, 26 / ballSize)
    const spin = pick([-1, 1]) * rand(540, 760)
    const toss = spinner.animate(
      [
        { transform: 'rotate(0deg) scale(1)' },
        { offset: 0.15, transform: `rotate(${spin * 0.12}deg) scale(1.08)` }, // a flick as it leaves the hand
        { transform: `rotate(${spin}deg) scale(${endScale})` },
      ],
      { duration: TOSS, easing: 'cubic-bezier(0.3, 0.1, 0.6, 1)', fill: 'forwards' },
    )
    const trail = dust(fx, spinner, muted)
    await toss.finished
    trail.stop()

    // ---- 4: drop into the bin ----
    const sink = spinner.animate(
      [
        { transform: `rotate(${spin}deg) scale(${endScale})`, opacity: 1 },
        { transform: `translateY(14px) rotate(${spin + 40}deg) scale(${endScale * 0.7})`, opacity: 0 },
      ],
      { duration: SINK, easing: 'cubic-bezier(0.5, 0, 1, 1)', fill: 'forwards' },
    )
    await sink.finished
    hooks.onLand?.()
    burst(fx, to.left + to.width / 2, to.top + to.height * 0.28, { paperColor, lineColor, accent, muted })
  } finally {
    flyer.remove()
    setTimeout(() => fx.remove(), 1300)
  }
}

/** Tiny paper dust left behind the ball while it flies. */
function dust(layer: HTMLElement, target: HTMLElement, color: string) {
  let frame = 0
  let raf = requestAnimationFrame(function tick() {
    if (frame++ % 2 === 0) {
      const r = target.getBoundingClientRect()
      const size = rand(3, 6)
      const d = el('crumple-bit', {
        left: `${r.left + r.width / 2 + rand(-4, 4) - size / 2}px`,
        top: `${r.top + r.height / 2 + rand(-4, 4) - size / 2}px`,
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: '50%',
        background: color,
      })
      layer.append(d)
      d.animate(
        [
          { opacity: 0.45, transform: 'scale(1)' },
          { opacity: 0, transform: `translateY(${rand(6, 16)}px) scale(0.2)` },
        ],
        { duration: rand(280, 420), easing: 'ease-out', fill: 'forwards' },
      ).onfinish = () => d.remove()
    }
    raf = requestAnimationFrame(tick)
  })
  return { stop: () => cancelAnimationFrame(raf) }
}

interface ScrapOpts {
  paperColor: string
  lineColor: string
  vx: number
  up: number
  fall: number
  duration: number
  size: number
}

/** One torn bit of paper that pops up and tumbles down. */
function scrap(layer: HTMLElement, x: number, y: number, o: ScrapOpts) {
  const d = el('crumple-bit', {
    left: `${x}px`,
    top: `${y}px`,
    width: `${o.size}px`,
    height: `${o.size * rand(0.6, 0.9)}px`,
    background: o.paperColor,
    border: `1px solid ${o.lineColor}`,
    borderRadius: '1px',
    clipPath: `polygon(${rand(0, 20)}% 0, 100% ${rand(0, 25)}%, ${rand(80, 100)}% 100%, 0 ${rand(70, 100)}%)`,
  })
  layer.append(d)
  const turn = rand(-540, 540)
  d.animate(
    [
      { transform: 'translate(0, 0) rotate(0deg) rotateX(0deg)', opacity: 1 },
      {
        offset: 0.3,
        transform: `translate(${o.vx * 0.45}px, ${-o.up}px) rotate(${turn * 0.3}deg) rotateX(120deg)`,
        opacity: 1,
        easing: 'cubic-bezier(0.4, 0, 1, 1)',
      },
      { transform: `translate(${o.vx}px, ${o.fall}px) rotate(${turn}deg) rotateX(400deg)`, opacity: 0 },
    ],
    { duration: o.duration, easing: 'cubic-bezier(0.2, 0.6, 0.4, 1)', fill: 'forwards' },
  ).onfinish = () => d.remove()
}

/** The landing: a ring, a puff of dust and paper scraps flying out of the bin. */
function burst(
  layer: HTMLElement,
  x: number,
  y: number,
  c: { paperColor: string; lineColor: string; accent: string; muted: string },
) {
  const ring = el('crumple-bit', {
    left: `${x - 22}px`,
    top: `${y - 22}px`,
    width: '44px',
    height: '44px',
    borderRadius: '50%',
    border: `2px solid ${c.accent}`,
  })
  layer.append(ring)
  ring.animate(
    [
      { transform: 'scale(0.3)', opacity: 0.8 },
      { transform: 'scale(1.9)', opacity: 0 },
    ],
    { duration: 520, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)', fill: 'forwards' },
  ).onfinish = () => ring.remove()

  for (let i = 0; i < 6; i++) {
    const size = rand(10, 18)
    const a = -Math.PI / 2 + rand(-1.2, 1.2)
    const p = el('crumple-bit', {
      left: `${x - size / 2}px`,
      top: `${y - size / 2}px`,
      width: `${size}px`,
      height: `${size}px`,
      borderRadius: '50%',
      background: c.muted,
      filter: 'blur(2px)',
    })
    layer.append(p)
    p.animate(
      [
        { transform: 'translate(0, 0) scale(0.4)', opacity: 0.35 },
        { transform: `translate(${Math.cos(a) * 26}px, ${Math.sin(a) * 22}px) scale(1.7)`, opacity: 0 },
      ],
      { duration: rand(450, 650), easing: 'ease-out', fill: 'forwards' },
    ).onfinish = () => p.remove()
  }

  for (let i = 0; i < 9; i++) {
    scrap(layer, x, y, {
      paperColor: c.paperColor,
      lineColor: c.lineColor,
      vx: rand(-60, 60),
      up: rand(30, 70),
      fall: rand(10, 40),
      duration: rand(650, 950),
      size: rand(5, 9),
    })
  }

  for (let i = 0; i < 3; i++) {
    const s = el('crumple-spark', { left: `${x + rand(-18, 18)}px`, top: `${y + rand(-20, -4)}px`, color: c.accent })
    s.textContent = '✦'
    layer.append(s)
    s.animate(
      [
        { transform: 'translate(-50%, -50%) scale(0) rotate(0deg)', opacity: 1 },
        { offset: 0.4, transform: 'translate(-50%, -80%) scale(1) rotate(45deg)', opacity: 1 },
        { transform: 'translate(-50%, -140%) scale(0.4) rotate(90deg)', opacity: 0 },
      ],
      { duration: 600, delay: i * 80, easing: 'ease-out', fill: 'both' },
    ).onfinish = () => s.remove()
  }
}
