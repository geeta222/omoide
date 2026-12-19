/**
 * Pages hold a fixed amount of writing, like real paper.
 *
 * - `isOverflowing`: is the page's text taller than the page right now?
 * - `fillAtEnd`: write as much of some text as fits at the end of a page, and return the
 *   rest. It measures on an invisible copy of the page first, so it changes the document
 *   (and the Yjs history) only once, with exactly the part that fits.
 */
import type { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'

/** Transactions we make ourselves; the overflow check skips them. */
export const SKIP_FIT = 'omoide-skip-fit'

function bodyOf(editor: Editor): HTMLElement | null {
  return (editor.view.dom as HTMLElement).closest('.paper-body')
}

function capacity(body: HTMLElement): number {
  const cs = getComputedStyle(body)
  return body.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)
}

export function isOverflowing(editor: Editor): boolean {
  const body = bodyOf(editor)
  return !!body && body.scrollHeight > body.clientHeight + 1
}

/** Words (with their spaces) and newlines. Very long words are cut so any piece fits a page. */
function tokenize(text: string): string[] {
  return text.match(/\n|[^\S\n]+|\S{1,40}/g) ?? []
}

/** An invisible copy of the page's text to try appending text to. */
function measurer(editor: Editor) {
  const dom = editor.view.dom as HTMLElement
  const body = bodyOf(editor)!
  const host = document.createElement('div')
  host.setAttribute('aria-hidden', 'true')
  host.style.cssText = `position:absolute;left:-10000px;top:0;visibility:hidden;pointer-events:none;width:${dom.clientWidth}px`
  const clone = dom.cloneNode(true) as HTMLElement
  clone.removeAttribute('contenteditable')
  clone.style.minHeight = '0'
  clone.querySelectorAll('.is-editor-empty').forEach((el) => el.classList.remove('is-editor-empty'))
  host.appendChild(clone)
  ;(body.parentElement ?? body).appendChild(host) // inside .paper, so fonts and ink variables apply
  const base = clone.innerHTML
  const cap = capacity(body)

  return {
    fits(text: string): boolean {
      clone.innerHTML = base
      const lines = text.split('\n')
      let target = clone.lastElementChild as HTMLElement | null
      if (!target || !/^(P|H1|H2|H3)$/.test(target.tagName)) {
        target = document.createElement('p')
        clone.appendChild(target)
      }
      target.querySelector('br.ProseMirror-trailingBreak')?.remove()
      target.appendChild(document.createTextNode(lines[0]))
      for (const line of lines.slice(1)) {
        const p = document.createElement('p')
        p.textContent = line || '\u00a0'
        clone.appendChild(p)
      }
      return clone.offsetHeight <= cap
    },
    dispose: () => host.remove(),
  }
}

/** Append plain text (newlines = new paragraphs) at the very end of the page. */
function insertPlainAtEnd(editor: Editor, text: string) {
  const { state } = editor
  const tr = state.tr
  if (!state.doc.lastChild?.isTextblock) tr.insert(tr.doc.content.size, state.schema.nodes.paragraph.create())
  let pos = tr.doc.content.size - 1
  text.split('\n').forEach((line, i) => {
    if (i > 0) {
      tr.split(pos)
      pos += 2
    }
    if (line) {
      tr.insertText(line, pos)
      pos += line.length
    }
  })
  tr.setSelection(TextSelection.create(tr.doc, pos))
  tr.setMeta(SKIP_FIT, true)
  editor.view.dispatch(tr)
}

/** Write as much of `text` as fits at the end of this page. Returns what didn't fit. */
export function fillAtEnd(editor: Editor, text: string): string {
  const tokens = tokenize(text)
  if (!tokens.length || !bodyOf(editor)) return ''
  const m = measurer(editor)
  let lo = 0
  let hi = tokens.length
  try {
    // Largest number of tokens that still fits (binary search: ~10 tries for a long paste).
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2)
      if (m.fits(tokens.slice(0, mid).join(''))) lo = mid
      else hi = mid - 1
    }
  } finally {
    m.dispose()
  }
  const fitting = tokens.slice(0, lo).join('')
  if (fitting) insertPlainAtEnd(editor, fitting)
  // The next page starts fresh: no leading line break or spaces.
  return tokens.slice(lo).join('').replace(/^[\s]+/, '')
}

/** Remove the unfinished word at the very end of the page and return it (to carry it over whole). */
export function takeTrailingWord(editor: Editor): string {
  const { state } = editor
  const last = state.doc.lastChild
  if (!last?.isTextblock) return ''
  const word = last.textContent.match(/\S+$/)?.[0] ?? ''
  if (!word || word.length > 30 || word.length === last.textContent.length) return ''
  const end = state.doc.content.size - 1
  const tr = state.tr.delete(end - word.length, end)
  tr.setMeta(SKIP_FIT, true)
  editor.view.dispatch(tr)
  return word
}
