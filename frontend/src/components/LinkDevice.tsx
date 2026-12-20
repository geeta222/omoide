import jsQR from 'jsqr'
import QRCode from 'qrcode'
import { useEffect, useRef, useState } from 'react'
import { api } from '../lib/api'
import { fingerprint, makeLinkKeys, receivePrivateKey, sendPrivateKey } from '../lib/crypto'
import { storeKeys, useKeys } from '../lib/keys'

/**
 * New device: shows a QR code. Your other (already set up) device scans it and sends your
 * private key, encrypted for this device only. The code holds a one-time public key, so the
 * server, which only passes the ciphertext along, can't read it.
 */
export function ShowLinkQr({ userId, onLinked }: { userId: string; onLinked: () => void }) {
  const [qr, setQr] = useState<string | null>(null)
  const [link, setLink] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let stop = false
    let timer: ReturnType<typeof setTimeout>
    void (async () => {
      try {
        setError(null)
        const { pair, publicRaw } = await makeLinkKeys()
        const { id } = await api<{ id: string }>('/devices/links', { method: 'POST' })
        const url = `${window.location.origin}/link#id=${id}&k=${publicRaw}`
        if (stop) return
        setLink(url)
        setCode(await fingerprint(publicRaw))
        setQr(await QRCode.toDataURL(url, { margin: 1, width: 260, errorCorrectionLevel: 'M' }))
        const poll = async () => {
          if (stop) return
          try {
            const res = await api<{ payload: string | null }>(`/devices/links/${id}`)
            if (res.payload) {
              await storeKeys(userId, await receivePrivateKey(res.payload, pair.privateKey))
              onLinked()
              return
            }
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Linking failed')
            return
          }
          timer = setTimeout(poll, 2000)
        }
        timer = setTimeout(poll, 2000)
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Couldn’t start linking')
      }
    })()
    return () => {
      stop = true
      clearTimeout(timer)
    }
  }, [userId, onLinked, attempt])

  return (
    <div className="space-y-3 text-center">
      <p className="text-sm text-muted">
        On a device where Omoide is already open, go to <b>Settings → Link a new device</b> and scan this code. (Or
        open the link below on that device.)
      </p>
      {qr ? (
        <img
          src={qr}
          alt="QR code to link this device"
          className="mx-auto rounded-xl bg-white p-2"
          width={260}
          height={260}
          data-link={link}
        />
      ) : (
        <div className="mx-auto grid h-[260px] w-[260px] place-items-center rounded-xl bg-bg2 text-sm text-muted">
          Making a code…
        </div>
      )}
      {code && (
        <p className="text-sm">
          Check both screens show <b className="font-mono tracking-widest" data-testid="link-code">{code}</b>
        </p>
      )}
      {link && (
        <button type="button" className="text-xs text-accent underline" onClick={() => void navigator.clipboard?.writeText(link)}>
          Copy the link instead
        </button>
      )}
      {error && (
        <p role="alert" className="text-sm">
          {error}{' '}
          <button type="button" className="text-accent underline" onClick={() => setAttempt((n) => n + 1)}>
            Make a new code
          </button>
        </p>
      )}
      <p className="text-xs text-muted">The code works for 10 minutes. Waiting for your other device…</p>
    </div>
  )
}

/** Old device: scan (or paste) the new device's code, check it, and send the key. */
export function SendKeyToDevice({ initialLink, onDone }: { initialLink?: string; onDone: () => void }) {
  const [target, setTarget] = useState<{ id: string; k: string; code: string } | null>(null)
  const [pasted, setPasted] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const privateKey = useKeys((s) => s.privateKey)

  const accept = async (text: string) => {
    const hash = text.includes('#') ? text.slice(text.indexOf('#') + 1) : text
    const params = new URLSearchParams(hash)
    const id = params.get('id')
    const k = params.get('k')
    if (!id || !k) {
      setError('That isn’t an Omoide link code.')
      return
    }
    setError(null)
    setTarget({ id, k, code: await fingerprint(k) })
  }

  useEffect(() => {
    if (initialLink) void accept(initialLink)
  }, [initialLink])

  const send = async () => {
    if (!target || !privateKey) return
    setBusy(true)
    try {
      const payload = await sendPrivateKey(privateKey, target.k)
      await api(`/devices/links/${target.id}`, { method: 'PUT', json: { payload } })
      setSent(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Couldn’t send')
    } finally {
      setBusy(false)
    }
  }

  if (!privateKey) return <p className="text-sm">This device doesn’t have your key either, so it can’t share it.</p>
  if (sent) {
    return (
      <div className="space-y-3 text-center">
        <p>Done. Your other device can open your diaries now.</p>
        <button className="btn btn-primary" onClick={onDone}>
          Close
        </button>
      </div>
    )
  }
  if (target) {
    return (
      <div className="space-y-3 text-center">
        <p className="text-sm">Does the new device show this code?</p>
        <p className="font-mono text-2xl tracking-widest" data-testid="link-code">
          {target.code}
        </p>
        <p className="text-xs text-muted">Only say yes if it matches. That device will be able to read all your diaries.</p>
        <div className="flex gap-2">
          <button className="btn btn-ghost flex-1" onClick={() => setTarget(null)}>
            No
          </button>
          <button className="btn btn-primary flex-1" disabled={busy} onClick={send}>
            Yes, link it
          </button>
        </div>
        {error && <p className="text-sm">{error}</p>}
      </div>
    )
  }
  return (
    <div className="space-y-3">
      <QrScanner onCode={(text) => void accept(text)} />
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          void accept(pasted)
        }}
      >
        <input
          className="field py-2 text-sm"
          placeholder="…or paste the link"
          value={pasted}
          onChange={(e) => setPasted(e.target.value)}
        />
        <button className="btn btn-ghost" disabled={!pasted}>
          Use
        </button>
      </form>
      {error && <p className="text-sm">{error}</p>}
    </div>
  )
}

/** Camera + jsQR. Works in every browser with a camera (BarcodeDetector isn't everywhere). */
function QrScanner({ onCode }: { onCode: (text: string) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [state, setState] = useState<'starting' | 'on' | 'none'>('starting')
  const done = useRef(onCode)
  done.current = onCode

  useEffect(() => {
    let stream: MediaStream | null = null
    let timer: ReturnType<typeof setInterval>
    const canvas = document.createElement('canvas')
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
        if (!video.current) return
        video.current.srcObject = stream
        await video.current.play()
        setState('on')
        timer = setInterval(() => {
          const v = video.current
          if (!v || !v.videoWidth) return
          canvas.width = v.videoWidth
          canvas.height = v.videoHeight
          const ctx = canvas.getContext('2d', { willReadFrequently: true })!
          ctx.drawImage(v, 0, 0)
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
          const found = jsQR(img.data, img.width, img.height)
          if (found?.data) {
            clearInterval(timer)
            done.current(found.data)
          }
        }, 300)
      } catch {
        setState('none')
      }
    })()
    return () => {
      clearInterval(timer)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [])

  if (state === 'none') return <p className="text-sm text-muted">No camera here. Paste the link from the new device instead.</p>
  return (
    <div className="overflow-hidden rounded-xl bg-black">
      <video ref={video} className="aspect-square w-full object-cover" muted playsInline aria-label="Camera for scanning" />
    </div>
  )
}
