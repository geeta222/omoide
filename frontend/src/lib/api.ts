import { useAuth } from '../store/auth'
import { useLocks } from '../store/locks'

// Empty in dev (Vite proxies /api). Set VITE_API_URL when the API lives on another origin.
export const API_BASE: string = import.meta.env.VITE_API_URL ?? ''

export type ThemeId = 'sakura' | 'autumn'
export type FontId = 'caveat' | 'dancing-script' | 'homemade-apple' | 'indie-flower' | 'times' | 'newsreader'
export type InkColor = 'black' | 'blue' | 'brown' | 'pink'
export type PaperStyle = 'lined' | 'plain' | 'dotted' | 'grid' | 'handmade' | 'kraft' | 'sakura-frame' | 'scrapbook'
export type CoverId =
  | 'theme'
  | 'kitty-stripes'
  | 'kitty-wine'
  | 'starry-night'
  | 'cherry-pixel'
  | 'pink-tiles'
  | 'clover'
  | 'meadow'
  | 'ocean'
  | 'denim'
  | 'gingham'
  | 'own'
export type BackdropId =
  | 'theme'
  | 'starry-night'
  | 'cherry-pixel'
  | 'scrapbook-desk'
  | 'ocean'
  | 'sketch-stars'
  | 'sunshine'
  | 'clover-picnic'
  | 'meadow'
  | 'pink-tiles'
  | 'clips-and-stars'
  | 'own'

export interface Settings {
  timezone: string
  reminder_time: string | null // "HH:MM:SS"
  night_mode: boolean
  calm_mode: boolean
  /** The picture behind the book while writing (yours only). */
  backdrop: BackdropId
  /** How much the picture is softened, 0 to 80. */
  backdrop_soften: number
}

export interface Me {
  id: string
  email: string
  display_name: string | null
  settings: Settings
  /** The account has an encryption key pair (Milestone 4). */
  has_keys: boolean
}

export type Role = 'owner' | 'write' | 'read'
export type Access = 'read' | 'write'

export interface Book {
  id: string
  title: string
  theme: ThemeId
  cover: CoverId
  created_at: string
  page_count: number
  locked: boolean
  /** Your role on the whole book; null when only some pages are shared with you. */
  role: Role | null
  owner_name: string | null
  /** (Owner) someone else can see this book or a page of it. */
  shared: boolean
  key_version: number
  /** The book key, locked for you. */
  my_key: string | null
  needs_rekey: boolean
  /** The owner's own cover picture, if there is one (sealed; see ownCover.ts). */
  own_cover?: { id: string; key_version: number; book_key: string; owner_key: string | null } | null
}

export interface Page {
  id: string
  book_id: string
  position: number
  entry_date: string // "YYYY-MM-DD"
  font: FontId
  ink_color: InkColor
  paper_style: PaperStyle
  created_at: string
  updated_at: string
  snapshot_at: string | null
  snapshot_seq: number
  last_seq: number
  role: Role
  key_version: number
  /** The page key, locked with the book key. */
  page_key: string | null
  /** (Page shares) the page key, locked for you. */
  my_key: string | null
  needs_rekey: boolean
}

export interface Person {
  id: string
  display_name: string | null
  email: string
  public_key: string | null
}

export interface Share {
  id: string
  book_id: string
  page_id: string | null
  page_number: number | null
  access: Access
  /** The friend holds their copy of the key. */
  has_key: boolean
  created_at: string
  user: Person
}

export interface Invite {
  id: string
  token: string
  book_id: string
  page_id: string | null
  page_number: number | null
  access: Access
  expires_at: string
  created_at: string
}

export interface InvitePreview {
  status: 'ok' | 'expired' | 'used' | 'own'
  book_id: string
  page_id: string | null
  page_number: number | null
  book_title: string
  theme: ThemeId
  cover: CoverId
  owner_name: string | null
  access: Access
  expires_at: string
  wrapped_key: string | null
  key_version: number
}

export interface Quote {
  id: number
  text: string
  author: string | null
  mood: string
}

export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

interface RequestOptions {
  method?: string
  json?: unknown
  body?: BodyInit
  keepalive?: boolean
  /** Send this diary's unlock token (defaults to the open book). */
  bookId?: string
  /** Use this login token instead of the saved one (right after sign-up, before saving it). */
  token?: string
}

/** HTTP 423: the diary has a lock code and we have no valid unlock token for it. */
export const LOCKED = 423

export async function request(path: string, opts: RequestOptions = {}): Promise<Response> {
  const headers: Record<string, string> = {}
  const token = opts.token ?? useAuth.getState().token
  if (token) headers.Authorization = `Bearer ${token}`
  const locks = useLocks.getState()
  const lockBook = opts.bookId ?? locks.activeBookId
  const unlock = lockBook ? locks.tokens[lockBook] : undefined
  if (unlock) headers['X-Book-Unlock'] = unlock
  let body = opts.body
  if (opts.json !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(opts.json)
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/octet-stream'
  }

  let res: Response
  try {
    res = await fetch(`${API_BASE}/api${path}`, { method: opts.method ?? 'GET', headers, body, keepalive: opts.keepalive })
  } catch {
    throw new ApiError(0, "Can't reach the server. Check your connection.")
  }

  if (!res.ok) {
    if (res.status === 401 && token && !opts.token) useAuth.getState().logout()
    if (res.status === LOCKED && lockBook) locks.forget(lockBook) // token expired: ask for the code again
    let message = res.statusText || 'Something went wrong'
    try {
      const data = await res.json()
      if (typeof data.detail === 'string') message = data.detail
      else if (Array.isArray(data.detail) && data.detail[0]?.msg) message = data.detail[0].msg
    } catch {
      /* not JSON */
    }
    throw new ApiError(res.status, message)
  }
  return res
}

export async function api<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const res = await request(path, opts)
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}
