import { useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { BookCover } from '../components/BookCover'
import { RecoveryKeyCard } from '../components/RecoveryKeyCard'
import { api, type Me, type ThemeId } from '../lib/api'
import { parseRecoveryKey, recoveryKeys, restorePrivateKey } from '../lib/crypto'
import { makeAccountKeys, storeKeys } from '../lib/keys'
import { useAuth } from '../store/auth'
import { usePrefs } from '../store/prefs'
import { getTheme } from '../themes'

type Mode = 'signup' | 'login' | 'recover' | 'nokey'

export function AuthRoute() {
  const [mode, setMode] = useState<Mode>('signup')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [recovery, setRecovery] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  // After sign-up: the recovery key is shown before you go in.
  const [newAccount, setNewAccount] = useState<{ token: string; recoveryKey: string } | null>(null)
  const setToken = useAuth((s) => s.setToken)
  const themeId = usePrefs((s) => s.themeId) as ThemeId
  const night = usePrefs((s) => s.nightMode)
  const qc = useQueryClient()

  const enter = (token: string) => {
    qc.clear()
    setToken(token)
  }

  const signup = async () => {
    setBusy('Making your keys…')
    // The key pair and recovery key are made here, in your browser. The server gets the
    // public key and a backup of the private key that only the recovery key can open.
    const keys = await makeAccountKeys()
    setBusy('Creating your diary…')
    const { access_token } = await api<{ access_token: string }>('/auth/signup', {
      method: 'POST',
      json: { email, password, display_name: name || null, keys: keys.body },
    })
    const me = await api<Me>('/me', { token: access_token })
    await storeKeys(me.id, keys.privateKey)
    setNewAccount({ token: access_token, recoveryKey: keys.recoveryKey })
  }

  const login = async () => {
    setBusy('Opening…')
    const { access_token } = await api<{ access_token: string }>('/auth/login', {
      method: 'POST',
      json: { email, password },
    })
    enter(access_token)
  }

  const recover = async () => {
    const secret = parseRecoveryKey(recovery)
    if (!secret) throw new Error('That doesn’t look like a recovery key (8 groups of 4 letters and numbers).')
    setBusy('Checking your recovery key…')
    const { backupKey, proof } = await recoveryKeys(secret)
    const { access_token } = await api<{ access_token: string }>('/auth/recover', {
      method: 'POST',
      json: { email, recovery_proof: proof, new_password: password },
    })
    // The same recovery key opens the backup of your private key: this device is ready too.
    const { key_backup } = await api<{ key_backup: string | null }>('/me/keys', { token: access_token })
    if (key_backup) {
      const me = await api<Me>('/me', { token: access_token })
      await storeKeys(me.id, await restorePrivateKey(key_backup, backupKey))
    }
    enter(access_token)
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    try {
      await (mode === 'signup' ? signup() : mode === 'login' ? login() : recover())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong')
    } finally {
      setBusy(null)
    }
  }

  const switchTo = (m: Mode) => {
    setMode(m)
    setError(null)
  }

  return (
    <div className="relative z-10 mx-auto grid min-h-dvh max-w-5xl items-center gap-10 px-5 py-10 md:grid-cols-2">
      <div className="hidden justify-center md:flex">
        <BookCover theme={getTheme(themeId)} night={night} title="My Diary" className="w-[300px] -rotate-3" />
      </div>

      <div className="glass rise mx-auto w-full max-w-sm rounded-3xl p-7 shadow-xl">
        {newAccount ? (
          <RecoveryKeyCard
            recoveryKey={newAccount.recoveryKey}
            email={email}
            doneLabel="Open my diary"
            onDone={() => enter(newAccount.token)}
          />
        ) : (
          <>
            <h1 className="font-heading text-4xl text-accent">omoide</h1>
            <p className="mb-6 text-sm text-muted">思い出 · a diary that feels like a real book</p>

            {mode === 'nokey' && <ForgotKeyHelp email={email} onBack={() => switchTo('recover')} />}
            {(mode === 'signup' || mode === 'login') && (
              <div role="tablist" className="mb-5 grid grid-cols-2 rounded-full bg-bg2 p-1 text-sm">
                {(['signup', 'login'] as const).map((m) => (
                  <button
                    key={m}
                    role="tab"
                    aria-selected={mode === m}
                    onClick={() => switchTo(m)}
                    className={`rounded-full py-2 font-semibold transition-colors ${mode === m ? 'bg-paper shadow' : 'text-muted'}`}
                  >
                    {m === 'signup' ? 'Sign up' : 'Log in'}
                  </button>
                ))}
              </div>
            )}
            {mode === 'recover' && (
              <div className="mb-4">
                <h2 className="font-semibold">Forgot your password?</h2>
                <p className="text-sm text-muted">Your recovery key sets a new one and opens your diaries again.</p>
              </div>
            )}

            {mode !== 'nokey' && (
              <form onSubmit={submit} className="space-y-3">
                {mode === 'signup' && (
                  <label className="block text-sm">
                    <span className="mb-1 block font-semibold">Your name</span>
                    <input className="field" value={name} onChange={(e) => setName(e.target.value)} autoComplete="nickname" maxLength={80} />
                    <span className="mt-1 block text-xs text-muted">Friends you share with see this name</span>
                  </label>
                )}
                <label className="block text-sm">
                  <span className="mb-1 block font-semibold">Email</span>
                  <input className="field" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
                </label>
                {mode === 'recover' && (
                  <label className="block text-sm">
                    <span className="mb-1 block font-semibold">Recovery key</span>
                    <input
                      className="field font-mono tracking-wider"
                      required
                      placeholder="XXXX-XXXX-XXXX-XXXX-…"
                      value={recovery}
                      onChange={(e) => setRecovery(e.target.value)}
                      autoComplete="off"
                      spellCheck={false}
                    />
                    <button type="button" className="mt-1 block text-xs text-accent underline" onClick={() => switchTo('nokey')}>
                      Forgot key?
                    </button>
                  </label>
                )}
                <label className="block text-sm">
                  <span className="mb-1 block font-semibold">{mode === 'recover' ? 'New password' : 'Password'}</span>
                  <input
                    className="field"
                    type="password"
                    required
                    minLength={mode === 'login' ? undefined : 8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  />
                  {mode !== 'login' && <span className="mt-1 block text-xs text-muted">At least 8 characters</span>}
                </label>
                {error && (
                  <p role="alert" className="rounded-xl bg-bg2 px-3 py-2 text-sm">
                    {error}
                  </p>
                )}
                <button className="btn btn-primary w-full" disabled={!!busy}>
                  {busy ?? (mode === 'signup' ? 'Create my diary' : mode === 'login' ? 'Open my diary' : 'Set new password')}
                </button>
              </form>
            )}
            <p className="mt-4 text-center text-sm">
              {mode === 'login' && (
                <button className="text-accent underline" onClick={() => switchTo('recover')}>
                  Forgot your password?
                </button>
              )}
              {mode === 'recover' && (
                <button className="text-accent underline" onClick={() => switchTo('login')}>
                  Back to log in
                </button>
              )}
            </p>
          </>
        )}
      </div>
    </div>
  )
}

/**
 * "Forgot key?": the server never has anyone's recovery key, so it can't send it. These are
 * the honest ways back, in the order most likely to work.
 */
function ForgotKeyHelp({ email, onBack }: { email: string; onBack: () => void }) {
  const search = 'https://mail.google.com/mail/u/0/#search/' + encodeURIComponent('"My Omoide recovery key"')
  return (
    <div className="space-y-4 text-sm">
      <div>
        <h2 className="font-semibold">Forgot your recovery key?</h2>
        <p className="text-muted">Nobody else has it, not even Omoide. Try these:</p>
      </div>
      <section>
        <h3 className="font-semibold">1. Did you mail it to yourself?</h3>
        <p className="text-muted">
          Search your inbox{email ? ` (${email})` : ''} for “My Omoide recovery key”.
        </p>
        <a className="btn btn-ghost mt-2 w-full text-center" href={search} target="_blank" rel="noopener noreferrer">
          Search my Gmail
        </a>
      </section>
      <section>
        <h3 className="font-semibold">2. Still signed in on another phone or laptop?</h3>
        <p className="text-muted">
          Open Omoide there, go to Settings → New recovery key, and mail the new key to yourself. Then come back here
          and use it.
        </p>
      </section>
      <section>
        <h3 className="font-semibold">3. Neither works?</h3>
        <p className="text-muted">
          Your diaries are locked with that key, and nobody can open them without it. You can sign up again with a
          different email, and friends can share their pages with you again.
        </p>
      </section>
      <button type="button" className="btn btn-primary w-full" onClick={onBack}>
        Back
      </button>
    </div>
  )
}
