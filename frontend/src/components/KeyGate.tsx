import { lazy, Suspense, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { api, type Me } from '../lib/api'
import { parseRecoveryKey, recoveryKeys, restorePrivateKey } from '../lib/crypto'
import { loadKeys, makeAccountKeys, storeKeys, useKeys } from '../lib/keys'
import { useMe } from '../lib/hooks'
import { RecoveryKeyCard } from './RecoveryKeyCard'

// QR code making and scanning only download when needed.
const ShowLinkQr = lazy(() => import('./LinkDevice').then((m) => ({ default: m.ShowLinkQr })))

/**
 * Makes sure this device holds your private key before you open diaries:
 * - an account from before encryption gets its keys (and a recovery key) once;
 * - a new device is linked with a QR code from another device, or with the recovery key.
 */
export function KeyGate({ children }: { children: ReactNode }) {
  const me = useMe()
  const status = useKeys((s) => s.status)
  const [skipped, setSkipped] = useState(() => sessionStorage.getItem('omoide-key-skip') === '1')
  // The recovery key is shown once, right after it's made (kept here while it's on screen).
  const [shown, setShown] = useState<string | null>(null)

  useEffect(() => {
    if (me.data) void loadKeys(me.data)
  }, [me.data])

  if (shown) {
    return (
      <Card>
        <RecoveryKeyCard recoveryKey={shown} email={me.data?.email ?? ''} onDone={() => setShown(null)} />
      </Card>
    )
  }
  if (!me.data || status === 'loading') {
    // Offline with a cached shelf: don't block, just carry on.
    if (me.isError || (!me.data && !navigator.onLine)) return <>{children}</>
    return <p className="p-10 text-center text-muted">Opening…</p>
  }
  if (status === 'none') return <SetUpKeys me={me.data} onMade={setShown} />
  if (status === 'missing' && !skipped) {
    return (
      <NewDevice
        me={me.data}
        onSkip={() => {
          sessionStorage.setItem('omoide-key-skip', '1')
          setSkipped(true)
        }}
      />
    )
  }
  return <>{children}</>
}

function Card({ children }: { children: ReactNode }) {
  return <div className="glass rise mx-auto mt-6 w-full max-w-md rounded-3xl p-6 shadow-xl">{children}</div>
}

function SetUpKeys({ me, onMade }: { me: Me; onMade: (recoveryKey: string) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const setUp = async () => {
    setBusy(true)
    setError(null)
    try {
      const keys = await makeAccountKeys()
      await api('/me/keys', { method: 'PUT', json: keys.body })
      await storeKeys(me.id, keys.privateKey)
      onMade(keys.recoveryKey)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <h2 className="font-heading text-2xl text-accent">Lock your diaries</h2>
      <p className="mt-2 text-sm text-muted">
        Omoide now encrypts every page in your browser before it’s saved. Only you, and friends you share a page with,
        can read it. Not even the server can.
      </p>
      <p className="mt-2 text-sm text-muted">This takes a second, and gives you a recovery key to keep safe.</p>
      {error && <p className="mt-3 text-sm">{error}</p>}
      <button className="btn btn-primary mt-4 w-full" onClick={setUp} disabled={busy}>
        {busy ? 'Making your keys…' : 'Turn on encryption'}
      </button>
    </Card>
  )
}

function NewDevice({ me, onSkip }: { me: Me; onSkip: () => void }) {
  const [tab, setTab] = useState<'qr' | 'recovery'>('qr')
  return (
    <Card>
      <h2 className="font-heading text-2xl text-accent">Open your diaries here</h2>
      <p className="mt-1 mb-4 text-sm text-muted">
        Your diaries are encrypted, and this device doesn’t have your key yet.
      </p>
      <div role="tablist" className="mb-4 grid grid-cols-2 rounded-full bg-bg2 p-1 text-sm">
        {(['qr', 'recovery'] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`rounded-full py-2 font-semibold ${tab === t ? 'bg-paper shadow' : 'text-muted'}`}
          >
            {t === 'qr' ? 'Use another device' : 'Use recovery key'}
          </button>
        ))}
      </div>
      {tab === 'qr' ? (
        <Suspense fallback={<p className="text-center text-sm text-muted">Making a code…</p>}>
          <ShowLinkQr userId={me.id} onLinked={() => {}} />
        </Suspense>
      ) : (
        <UseRecoveryKey me={me} />
      )}
      <button className="mt-4 w-full text-center text-xs text-muted underline" onClick={onSkip}>
        Not now (encrypted pages won’t open on this device)
      </button>
    </Card>
  )
}

function UseRecoveryKey({ me }: { me: Me }) {
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    const secret = parseRecoveryKey(text)
    if (!secret) return setError('That doesn’t look like a recovery key (8 groups of 4 letters and numbers).')
    setBusy(true)
    try {
      const { key_backup } = await api<{ key_backup: string | null }>('/me/keys')
      if (!key_backup) throw new Error('No backup found for this account.')
      const { backupKey } = await recoveryKeys(secret)
      const priv = await restorePrivateKey(key_backup, backupKey).catch(() => {
        throw new Error('That recovery key doesn’t match this account.')
      })
      await storeKeys(me.id, priv)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <input
        className="field font-mono tracking-wider"
        placeholder="XXXX-XXXX-XXXX-XXXX-…"
        value={text}
        onChange={(e) => setText(e.target.value)}
        autoComplete="off"
        spellCheck={false}
        aria-label="Recovery key"
      />
      {error && <p className="text-sm">{error}</p>}
      <button className="btn btn-primary w-full" disabled={busy || !text}>
        {busy ? 'Opening…' : 'Open my diaries'}
      </button>
    </form>
  )
}
