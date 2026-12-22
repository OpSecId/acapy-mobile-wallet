import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {defineConfig} from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // The server runs on its own port in development; the browser sees one origin.
    proxy: {'/graphql': 'http://127.0.0.1:4000'}
  }
});
