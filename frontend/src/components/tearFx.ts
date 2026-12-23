/**
 * Tearing a page out of the book: the page rips away from the spine (top first, like pulling
 * a real sheet), leaving a ragged strip behind, then drops into the bin. Plain DOM + Web
 * Animations on copies of the page, so React never re-renders mid-tear.
 */

interface Hooks {
  /** The torn piece is on its way to the bin (open the lid). */
  onToss?: () => void
  /** It's in (bump the bin). */
  onLand?: () => void
}

const RIP = 650
const FALL = 620
const STUB = 0.035 // how much paper stays on the spine, as a share of the page width
const TEETH = 26

const rand = (a: number, b: number) => a + Math.random() * (b - a)

/** A ragged line down the page, as x positions (in % of the width) from top to bottom. */
function raggedEdge(at: number): [number, number][] {
  const pts: [number, number][] = []
  for (let i = 0; i <= TEETH; i++) {
    const y = (i / TEETH) * 100
    // Mostly small teeth, sometimes a bigger bite, like real torn paper.
    const bite = Math.random() < 0.18 ? rand(1.2, 2.4) : rand(0, 1)
    pts.push([at + (i % 2 ? bite : -bite * 0.6), y])
  }
  return pts
}

const poly = (pts: [number, number][]) => `polygon(${pts.map(([x, y]) => `${x.toFixed(2)}% ${y.toFixed(2)}%`).join(', ')})`

function copyOf(paper: HTMLElement, box: DOMRect) {
  const ghost = paper.cloneNode(true) as HTMLElement
  ghost.querySelectorAll('[contenteditable]').forEach((n) => n.removeAttribute('contenteditable'))
  ghost.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'))
  ghost.classList.add('paper-ghost', 'tear-ghost')
  ghost.setAttribute('aria-hidden', 'true')
  Object.assign(ghost.style, {
    position: 'fixed',
    left: `${box.left}px`,
    top: `${box.top}px`,
    width: `${box.width}px`,
    height: `${box.height}px`,
    margin: '0',
    zIndex: '60',
    pointerEvents: 'none',
  })
  return ghost
}

/**
 * Tear `paper` out along its spine side and drop it into `bin`.
 * `spine`: which edge of this page is bound into the book.
 */
export async function tearIntoBin(paper: HTMLElement, spine: 'left' | 'right', bin: HTMLElement, hooks: Hooks = {}) {
  const box = paper.getBoundingClientRect()
  const to = bin.getBoundingClientRect()
  const at = spine === 'left' ? STUB * 100 : 100 - STUB * 100
  const edge = raggedEdge(at)

  // The strip that stays in the book, and the piece that comes away, share the same ragged edge.
  const stubPts: [number, number][] =
    spine === 'left' ? [[0, 0], ...edge, [0, 100]] : [[100, 0], ...edge, [100, 100]]
  const piecePts: [number, number][] =
    spine === 'left' ? [...edge, [100, 100], [100, 0]] : [...edge, [0, 100], [0, 0]]

  const stub = copyOf(paper, box)
  stub.style.clipPath = poly(stubPts)
  const piece = copyOf(paper, box)
  piece.style.clipPath = poly(piecePts)
  piece.classList.add('tear-piece')
  // The far bottom corner stays put while the top pulls away first, like ripping from the top.
  piece.style.transformOrigin = spine === 'left' ? '100% 100%' : '0% 100%'
  document.body.append(stub, piece)
  paper.style.visibility = 'hidden'

  const away = spine === 'left' ? 1 : -1 // the direction the piece moves away from the spine
  const ease = 'cubic-bezier(0.45, 0, 0.25, 1)'
  try {
    await piece.animate(
      [
        { transform: 'none', filter: 'drop-shadow(0 0 0 rgba(0,0,0,0))' },
        { offset: 0.35, transform: `translateX(${away * 0.6}%) rotate(${away * 2.2}deg)`, filter: 'drop-shadow(0 6px 10px rgba(0,0,0,0.18))' },
        { offset: 0.7, transform: `translate(${away * 2.4}%, -1.5%) rotate(${away * 5.5}deg)`, filter: 'drop-shadow(0 12px 18px rgba(0,0,0,0.25))' },
        { transform: `translate(${away * 4}%, -2%) rotate(${away * 7}deg)`, filter: 'drop-shadow(0 16px 22px rgba(0,0,0,0.28))' },
      ],
      { duration: RIP, easing: ease, fill: 'forwards' },
    ).finished

    hooks.onToss?.()
    // Into the bin: the piece folds smaller as it flies, the strip on the spine fades away.
    const cx = box.left + box.width / 2
    const cy = box.top + box.height / 2
    const dx = to.left + to.width / 2 - cx
    const dy = to.top + to.height / 2 - cy
    piece.style.transformOrigin = '50% 50%'
    stub.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FALL, easing: 'ease-in', fill: 'forwards' })
    await piece.animate(
      [
        { transform: `translate(${away * 4}%, -2%) rotate(${away * 7}deg) scale(1)`, opacity: 1 },
        { offset: 0.4, transform: `translate(${dx * 0.35}px, ${dy * 0.2 - 40}px) rotate(${away * 16}deg) scale(0.62, 0.55)`, opacity: 1 },
        { transform: `translate(${dx}px, ${dy}px) rotate(${away * 32}deg) scale(0.06)`, opacity: 0.6 },
      ],
      { duration: FALL, easing: 'cubic-bezier(0.5, 0, 0.75, 0.6)', fill: 'forwards' },
    ).finished
    hooks.onLand?.()
  } finally {
    piece.remove()
    stub.remove()
  }
}
