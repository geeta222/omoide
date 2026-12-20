/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // Installable on phones, and the app itself (not your diaries: those live in IndexedDB)
    // is cached by a service worker, so it opens with no internet.
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      includeAssets: ['favicon.svg', 'icon.svg'],
      manifest: {
        name: 'Omoide · 思い出',
        short_name: 'Omoide',
        description: 'A diary that looks and feels like a real book.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        background_color: '#fdf1f4',
        theme_color: '#d9668c',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff,woff2}'],
        navigateFallback: '/index.html',
        // The API (and its WebSocket) is never cached by the service worker.
        navigateFallbackDenylist: [/^\/api\//],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        // Cover and background pictures download only when used, then work offline too.
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/art/') && /\.(jpe?g|webp)$/.test(url.pathname),
            handler: 'CacheFirst',
            options: { cacheName: 'omoide-art', expiration: { maxEntries: 40 } },
          },
        ],
      },
    }),
  ],
  server: {
    port: 5173,
    // In dev, the API runs on :8000. Proxying keeps everything same-origin (WebSocket too).
    proxy: {
      '/api': { target: process.env.VITE_PROXY_TARGET ?? 'http://127.0.0.1:8000', changeOrigin: true, ws: true },
    },
  },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
})
