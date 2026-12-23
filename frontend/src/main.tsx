import '@fontsource/caveat/400.css' // the default handwriting on diary pages
import '@fontsource-variable/inter' // the app's text (like fable.co)
import '@fontsource-variable/newsreader' // the app's headings (a free serif in the spirit of fable.co's)
import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister'
import { onlineManager, QueryClient } from '@tanstack/react-query'
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { App } from './App'
import { ApiError, type Book, type Page } from './lib/api'
import { keys } from './lib/hooks'
import { setPageResolver } from './lib/pageDocs'
import { registerServiceWorker } from './pwa'
import './index.css'

// TanStack only hears "offline" as an event, so an app opened with no internet would think
// it's online and keep retrying (then show errors over the cached diary). Start from the truth.
onlineManager.setOnline(navigator.onLine)

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
      refetchOnWindowFocus: false,
      // Keep cached diaries around for a week, so they open offline.
      gcTime: 7 * 24 * 60 * 60 * 1000,
      networkMode: 'offlineFirst',
    },
    mutations: { networkMode: 'offlineFirst' },
  },
})

// The shelf and page lists are kept in localStorage, so the app opens offline with them.
// Only books and pages: never shares, invites, or anything with someone else's email.
const persister = createSyncStoragePersister({ storage: window.localStorage, key: 'omoide-cache' })
const PERSISTED = new Set(['me', 'books'])

// pageDocs finds a page's row and its book in the query cache.
setPageResolver(
  async (pageId) => {
    for (const [key, data] of queryClient.getQueriesData<Page[]>({ queryKey: ['books'] })) {
      if (key.length !== 3 || key[2] !== 'pages' || !Array.isArray(data)) continue
      const page = data.find((p) => p.id === pageId)
      if (!page) continue
      const book =
        queryClient.getQueryData<Book>(keys.book(page.book_id)) ??
        queryClient.getQueryData<Book[]>(keys.books)?.find((b) => b.id === page.book_id)
      if (book) return { page, book }
    }
    return null
  },
  async (bookId) => {
    await Promise.all([
      queryClient.refetchQueries({ queryKey: keys.book(bookId), exact: true }),
      queryClient.refetchQueries({ queryKey: keys.pages(bookId), exact: true }),
    ])
  },
)

registerServiceWorker()

// No <StrictMode>: react-pageflip creates its PageFlip instance in an effect without
// cleanup, and StrictMode's double-mount leaves it in a broken state in dev.
createRoot(document.getElementById('root')!).render(
  <PersistQueryClientProvider
    client={queryClient}
    persistOptions={{
      persister,
      maxAge: 7 * 24 * 60 * 60 * 1000,
      buster: 'v4',
      dehydrateOptions: {
        shouldDehydrateQuery: (q) =>
          q.state.status === 'success' &&
          PERSISTED.has(String(q.queryKey[0])) &&
          !['shares', 'invites'].includes(String(q.queryKey[2])),
      },
    }}
  >
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </PersistQueryClientProvider>,
)
