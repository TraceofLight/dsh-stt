import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const CLIENT = new URL('../client.js', import.meta.url)
const MARKER = "    return {\n      inject: ['slots', 'locale'],"
const PKG = '@local/dsh-stt'
const GITHUB = 'git+https://github.com/TraceofLight/dsh-stt.git'

/** Evaluate the browser half with a stub module loader and expose its updater internals. */
function loadInternals() {
  const source = fs.readFileSync(CLIENT, 'utf8').replace(/\r\n/g, '\n')
  assert.ok(source.includes(MARKER), 'client.js factory return marker not found')
  const patched = source.replace(MARKER, `globalThis.__internals = { githubSource, compareVersions, createUpdater, UpdateSection }\n${MARKER}`)
  let definition
  const sandbox = { window: { __ModuleLoader__: { load: def => { definition = def } } } }
  vm.runInNewContext(patched, sandbox)
  const React = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot(),
  }
  const stubs = { react: React }
  definition.factory((name) => {
    assert.ok(name in stubs, `client.js requires a module the test does not stub: ${name}`)
    return stubs[name]
  })
  return sandbox.__internals
}

const { githubSource, compareVersions, createUpdater, UpdateSection } = loadInternals()
const plain = value => JSON.parse(JSON.stringify(value))

test('githubSource understands GitHub shorthand and URLs', () => {
  const expected = { owner: 'TraceofLight', repo: 'dsh-stt', ref: null }
  for (const spec of ['github:TraceofLight/dsh-stt', GITHUB, 'https://github.com/TraceofLight/dsh-stt', 'git@github.com:TraceofLight/dsh-stt.git', ' github:TraceofLight/dsh-stt ']) {
    assert.deepEqual(plain(githubSource(spec)), expected, spec)
  }
  assert.equal(githubSource('github:TraceofLight/dsh-stt#v1.2.0').ref, 'v1.2.0')
})

test('githubSource rejects non-GitHub sources', () => {
  for (const spec of ['link:D:/Projects/Github/dsh-stt', 'https://example.com/a/b.git', '@local/dsh-stt@1.0.0', '', null, undefined, 42]) {
    assert.equal(githubSource(spec), null, String(spec))
  }
})

test('compareVersions orders releases and prereleases', () => {
  assert.ok(compareVersions('1.0.1', '1.0.0') > 0)
  assert.ok(compareVersions('1.0.0', '1.1.0') < 0)
  assert.ok(compareVersions('v2.0.0', '1.9.9') > 0)
  assert.equal(compareVersions('1.0', '1.0.0'), 0)
  assert.equal(compareVersions('1.0.0-rc.1', '1.0.0-rc.1'), 0)
  assert.ok(compareVersions('1.0.0', '1.0.0-rc.1') > 0)
  assert.ok(compareVersions('1.0.0-rc.1', '1.0.0') < 0)
  assert.ok(compareVersions('1.0.0-alpha', '1.0.0-beta') < 0)
  assert.ok(compareVersions('1.0.0-beta', '1.0.0-alpha') > 0)
  assert.ok(compareVersions(null, '0.0.1') < 0)
})

/** In-memory stand-in for the pending-update storage. */
function memoryStorage(initial = null) {
  let value = initial
  return { read: () => value, write: next => { value = next }, clear: () => { value = null } }
}

function fetchReturning(version, status = 200) {
  const calls = []
  const fetchImpl = async (url) => {
    calls.push(url)
    return { ok: status === 200, status, json: async () => (version === undefined ? {} : { version }) }
  }
  return { fetchImpl, calls }
}

/** Fake plugin manager; `installs` are consumed in order, one per installBundle call. */
function fakeManager({ version = '1.0.0', source = GITHUB, installs = [{ ok: true, value: { application: 'applied' } }], removed = { ok: true, value: {} }, waited } = {}) {
  const log = []
  return {
    log,
    listBundles: async () => ({ ok: true, value: [{ name: PKG, version, source }] }),
    installBundle: async (spec, options) => { log.push(['install', spec, options.requestId]); return installs.shift() },
    removeBundle: async (name) => { log.push(['remove', name]); return removed },
    waitForInstall: waited && (async () => waited),
  }
}

function updaterWith(manager, { latest = '1.1.0', storage = memoryStorage(), now = () => 1_000, status } = {}) {
  const net = fetchReturning(latest, status)
  const updater = createUpdater({ fetchImpl: net.fetchImpl, storage, now })
  return { updater, net, storage, phase: () => updater.getSnapshot().phase, attach: () => updater.attach(manager) }
}

const settled = () => new Promise(resolve => setTimeout(resolve, 0))

test('check is unavailable until a manager is attached', async () => {
  const { updater } = updaterWith(null)
  await updater.check()
  assert.equal(updater.getSnapshot().phase, 'unavailable')
})

test('check reports available with both versions and reads the repository package.json', async () => {
  const ctx = updaterWith(fakeManager())
  ctx.attach(); await settled()
  assert.equal(ctx.phase(), 'available')
  assert.equal(ctx.updater.getSnapshot().current, '1.0.0')
  assert.equal(ctx.updater.getSnapshot().latest, '1.1.0')
  assert.deepEqual(ctx.net.calls, ['https://raw.githubusercontent.com/TraceofLight/dsh-stt/HEAD/package.json'])
})

test('check reports current when the repository is not newer', async () => {
  const ctx = updaterWith(fakeManager({ version: '1.1.0' }))
  ctx.attach(); await settled()
  assert.equal(ctx.phase(), 'current')
})

test('check marks a link install unsupported without any network request', async () => {
  const ctx = updaterWith(fakeManager({ source: 'link:D:/Projects/Github/dsh-stt' }))
  ctx.attach(); await settled()
  assert.equal(ctx.phase(), 'unsupported')
  assert.equal(ctx.net.calls.length, 0)
})

test('check marks a commit-pinned install pinned and follows a tag ref', async () => {
  const pinned = updaterWith(fakeManager({ source: `${GITHUB}#0123abc` }))
  pinned.attach(); await settled()
  assert.equal(pinned.phase(), 'pinned')
  const tagged = updaterWith(fakeManager({ source: `${GITHUB}#v1.0.0` }))
  tagged.attach(); await settled()
  assert.equal(tagged.phase(), 'available')
  assert.ok(tagged.net.calls[0].includes('/v1.0.0/package.json'))
})

test('check surfaces a failed request, a missing version, and a manager error', async () => {
  const http = updaterWith(fakeManager(), { status: 404 })
  http.attach(); await settled()
  assert.equal(http.phase(), 'check-failed')
  assert.equal(http.updater.getSnapshot().error, 'HTTP 404')

  const noVersion = updaterWith(fakeManager(), { latest: null })
  noVersion.attach(); await settled()
  assert.equal(noVersion.updater.getSnapshot().error, 'no version in package.json')

  const broken = fakeManager()
  broken.listBundles = async () => ({ ok: false, error: { code: 'denied' } })
  const denied = updaterWith(broken)
  denied.attach(); await settled()
  assert.equal(denied.updater.getSnapshot().error, 'denied')
})

test('detach returns to unavailable and ignores an in-flight check', async () => {
  const ctx = updaterWith(fakeManager())
  ctx.attach()
  ctx.updater.detach()
  await settled()
  assert.equal(ctx.phase(), 'unavailable')
})

test('update asks for confirmation and cancel goes back', async () => {
  const ctx = updaterWith(fakeManager())
  ctx.attach(); await settled()
  ctx.updater.update()
  assert.equal(ctx.phase(), 'confirm')
  ctx.updater.cancel()
  assert.equal(ctx.phase(), 'available')
  ctx.updater.cancel()
  assert.equal(ctx.phase(), 'available')
})

test('update does nothing unless an update is available', async () => {
  const ctx = updaterWith(fakeManager({ version: '1.1.0' }))
  ctx.attach(); await settled()
  ctx.updater.update()
  assert.equal(ctx.phase(), 'current')
  await ctx.updater.confirm()
  assert.equal(ctx.phase(), 'current')
})

async function confirmed(manager, options) {
  const ctx = updaterWith(manager, options)
  ctx.attach(); await settled()
  ctx.updater.update()
  await ctx.updater.confirm()
  return ctx
}

test('confirm installs the recorded source and reports updated', async () => {
  const manager = fakeManager()
  const ctx = await confirmed(manager)
  assert.equal(ctx.phase(), 'updated')
  assert.equal(ctx.updater.getSnapshot().from, '1.0.0')
  assert.deepEqual(manager.log, [['install', GITHUB, `${PKG}-update-1000`]])
  assert.equal(ctx.storage.read(), null)
})

test('confirm removes and reinstalls when the manager reports already-installed', async () => {
  const manager = fakeManager({ installs: [{ ok: true, value: { application: 'failed', error: { code: 'already-installed' } } }, { ok: true, value: { application: 'applied' } }] })
  const storage = memoryStorage()
  const writes = []
  const spy = { read: storage.read, write: value => { writes.push(value); storage.write(value) }, clear: storage.clear }
  const ctx = await confirmed(manager, { storage: spy })
  assert.equal(ctx.phase(), 'updated')
  assert.deepEqual(manager.log.map(entry => entry[0]), ['install', 'remove', 'install'])
  assert.equal(manager.log[1][1], PKG)
  assert.equal(writes.length, 1)
  assert.deepEqual(plain(writes[0]), { requestId: `${PKG}-update-1000`, from: '1.0.0', to: '1.1.0', source: GITHUB, at: 1000 })
  assert.equal(storage.read(), null)
})

test('confirm reports a failed removal and clears the pending record', async () => {
  const manager = fakeManager({
    installs: [{ ok: true, value: { application: 'failed', error: { code: 'already-installed' } } }],
    removed: { ok: true, value: { application: 'failed', error: { code: 'busy', diagnostic: 'locked' } } },
  })
  const ctx = await confirmed(manager)
  assert.equal(ctx.phase(), 'update-failed')
  assert.equal(ctx.updater.getSnapshot().error, 'busy: locked')
  assert.equal(ctx.storage.read(), null)
})

test('confirm maps each application outcome to a phase', async () => {
  const cases = [
    [{ application: 'restart-required' }, 'restart'],
    [{ application: 'overridden' }, 'updated'],
    [{ application: 'cancelled' }, 'available'],
    [{ application: 'failed', error: { code: 'network' } }, 'update-failed'],
  ]
  for (const [value, phase] of cases) {
    const ctx = await confirmed(fakeManager({ installs: [{ ok: true, value }] }))
    assert.equal(ctx.phase(), phase, value.application)
  }
})

test('confirm turns a rejected install request into update-failed', async () => {
  const ctx = await confirmed(fakeManager({ installs: [{ ok: false, error: { message: 'offline' } }] }))
  assert.equal(ctx.phase(), 'update-failed')
  assert.equal(ctx.updater.getSnapshot().error, 'offline')
})

test('check resumes a finished update after the plugin reloaded', async () => {
  const pending = { requestId: 'r1', from: '1.0.0', to: '1.1.0', at: 900 }
  const done = updaterWith(fakeManager({ version: '1.1.0' }), { storage: memoryStorage(pending) })
  done.attach(); await settled()
  assert.equal(done.phase(), 'updated')
  assert.equal(done.updater.getSnapshot().from, '1.0.0')
  assert.equal(done.storage.read(), null)
})

test('check waits on a pending install and reports its outcome', async () => {
  const pending = { requestId: 'r1', from: '1.0.0', to: '1.1.0', at: 900 }
  const ok = updaterWith(fakeManager({ waited: { ok: true, value: { application: 'applied' } } }), { storage: memoryStorage(pending) })
  ok.attach(); await settled()
  assert.equal(ok.phase(), 'updated')

  const failed = updaterWith(fakeManager({ waited: { ok: true, value: { application: 'failed', error: { code: 'x' } } } }), { storage: memoryStorage(pending) })
  failed.attach(); await settled()
  assert.equal(failed.phase(), 'update-failed')

  const unknown = updaterWith(fakeManager({ waited: { ok: false } }), { storage: memoryStorage(pending) })
  unknown.attach(); await settled()
  assert.equal(unknown.phase(), 'available')
  assert.equal(unknown.storage.read(), null)
})

test('check discards a stale or malformed pending record', async () => {
  const stale = updaterWith(fakeManager(), { storage: memoryStorage({ requestId: 'r1', from: '1.0.0', to: '1.1.0', at: 0 }), now: () => 16 * 60 * 1000 })
  stale.attach(); await settled()
  assert.equal(stale.phase(), 'available')
  assert.equal(stale.storage.read(), null)

  const malformed = updaterWith(fakeManager(), { storage: memoryStorage({ from: '1.0.0' }) })
  malformed.attach(); await settled()
  assert.equal(malformed.phase(), 'available')
})

/** Flatten the stub element tree into its text and the labels of its buttons. */
function describeSection(snapshot) {
  const calls = []
  const updater = {
    subscribe: () => () => {}, getSnapshot: () => snapshot,
    update: () => calls.push('update'), cancel: () => calls.push('cancel'),
    confirm: async () => { calls.push('confirm') }, check: async () => { calls.push('check') },
  }
  const tree = UpdateSection({ t: key => key, updater })
  const buttons = []
  const texts = []
  const walk = (node) => {
    if (node === null || node === undefined || node === false) return
    if (typeof node === 'string') { texts.push(node); return }
    if (node.type === 'button') buttons.push(node)
    node.children.forEach(walk)
  }
  walk(tree)
  return { buttons: buttons.map(b => b.children[0]), texts, press: label => buttons.find(b => b.children[0] === label).props.onClick(), calls }
}

test('UpdateSection offers the buttons each phase allows', () => {
  const labels = phase => describeSection({ phase }).buttons
  assert.deepEqual(labels('available'), ['updateAction', 'updateRecheck'])
  assert.deepEqual(labels('confirm'), ['updateContinue', 'updateCancel'])
  assert.deepEqual(labels('current'), ['updateRecheck'])
  assert.deepEqual(labels('check-failed'), ['updateRecheck'])
  for (const phase of ['unavailable', 'updating', 'updated', 'restart']) assert.deepEqual(labels(phase), [], phase)
})

test('UpdateSection shows versions, the status message, the from-to arrow, and any error', () => {
  const view = describeSection({ phase: 'updated', current: '1.1.0', latest: '1.1.0', from: '1.0.0', error: '' })
  assert.ok(view.texts.includes('updateInstalled 1.1.0 · updateLatest 1.1.0'))
  assert.ok(view.texts.includes('updateDone (1.0.0 → 1.1.0)'))
  assert.ok(describeSection({ phase: 'update-failed', error: 'boom' }).texts.includes('updateFailed (boom)'))
})

test('UpdateSection buttons drive the updater', () => {
  const available = describeSection({ phase: 'available' })
  available.press('updateAction'); available.press('updateRecheck')
  assert.deepEqual(available.calls, ['update', 'check'])
  const confirm = describeSection({ phase: 'confirm' })
  confirm.press('updateContinue'); confirm.press('updateCancel')
  assert.deepEqual(confirm.calls, ['confirm', 'cancel'])
})
