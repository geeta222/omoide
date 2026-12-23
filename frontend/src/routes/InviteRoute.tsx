import { Link, useNavigate, useParams } from 'react-router-dom'
import { BookCover } from '../components/BookCover'
import { useAcceptInvite, useInvitePreview } from '../lib/hooks'
import { usePrefs } from '../store/prefs'
import { getTheme } from '../themes'

/** A friend opened an invite link: show what it opens, and let them accept. */
export function InviteRoute() {
  const { token = '' } = useParams()
  const navigate = useNavigate()
  const night = usePrefs((s) => s.nightMode)
  const preview = useInvitePreview(token)
  const accept = useAcceptInvite(token)
  // The key's secret is in the #fragment: it never reached the server.
  const fragment = window.location.hash

  if (preview.isLoading) return <p className="p-10 text-center text-muted">Opening the invite…</p>
  if (preview.isError || !preview.data) {
    return (
      <Message title="This invite link doesn’t work" body={preview.error?.message ?? 'It may have been cancelled.'} />
    )
  }
  const p = preview.data
  if (p.status === 'own') {
    return <Message title="This is your own diary" body="Send the link to a friend instead." to={`/books/${p.book_id}`} />
  }
  if (p.status !== 'ok') {
    return (
      <Message
        title={p.status === 'expired' ? 'This invite link has expired' : 'This invite link was already used'}
        body={`Ask ${p.owner_name ?? 'your friend'} for a new one.`}
      />
    )
  }

  const what = p.page_id ? `page ${p.page_number} of “${p.book_title}”` : `“${p.book_title}”`
  const how = p.access === 'write' ? 'read and write in' : 'read'

  const join = async () => {
    const res = await accept.mutateAsync({ preview: p, fragment })
    navigate(`/books/${res.book_id}`, { replace: true })
  }

  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-5 px-4 pt-6 pb-16 text-center">
      <BookCover theme={getTheme(p.theme)} cover={p.cover} night={night} title={p.book_title} size="sm" className="w-44" />
      <div>
        <h1 className="font-heading text-3xl">{p.owner_name} shared a diary with you</h1>
        <p className="mt-2 text-muted">
          You can {how} {what}.
          {p.page_id ? ' Only that page: the rest of the diary stays private.' : ' New pages they add are shared too.'}
        </p>
      </div>
      {accept.isError && (
        <p role="alert" className="rounded-xl bg-bg2 px-3 py-2 text-sm">
          {accept.error.message}
        </p>
      )}
      <div className="flex gap-2">
        <Link className="btn btn-ghost" to="/">
          Not now
        </Link>
        <button className="btn btn-primary" onClick={join} disabled={accept.isPending}>
          {accept.isPending ? 'Opening…' : 'Open the diary'}
        </button>
      </div>
      <p className="text-xs text-muted">Link works until {new Date(p.expires_at).toLocaleString()}.</p>
    </div>
  )
}

function Message({ title, body, to = '/' }: { title: string; body: string; to?: string }) {
  return (
    <div className="mx-auto max-w-md p-8 text-center">
      <h1 className="font-heading text-3xl">{title}</h1>
      <p className="mt-2 mb-5 text-muted">{body}</p>
      <Link className="btn btn-primary" to={to}>
        {to === '/' ? 'Back to your shelf' : 'Open it'}
      </Link>
    </div>
  )
}
