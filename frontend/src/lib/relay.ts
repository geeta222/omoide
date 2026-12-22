/**
 * The browser side of the live relay: keeps one page's Y.Doc in step with the server.
 *
 * - Local edits are sealed (encrypted) with the page key and sent as they happen.
 * - The server numbers every update per page (1, 2, 3 ...). We remember the highest number
 *   we have without gaps (`since`); after a dropped connection we ask for "everything after
 *   `since`", so only the missed changes come back.
 * - Edits we sent but the server hasn't confirmed are sent again after a reconnect. Applying
 *   a Yjs update twice changes nothing, so resending is always safe.
 * - Awareness (cursor, name, colour) is sealed and passed through, never stored.
 * - Every now and then a writer saves a sealed snapshot of the whole page, so the server can
 *   drop old updates. The server can't do this itself: it can't read them.
 *
 * Messages: see backend/app/routers/live.py.
 */
import * as awarenessProtocol from 'y-protocols/awareness'
import * as Y from 'yjs'
import type { Role } from './api'
import { API_BASE, request } from './api'
import { open, seal } from './crypto'

export const RELAY_ORIGIN = Symbol('relay')

const UPDATE = 1
const AWARENESS = 2
const SNAPSHOT = 3
/** Save a snapshot once this many updates piled up since the last one. */
const COMPACT_EVERY = 100
const MAX_BACKOFF_MS = 10_000

export type RelayState = 'offline' | 'connecting' | 'online'

export interface RelayContext {
  token: string
  unlock?: string
  /** The page key version new data is sealed with (0 = not encrypted). */
  keyVersion: number
  keyFor: (version: number) => Promise<CryptoKey | null>
}

export interface RelayHooks {
  context: () => Promise<RelayContext>
  /** The page key changed (or we sent with an old one): fetch the page again. */
  refresh: () => Promise<void>
  onChange: () => void
  onRole: (role: Role) => void
  /** Access removed, page deleted, or a locked diary without its unlock token. */
  onClosed: (why: 'revoked' | 'gone' | 'locked' | 'logged-out') => void
  /** Save `since` and unconfirmed edits, so they survive a reload (offline mode). */
  persist?: (since: number, pending: Uint8Array | null) => void
}

function wsUrl(pageId: string): string {
  const base = API_BASE || window.location.origin
  return `${base.replace(/^http/, 'ws')}/api/ws/pages/${pageId}`
}

function u32(n: number) {
  const b = new Uint8Array(4)
  new DataView(b.buffer).setUint32(0, n)
  return b
}

export class PageRelay {
  readonly pageId: string
  readonly doc: Y.Doc
  readonly awareness: awarenessProtocol.Awareness
  state: RelayState = 'offline'
  role: Role | null = null
  /** At least one full catch-up with the server has happened. */
  everSynced = false
  synced = false
  since = 0
  snapshotSeq = 0

  private ws: WebSocket | null = null
  private wanted = false
  private stopped = false
  private ctx: RelayContext | null = null
  private pending: Uint8Array[] = []
  private inflight = new Map<number, Uint8Array>()
  private nextRef = 1
  private received = new Set<number>()
  private chain: Promise<unknown> = Promise.resolve()
  private backoff = 500
  private retryTimer?: ReturnType<typeof setTimeout>
  private flushTimer?: ReturnType<typeof setTimeout>
  private persistTimer?: ReturnType<typeof setTimeout>
  private compacting = false
  private hooks: RelayHooks
  /** The context before the last key change: updates already on their way still use its key. */
  private prevCtx: RelayContext | null = null
  /** A key refresh in progress; sending waits for it so nothing is sealed with a key the server just retired. */
  private refreshing: Promise<void> | null = null
  /** Updates refused as `stale-key` in a row; if refreshing doesn't help, reconnect. */
  private staleInARow = 0

  constructor(pageId: string, doc: Y.Doc, awareness: awarenessProtocol.Awareness, hooks: RelayHooks) {
    this.pageId = pageId
    this.doc = doc
    this.awareness = awareness
    this.hooks = hooks
    doc.on('update', this.onDocUpdate)
    awareness.on('update', this.onAwarenessUpdate)
    window.addEventListener('online', this.onOnline)
    window.addEventListener('offline', this.onOffline)
  }

  /** Restore what a previous visit saved (offline mode). */
  restore(since: number, pending: Uint8Array | null) {
    this.since = Math.max(this.since, since)
    if (pending?.length) this.pending.unshift(pending)
  }

  /** Edits not yet confirmed by the server. */
  get unsent(): number {
    return this.pending.length + this.inflight.size
  }

  connect() {
    this.wanted = true
    if (this.stopped || this.ws) return
    clearTimeout(this.retryTimer)
    this.setState('connecting')
    void this.open()
  }

  /** Close the connection (the page scrolled out of view). Unsent edits stay queued. */
  disconnect() {
    this.wanted = false
    clearTimeout(this.retryTimer)
    this.ws?.close(1000)
  }

  destroy() {
    this.stopped = true
    this.disconnect()
    this.doc.off('update', this.onDocUpdate)
    this.awareness.off('update', this.onAwarenessUpdate)
    window.removeEventListener('online', this.onOnline)
    window.removeEventListener('offline', this.onOffline)
    clearTimeout(this.flushTimer)
    clearTimeout(this.persistTimer)
  }

  // ---------- connection ----------
  private async open() {
    let ctx: RelayContext
    try {
      ctx = await this.hooks.context()
    } catch {
      this.ws = null
      return this.retry()
    }
    if (!this.wanted || this.stopped) return
    if (this.ctx && this.ctx.keyVersion !== ctx.keyVersion) this.prevCtx = this.ctx
    this.ctx = ctx
    const ws = new WebSocket(wsUrl(this.pageId))
    ws.binaryType = 'arraybuffer'
    this.ws = ws
    this.synced = false

    ws.onopen = () => {
      ws.send(
        JSON.stringify({ type: 'auth', token: ctx.token, unlock: ctx.unlock, since: this.since, client: this.doc.clientID }),
      )
    }
    ws.onmessage = (e) => {
      // Handle in order: decrypting is async, and order matters for `since`.
      this.chain = this.chain.then(() => this.handle(e.data)).catch((err) => console.warn('relay message failed', err))
    }
    ws.onclose = (e) => {
      if (this.ws !== ws) return
      this.ws = null
      this.synced = false
      // Unconfirmed edits go back in the queue and are sent again after reconnecting.
      this.pending = [...this.inflight.values(), ...this.pending]
      this.inflight.clear()
      // Others no longer see us, and we stop showing them.
      const others = [...this.awareness.getStates().keys()].filter((id) => id !== this.doc.clientID)
      awarenessProtocol.removeAwarenessStates(this.awareness, others, RELAY_ORIGIN)
      const why = { 4401: 'logged-out', 4403: 'revoked', 4404: 'gone', 4423: 'locked' } as const
      const closed = why[e.code as keyof typeof why]
      if (closed) {
        this.stopped = true
        this.setState('offline')
        this.hooks.onClosed(closed)
        return
      }
      this.setState(this.wanted ? 'connecting' : 'offline')
      // 4000 = we closed on purpose to reconnect: do it right away, without the backoff.
      if (this.wanted) this.retry(e.code === 4000)
    }
  }

  private retry(now = false) {
    if (!this.wanted || this.stopped) return
    clearTimeout(this.retryTimer)
    if (!navigator.onLine) {
      this.setState('offline') // wait for the 'online' event instead of retrying blindly
      return
    }
    const wait = now ? 0 : this.backoff * (0.75 + Math.random() / 2)
    if (!now) this.backoff = Math.min(this.backoff * 2, MAX_BACKOFF_MS)
    this.retryTimer = setTimeout(() => {
      if (!this.ws) void this.open()
    }, wait)
  }

  /** The device lost its connection: stop pretending, keep edits queued (and saved locally). */
  private onOffline = () => {
    this.ws?.close(4001)
  }

  private onOnline = () => {
    if (this.wanted && !this.ws) {
      this.backoff = 500
      clearTimeout(this.retryTimer)
      void this.open()
    }
  }

  private setState(state: RelayState) {
    this.state = state
    this.hooks.onChange()
  }

  // ---------- incoming ----------
  private async handle(data: string | ArrayBuffer) {
    if (typeof data === 'string') return this.handleText(JSON.parse(data))
    const bytes = new Uint8Array(data)
    const kind = bytes[0]
    if (kind === AWARENESS) {
      const update = await open(bytes.subarray(1), this.keyFor)
      awarenessProtocol.applyAwarenessUpdate(this.awareness, update, RELAY_ORIGIN)
      return
    }
    const seq = Number(new DataView(bytes.buffer, bytes.byteOffset).getBigUint64(1))
    const payload = bytes.subarray(9)
    if (kind === SNAPSHOT) {
      Y.applyUpdate(this.doc, await open(payload, this.keyFor), RELAY_ORIGIN)
      this.snapshotSeq = Math.max(this.snapshotSeq, seq)
      if (seq > this.since) {
        this.since = seq
        for (const s of [...this.received]) if (s <= seq) this.received.delete(s)
        this.advance()
      }
    } else if (kind === UPDATE) {
      if (seq <= this.since || this.received.has(seq)) return // already have it
      Y.applyUpdate(this.doc, await open(payload, this.keyFor), RELAY_ORIGIN)
      this.markReceived(seq)
    }
  }

  /**
   * The key for an incoming message. A version newer than ours means the owner just changed
   * the keys (and the "rekey" notice may still be on its way): fetch the new key right away.
   * The previous key is kept for messages that were already on their way.
   */
  private keyFor = async (version: number): Promise<CryptoKey | null> => {
    if (!this.ctx) return null
    if (version > this.ctx.keyVersion) await this.refreshKeys()
    const key = await this.ctx.keyFor(version)
    if (key || !this.prevCtx) return key
    return this.prevCtx.keyFor(version)
  }

  /**
   * Fetch the page's current key and switch to it on the open connection. Nothing needs
   * reconnecting: after a key change the server keeps the same update numbers, and we
   * already have everything the new snapshot holds. Concurrent calls share one refresh.
   */
  private refreshKeys(): Promise<void> {
    this.refreshing ??= (async () => {
      try {
        await this.hooks.refresh()
        const ctx = await this.hooks.context()
        if (this.ctx && ctx.keyVersion !== this.ctx.keyVersion) this.prevCtx = this.ctx
        this.ctx = ctx
      } catch (err) {
        console.warn('could not fetch the new page key', err)
      } finally {
        this.refreshing = null
      }
    })()
    return this.refreshing
  }

  private async handleText(msg: { type: string; [k: string]: unknown }) {
    switch (msg.type) {
      case 'welcome':
        this.role = msg.role as Role
        this.hooks.onRole(this.role)
        this.snapshotSeq = Number(msg.snapshot_seq ?? 0)
        if (this.ctx && msg.key_version !== this.ctx.keyVersion) await this.refreshKeys()
        break
      case 'synced':
        this.synced = true
        this.everSynced = true
        this.backoff = 500
        this.setState('online')
        this.sendAwareness([this.doc.clientID])
        this.scheduleFlush(0)
        this.persistSoon()
        break
      case 'ack':
        this.inflight.delete(msg.ref as number)
        this.staleInARow = 0
        this.markReceived(msg.seq as number)
        this.hooks.onChange()
        break
      case 'error':
        await this.handleError(msg.ref as number, msg.code as string)
        break
      case 'role':
        this.role = msg.role as Role
        this.hooks.onRole(this.role)
        this.hooks.onChange()
        break
      case 'left':
        awarenessProtocol.removeAwarenessStates(this.awareness, [msg.client as number], RELAY_ORIGIN)
        break
      case 'rekey':
        // A new page key: switch to it on this connection (no reconnect, no pause in live writing).
        // Later messages wait for this, since they're handled in order.
        if (!this.ctx || Number(msg.key_version) > this.ctx.keyVersion) await this.refreshKeys()
        if (this.ctx && Number(msg.key_version) > this.ctx.keyVersion) {
          this.ws?.close(4000) // our copy of the page list is behind: reconnect, which fetches it again
        } else {
          this.scheduleFlush(0)
        }
        break
      case 'style':
        await this.hooks.refresh()
        break
      case 'revoked':
      case 'gone':
        break // the close that follows carries the reason
    }
  }

  private async handleError(ref: number, code: string) {
    const sent = this.inflight.get(ref)
    this.inflight.delete(ref)
    if (code === 'stale-key' && sent) {
      // Sealed with a key the owner just replaced: get the new key and send it again.
      this.pending.unshift(sent)
      if (++this.staleInARow > 3) {
        this.staleInARow = 0
        this.ws?.close(4000) // refreshing isn't helping: start over with a fresh connection
        return
      }
      await this.refreshKeys()
      this.scheduleFlush(0)
      return
    }
    // read-only / too-large / bad-envelope: the server will never take it.
    console.warn(`relay refused an update: ${code}`)
    this.hooks.onChange()
  }

  private markReceived(seq: number) {
    if (seq <= this.since) return
    this.received.add(seq)
    this.advance()
  }

  private advance() {
    while (this.received.has(this.since + 1)) {
      this.received.delete(this.since + 1)
      this.since++
    }
    this.persistSoon()
    this.maybeCompact()
  }

  // ---------- outgoing ----------
  private onDocUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === RELAY_ORIGIN || (origin && typeof origin === 'object' && 'whenSynced' in origin)) return
    this.pending.push(update)
    if (this.pending.length > 50) this.pending = [Y.mergeUpdates(this.pending)]
    // Saved locally right away (like the text itself), so an edit made offline is never lost.
    this.persistSoon(0)
    this.hooks.onChange()
    this.scheduleFlush(15) // batch keystrokes typed in the same moment
  }

  private scheduleFlush(ms: number) {
    clearTimeout(this.flushTimer)
    this.flushTimer = setTimeout(() => void this.flush(), ms)
  }

  private async flush() {
    const ws = this.ws
    if (!ws || ws.readyState !== WebSocket.OPEN || !this.synced || !this.ctx || !this.pending.length) return
    if (this.role === 'read') return // the server would refuse it anyway
    if (this.refreshing) {
      await this.refreshing // don't seal with a key that's being replaced
      return this.scheduleFlush(0)
    }
    const update = this.pending.length === 1 ? this.pending[0] : Y.mergeUpdates(this.pending)
    this.pending = []
    const ref = this.nextRef++
    this.inflight.set(ref, update)
    const ctx = this.ctx
    const key = await ctx.keyFor(ctx.keyVersion)
    const sealed = await seal(update, key, ctx.keyVersion)
    const frame = new Uint8Array(5 + sealed.length)
    frame[0] = UPDATE
    frame.set(u32(ref), 1)
    frame.set(sealed, 5)
    if (this.ws === ws && ws.readyState === WebSocket.OPEN) ws.send(frame)
    this.hooks.onChange()
  }

  private onAwarenessUpdate = (
    { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
    origin: unknown,
  ) => {
    if (origin === RELAY_ORIGIN) {
      // Cursor and laser moves don't change anything the page shows around the editor,
      // so only arrivals, departures and name changes re-render it.
      if (added.length || removed.length || updated.some((id) => this.userChanged(id))) this.hooks.onChange()
      for (const id of removed) this.userSigs.delete(id)
      return
    }
    const mine = [...added, ...updated, ...removed].filter((id) => id === this.doc.clientID)
    if (mine.length) this.sendAwareness(mine)
  }

  private userSigs = new Map<number, string>()

  private userChanged(client: number): boolean {
    const sig = JSON.stringify(this.awareness.getStates().get(client)?.user ?? null)
    if (this.userSigs.get(client) === sig) return false
    this.userSigs.set(client, sig)
    return true
  }

  private sendAwareness(clients: number[]) {
    const ws = this.ws
    if (!ws || ws.readyState !== WebSocket.OPEN || !this.synced || !this.ctx) return
    const update = awarenessProtocol.encodeAwarenessUpdate(this.awareness, clients)
    const ctx = this.ctx
    void (async () => {
      const sealed = await seal(update, await ctx.keyFor(ctx.keyVersion), ctx.keyVersion)
      const frame = new Uint8Array(1 + sealed.length)
      frame[0] = AWARENESS
      frame.set(sealed, 1)
      if (this.ws === ws && ws.readyState === WebSocket.OPEN) ws.send(frame)
    })()
  }

  // ---------- snapshots ----------
  private maybeCompact() {
    if (this.since - this.snapshotSeq >= COMPACT_EVERY) void this.compact()
  }

  /** Save the whole page (sealed) so the server can drop the updates it covers. */
  async compact(force = false): Promise<void> {
    if (this.compacting || !this.ctx || !this.everSynced) return
    if (this.role !== 'owner' && this.role !== 'write') return
    if (!force && this.since - this.snapshotSeq < COMPACT_EVERY) return
    if (this.since <= this.snapshotSeq || this.unsent) return
    this.compacting = true
    const covers = this.since
    try {
      const ctx = this.ctx
      const sealed = await seal(Y.encodeStateAsUpdate(this.doc), await ctx.keyFor(ctx.keyVersion), ctx.keyVersion)
      await request(`/pages/${this.pageId}/snapshot?covers_seq=${covers}`, { method: 'PUT', body: sealed as BodyInit })
      this.snapshotSeq = covers
    } catch {
      /* try again later; nothing is lost, the updates are still in the log */
    } finally {
      this.compacting = false
    }
  }

  // ---------- offline ----------
  private persistSoon(ms = 250) {
    if (!this.hooks.persist) return
    clearTimeout(this.persistTimer)
    const save = () => {
      const all = [...this.inflight.values(), ...this.pending]
      this.hooks.persist?.(this.since, all.length ? Y.mergeUpdates(all) : null)
    }
    if (ms === 0) save()
    else this.persistTimer = setTimeout(save, ms)
  }
}
