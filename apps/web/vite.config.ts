import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // Our own service worker (src/sw/sw.ts); the plugin adds the list of
    // built files to precache, and the web app manifest.
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src/sw',
      filename: 'sw.ts',
      injectRegister: false,
      injectManifest: {
        globPatterns: ['**/*.{html,js,css,wasm,woff2,png,ico,svg}'],
        // The QR code reader's wasm is about 1 MB.
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024
      },
      // The service worker runs in development too, for Web Push; it caches
      // nothing there.
      devOptions: {enabled: true, type: 'module'},
      manifest: {
        name: 'ACA-Py Mobile Wallet',
        short_name: 'Wallet',
        description: 'A digital credential wallet for ACA-Py.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        // PLACEHOLDER brand colours, as in packages/ui tokens (gray-950).
        background_color: '#0a0d12',
        theme_color: '#0a0d12',
        icons: [
          {src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png'},
          {src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png'},
          {src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png'},
          {src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable'}
        ]
      }
    })
  ],
  server: {
    port: 5173,
    // The server runs on its own port in development; the browser sees one origin.
    proxy: {'/graphql': 'http://127.0.0.1:4000', '/oob': 'http://127.0.0.1:4000'}
  }
});
