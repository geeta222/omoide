import { Share2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Access, Book, Page, Share } from '../lib/api'
import { useChangeAccess, useCreateInvite, useInvites, useRemoveShare, useRevokeInvite, useShares } from '../lib/hooks'

const EXPIRY = [
  { hours: 24, label: '1 day' },
  { hours: 72, label: '3 days' },
  { hours: 168, label: '7 days' },
]

/**
 * Owner: invite friends to the whole diary or one page, see who has access, change it,
 * and remove people. Friends: see who shared it and what they can do.
 */
export function SharePanel({
  book,
  page,
  pageNumber,
  onRemoved,
}: {
  book: Book
  page: Page | undefined
  pageNumber: number | undefined
  /** A friend lost access: the keys they knew get changed. */
  onRemoved: () => void
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const owner = book.role === 'owner'

  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  return (
    <div className="relative" ref={ref}>
      <button
        className="icon-tool"
        aria-label={owner ? 'Share' : 'Shared with you'}
        data-tip={owner ? 'Share' : 'Shared with you'}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Share2 size={18} aria-hidden />
      </button>
      {open && (
        <div data-keep-open className="tool-pop rise absolute top-full left-0 z-40 mt-2 max-h-[80dvh] w-[min(94vw,24rem)] space-y-4 overflow-y-auto rounded-2xl border border-border bg-paper p-4 text-sm shadow-xl">
          {owner ? (
            <>
              <InviteForm book={book} page={page} pageNumber={pageNumber} />
              <hr className="border-border" />
              <SharedWith book={book} onRemoved={onRemoved} />
              <PendingLinks book={book} />
            </>
          ) : (
            <FriendView book={book} />
          )}
        </div>
      )}
    </div>
  )
}

function FriendView({ book }: { book: Book }) {
  const what =
    book.role === null
      ? `${book.page_count} ${book.page_count === 1 ? 'page' : 'pages'} of this diary`
      : 'this whole diary'
  return (
    <p>
      <b>{book.owner_name ?? 'A friend'}</b> shared {what} with you.{' '}
      {book.role === 'read' ? 'You can read it.' : book.role === 'write' ? 'You can read and write in it.' : ''} Their
      other pages and diaries stay private.
    </p>
  )
}

function Choice<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
}) {
  return (
    <div role="radiogroup" aria-label={label} className="grid auto-cols-fr grid-flow-col gap-1 rounded-full bg-bg2 p-1">
      {options.map((o) => (
        <button
          type="button"
          key={String(o.value)}
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`rounded-full px-2 py-1.5 text-xs font-semibold ${value === o.value ? 'bg-paper shadow' : 'text-muted'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

function InviteForm({ book, page, pageNumber }: { book: Book; page: Page | undefined; pageNumber: number | undefined }) {
  const [scope, setScope] = useState<'book' | 'page'>('book')
  const [access, setAccess] = useState<Access>('read')
  const [hours, setHours] = useState(72)
  const [link, setLink] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const create = useCreateInvite(book)

  const make = async () => {
    setCopied(false)
    setLink(await create.mutateAsync({ page: scope === 'page' ? (page ?? null) : null, access, expires_hours: hours }))
  }
  const copy = async () => {
    if (!link) return
    await navigator.clipboard?.writeText(link).catch(() => {})
    setCopied(true)
  }

  return (
    <div className="space-y-2">
      <p className="font-semibold">Invite a friend</p>
      <Choice
        label="What to share"
        value={scope}
        onChange={(v) => {
          setScope(v)
          setLink(null)
        }}
        options={[
          { value: 'book', label: 'Whole diary' },
          ...(page ? [{ value: 'page' as const, label: `Only page ${pageNumber}` }] : []),
        ]}
      />
      <Choice
        label="Access"
        value={access}
        onChange={(v) => {
          setAccess(v)
          setLink(null)
        }}
        options={[
          { value: 'read', label: 'Read only' },
          { value: 'write', label: 'Read + write' },
        ]}
      />
      <Choice
        label="Link works for"
        value={hours}
        onChange={(v) => {
          setHours(v)
          setLink(null)
        }}
        options={EXPIRY.map((e) => ({ value: e.hours, label: e.label }))}
      />
      {link ? (
        <div className="space-y-1">
          <div className="flex gap-2">
            <input className="field py-2 text-xs" readOnly value={link} aria-label="Invite link" onFocus={(e) => e.target.select()} />
            <button className="btn btn-primary" onClick={copy}>
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <p className="text-xs text-muted">
            Works once, for one friend. The part after # holds the diary’s key: it never reaches our server.
          </p>
        </div>
      ) : (
        <button className="btn btn-primary w-full" onClick={make} disabled={create.isPending}>
          {create.isPending ? 'Making a link…' : 'Make invite link'}
        </button>
      )}
      {create.isError && <p>{create.error.message}</p>}
    </div>
  )
}

function SharedWith({ book, onRemoved }: { book: Book; onRemoved: () => void }) {
  const shares = useShares(book.id)
  const change = useChangeAccess(book.id)
  const remove = useRemoveShare(book.id)
  const [confirm, setConfirm] = useState<string | null>(null)

  const list = shares.data ?? []
  return (
    <div className="space-y-2">
      <p className="font-semibold">Shared with</p>
      {shares.isLoading && <p className="text-muted">Loading…</p>}
      {!shares.isLoading && list.length === 0 && <p className="text-muted">Only you can see this diary.</p>}
      <ul className="space-y-2">
        {list.map((s: Share) => (
          <li key={s.id} className="rounded-xl bg-bg2 px-3 py-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-semibold">{s.user.display_name || s.user.email}</p>
                <p className="truncate text-xs text-muted">
                  {s.page_id ? `Page ${s.page_number}` : 'Whole diary'} · {s.user.email}
                </p>
              </div>
              <select
                className="rounded-full border border-border bg-paper px-2 py-1 text-xs"
                aria-label={`Access for ${s.user.display_name || s.user.email}`}
                value={s.access}
                onChange={(e) => change.mutate({ id: s.id, access: e.target.value as Access })}
              >
                <option value="read">Read only</option>
                <option value="write">Read + write</option>
              </select>
            </div>
            <div className="mt-1 flex justify-end gap-2 text-xs">
              {confirm === s.id ? (
                <>
                  <span className="text-muted">Remove them now?</span>
                  <button
                    className="font-semibold text-accent"
                    onClick={() =>
                      remove.mutate(s.id, {
                        onSuccess: () => {
                          setConfirm(null)
                          onRemoved()
                        },
                      })
                    }
                  >
                    Remove
                  </button>
                  <button onClick={() => setConfirm(null)}>Keep</button>
                </>
              ) : (
                <button className="text-muted underline" onClick={() => setConfirm(s.id)}>
                  Remove
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {(change.isError || remove.isError) && <p>{(change.error ?? remove.error)?.message}</p>}
    </div>
  )
}

function PendingLinks({ book }: { book: Book }) {
  const invites = useInvites(book.id)
  const revoke = useRevokeInvite(book.id)
  if (!invites.data?.length) return null
  return (
    <div className="space-y-2">
      <p className="font-semibold">Links not used yet</p>
      <ul className="space-y-1">
        {invites.data.map((i) => (
          <li key={i.id} className="flex items-center justify-between gap-2 text-xs">
            <span>
              {i.page_id ? `Page ${i.page_number}` : 'Whole diary'} · {i.access === 'write' ? 'Read + write' : 'Read only'}{' '}
              · until {new Date(i.expires_at).toLocaleDateString()}
            </span>
            <button className="text-muted underline" onClick={() => revoke.mutate(i.id)}>
              Cancel
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
