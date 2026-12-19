import Collaboration from '@tiptap/extension-collaboration'
import Placeholder from '@tiptap/extension-placeholder'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import type * as Y from 'yjs'
import { usePageDoc } from '../lib/hooks'
import { retryLoad } from '../lib/pageDocs'

const PROMPTS = [
  'Dear diary…',
  'What made you smile today?',
  'Something on your mind…',
  'Today I noticed…',
  'A little memory to keep…',
]

/** TipTap editor bound to the page's Yjs doc. Autosave happens in pageDocs.ts. */
export function PageEditor({ pageId, index }: { pageId: string; index: number }) {
  const entry = usePageDoc(pageId)

  if (entry.status === 'loading') {
    return <p className="pt-2 font-ui text-sm text-muted italic">Opening page…</p>
  }
  if (entry.status === 'error') {
    return (
      <div className="space-y-2 pt-3 font-ui text-sm text-muted">
        <p>This page couldn’t be opened. {entry.error}</p>
        <button className="btn btn-ghost" onClick={() => retryLoad(pageId)}>
          Try again
        </button>
      </div>
    )
  }
  return <BoundEditor doc={entry.doc} placeholder={PROMPTS[index % PROMPTS.length]} />
}

function BoundEditor({ doc, placeholder }: { doc: Y.Doc; placeholder: string }) {
  const editor = useEditor(
    {
      extensions: [
        // Yjs keeps its own undo history (per user, which Milestone 3 needs), so TipTap's is off.
        StarterKit.configure({ undoRedo: false, codeBlock: false, code: false, horizontalRule: false, link: false }),
        Collaboration.configure({ document: doc, field: 'body' }),
        Placeholder.configure({ placeholder }),
      ],
      editorProps: {
        attributes: { class: 'diary-text', 'aria-label': 'Diary page', spellcheck: 'true' },
      },
    },
    [doc],
  )
  return <EditorContent editor={editor} className="min-h-full" />
}
