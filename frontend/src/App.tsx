import { lazy, Suspense, useEffect } from 'react'
import { Navigate, Route, Routes, useMatch } from 'react-router-dom'
import { AppShell } from './components/AppShell'
import { ThemeParticles } from './components/FallingParticles'
import { KeyGate } from './components/KeyGate'
import { hasUnsaved } from './lib/pageDocs'
import { AuthRoute } from './routes/AuthRoute'
import { Library } from './routes/Library'
import { useAuth } from './store/auth'
import { usePrefs } from './store/prefs'
import { applyTheme, getTheme } from './themes'
import { useCalm } from './useCalm'

// The editor, Yjs and page-flip only download when a book is opened.
const BookRoute = lazy(() => import('./routes/BookRoute').then((m) => ({ default: m.BookRoute })))
const InviteRoute = lazy(() => import('./routes/InviteRoute').then((m) => ({ default: m.InviteRoute })))
const MoodsRoute = lazy(() => import('./routes/MoodsRoute').then((m) => ({ default: m.MoodsRoute })))
const LinkRoute = lazy(() => import('./routes/LinkRoute').then((m) => ({ default: m.LinkRoute })))

export function App() {
  const token = useAuth((s) => s.token)
  const themeId = usePrefs((s) => s.themeId)
  const night = usePrefs((s) => s.nightMode)
  const calm = useCalm()
  const theme = getTheme(themeId)
  // Inside a diary the petals are drawn by the diary itself, between its background and the book.
  const inBook = useMatch('/books/:bookId')

  useEffect(() => applyTheme(theme, night), [theme, night])
  useEffect(() => {
    document.documentElement.dataset.calm = String(calm)
  }, [calm])

  // Writing is sent as you type and kept on this device, so closing the tab loses nothing.
  // The exception: a locked diary (kept off the disk) with edits the server hasn't confirmed.
  useEffect(() => {
    const onLeave = (e: BeforeUnloadEvent) => {
      if (!hasUnsaved()) return
      e.preventDefault()
    }
    window.addEventListener('beforeunload', onLeave)
    return () => window.removeEventListener('beforeunload', onLeave)
  }, [])

  return (
    <>
      {!inBook && <ThemeParticles />}
      {!token ? (
        <AuthRoute />
      ) : (
        <AppShell>
          <KeyGate>
            <Suspense fallback={<p className="p-10 text-center text-muted">Opening…</p>}>
              <Routes>
                <Route path="/" element={<Library />} />
                <Route path="/books/:bookId" element={<BookRoute />} />
                <Route path="/invite/:token" element={<InviteRoute />} />
                <Route path="/link" element={<LinkRoute />} />
                <Route path="/moods" element={<MoodsRoute />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
          </KeyGate>
        </AppShell>
      )}
    </>
  )
}
