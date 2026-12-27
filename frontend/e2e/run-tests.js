import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const frontendDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const testDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'careconnect-e2e-'))
const playwrightCli = path.join(frontendDirectory, 'node_modules', 'playwright', 'cli.js')
const apiPort = await getAvailablePort()
let frontendPort = await getAvailablePort()
while (frontendPort === apiPort) {
  frontendPort = await getAvailablePort()
}
let exitCode

try {
  const result = spawnSync(process.execPath, [playwrightCli, 'test'], {
    cwd: frontendDirectory,
    env: {
      ...process.env,
      CARECONNECT_E2E_DIR: testDirectory,
      CARECONNECT_E2E_API_PORT: String(apiPort),
      CARECONNECT_E2E_FRONTEND_PORT: String(frontendPort)
    },
    stdio: 'inherit'
  })
  exitCode = result.status ?? 1
  if (result.error) throw result.error
} finally {
  const resolvedDirectory = path.resolve(testDirectory)
  if (path.basename(resolvedDirectory).startsWith('careconnect-e2e-') &&
      fs.existsSync(resolvedDirectory)) {
    fs.rmSync(resolvedDirectory, { recursive: true, force: true })
  }
}

process.exitCode = exitCode

function getAvailablePort() {
  return new Promise((resolve, reject) => {
    const listener = net.createServer()
    listener.once('error', reject)
    listener.listen(0, '127.0.0.1', () => {
      const { port } = listener.address()
      listener.close(error => error ? reject(error) : resolve(port))
    })
  })
}
