import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  base: '/nst/',
  server: {
    proxy: { '/nst-api': { target: 'http://127.0.0.1:3012', changeOrigin: false, rewrite: path => path.replace(/^\/nst-api/, '') } },
    port: 5173,
    strictPort: true,
    host: true
  }
})
