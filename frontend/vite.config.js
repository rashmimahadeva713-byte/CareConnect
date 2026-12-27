
import react from '@vitejs/plugin-react'
import process from 'node:process'
import { defineConfig } from 'vite'

const apiPort = process.env.CARECONNECT_E2E_API_PORT || '3001'

export default defineConfig({
  envDir: '..',
  plugins: [react()],
  server: {
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${apiPort}`,
        changeOrigin: true,
      },
    },
  },
})
