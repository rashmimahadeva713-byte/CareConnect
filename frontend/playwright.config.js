import { defineConfig } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const frontendDirectory = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(frontendDirectory, '..')
const testDirectory = process.env.CARECONNECT_E2E_DIR ||
  fs.mkdtempSync(path.join(os.tmpdir(), 'careconnect-e2e-'))
const apiPort = Number(process.env.CARECONNECT_E2E_API_PORT || 3001)
const frontendPort = Number(process.env.CARECONNECT_E2E_FRONTEND_PORT || 5174)
const apiOrigin = `http://127.0.0.1:${apiPort}`
const clientOrigin = `http://127.0.0.1:${frontendPort}`

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: clientOrigin,
    browserName: 'chromium',
    viewport: { width: 1280, height: 900 }
  },
  webServer: [
    {
      command: 'node backend/server.js',
      cwd: projectRoot,
      url: apiOrigin,
      timeout: 30000,
      reuseExistingServer: false,
      env: {
        ...process.env,
        DATABASE_PATH: path.join(testDirectory, 'browser-test.db'),
        UPLOAD_DIR: path.join(testDirectory, 'uploads'),
        PORT: String(apiPort),
        CLIENT_ORIGINS: clientOrigin,
        SESSION_SECRET: 'careconnect-browser-test-session-secret',
        NODE_ENV: 'test'
      }
    },
    {
      command: `npm.cmd run dev -- --host 127.0.0.1 --port ${frontendPort} --strictPort --bypass-lock`,
      cwd: frontendDirectory,
      url: clientOrigin,
      timeout: 30000,
      reuseExistingServer: false,
      env: { ...process.env }
    }
  ]
})
