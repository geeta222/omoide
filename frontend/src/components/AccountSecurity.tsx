import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api } from '../lib/api'
import { useMe } from '../lib/hooks'
import { makeNewRecovery, useKeys } from '../lib/keys'
import { addPasskey, passkeysSupported, type PasskeyInfo } from '../lib/passkeys'
import { SendKeyToDevice } from './LinkDevice'
import { RecoveryKeyCard } from './RecoveryKeyCard'

type Panel = 'link' | 'recovery' | 'passkeys'

/** "Link a new device", "New recovery key" and "Fingerprint or face unlock" (in Settings). */
export function AccountSecurityDialog({ panel, onClose }: { panel: Panel; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  const title = { link: 'Link a new device', recovery: 'New recovery key', passkeys: 'Fingerprint or face unlock' }[panel]

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      className="m-auto w-[min(92vw,26rem)] rounded-3xl border border-border bg-paper p-5 text-ink shadow-2xl backdrop:bg-black/30"
    >
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold">{title}</h2>
        <button className="btn btn-ghost" onClick={() => ref.current?.close()}>
          Close
        </button>
      </div>
      {panel === 'link' && <SendKeyToDevice onDone={() => ref.current?.close()} />}
      {panel === 'recovery' && <NewRecoveryKey onDone={() => ref.current?.close()} />}
      {panel === 'passkeys' && <Passkeys />}
    </dialog>
  )
}

function NewRecoveryKey({ onDone }: { onDone: () => void }) {
  const privateKey = useKeys((s) => s.privateKey)
  const me = useMe()
  const [password, setPassword] = useState('')
  const [made, setMade] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  if (!privateKey) return <p className="text-sm">Open your diaries on this device first.</p>
  if (made) return <RecoveryKeyCard recoveryKey={made} email={me.data?.email ?? ''} onDone={onDone} doneLabel="Done" />

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    try {
      const next = await makeNewRecovery(privateKey)
      await api('/me/recovery', {
        method: 'PUT',
        json: { key_backup: next.key_backup, recovery_proof: next.recovery_proof, password },
      })
      setMade(next.recoveryKey)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong')
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3 text-sm">
      <p className="text-muted">Lost your recovery key? Make a new one. The old one stops working.</p>
      <input
        type="password"
        className="field"
        placeholder="Your password"
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        aria-label="Your password"
      />
      {error && <p>{error}</p>}
      <button className="btn btn-primary w-full" disabled={!password}>
        Make a new recovery key
      </button>
    </form>
  )
}

function Passkeys() {
  const qc = useQueryClient()
  const list = useQuery({ queryKey: ['passkeys'], queryFn: () => api<PasskeyInfo[]>('/passkeys') })
  const add = useMutation({
    mutationFn: () => addPasskey(deviceName()),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['passkeys'] }),
  })
  const remove = useMutation({
    mutationFn: (id: string) => api(`/passkeys/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['passkeys'] }),
  })

  if (!passkeysSupported()) return <p className="text-sm">This browser can’t use passkeys.</p>
  return (
    <div className="space-y-3 text-sm">
      <p className="text-muted">
        Open locked diaries with your fingerprint, face or device PIN instead of typing the code. Your fingerprint never
        leaves your device.
      </p>
      <ul className="space-y-1">
        {list.data?.map((p) => (
          <li key={p.id} className="flex items-center justify-between rounded-xl bg-bg2 px-3 py-2">
            <span>{p.name}</span>
            <button className="text-xs text-accent underline" onClick={() => remove.mutate(p.id)}>
              Remove
            </button>
          </li>
        ))}
      </ul>
      {add.isError && <p>{add.error.message}</p>}
      <button className="btn btn-primary w-full" onClick={() => add.mutate()} disabled={add.isPending}>
        {add.isPending ? 'Waiting for your device…' : 'Add this device'}
      </button>
    </div>
  )
}

function deviceName(): string {
  const ua = navigator.userAgent
  if (/iPhone|iPad/.test(ua)) return 'iPhone or iPad'
  if (/Android/.test(ua)) return 'Android phone'
  if (/Mac/.test(ua)) return 'Mac'
  if (/Windows/.test(ua)) return 'Windows PC'
  return 'This device'
}
