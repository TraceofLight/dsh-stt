import test from 'node:test'
import assert from 'node:assert/strict'
import {
  venvPythonPath,
  torchExtraIndexUrl,
  interpreterCandidates,
  isInterpreterVersion,
  selectInterpreter,
  runBootstrap,
} from '../server/setup.mjs'
import { createHost, apply } from '../index.js'

function fakeChild(pid = 4242) {
  const handlers = {}
  return {
    pid,
    exitCode: null,
    unref() {},
    on(ev, fn) { handlers[ev] = fn },
    emit(ev, arg) { handlers[ev]?.(arg) },
  }
}

function quietWarn(t) {
  const original = console.warn
  const calls = []
  console.warn = (msg) => calls.push(msg)
  t.after(() => { console.warn = original })
  return calls
}

test('venvPythonPath picks platform-specific interpreter path', () => {
  assert.equal(venvPythonPath('/srv/x', 'win32').replaceAll('\\', '/'), '/srv/x/.venv/Scripts/python.exe')
  assert.equal(venvPythonPath('/srv/x', 'linux').replaceAll('\\', '/'), '/srv/x/.venv/bin/python')
  assert.equal(venvPythonPath('/srv/x', 'darwin').replaceAll('\\', '/'), '/srv/x/.venv/bin/python')
})

test('torchExtraIndexUrl only for Windows with NVIDIA', () => {
  assert.match(torchExtraIndexUrl('win32', true), /^https:\/\/download\.pytorch\.org\/whl\/cu\d+$/)
  assert.equal(torchExtraIndexUrl('win32', false), null)
  assert.equal(torchExtraIndexUrl('linux', true), null)
  assert.equal(torchExtraIndexUrl('darwin', true), null)
})

test('interpreterCandidates order and Windows py launcher', () => {
  const win = interpreterCandidates('win32').map((c) => [c.cmd, ...c.args].join(' '))
  assert.deepEqual(win, ['python3', 'python', 'py -3'])
  const posix = interpreterCandidates('linux').map((c) => c.cmd)
  assert.deepEqual(posix, ['python3', 'python'])
})

test('isInterpreterVersion rejects store stubs and empty output', () => {
  assert.equal(isInterpreterVersion('Python 3.12.1'), true)
  assert.equal(isInterpreterVersion(''), false)
  assert.equal(isInterpreterVersion('Python stub for Microsoft Store'), false)
})

test('selectInterpreter skips stub candidates and picks the first real one', async () => {
  const results = {
    python3: { code: 0, output: '' },
    python: { code: 0, output: 'Python 3.11.9' },
    py: { code: 0, output: 'Python 3.12.1' },
  }
  const run = async (cmd) => results[cmd]
  const picked = await selectInterpreter(interpreterCandidates('win32'), run)
  assert.deepEqual(picked, { cmd: 'python', args: [] })
})

test('runBootstrap uses uv when available and passes CUDA index on Windows+NVIDIA', async () => {
  const calls = []
  const run = async (cmd, args) => {
    calls.push([cmd, ...args].join(' '))
    if (cmd === 'uv' && args[0] === '--version') return { code: 0, output: 'uv 0.5.0' }
    if (cmd === 'nvidia-smi') return { code: 0, output: 'NVIDIA GeForce RTX' }
    return { code: 0, output: '' }
  }
  const ok = await runBootstrap({
    platform: 'win32',
    venvPy: 'C:\\x\\.venv\\Scripts\\python.exe',
    run,
    log: () => {},
  })
  assert.equal(ok, true)
  assert.ok(calls.includes('uv venv .venv'))
  const install = calls.find((c) => c.startsWith('uv pip install'))
  assert.match(install, /--extra-index-url https:\/\/download\.pytorch\.org\/whl\/cu\d+/)
  assert.match(install, /--index-strategy unsafe-best-match/)
})

test('runBootstrap does not change uv index strategy without a CUDA index', async () => {
  const calls = []
  const run = async (cmd, args) => {
    calls.push([cmd, ...args].join(' '))
    return { code: 0, output: '' }
  }
  await runBootstrap({ platform: 'linux', venvPy: '/x/.venv/bin/python', run, log: () => {} })
  assert.doesNotMatch(calls.find((c) => c.startsWith('uv pip install')), /index-strategy/)
})

test('runBootstrap falls back to interpreter venv+pip when uv missing', async () => {
  const calls = []
  const run = async (cmd, args) => {
    calls.push([cmd, ...args].join(' '))
    if (cmd === 'uv') return { code: -1, output: 'not found' }
    if (cmd === 'python3') return { code: 0, output: 'Python 3.12.1' }
    return { code: 0, output: '' }
  }
  const ok = await runBootstrap({ platform: 'linux', venvPy: '/x/.venv/bin/python', run, log: () => {} })
  assert.equal(ok, true)
  assert.ok(calls.includes('python3 -m venv .venv'))
  assert.ok(calls.includes('/x/.venv/bin/python -m pip install -r requirements.txt'))
})

test('runBootstrap returns false when no interpreter passes the version check', async () => {
  const run = async (cmd) => (cmd === 'uv' ? { code: -1, output: '' } : { code: 0, output: '' })
  const ok = await runBootstrap({ platform: 'win32', venvPy: 'x', run, log: () => {} })
  assert.equal(ok, false)
})

test('createHost does not throw when spawn fails and retries are capped', async () => {
  const t = { after: () => {} }
  const calls = quietWarn(t)
  let bootstrapCalls = 0
  const host = createHost({
    platform: 'win32',
    existsSync: () => false,
    spawn: () => { throw new Error('spawn boom') },
    bootstrap: async () => { bootstrapCalls += 1; return false },
  })
  for (let i = 0; i < 5; i += 1) {
    host.ensureServer()
    await new Promise((r) => setTimeout(r, 0))
  }
  assert.equal(bootstrapCalls, 3)
  assert.ok(calls.some((m) => m.includes('setup failed')))
  host.cleanup()
})

test('apply does not throw when spawn throws and cleanup is safe', () => {
  const t = { after: () => {} }
  quietWarn(t)
  const dispose = apply({
    platform: 'win32',
    existsSync: () => true,
    spawn: () => { throw new Error('spawn ENOENT') },
  })
  assert.equal(typeof dispose, 'function')
  dispose()
  dispose()
})

test('apply survives async spawn error and cleanup is a no-op afterwards', async () => {
  const t = { after: () => {} }
  const calls = quietWarn(t)
  const child = fakeChild()
  const dispose = apply({
    platform: 'win32',
    existsSync: () => true,
    spawn: () => child,
  })
  child.emit('error', new Error('spawn python ENOENT'))
  await new Promise((r) => setTimeout(r, 0))
  assert.ok(calls.some((m) => m.includes('sidecar spawn failed')))
  dispose()
})

test('cleanup kills a live sidecar via taskkill on Windows', () => {
  const t = { after: () => {} }
  quietWarn(t)
  const killed = []
  const dispose = apply({
    platform: 'win32',
    existsSync: () => true,
    spawn: (cmd, args) => {
      if (cmd === 'taskkill') { killed.push(args); return fakeChild(1) }
      return fakeChild(4242)
    },
  })
  dispose()
  assert.deepEqual(killed, [['/pid', '4242', '/T', '/F']])
})

test('cleanup on posix kills the process group and tolerates a missing pid', () => {
  const t = { after: () => {} }
  quietWarn(t)
  const child = fakeChild(999999)
  const dispose = apply({
    platform: 'linux',
    existsSync: () => true,
    spawn: () => child,
  })
  dispose()
  assert.equal(child.exitCode, null)
})