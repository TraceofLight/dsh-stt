import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const CLIENT = new URL('../../client.js', import.meta.url)
const MARKER = "    return {\n      inject: ['slots', 'locale'],"
const EXPOSED = 'githubSource, compareVersions, createUpdater, UpdateSection, startRecording'

/**
 * Evaluate the browser half with a stub module loader and return its internals.
 * `globals` adds browser objects (navigator, MediaRecorder, ...) to the evaluation context.
 */
export function loadClient(globals = {}) {
  const source = fs.readFileSync(CLIENT, 'utf8').replace(/\r\n/g, '\n')
  assert.ok(source.includes(MARKER), 'client.js factory return marker not found')
  const patched = source.replace(MARKER, `globalThis.__internals = { ${EXPOSED} }\n${MARKER}`)
  let definition
  const sandbox = { window: { __ModuleLoader__: { load: def => { definition = def } } }, ...globals }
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
