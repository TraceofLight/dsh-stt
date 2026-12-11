/** Cross-platform venv bootstrap for the STT sidecar. Pure helpers are exported for node:test. */
import { spawn } from 'node:child_process'
import { createWriteStream, rmSync } from 'node:fs'
import { join } from 'node:path'

// Current stable CUDA wheel index at https://download.pytorch.org/whl (cu128 as of 2025-12).
const CUDA_INDEX_URL = 'https://download.pytorch.org/whl/cu128'

export function venvPythonPath(serverDir, platform = process.platform) {
  const rel = platform === 'win32' ? join('.venv', 'Scripts', 'python.exe') : join('.venv', 'bin', 'python')
  return join(serverDir, rel)
}

export function torchExtraIndexUrl(platform, hasNvidia) {
  return platform === 'win32' && hasNvidia ? CUDA_INDEX_URL : null
}

export function interpreterCandidates(platform) {
  const base = [{ cmd: 'python3', args: [] }, { cmd: 'python', args: [] }]
  if (platform === 'win32') base.push({ cmd: 'py', args: ['-3'] })
  return base
}

export function isInterpreterVersion(output) {
  return /Python \d+\.\d+/.test(String(output))
}

export async function selectInterpreter(candidates, run) {
  for (const cand of candidates) {
    const res = await run(cand.cmd, [...cand.args, '--version'])
    if (res.code === 0 && isInterpreterVersion(res.output)) return cand
  }
  return null
}

export async function runBootstrap({ platform, venvPy, run, log }) {
  const install = ['-r', 'requirements.txt']
  if (platform === 'win32') {
    const gpu = await run('nvidia-smi', ['--query-gpu=name', '--format=csv,noheader'], true)
    const extra = torchExtraIndexUrl(platform, gpu.code === 0)
    if (extra) install.push('--extra-index-url', extra)
  }
  const uv = await run('uv', ['--version'], true)
  if (uv.code === 0) {
    log('using uv')
    if ((await run('uv', ['venv', '.venv'])).code !== 0) { log('uv venv failed'); return false }
    // uv defaults to first-index, which would pick PyPI's CPU-only torch over the CUDA index.
    const strategy = install.includes('--extra-index-url') ? ['--index-strategy', 'unsafe-best-match'] : []
    const ok = (await run('uv', ['pip', 'install', '--python', venvPy, ...install, ...strategy])).code === 0
    if (!ok) log('uv pip install failed')
    return ok
  }
  const cand = await selectInterpreter(interpreterCandidates(platform), (cmd, args) => run(cmd, args, true))
  if (!cand) { log('no usable python interpreter found'); return false }
  if ((await run(cand.cmd, [...cand.args, '-m', 'venv', '.venv'])).code !== 0) { log('venv creation failed'); return false }
  const ok = (await run(venvPy, ['-m', 'pip', 'install', ...install])).code === 0
  if (!ok) log('pip install failed')
  return ok
}

export async function bootstrap(opts = {}) {
  const serverDir = opts.serverDir
  const platform = opts.platform ?? process.platform
  const spawnImpl = opts.spawnImpl ?? spawn
  const stream = createWriteStream(join(serverDir, 'setup.log'), { flags: 'a' })
  stream.on('error', () => {}) // an unwritable log must never crash the host
  const log = (msg) => stream.write(`[setup] ${msg}\n`)
  const run = (cmd, args, capture = false) => new Promise((resolve) => {
    let output = ''
    const child = spawnImpl(cmd, args, { cwd: serverDir, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    child.stdout?.on('data', (d) => { output += d; if (!capture) stream.write(d) })
    child.stderr?.on('data', (d) => { if (!capture) stream.write(d) })
    child.on('error', (err) => resolve({ code: -1, output: err.message }))
    child.on('close', (code) => resolve({ code: code ?? -1, output }))
  })
  let ok = false
  try {
    ok = await runBootstrap({ platform, venvPy: venvPythonPath(serverDir, platform), run, log })
  } catch (err) {
    log(`error: ${err?.message ?? err}`)
  } finally {
    stream.end()
  }
  // A half-built venv would make the host start a sidecar without its dependencies every tick.
  if (!ok) rmSync(join(serverDir, '.venv'), { recursive: true, force: true })
  return ok
}