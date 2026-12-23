import { useNavigate } from 'react-router-dom'
import { SendKeyToDevice } from '../components/LinkDevice'

/**
 * Opened by scanning a new device's QR code with this phone's own camera app.
 * The link's #fragment holds the new device's one-time public key.
 */
export function LinkRoute() {
  const navigate = useNavigate()
  return (
    <div className="glass rise mx-auto mt-6 w-full max-w-md rounded-3xl p-6 shadow-xl">
      <h1 className="mb-3 font-heading text-2xl text-accent">Link a new device</h1>
      <SendKeyToDevice initialLink={window.location.hash} onDone={() => navigate('/', { replace: true })} />
    </div>
  )
}
