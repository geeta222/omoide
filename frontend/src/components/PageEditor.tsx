import type { Editor } from '@tiptap/core'
import Collaboration from '@tiptap/extension-collaboration'
import CollaborationCaret from '@tiptap/extension-collaboration-caret'
import Placeholder from '@tiptap/extension-placeholder'
import { TextStyle } from '@tiptap/extension-text-style'
import type { Transaction } from '@tiptap/pm/state'
import { ReplaceStep } from '@tiptap/pm/transform'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { ySyncPluginKey } from '@tiptap/y-tiptap'
import { useEffect } from 'react'
import type { Awareness } from 'y-protocols/awareness'
import type * as Y from 'yjs'
import { AuthorMark, Authorship, authorsIn } from '../lib/authorship'
import { recentMood } from '../lib/ai/moodIndex'
import { registerEditor } from '../lib/editors'
import { promptFor } from '../lib/ai/prompts'
import { usePageDoc } from '../lib/hooks'
import { getLocalUser, retryLoad } from '../lib/pageDocs'
import { fillAtEnd, isOverflowing, SKIP_FIT, takeTrailingWord } from '../lib/pageFit'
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
 * A change made the page's writing taller than the page. Undo just that change, then:
 * - writing at the end of the page: keep what fits here and carry the rest (with the
 *   unfinished word) to the next page, like turning to a new sheet of paper;
 * - writing in the middle: there's no room to push text down, so say the page is full.
 */
function handleOverflow(editor: Editor, tr: Transaction, pageId: string) {
  if (tr.getMeta(SKIP_FIT) || tr.getMeta(ySyncPluginKey)?.isChangeOrigin || editor.view.composing) return
  if (!isOverflowing(editor)) return

  const inserted = tr.steps
    .map((s) => (s instanceof ReplaceStep ? s.slice.content.textBetween(0, s.slice.content.size, '\n', '\n') : ''))
    .join('')
  const atEnd = tr.selection.empty && tr.selection.head >= tr.doc.content.size - 1

  try {
    const undo = editor.state.tr
    for (let i = tr.steps.length - 1; i >= 0; i--) undo.step(tr.steps[i].invert(tr.docs[i]))
    undo.setMeta(SKIP_FIT, true).setMeta('addToHistory', false)
    editor.view.dispatch(undo)
  } catch {
    return // couldn't undo cleanly: leave it, the page becomes scrollable instead
  }

  const { setCarry, showNotice, canAddPages, pageOrder } = useBookUi.getState()
  const isLast = pageOrder[pageOrder.length - 1] === pageId
  // Can't carry on: in the middle of the page, or on the last page you're allowed to write.
  if (!atEnd || (isLast && !canAddPages)) {
    showNotice(pageId, 'This page is full')
    return
  }
  // Carry a half-typed word over whole, instead of splitting it across pages.
  const carriedWord = /^\S/.test(inserted) ? takeTrailingWord(editor) : ''
  const rest = carriedWord ? `${carriedWord}${inserted}` : fillAtEnd(editor, inserted)
  setCarry({ fromPageId: pageId, text: rest })
}

/**
 * Between "this page is full" and the cursor landing on the next page there's a short gap
 * (maybe a page turn). Anything typed on the full page in that gap belongs on the next one.
 */
function redirectTyping(pageId: string, text: string): boolean {
  const s = useBookUi.getState()
  if (s.carry?.fromPageId === pageId) {
    s.setCarry({ ...s.carry, text: s.carry.text + text })
    return true
  }
  if (s.pending?.from === pageId) {
    s.setPending({ ...s.pending, text: s.pending.text + text })
    return true
  }
  return false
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
        StarterKit.configure({ undoRedo: false, codeBlock: false, code: false, horizontalRule: false, link: false }),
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
        AuthorMark,
        Authorship.configure({ author: getLocalUser }),
        Placeholder.configure({ placeholder: readOnly ? '' : placeholder }),
      ],
      editorProps: {
        attributes: { class: 'diary-text', 'aria-label': 'Diary page', spellcheck: 'true' },
        handleTextInput: (_view, _from, _to, text) => redirectTyping(pageId, text),
        handleKeyDown: (_view, e) => e.key === 'Enter' && !e.shiftKey && redirectTyping(pageId, '\n'),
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
  useEffect(() => (editor ? registerEditor(pageId, editor) : undefined), [editor, pageId])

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

  // This page is where carried-over writing continues: take it, and the cursor.
  const pending = useBookUi((s) => (s.pending?.pageId === pageId && s.pending.ready ? s.pending : null))
  useEffect(() => {
    if (!editor || !pending) return
    // Take focus first, then read the freshest text (keys typed during the page turn were
    // appended to it), so not a single keystroke can land back on the full page.
    // (TipTap's focus() waits a frame; ProseMirror's view.focus() is immediate.)
    editor.commands.setTextSelection(editor.state.doc.content.size)
    editor.view.focus()
    const { setPending, setCarry, pending: latest } = useBookUi.getState()
    const text = latest?.pageId === pageId ? latest.text : pending.text
    setPending(null)
    const rest = text ? fillAtEnd(editor, text) : ''
    editor.commands.focus('end')
    if (rest) setCarry({ fromPageId: pageId, text: rest }) // still more: keep going
  }, [editor, pending, pageId])

  return <EditorContent editor={editor} className="min-h-full" />
}
