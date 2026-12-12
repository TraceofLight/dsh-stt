/** Local HTTP proxy that forwards browser STT requests to the configured OpenAI/Whisper-compatible API. Node built-ins only. */
import http from 'node:http'

const HOST = '127.0.0.1'
export const PORT = 18230
export const MAX_BODY_BYTES = 25 * 1024 * 1024
export const UPSTREAM_TIMEOUT_MS = 60_000

function warn(message) {
  console.warn(`[dsh-stt] ${message}`)
}

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(body))
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]'])

/** DSH Desktop serves its UI from this exact origin, so the renderer sends it with every request. */
function desktopAppOrigin({ protocol, hostname }) {
  return protocol === 'dsh-app:' && hostname === 'app'
}

function loopbackOrigin(origin) {
  try {
    const url = new URL(origin)
    return LOOPBACK_HOSTS.has(url.hostname) || desktopAppOrigin(url)
  } catch {
    return false
  }
}

/** The Host header must name loopback, which also rejects DNS-rebinding requests addressed by another name. */
function loopbackHostHeader(host) {
  return LOOPBACK_HOSTS.has(String(host ?? '').replace(/:\d+$/, ''))
}

/**
 * The proxy attaches the user's API key, so any web page the user visits must not be able to use it:
 * a multipart POST is a CORS "simple" request that runs without preflight, hence the server itself refuses
 * non-loopback origins instead of relying on CORS headers.
 */
function allowed(req) {
  const { origin, host } = req.headers
  return loopbackHostHeader(host) && (origin === undefined || loopbackOrigin(origin))
}

function setCors(res, origin) {
  if (origin !== undefined) {
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Vary', 'Origin')
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
}

/** Upstream transcription endpoint, or null when baseURL is empty or not an http(s) URL. */
export function transcriptionsUrl(baseURL) {
  const base = String(baseURL ?? '').trim().replace(/\/+$/, '')
  if (base === '') return null
  try {
    const { protocol } = new URL(base)
    return protocol === 'http:' || protocol === 'https:' ? `${base}/audio/transcriptions` : null
  } catch {
    return null
  }
}

/** Buffer the request body; resolves null when it exceeds the limit, so nothing beyond the limit is kept. */
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    if (Number(req.headers['content-length']) > limit) {
      req.resume()
      resolve(null)
      return
    }
    const chunks = []
    let size = 0
    let over = false
    req.on('data', (chunk) => {
      if (over) return
      size += chunk.length
      if (size > limit) {
        over = true
        chunks.length = 0
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(over ? null : Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

/** Parse the incoming multipart body with the built-in Request; resolves null when it is not form data. */
async function parseForm(req, body) {
  try {
    const headers = { 'content-type': req.headers['content-type'] ?? '' }
    return await new Request('http://localhost/', { method: 'POST', headers, body }).formData()
  } catch {
    return null
  }
}

function upstreamFailure(err) {
  return err?.name === 'TimeoutError' || err?.name === 'AbortError'
    ? [504, { error: 'upstream-timeout' }]
    : [502, { error: 'upstream-unreachable' }]
}

/**
 * Build the proxy. Config and the key are read on every request, so changes apply without a restart.
 * @param {object} deps
 * @param {() => {baseURL: string, model: string, apiKeyEnv: string, stopKey: string}} deps.getConfig
 * @param {(ref: string) => Promise<string | undefined>} deps.resolveKey
 * @param {typeof fetch} [deps.fetchImpl]
 * @param {number} [deps.maxBodyBytes]
 * @param {number} [deps.timeoutMs]
 * @returns {{ start: (port?: number) => Promise<number | undefined>, stop: () => void }}
 */
export function createProxy({ getConfig, resolveKey, fetchImpl = fetch, maxBodyBytes = MAX_BODY_BYTES, timeoutMs = UPSTREAM_TIMEOUT_MS }) {
  async function forward(url, form, key, res) {
    const headers = key ? { Authorization: `Bearer ${key}` } : {}
    try {
      const upstream = await fetchImpl(url, { method: 'POST', headers, body: form, signal: AbortSignal.timeout(timeoutMs) })
      const text = await upstream.text()
      res.writeHead(upstream.status, { 'Content-Type': upstream.headers.get('content-type') ?? 'application/json' })
      res.end(text)
    } catch (err) {
      sendJson(res, ...upstreamFailure(err))
    }
  }

  /** Resolve the key for the configured reference: undefined when none is configured, null when it is missing. */
  async function keyFor(ref) {
    if (ref === '') return undefined
    try {
      return (await resolveKey(ref)) || null
    } catch {
      return null
    }
  }

  async function transcribe(req, res) {
    const config = getConfig()
    const url = transcriptionsUrl(config.baseURL)
    if (url === null) return sendJson(res, 503, { error: 'not-configured' })
    const ref = String(config.apiKeyEnv ?? '').trim()
    const key = await keyFor(ref)
    if (key === null) return sendJson(res, 401, { error: 'missing-credential' })
    const body = await readBody(req, maxBodyBytes)
    if (body === null) return sendJson(res, 413, { error: 'payload-too-large' })
    const form = await parseForm(req, body)
    if (form === null) return sendJson(res, 400, { error: 'bad-request' })
    form.set('model', config.model)
    return forward(url, form, key, res)
  }

  async function route(req, res) {
    const { pathname } = new URL(req.url ?? '/', 'http://localhost')
    if (req.method === 'GET' && pathname === '/health') {
      return sendJson(res, 200, { status: 'ok', configured: transcriptionsUrl(getConfig().baseURL) !== null })
    }
    if (req.method === 'GET' && pathname === '/v1/config') return sendJson(res, 200, { stopKey: getConfig().stopKey })
    if (req.method === 'POST' && pathname === '/v1/audio/transcriptions') return transcribe(req, res)
    return sendJson(res, 404, { error: 'not-found' })
  }

  async function handle(req, res) {
    if (!allowed(req)) return sendJson(res, 403, { error: 'forbidden-origin' })
    setCors(res, req.headers.origin)
    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      res.end()
      return
    }
    try {
      await route(req, res)
    } catch (err) {
      warn(`request failed (${err?.name ?? 'Error'})`)
      if (res.headersSent) res.end()
      else sendJson(res, 500, { error: 'internal-error' })
    }
  }

  const server = http.createServer((req, res) => { void handle(req, res) })
  // A persistent listener keeps 'error' from becoming an uncaught exception that would take the host down.
  server.on('error', err => warn(`server error (${err?.code ?? err?.name ?? 'Error'})`))

  /** Listen on loopback; resolves the bound port, or undefined when binding failed. Never rejects and never retries. */
  function start(port = PORT) {
    return new Promise((resolve) => {
      const fail = () => resolve(undefined)
      server.once('error', fail)
      server.listen(port, HOST, () => {
        server.off('error', fail)
        resolve(server.address().port)
      })
    })
  }

  function stop() {
    try {
      server.close()
      server.closeAllConnections()
    } catch {
      /* not listening */
    }
  }

  return { start, stop }
}
