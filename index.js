/** Host half: keep the local Cohere Transcribe 2.0 sidecar alive for the browser client. */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { bootstrap, venvPythonPath } from './server/setup.mjs'

const serverDir = fileURLToPath(new URL('./server/', import.meta.url))
const MAX_SETUP_ATTEMPTS = 3

function killChild(child, platform, spawnImpl) {
  if (child === null || child.exitCode !== null) return
  if (platform === 'win32') {
    spawnImpl('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => {})
    return
  }
  try { process.kill(-child.pid) } catch { /* already gone */ }
}

export function createHost(overrides = {}) {
  const deps = { spawn, existsSync, platform: process.platform, bootstrap, ...overrides }
  const state = { child: null, setupRunning: false, setupAttempts: 0 }

  function startSetup() {
    state.setupRunning = true
    state.setupAttempts += 1
    deps.bootstrap({ serverDir, platform: deps.platform }).then((ok) => {
      if (!ok) console.warn(`[dsh-stt] setup failed (attempt ${state.setupAttempts}); see server/setup.log`)
    }).catch((err) => {
      console.warn(`[dsh-stt] setup error: ${err?.message ?? err}`)
    }).finally(() => { state.setupRunning = false })
  }

  function ensureServer() {
    if (state.child !== null && state.child.exitCode === null) return
    const python = venvPythonPath(serverDir, deps.platform)
    if (!deps.existsSync(python)) {
      if (state.setupRunning || state.setupAttempts >= MAX_SETUP_ATTEMPTS) return
      startSetup()
      return
    }
    state.setupAttempts = 0
    const script = fileURLToPath(new URL('./server/server.py', import.meta.url))
    const child = deps.spawn(python, [script], {
      detached: deps.platform !== 'win32',
      windowsHide: true,
      stdio: 'ignore',
    })
    child.on('error', (err) => {
      console.warn(`[dsh-stt] sidecar spawn failed: ${err?.message ?? err}`)
      if (state.child === child) state.child = null
    })
    child.unref()
    state.child = child
  }

  function cleanup() {
    try { killChild(state.child, deps.platform, deps.spawn) } catch (err) { console.warn(`[dsh-stt] cleanup failed: ${err?.message ?? err}`) }
    state.child = null
  }

  return { ensureServer, cleanup }
}

export function apply(overrides = {}) {
  const host = createHost(overrides)
  const tick = () => {
    try { host.ensureServer() } catch (err) { console.warn(`[dsh-stt] ensureServer failed: ${err?.message ?? err}`) }
  }
  tick()
  const timer = setInterval(tick, 30_000)
  return () => {
    clearInterval(timer)
    host.cleanup()
  }
}