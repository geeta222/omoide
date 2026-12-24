import type { Editor } from '@tiptap/core'
import Collaboration from '@tiptap/extension-collaboration'
import CollaborationCaret from '@tiptap/extension-collaboration-caret'
import Placeholder from '@tiptap/extension-placeholder'
import { TextStyle } from '@tiptap/extension-text-style'
import type { Transaction } from '@tiptap/pm/state'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { ySyncPluginKey } from '@tiptap/y-tiptap'
import { useEffect } from 'react'
import type { Awareness } from 'y-protocols/awareness'
import type * as Y from 'yjs'
import { AuthorMark, Authorship, authorsIn } from '../lib/authorship'
import { recentMood } from '../lib/ai/moodIndex'
import { editorFor, registerEditor } from '../lib/editors'
import { promptFor } from '../lib/ai/prompts'
import { usePageDoc } from '../lib/hooks'
import { getLocalUser, retryLoad } from '../lib/pageDocs'
import { isOverflowing, SKIP_FIT } from '../lib/pageFit'
import { arrowAcross, canFlowOn, isWaiting, PageFlow, settle, settleShown, stopWaiting, takeCursor } from '../lib/pageFlow'
import { LetterStyle } from '../lib/textStyle'
import { useBookUi } from '../store/bookUi'

/** TipTap editor bound to the page's Yjs doc. Autosave happens in pageDocs.ts. */
export function PageEditor({ pageId, index }: { pageId: string; index: number }) {
  const entry = usePageDoc(pageId)

  if (entry.status === 'loading') {
    return <p className="pt-2 font-ui text-sm text-muted italic">{entry.error ?? 'Opening page…'}</p>
  }
  if (entry.status === 'error') {
    return (
      <div className="space-y-2 pt-3 font-ui text-sm text-muted">
        <p>{entry.closed ? entry.error : `This page couldn’t be opened. ${entry.error ?? ''}`}</p>
        {!entry.closed && (
          <button className="btn btn-ghost" onClick={() => retryLoad(pageId)}>
            Try again
          </button>
        )}
      </div>
    )
  }
  return (
    <BoundEditor
      pageId={pageId}
      doc={entry.doc}
      awareness={entry.awareness}
      readOnly={entry.role === 'read' || !!entry.closed}
      placeholder={promptFor(index, recentMood()?.valence ?? null)}
    />
  )
}

/**
 * A change made the page's writing taller than the page: what doesn't fit moves to the next
 * page (see pageFlow.ts). If there's nowhere for it to go (a page shared on its own, say),
 * undo the change and say the page is full.
 */
function handleOverflow(editor: Editor, tr: Transaction, pageId: string) {
  if (tr.getMeta(SKIP_FIT) || tr.getMeta(ySyncPluginKey)?.isChangeOrigin || editor.view.composing) return
  if (!isOverflowing(editor)) return
  if (canFlowOn(pageId)) return settle(pageId, true)

  try {
    const undo = editor.state.tr
    for (let i = tr.steps.length - 1; i >= 0; i--) undo.step(tr.steps[i].invert(tr.docs[i]))
    undo.setMeta(SKIP_FIT, true).setMeta('addToHistory', false)
    editor.view.dispatch(undo)
  } catch {
    return // couldn't undo cleanly: leave it, the page becomes scrollable instead
  }
  useBookUi.getState().showNotice(pageId, 'This page is full')
}

/** While the cursor is on its way to another page, anything typed belongs there. */
function redirectTyping(text: string): boolean {
  const { pending, patchPending } = useBookUi.getState()
  if (!pending) return false
  patchPending({ text: pending.text + text })
  return true
}

/** The first picture on the clipboard, if any (a copied image, not a copied web page). */
export function pictureIn(data: DataTransfer | null): File | null {
  if (!data) return null
  for (const item of data.items) {
    if (item.kind === 'file' && item.type.startsWith('image/')) return item.getAsFile()
  }
  return null
}

interface BoundProps {
  pageId: string
  doc: Y.Doc
  awareness: Awareness
  readOnly: boolean
  placeholder: string
}

/** A friend's cursor: a thin line in their colour with their name above it. */
function renderCaret(user: Record<string, string>) {
  const caret = document.createElement('span')
  caret.className = 'friend-caret'
  caret.style.setProperty('--caret', user.color ?? '#999')
  const label = document.createElement('span')
  label.className = 'friend-caret-label'
  label.textContent = user.name ?? 'A friend'
  caret.append(label)
  return caret
}

function BoundEditor({ pageId, doc, awareness, readOnly, placeholder }: BoundProps) {
  const editor = useEditor(
    {
      editable: !readOnly,
      extensions: [
        // Yjs keeps its own undo history, and it only tracks *your* changes: undo never
        // removes a friend's writing. So TipTap's own history is off.
        StarterKit.configure({ undoRedo: false, codeBlock: false, code: false, horizontalRule: false, link: false, trailingNode: false }),
        Collaboration.configure({ document: doc, field: 'body' }),
        CollaborationCaret.configure({
          provider: { awareness },
          user: getLocalUser() ?? { name: 'Me', color: '#999' },
          render: renderCaret,
          selectionRender: (user) => ({ nodeName: 'span', class: 'friend-selection', style: `--caret: ${user.color}` }),
        }),
        // Colour and size for any letters (bold, italic and underline come with StarterKit).
        TextStyle,
        LetterStyle,
        PageFlow,
        AuthorMark,
        Authorship.configure({ author: getLocalUser }),
        Placeholder.configure({ placeholder: readOnly ? '' : placeholder }),
      ],
      editorProps: {
        attributes: { class: 'diary-text', 'aria-label': 'Diary page', spellcheck: 'true' },
        handleTextInput: (_view, _from, _to, text) => redirectTyping(text),
        handleKeyDown: (_view, e) => {
          if (e.key === 'Enter' && !e.shiftKey) return redirectTyping('\n')
          const me = editorFor(pageId)
          return !!me && arrowAcross(me, pageId, e)
        },
        // A pasted picture becomes a sticker (it opens in the cut-out editor first).
        handlePaste: (_view, e) => {
          const file = readOnly ? null : pictureIn(e.clipboardData)
          if (!file) return false
          useBookUi.getState().setCutout({ file, pageId })
          return true
        },
      },
      onUpdate: ({ editor, transaction }) => handleOverflow(editor, transaction, pageId),
    },
    [doc],
  )

  // The toolbar above the book styles the writing on the page you're on.
  useEffect(() => {
    if (!editor) return
    const unregister = registerEditor(pageId, editor)
    const id = setTimeout(settleShown) // a full page may have been waiting for this one
    return () => {
      clearTimeout(id)
      unregister()
    }
  }, [editor, pageId])

  // Read only can change while the page is open (the owner changed your access).
  useEffect(() => {
    if (editor && editor.isEditable === readOnly) editor.setEditable(!readOnly)
  }, [editor, readOnly])

  // Who wrote what: once a page has more than one author, everyone's writing is marked.
  const setAuthors = useBookUi((s) => s.setAuthors)
  useEffect(() => {
    if (!editor) return
    const paper = (editor.view.dom as HTMLElement).closest('.paper')
    const check = () => {
      const authors = authorsIn(editor.state.doc)
      paper?.classList.toggle('show-authors', authors.length > 1)
      setAuthors(pageId, authors.length > 1 ? authors : [])
    }
    check()
    editor.on('update', check)
    return () => {
      editor.off('update', check)
    }
  }, [editor, pageId, setAuthors])

  // Writing that was already too tall (e.g. the window got smaller): let it scroll rather than hide it.
  useEffect(() => {
    if (!editor) return
    const body = (editor.view.dom as HTMLElement).closest('.paper-body')
    const check = () => body?.classList.toggle('can-scroll', isOverflowing(editor))
    const id = setTimeout(check, 300) // after fonts settle
    editor.on('update', check)
    return () => {
      clearTimeout(id)
      editor.off('update', check)
    }
  }, [editor])

  // The cursor arrives on this page.
  const pending = useBookUi((s) => (s.pending?.pageId === pageId && s.pending.ready ? s.pending : null))
  useEffect(() => {
    if (!editor || !pending) return
    if (isWaiting(pageId)) {
      // Still too full: the writing (and the cursor) may have to go on to the next page first.
      settleShown()
      if (useBookUi.getState().pending !== pending) return
      if (isWaiting(pageId)) {
        const id = setTimeout(() => {
          stopWaiting(pageId) // the next page won't open: carry on here
          useBookUi.getState().patchPending({})
        }, 6000)
        return () => clearTimeout(id)
      }
    }
    useBookUi.getState().setPending(null)
    takeCursor(editor, pending.head, pending.text)
  }, [editor, pending, pageId])

  // Phone keyboards compose whole words; check the page once a word is done.
  useEffect(() => {
    if (!editor) return
    const dom = editor.view.dom
    const done = () =>
      setTimeout(() => {
        if (!editor.isDestroyed && !editor.view.composing && isOverflowing(editor) && canFlowOn(pageId)) settle(pageId, true)
      }, 30)
    dom.addEventListener('compositionend', done)
    return () => dom.removeEventListener('compositionend', done)
  }, [editor, pageId])

  return <EditorContent editor={editor} className="min-h-full" />
}
