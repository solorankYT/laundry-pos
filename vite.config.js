import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  // Which build a crash report came from (see src/lib/errorReport.js).
  define: {
    'import.meta.env.VITE_APP_VERSION': JSON.stringify(new Date().toISOString().slice(0, 16)),
  },
  plugins: [
    tailwindcss(),
    react(),
    VitePWA({
      // The app shows a Reload button when a new version is ready (UpdateBanner), so an order
      // being typed is never lost to an automatic reload.
      registerType: 'prompt',
      // Icons and colours from brand/web/site.webmanifest. The Tina background is also
      // the colour of Android's launch screen.
      includeAssets: ['favicon.ico', 'favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Labada',
        short_name: 'Labada',
        description: 'Laundry shop counter and owner app',
        theme_color: '#2D3FE0',
        background_color: '#2D3FE0',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        // Phones in the Philippines only need the Latin letters (and ₱, in latin-ext). The other
        // alphabets still load from the internet if ever needed, instead of filling the install.
        globIgnores: ['**/inter-{cyrillic,cyrillic-ext,greek,greek-ext,vietnamese}-*.woff2'],
      }
    })
  ]
})