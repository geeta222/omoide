/**
 * Pages hold a fixed amount of writing, like real paper. This file measures a page:
 * is it too full, and where must it be cut so the rest can go on the next page?
 * (Moving the writing is in pageFlow.ts.)
 */
import type { Editor } from '@tiptap/core'

/** Transactions we make ourselves; the overflow check skips them. */
export const SKIP_FIT = 'omoide-skip-fit'

function bodyOf(editor: Editor): HTMLElement | null {
  return (editor.view.dom as HTMLElement).closest('.paper-body')
}

/** Pages that aren't on screen have no size, so they can't be measured. */
export function canMeasure(editor: Editor): boolean {
  return !!bodyOf(editor)?.clientHeight
}

export function isOverflowing(editor: Editor): boolean {
  const body = bodyOf(editor)
  return !!body && body.scrollHeight > body.clientHeight + 1
}

/**
 * The position where the first line that doesn't fit begins; everything from there on belongs
 * on the next page. `spare` leaves that many more lines free. Null if there's nothing to cut.
 */
export function cutPoint(editor: Editor, spare = 0): number | null {
  const body = bodyOf(editor)
  if (!body) return null
  body.scrollTop = 0 // typing past the end may have scrolled it
  const { doc } = editor.state
  const { view } = editor
  const cs = getComputedStyle(body)
  const box = body.getBoundingClientRect()
  const scale = box.height / body.offsetHeight || 1 // the book may be zooming in
  const pageLine = parseFloat(getComputedStyle(view.dom).lineHeight) || 24
  const limit = box.top + (body.clientHeight - parseFloat(cs.paddingBottom) - spare * pageLine) * scale + 1

  let cut: number | null = null
  doc.descendants((node, pos) => {
    if (cut !== null) return false
    if (!node.isTextblock) return true
    const el = view.nodeDOM(pos)
    if (!(el instanceof HTMLElement) || el.getBoundingClientRect().bottom <= limit) return false
    const line = (parseFloat(getComputedStyle(el).lineHeight) || pageLine) * scale
    const fits = (offset: number) => {
      const c = view.coordsAtPos(pos + 1 + offset, 1)
      return (c.top + c.bottom) / 2 + line / 2 <= limit
    }
    // The first character on a line that doesn't fit (lines go down as positions go up).
    let lo = 0
    let hi = node.content.size
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (fits(mid)) lo = mid + 1
      else hi = mid
    }
    cut = lo > 0 && lo < node.content.size ? pos + 1 + lo : pos
    return false
  })
  if (cut === null) return null
  // Cutting before the first item of a list means cutting before the list.
  let $cut = doc.resolve(cut)
  while ($cut.depth > 0 && !$cut.parent.isTextblock && $cut.parentOffset === 0) $cut = doc.resolve($cut.before())
  return $cut.pos > 0 ? $cut.pos : null
}
