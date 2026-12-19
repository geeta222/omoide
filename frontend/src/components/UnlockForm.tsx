import { useState, type FormEvent } from 'react'
import { useUnlock } from '../lib/hooks'

/** Asks for a diary's lock code before it opens. */
export function UnlockForm({ bookId, onUnlocked }: { bookId: string; onUnlocked: () => void }) {
  const [code, setCode] = useState('')
  const unlock = useUnlock(bookId)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!code) return
    // mutateAsync, not mutate's callbacks: this form unmounts the moment the diary unlocks,
    // and per-call callbacks are dropped once their component is gone.
    unlock.mutateAsync(code).then(onUnlocked, () => setCode(''))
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
      <p role="alert" className="min-h-5 text-sm text-muted">
        {unlock.isError ? unlock.error.message : ''}
      </p>
    </form>
  )
}
