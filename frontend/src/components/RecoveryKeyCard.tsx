import { useState } from 'react'

/**
 * A link that opens the person's own mail, with their recovery key written and addressed to
 * themselves: Gmail in the browser for a Gmail address, otherwise their mail app. They press
 * Send. Our server never sees the key.
 */
export function mailKeyLink(email: string, recoveryKey: string) {
  const subject = 'My Omoide recovery key'
  const body =
    `My Omoide recovery key:\n\n${recoveryKey}\n\n` +
    'If I forget my password, this key sets a new one and opens my diaries again.\n' +
    'Nobody at Omoide can see my diaries or recover them without it, so I keep this email safe.\n'
  const q = (s: string) => encodeURIComponent(s)
  if (/@(gmail|googlemail)\.com$/i.test(email.trim())) {
    return `https://mail.google.com/mail/?view=cm&fs=1&to=${q(email.trim())}&su=${q(subject)}&body=${q(body)}`
  }
  return `mailto:${q(email.trim())}?subject=${q(subject)}&body=${q(body)}`
}

/**
 * Shows a recovery key once. It is the only way back into your diaries if you forget your
 * password and lose every device, so we make sure it's been saved before moving on.
 */
export function RecoveryKeyCard({ recoveryKey, email, onDone, doneLabel = 'Continue' }: {
  recoveryKey: string
  /** Where "Mail me my key" sends it: the address they sign in with. */
  email: string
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

  const [mailed, setMailed] = useState(false)
  const gmail = /@(gmail|googlemail)\.com$/i.test(email.trim())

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
        <a
          className="btn btn-ghost flex-1 text-center"
          href={mailKeyLink(email, recoveryKey)}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => setMailed(true)}
        >
          Mail me my key
        </a>
      </div>
      <p className="text-xs text-muted" aria-live="polite">
        {mailed
          ? `Press Send in ${gmail ? 'Gmail' : 'your mail app'} to keep the key in your inbox (${email}).`
          : `Opens ${gmail ? 'Gmail' : 'your mail app'} with the key written to ${email}. You press Send.`}
      </p>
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
