/** Host half: keep the local Cohere Transcribe 2.0 sidecar alive for the browser client. */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

let child = null

function ensureServer() {
  if (child !== null && child.exitCode === null) return
  const python = fileURLToPath(new URL('./server/.venv/bin/python', import.meta.url))
  if (!existsSync(python)) {
    // Fresh machine: build the venv once, then retry on the next survival tick.
    const setup = fileURLToPath(new URL('./server/setup.sh', import.meta.url))
    spawn('sh', [setup], { detached: true, stdio: 'ignore' }).unref()
    return
  }
  const script = fileURLToPath(new URL('./server/server.py', import.meta.url))
  child = spawn(python, [script], { detached: true, stdio: 'ignore' })
  child.unref()
}

export function apply() {
  ensureServer()
  const timer = setInterval(ensureServer, 30_000)
  return () => {
    clearInterval(timer)
    if (child !== null && child.exitCode === null) {
      try { process.kill(-child.pid) } catch { /* already gone */ }
    }
    child = null
  }
}