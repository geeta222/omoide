import { useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { BookCover } from '../components/BookCover'
import { api, type ThemeId } from '../lib/api'
import { useAuth } from '../store/auth'
import { usePrefs } from '../store/prefs'
import { getTheme } from '../themes'

export function AuthRoute() {
  const [mode, setMode] = useState<'login' | 'signup'>('signup')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const setToken = useAuth((s) => s.setToken)
  const themeId = usePrefs((s) => s.themeId) as ThemeId
  const night = usePrefs((s) => s.nightMode)
  const qc = useQueryClient()

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      const body = mode === 'signup' ? { email, password, display_name: name || null } : { email, password }
      const { access_token } = await api<{ access_token: string }>(`/auth/${mode}`, { method: 'POST', json: body })
      qc.clear()
      setToken(access_token)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="relative z-10 mx-auto grid min-h-dvh max-w-5xl items-center gap-10 px-5 py-10 md:grid-cols-2">
      <div className="hidden justify-center md:flex">
        <BookCover theme={getTheme(themeId)} night={night} title="My Diary" className="w-[300px] -rotate-3" />
      </div>

      <div className="glass rise mx-auto w-full max-w-sm rounded-3xl p-7 shadow-xl">
        <h1 className="font-hand text-5xl text-accent">omoide</h1>
        <p className="mb-6 text-sm text-muted">思い出 · a diary that feels like a real book</p>

        <div role="tablist" className="mb-5 grid grid-cols-2 rounded-full bg-bg2 p-1 text-sm">
          {(['signup', 'login'] as const).map((m) => (
            <button
              key={m}
              role="tab"
              aria-selected={mode === m}
              onClick={() => {
                setMode(m)
                setError(null)
              }}
              className={`rounded-full py-2 font-semibold transition-colors ${mode === m ? 'bg-paper shadow' : 'text-muted'}`}
            >
              {m === 'signup' ? 'Sign up' : 'Log in'}
            </button>
          ))}
        </div>

        <form onSubmit={submit} className="space-y-3">
          {mode === 'signup' && (
            <label className="block text-sm">
              <span className="mb-1 block font-semibold">Your name</span>
              <input className="field" value={name} onChange={(e) => setName(e.target.value)} autoComplete="nickname" maxLength={80} />
            </label>
          )}
          <label className="block text-sm">
            <span className="mb-1 block font-semibold">Email</span>
            <input className="field" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-semibold">Password</span>
            <input
              className="field"
              type="password"
              required
              minLength={mode === 'signup' ? 8 : undefined}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            />
            {mode === 'signup' && <span className="mt-1 block text-xs text-muted">At least 8 characters</span>}
          </label>
          {error && (
            <p role="alert" className="rounded-xl bg-bg2 px-3 py-2 text-sm">
              {error}
            </p>
          )}
          <button className="btn btn-primary w-full" disabled={busy}>
            {busy ? '…' : mode === 'signup' ? 'Create my diary' : 'Open my diary'}
          </button>
        </form>
      </div>
    </div>
  )
}
