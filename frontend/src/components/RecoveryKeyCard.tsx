import { useState } from 'react'

/**
 * Shows a recovery key once. It is the only way back into your diaries if you forget your
 * password and lose every device, so we make sure it's been saved before moving on.
 */
export function RecoveryKeyCard({ recoveryKey, onDone, doneLabel = 'Continue' }: {
  recoveryKey: string
  onDone: () => void
  doneLabel?: string
}) {
  const [saved, setSaved] = useState(false)
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(recoveryKey)
      setCopied(true)
    } catch {
      /* clipboard blocked: the key is still on screen to write down */
    }
  }

  const download = () => {
    const text =
      `Omoide recovery key\n\n${recoveryKey}\n\n` +
      'Keep this somewhere safe (a password manager, or on paper).\n' +
      'If you forget your password, this key resets it and opens your diaries again.\n' +
      'Nobody at Omoide can see your diaries or recover them without it.\n'
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
    const a = Object.assign(document.createElement('a'), { href: url, download: 'omoide-recovery-key.txt' })
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-heading text-2xl text-accent">Your recovery key</h2>
        <p className="mt-1 text-sm text-muted">
          Your diaries are locked so that only you (and friends you share with) can read them. Not even the server
          can. If you ever forget your password, this key is the only way back in.
        </p>
      </div>
      <p
        className="rounded-2xl border-2 border-dashed border-accent bg-bg2 px-3 py-4 text-center font-mono text-lg tracking-wider break-all select-all"
        data-testid="recovery-key"
      >
        {recoveryKey}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-ghost flex-1" onClick={copy}>
          {copied ? 'Copied' : 'Copy'}
        </button>
        <button type="button" className="btn btn-ghost flex-1" onClick={download}>
          Download
        </button>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
        <span>I saved my recovery key somewhere safe.</span>
      </label>
      <button type="button" className="btn btn-primary w-full" disabled={!saved} onClick={onDone}>
        {doneLabel}
      </button>
    </div>
  )
}
