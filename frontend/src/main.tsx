import '@fontsource/caveat/400.css' // the UI's handwriting accent font, and the default page font
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { App } from './App'
import { ApiError } from './lib/api'
import { setOnSaved } from './lib/pageDocs'
import { keys } from './lib/hooks'
import type { Page } from './lib/api'
import './index.css'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
      refetchOnWindowFocus: false,
    },
  },
})

// After an autosave, update the page row (its "last written" time) in the cache.
setOnSaved((_pageId, row) => {
  const page = row as Page
  queryClient.setQueryData<Page[]>(keys.pages(page.book_id), (old) => old?.map((p) => (p.id === page.id ? page : p)))
})

// No <StrictMode>: react-pageflip creates its PageFlip instance in an effect without
// cleanup, and StrictMode's double-mount leaves it in a broken state in dev.
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </QueryClientProvider>,
)
