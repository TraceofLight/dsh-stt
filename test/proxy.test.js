import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import net from 'node:net'
import { createProxy } from '../proxy.js'

const WAV = Buffer.from('RIFF....WAVEfmt fake-audio-bytes')
const BASE_CONFIG = { baseURL: '', model: 'whisper-1', apiKeyEnv: 'DSH_STT_API_KEY', stopKey: 'Enter' }

/** Start a fake upstream on 127.0.0.1; records each request and answers with `respond`. */
async function fakeUpstream(respond = (req, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ text: 'hello' })) }) {
  const seen = []
  const server = http.createServer(async (req, res) => {
    const body = Buffer.concat(await collect(req))
    seen.push({ method: req.method, url: req.url, headers: req.headers, form: await parseForm(req.headers['content-type'], body) })
    respond(req, res)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  return {
    seen,
    baseURL: `http://127.0.0.1:${server.address().port}/v1`,
    close: () => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)) },
  }
}

async function collect(stream) {
  const chunks = []
  for await (const chunk of stream) chunks.push(chunk)
  return chunks
}

async function parseForm(contentType, body) {
  try {
    return await new Request('http://localhost/', { method: 'POST', headers: { 'content-type': contentType }, body }).formData()
  } catch {
    return null
  }
}

/** Start a proxy on an ephemeral port with a mutable config object and a key map. */
async function startProxy(t, { config = { ...BASE_CONFIG }, keys = {}, ...options } = {}) {
  const proxy = createProxy({
    getConfig: () => config,
    resolveKey: async ref => keys[ref],
    ...options,
  })
  const port = await proxy.start(0)
  t.after(() => proxy.stop())
  return { proxy, config, base: `http://127.0.0.1:${port}` }
}

const LOCAL_ORIGIN = 'http://127.0.0.1:62504'

/** Plain http request that lets a test set Origin and Host, which fetch controls itself. */
function rawRequest(base, { method = 'GET', path = '/', headers = {}, body } = {}) {
  const { hostname, port } = new URL(base)
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname, port, method, path, headers }, (res) => {
      const chunks = []
      res.on('data', chunk => chunks.push(chunk))
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }))
    })
    req.on('error', reject)
    req.end(body)
  })
}

/** POST a WAV the way the browser client does. */
function transcribe(base, { model = 'client-model' } = {}) {
  const form = new FormData()
  form.append('file', new Blob([WAV], { type: 'audio/wav' }), 'recording.wav')
  form.append('model', model)
  return fetch(`${base}/v1/audio/transcriptions`, { method: 'POST', body: form })
}

test('forwards audio to upstream with bearer key and overridden model, and passes its JSON back', async (t) => {
  const up = await fakeUpstream()
  t.after(() => up.close())
  const { base } = await startProxy(t, {
    config: { ...BASE_CONFIG, baseURL: `${up.baseURL}/`, model: 'server-model' },
    keys: { DSH_STT_API_KEY: 'sk-test' },
  })

  const res = await transcribe(base)

  assert.equal(res.status, 200)
  assert.deepEqual(await res.json(), { text: 'hello' })
  assert.equal(up.seen.length, 1)
  const [call] = up.seen
  assert.equal(call.method, 'POST')
  assert.equal(call.url, '/v1/audio/transcriptions')
  assert.equal(call.headers.authorization, 'Bearer sk-test')
  assert.equal(call.form.get('model'), 'server-model')
  const file = call.form.get('file')
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), WAV)
})

test('answers 503 not-configured without calling upstream when baseURL is empty', async (t) => {
  const { base } = await startProxy(t, { keys: { DSH_STT_API_KEY: 'sk-test' } })

  const res = await transcribe(base)

  assert.equal(res.status, 503)
  assert.deepEqual(await res.json(), { error: 'not-configured' })
})

test('answers 401 missing-credential without calling upstream when the key is not configured', async (t) => {
  const up = await fakeUpstream()
  t.after(() => up.close())
  const { base } = await startProxy(t, { config: { ...BASE_CONFIG, baseURL: up.baseURL } })

  const res = await transcribe(base)

  assert.equal(res.status, 401)
  assert.deepEqual(await res.json(), { error: 'missing-credential' })
  assert.equal(up.seen.length, 0)
})

test('sends no Authorization header when apiKeyEnv is empty', async (t) => {
  const up = await fakeUpstream()
  t.after(() => up.close())
  let resolved = false
  const { base } = await startProxy(t, {
    config: { ...BASE_CONFIG, baseURL: up.baseURL, apiKeyEnv: '' },
    resolveKey: async () => { resolved = true; return 'sk-unused' },
  })

  const res = await transcribe(base)

  assert.equal(res.status, 200)
  assert.equal(up.seen[0].headers.authorization, undefined)
  assert.equal(resolved, false)
})

test('answers 502 upstream-unreachable when the upstream is down', async (t) => {
  const closed = net.createServer()
  await new Promise(resolve => closed.listen(0, '127.0.0.1', resolve))
  const port = closed.address().port
  await new Promise(resolve => closed.close(resolve))
  const { base } = await startProxy(t, {
    config: { ...BASE_CONFIG, baseURL: `http://127.0.0.1:${port}/v1` },
    keys: { DSH_STT_API_KEY: 'sk-test' },
  })

  const res = await transcribe(base)

  assert.equal(res.status, 502)
  assert.deepEqual(await res.json(), { error: 'upstream-unreachable' })
})

test('answers 504 upstream-timeout when the upstream does not answer in time', async (t) => {
  const up = await fakeUpstream(() => {})
  t.after(() => up.close())
  const { base } = await startProxy(t, {
    config: { ...BASE_CONFIG, baseURL: up.baseURL },
    keys: { DSH_STT_API_KEY: 'sk-test' },
    timeoutMs: 100,
  })

  const res = await transcribe(base)

  assert.equal(res.status, 504)
  assert.deepEqual(await res.json(), { error: 'upstream-timeout' })
})

test('answers CORS preflight, /v1/config, and /health without exposing the key or URL', async (t) => {
  const { base } = await startProxy(t, {
    config: { ...BASE_CONFIG, baseURL: 'https://stt.example.test/v1', stopKey: 'Space' },
    keys: { DSH_STT_API_KEY: 'sk-secret-value' },
  })

  const preflight = await rawRequest(base, { method: 'OPTIONS', path: '/v1/audio/transcriptions', headers: { Origin: LOCAL_ORIGIN } })
  assert.equal(preflight.status, 204)
  assert.equal(preflight.headers['access-control-allow-origin'], LOCAL_ORIGIN)
  assert.equal(preflight.headers.vary, 'Origin')
  assert.match(preflight.headers['access-control-allow-methods'], /POST/)

  const config = await fetch(`${base}/v1/config`)
  assert.deepEqual(await config.json(), { stopKey: 'Space' })

  const health = await rawRequest(base, { path: '/health', headers: { Origin: LOCAL_ORIGIN } })
  assert.equal(health.status, 200)
  assert.deepEqual(JSON.parse(health.body), { status: 'ok', configured: true })
  assert.equal(health.body.includes('sk-secret-value'), false)
  assert.equal(health.body.includes('stt.example.test'), false)
  assert.equal(health.headers['access-control-allow-origin'], LOCAL_ORIGIN)
})

test('refuses web pages and foreign hosts so the API key cannot be used from another site', async (t) => {
  const up = await fakeUpstream()
  t.after(() => up.close())
  const { base } = await startProxy(t, {
    config: { ...BASE_CONFIG, baseURL: up.baseURL },
    keys: { DSH_STT_API_KEY: 'sk-test' },
  })

  const foreign = await rawRequest(base, { method: 'POST', path: '/v1/audio/transcriptions', headers: { Origin: 'https://evil.example' }, body: 'x' })
  assert.equal(foreign.status, 403)
  assert.equal(foreign.headers['access-control-allow-origin'], undefined)
  const opaque = await rawRequest(base, { path: '/health', headers: { Origin: 'null' } })
  assert.equal(opaque.status, 403)
  const rebinding = await rawRequest(base, { path: '/health', headers: { Host: 'evil.example' } })
  assert.equal(rebinding.status, 403)
  assert.equal(up.seen.length, 0)

  const localhost = await rawRequest(base, { path: '/health', headers: { Origin: 'http://localhost:62504', Host: 'localhost:18230' } })
  assert.equal(localhost.status, 200)
  const ipv6 = await rawRequest(base, { path: '/health', headers: { Origin: 'http://[::1]:3000' } })
  assert.equal(ipv6.status, 200)
})

test('accepts the DSH Desktop app origin but no other dsh-app host', async (t) => {
  const { base } = await startProxy(t)

  const desktop = await rawRequest(base, { path: '/health', headers: { Origin: 'dsh-app://app' } })
  assert.equal(desktop.status, 200)
  assert.equal(desktop.headers['access-control-allow-origin'], 'dsh-app://app')
  const other = await rawRequest(base, { path: '/health', headers: { Origin: 'dsh-app://evil' } })
  assert.equal(other.status, 403)
})

test('reports configured=false in /health when baseURL is empty, and 404 for other paths', async (t) => {
  const { base } = await startProxy(t)

  assert.deepEqual(await (await fetch(`${base}/health`)).json(), { status: 'ok', configured: false })
  const missing = await fetch(`${base}/v1/unknown`)
  assert.equal(missing.status, 404)
  assert.equal((await fetch(`${base}/v1/config`, { method: 'PUT' })).status, 404)
})

test('answers 413 when the body exceeds the size limit', async (t) => {
  const up = await fakeUpstream()
  t.after(() => up.close())
  const { base } = await startProxy(t, {
    config: { ...BASE_CONFIG, baseURL: up.baseURL },
    keys: { DSH_STT_API_KEY: 'sk-test' },
    maxBodyBytes: 1024,
  })
  const big = new Blob([Buffer.alloc(2048, 1)], { type: 'audio/wav' })
  const form = new FormData()
  form.append('file', big, 'recording.wav')

  const res = await fetch(`${base}/v1/audio/transcriptions`, { method: 'POST', body: form })

  assert.equal(res.status, 413)
  assert.deepEqual(await res.json(), { error: 'payload-too-large' })
  assert.equal(up.seen.length, 0)
})

test('applies changed configuration on the next request without restarting', async (t) => {
  const first = await fakeUpstream()
  const second = await fakeUpstream()
  t.after(() => first.close())
  t.after(() => second.close())
  const { base, config } = await startProxy(t, {
    config: { ...BASE_CONFIG, baseURL: first.baseURL, model: 'model-a' },
    keys: { DSH_STT_API_KEY: 'sk-test' },
  })

  await transcribe(base)
  config.baseURL = second.baseURL
  config.model = 'model-b'
  await transcribe(base)
  config.baseURL = ''
  const cleared = await transcribe(base)

  assert.equal(first.seen[0].form.get('model'), 'model-a')
  assert.equal(second.seen[0].form.get('model'), 'model-b')
  assert.equal(cleared.status, 503)
  assert.equal((await (await fetch(`${base}/v1/config`)).json()).stopKey, 'Enter')
})

test('reports EADDRINUSE with a warning and does not throw when the port is taken', async (t) => {
  const busy = net.createServer()
  await new Promise(resolve => busy.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => busy.close(resolve)))
  const warnings = []
  t.mock.method(console, 'warn', (message) => { warnings.push(message) })
  const proxy = createProxy({ getConfig: () => BASE_CONFIG, resolveKey: async () => undefined })

  const port = await proxy.start(busy.address().port)

  assert.equal(port, undefined)
  assert.ok(warnings.some(message => message.startsWith('[dsh-stt] server error (EADDRINUSE)')))
  proxy.stop()
})
