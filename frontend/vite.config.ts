import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The API is served under /api on the same origin (proxied in dev), so the
// session cookie stays first-party and SameSite=Lax applies.
export default defineConfig({
  plugins: [react()],
  // MapLibre 6 starts its worker from a file next to its own module; pre-bundling breaks that path.
  optimizeDeps: { exclude: ['maplibre-gl'] },
  server: { proxy: { '/api': 'http://127.0.0.1:8000' } },
})
