import { useQuery } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { api } from '../lib/api'
import { useUnlock } from '../lib/hooks'
import { passkeysSupported, unlockWithPasskey, type PasskeyInfo } from '../lib/passkeys'
import { useLocks } from '../store/locks'

/** Asks for a diary's lock code (or your fingerprint / face) before it opens. */
export function UnlockForm({ bookId, onUnlocked }: { bookId: string; onUnlocked: () => void }) {
  const [code, setCode] = useState('')
  const unlock = useUnlock(bookId)
  const [passkeyError, setPasskeyError] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const passkeys = useQuery({
    queryKey: ['passkeys'],
    queryFn: () => api<PasskeyInfo[]>('/passkeys'),
    enabled: passkeysSupported(),
    staleTime: 60_000,
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!code) return
    // mutateAsync, not mutate's callbacks: this form unmounts the moment the diary unlocks,
    // and per-call callbacks are dropped once their component is gone.
    unlock.mutateAsync(code).then(onUnlocked, () => setCode(''))
  }

  const usePasskey = async () => {
    setPasskeyError(null)
    setChecking(true)
    try {
      useLocks.getState().setToken(bookId, await unlockWithPasskey(bookId))
      onUnlocked()
    } catch (err) {
      setPasskeyError(err instanceof Error && err.name !== 'NotAllowedError' ? err.message : 'That didn’t work. Try again, or type the code.')
    } finally {
      setChecking(false)
    }
  }

  return (
    <form onSubmit={submit} className="flex w-full max-w-xs flex-col items-center gap-2">
      <label htmlFor="unlock-code" className="text-sm font-semibold tracking-wide text-muted uppercase">
        This diary is locked
      </label>
      <div className="flex w-full gap-2">
        <input
          id="unlock-code"
          autoFocus
          type="password"
          autoComplete="off"
          maxLength={12}
          placeholder="Enter your code"
          className="field text-center tracking-[0.3em]"
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        <button className="btn btn-primary" disabled={!code || unlock.isPending}>
          Open
        </button>
      </div>
      {!!passkeys.data?.length && (
        <button type="button" className="btn btn-ghost w-full" onClick={usePasskey} disabled={checking}>
          {checking ? 'Waiting for your device…' : 'Use fingerprint or face'}
        </button>
      )}
      <p role="alert" className="min-h-5 text-sm text-muted">
        {unlock.isError ? unlock.error.message : (passkeyError ?? '')}
      </p>
    </form>
  )
}
