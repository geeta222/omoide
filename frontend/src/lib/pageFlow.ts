/**
 * Writing that doesn't fit on a page moves to the start of the next one, with its styling,
 * and the cursor goes along if it was in the part that moved. It works the same for typing,
 * pasting and styling, at the end of a page or in the middle of it.
 *
 * Writing is only ever taken off a page in the same step that puts it on the next one. While
 * the next page isn't there yet (being added, still opening, or offline) it stays where it is.
 */
import { Extension, type Editor } from '@tiptap/core'
import { Fragment, type Node as PMNode } from '@tiptap/pm/model'
import { TextSelection } from '@tiptap/pm/state'
import { useBookUi } from '../store/bookUi'
import { authorshipKey } from './authorship'
import { editorFor } from './editors'
import { canMeasure, cutPoint, isOverflowing, SKIP_FIT } from './pageFit'

/** `cont` marks a paragraph that began on the page before, so pushing more over joins it up again. */
export const PageFlow = Extension.create({
  name: 'pageFlow',
  addGlobalAttributes() {
    return [{ types: ['paragraph'], attributes: { cont: { default: null, rendered: false, keepOnSplit: false } } }]
  },
})

/** Pages that may be too full, but couldn't be sorted out yet. */
const waiting = new Set<string>()
export const isWaiting = (pageId: string) => waiting.has(pageId)
export const stopWaiting = (pageId: string) => void waiting.delete(pageId)

const nextOf = (pageId: string): string | undefined => {
  const { pageOrder } = useBookUi.getState()
  const i = pageOrder.indexOf(pageId)
  return i < 0 ? undefined : pageOrder[i + 1]
}

/** Is there anywhere for this page's extra writing to go? */
export function canFlowOn(pageId: string): boolean {
  const next = nextOf(pageId)
  if (!next) return useBookUi.getState().canAddPages
  return editorFor(next)?.isEditable ?? true
}

/** The part of the page from `cut` on, as whole blocks. */
function tailFrom(doc: PMNode, cut: number): PMNode[] {
  const $cut = doc.resolve(cut)
  const blocks: PMNode[] = []
  doc.cut(cut).forEach((n) => void blocks.push(n))
  const first = blocks[0]
  if (first?.type.name === 'orderedList' && $cut.depth > 0) {
    const start = (Number(first.attrs.start) || 1) + $cut.index(1) // go on counting
    blocks[0] = first.type.create({ ...first.attrs, start }, first.content, first.marks)
  } else if (first?.type.name === 'paragraph') {
    const cont = $cut.parent.isTextblock ? true : null
    blocks[0] = first.type.create({ ...first.attrs, cont }, first.content, first.marks)
  }
  return blocks
}

function putAtStart(editor: Editor, blocks: PMNode[]) {
  const { state } = editor
  const nodes = blocks.map((b) => state.schema.nodeFromJSON(b.toJSON())) // every editor has its own schema
  const first = state.doc.firstChild
  const last = nodes[nodes.length - 1]
  let replaced = 0
  if (state.doc.childCount === 1 && first?.type.name === 'paragraph' && !first.content.size) {
    replaced = state.doc.content.size
  } else if (first?.type.name === 'paragraph' && first.attrs.cont && last.type.name === 'paragraph') {
    nodes[nodes.length - 1] = last.copy(last.content.append(first.content))
    replaced = first.nodeSize
  }
  const tr = state.tr.replaceWith(0, replaced, Fragment.from(nodes))
  tr.setMeta(SKIP_FIT, true).setMeta('addToHistory', false).setMeta(authorshipKey, true) // keeps its writers
  editor.view.dispatch(tr)
}

/**
 * Move what doesn't fit on this page to the next, and so on down the pages.
 * `writing`: you're writing on this page now, so your cursor may move along.
 */
export function settle(pageId: string, writing = false) {
  const editor = editorFor(pageId)
  if (!editor || !canMeasure(editor)) return void waiting.add(pageId)
  waiting.delete(pageId)

  for (let spare = 0; spare < 4 && isOverflowing(editor); spare++) {
    const next = nextOf(pageId)
    if (!next) return askForPages(pageId)
    const nextEditor = editorFor(next)
    if (!nextEditor) return void waiting.add(pageId)
    if (!nextEditor.isEditable) return

    const cut = cutPoint(editor, spare)
    if (cut === null) continue
    const { pending, setPending } = useBookUi.getState()
    const { doc, selection } = editor.state
    const head = pending ? (pending.pageId === pageId ? pending.head : null) : writing ? selection.head : null
    const depth = doc.resolve(cut).depth

    putAtStart(nextEditor, tailFrom(doc, cut))
    const tr = editor.state.tr.delete(cut, doc.content.size)
    tr.setMeta(SKIP_FIT, true).setMeta('addToHistory', false)
    editor.view.dispatch(tr)

    if (head !== null && head >= cut) {
      setPending({ pageId: next, head: head - cut + depth, text: pending?.text ?? '', ready: false })
    }
    settle(next)
  }
}

/** Sort out the pages on screen that were waiting (for their size, or for the next page). */
export function settleShown() {
  const { shown, adding } = useBookUi.getState()
  if (adding) return
  for (const id of shown) if (waiting.has(id)) settle(id)
}

/** The last page is full: ask the book for two more. The book is rebuilt then, so remember the cursor. */
function askForPages(pageId: string) {
  const s = useBookUi.getState()
  if (!s.canAddPages) return
  if (!navigator.onLine) return s.showNotice(pageId, 'You’re offline: a new page can be added later')
  waiting.add(pageId)
  if (s.adding) return
  if (!s.pending) {
    const id = s.pageOrder.find((p) => editorFor(p)?.view.hasFocus())
    if (id) s.setPending({ pageId: id, head: editorFor(id)!.state.selection.head, text: '', ready: false })
  }
  s.setAdding(true)
}

/** Put the cursor where the writing goes on, with anything typed on the way there. */
export function takeCursor(editor: Editor, head: number, text: string) {
  const { state } = editor
  const at = Math.max(0, Math.min(head, state.doc.content.size))
  editor.view.dispatch(state.tr.setSelection(TextSelection.near(state.doc.resolve(at), -1)))
  editor.view.focus() // at once (TipTap's own focus() waits a frame)
  if (!text) return
  const tr = editor.state.tr
  text.split('\n').forEach((line, i) => {
    if (i > 0) tr.split(tr.selection.head)
    if (line) tr.insertText(line)
  })
  editor.view.dispatch(tr) // may fill this page too: then it moves on again
}

/** Arrow keys walk from the end of one page to the start of the next, and back. */
export function arrowAcross(editor: Editor, pageId: string, e: KeyboardEvent): boolean {
  if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return false
  const { selection, doc } = editor.state
  if (!selection.empty) return false
  const { pageOrder, setPending } = useBookUi.getState()
  const i = pageOrder.indexOf(pageId)
  const go = (id: string | undefined, head: number) => {
    if (i < 0 || !id || !editorFor(id)?.isEditable) return false
    setPending({ pageId: id, head, text: '', ready: false })
    return true
  }
  const atEnd = selection.head >= TextSelection.atEnd(doc).head
  const atStart = selection.head <= TextSelection.atStart(doc).head
  const lastBlock = selection.$head.end() === TextSelection.atEnd(doc).$head.end()
  const firstBlock = selection.$head.start() === TextSelection.atStart(doc).$head.start()
  if (e.key === 'ArrowRight' && atEnd) return go(pageOrder[i + 1], 0)
  if (e.key === 'ArrowDown' && lastBlock && editor.view.endOfTextblock('down')) return go(pageOrder[i + 1], 0)
  if (e.key === 'ArrowLeft' && atStart) return go(pageOrder[i - 1], Infinity)
  if (e.key === 'ArrowUp' && firstBlock && editor.view.endOfTextblock('up')) return go(pageOrder[i - 1], Infinity)
  return false
}
