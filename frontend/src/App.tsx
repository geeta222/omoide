import { lazy, Suspense, useEffect } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from './components/AppShell'
import { FallingParticles } from './components/FallingParticles'
import { flushOnUnload, hasUnsaved } from './lib/pageDocs'
import { AuthRoute } from './routes/AuthRoute'
import { Library } from './routes/Library'
import { useAuth } from './store/auth'
import { usePrefs } from './store/prefs'
import { applyTheme, getTheme } from './themes'
import { useCalm } from './useCalm'

// The editor, Yjs and page-flip only download when a book is opened.
const BookRoute = lazy(() => import('./routes/BookRoute').then((m) => ({ default: m.BookRoute })))

export function App() {
  const token = useAuth((s) => s.token)
  const themeId = usePrefs((s) => s.themeId)
  const night = usePrefs((s) => s.nightMode)
  const calm = useCalm()
  const theme = getTheme(themeId)

  useEffect(() => applyTheme(theme, night), [theme, night])
  useEffect(() => {
    document.documentElement.dataset.calm = String(calm)
  }, [calm])

  // Last-chance save if the tab closes with unsaved writing.
  useEffect(() => {
    const onLeave = (e: BeforeUnloadEvent) => {
      if (!hasUnsaved()) return
      flushOnUnload()
      e.preventDefault()
    }
    window.addEventListener('beforeunload', onLeave)
    return () => window.removeEventListener('beforeunload', onLeave)
  }, [])

  return (
    <>
      {!calm && <FallingParticles theme={theme} night={night} />}
      {!token ? (
        <AuthRoute />
      ) : (
        <AppShell>
          <Suspense fallback={<p className="p-10 text-center text-muted">Opening…</p>}>
            <Routes>
              <Route path="/" element={<Library />} />
              <Route path="/books/:bookId" element={<BookRoute />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </AppShell>
      )}
    </>
  )
}
