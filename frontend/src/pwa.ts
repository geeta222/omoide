/// <reference types="vite-plugin-pwa/client" />
import { registerSW } from 'virtual:pwa-register'

/** The service worker caches the app shell so Omoide opens offline (production builds only). */
export function registerServiceWorker() {
  if (import.meta.env.PROD && 'serviceWorker' in navigator) registerSW({ immediate: true })
}
