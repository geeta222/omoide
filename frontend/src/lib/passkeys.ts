/**
 * Diary lock with a fingerprint or face (passkeys / WebAuthn).
 * The biometric check happens on the device; the server only checks a signature.
 */
import { browserSupportsWebAuthn, startAuthentication, startRegistration } from '@simplewebauthn/browser'
import { api } from './api'

export interface PasskeyInfo {
  id: string
  name: string
  created_at: string
}

export const passkeysSupported = () => browserSupportsWebAuthn()

export async function addPasskey(name: string): Promise<PasskeyInfo> {
  const { options, state } = await api<{ options: never; state: string }>('/passkeys/register/options', {
    method: 'POST',
  })
  const credential = await startRegistration({ optionsJSON: options })
  return api<PasskeyInfo>('/passkeys/register', { method: 'POST', json: { state, credential, name } })
}

/** Open a locked diary with a passkey: returns the diary's unlock token. */
export async function unlockWithPasskey(bookId: string): Promise<string> {
  const { options, state } = await api<{ options: never; state: string }>(`/books/${bookId}/unlock/passkey/options`, {
    method: 'POST',
    bookId,
  })
  const credential = await startAuthentication({ optionsJSON: options })
  const { unlock_token } = await api<{ unlock_token: string }>(`/books/${bookId}/unlock/passkey`, {
    method: 'POST',
    json: { state, credential },
    bookId,
  })
  return unlock_token
}
