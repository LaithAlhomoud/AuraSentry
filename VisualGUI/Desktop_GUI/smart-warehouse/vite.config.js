import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

/**
 * Proxy /api → Django so the browser stays same-origin with the SPA. Session cookies
 * then apply to fetch("/api/...") (fixes 401 authentication_required on analytics etc.
 * when the UI was on localhost:5173 and VITE_DJANGO_BASE pointed at 127.0.0.1:8000).
 * In dev, leave VITE_DJANGO_BASE unset (or empty) so requests use /api on this origin.
 */
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const djangoTarget = env.VITE_DJANGO_PROXY_TARGET || 'http://127.0.0.1:8000'
  const apiProxy = {
    '/api': {
      target: djangoTarget,
      changeOrigin: true,
    },
  }

  return {
    plugins: [react()],
    server: {
      port: 5173,
      host: true,
      allowedHosts: [
        'doggedly-postmalarial-yukiko.ngrok-free.dev',
      ],
      proxy: apiProxy,
    },
    preview: {
      port: 5173,
      proxy: apiProxy,
    },
  }
})
