import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],

  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    allowedHosts: process.env.CODESPACE_NAME
      ? [
          `${process.env.CODESPACE_NAME}-5173.${
            process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN || 'app.github.dev'
          }`,
        ]
      : [],

    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8356',
        changeOrigin: false,
        secure: false,
        rewriteWsOrigin: false,

        configure(proxy) {
          proxy.on('proxyReq', (proxyReq, req) => {
            console.log('[Ticketly Proxy]', {
              method: req.method,
              path: req.url,
              incomingOrigin: req.headers.origin,
              outgoingOrigin: proxyReq.getHeader('origin'),
            })
          })

          proxy.on('error', (err) => {
            console.error('[Ticketly Proxy Error]', err.message)
          })
        },
      },
    },
  },
})