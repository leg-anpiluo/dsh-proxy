/**
 * dsh-proxy v4 — end-to-end smoke test against REAL undici + local servers.
 *
 * Routing semantics under test:
 *   127.0.0.1 → NOT in proxiedHosts → direct server
 *   127.0.0.2 → in proxiedHosts     → proxy server
 *   localhost → always direct (loopback guard)
 *
 * Also verifies retry: a server that 503s the first N requests then succeeds
 * must be retried transparently.
 *
 * Run: node test/smoke-test.mjs
 */
import { createServer } from 'node:http'
import assert from 'node:assert/strict'
import { getGlobalDispatcher, setGlobalDispatcher, fetch, request } from 'undici'
import { makeInstaller } from '../lib/index.js'
import { RoutingDispatcher } from '../lib/routing-dispatcher.js'

function listen(server, host = '127.0.0.1') {
  return new Promise((resolve) => server.listen(0, host, () => resolve(server.address().port)))
}
function close(server) {
  return new Promise((resolve) => server.close(resolve))
}

const proxyHits = []
const proxyServer = createServer((req, res) => {
  proxyHits.push(req.url)
  res.writeHead(200, { 'content-type': 'text/plain' })
  res.end('via-proxy')
})
const directHits = []
const directServer = createServer((req, res) => {
  directHits.push(req.url)
  res.writeHead(200, { 'content-type': 'text/plain' })
  res.end('direct')
})
const flakyHits = []
const flakyServer = createServer(async (req, res) => {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const body = Buffer.concat(chunks).toString()
  const firstAttempt = !flakyHits.some((hit) => hit.url === req.url)
  flakyHits.push({ url: req.url, body })
  if (req.url === '/fetch-post') {
    res.writeHead(429, { 'content-type': 'text/plain' })
    res.end('resource pool tpm exhausted')
    return
  }
  if (firstAttempt) {
    res.writeHead(503, { 'content-type': 'text/plain' })
    res.end('busy')
    return
  }
  res.writeHead(200, { 'content-type': 'text/plain' })
  res.end('flaky-ok')
})

const proxyPort = await listen(proxyServer, '127.0.0.1')
const directPort = await listen(directServer, '127.0.0.1')
const flakyPort = await listen(flakyServer, '127.0.0.1')
const undici = await import('undici')
const originalDispatcher = getGlobalDispatcher()
const quietLogger = { info() {}, warn() {}, error() {} }

// --- Scenario A: default direct + proxied host routing --------------------------
const dispatcher = new RoutingDispatcher({
  undici,
  proxyHost: '127.0.0.1',
  proxyPort,
  proxyHosts: ['127.0.0.2'],
  retries: 0,
  logger: quietLogger,
})
setGlobalDispatcher(dispatcher)

// 127.0.0.2 is proxied → the request is forwarded to the proxy server.
const viaProxy = await (await fetch(`http://127.0.0.2:${directPort}/hello`)).text()
assert.equal(viaProxy, 'via-proxy', 'expected proxied host 127.0.0.2 to go through the proxy')
assert.ok(proxyHits.length >= 1, 'proxy server should have been hit')

// 127.0.0.1 is not proxied → direct connection to the direct server.
const direct = await (await fetch(`http://127.0.0.1:${directPort}/bye`)).text()
assert.equal(direct, 'direct', 'expected unselected host 127.0.0.1 to stay direct')
assert.ok(directHits.length >= 1, 'direct server should have been hit')

setGlobalDispatcher(originalDispatcher)
await dispatcher.close()

// Exercise the production installer with both fetch and replayable undici bodies.
const installer = makeInstaller({ logger: quietLogger }, undici)
installer.install(undefined, { retries: 1, retryIntervalMs: 10, failoverEnabled: false })
const base = `http://127.0.0.1:${flakyPort}`
const payload = JSON.stringify({ input: '你好' })
try {
  assert.equal(await (await fetch(`${base}/retry-me`)).text(), 'flaky-ok')
  assert.equal(flakyHits.filter((hit) => hit.url === '/retry-me').length, 2)

  const post = await globalThis.fetch(`${base}/fetch-post`, { method: 'POST', body: payload })
  assert.equal(post.status, 429)
  assert.equal(await post.text(), 'resource pool tpm exhausted')
  assert.deepEqual(flakyHits.filter((hit) => hit.url === '/fetch-post').map((hit) => hit.body), [payload])

  const replayable = await request(`${base}/buffer-post`, { method: 'POST', body: Buffer.from(payload) })
  assert.equal(replayable.statusCode, 200)
  assert.equal(await replayable.body.text(), 'flaky-ok')
  assert.deepEqual(flakyHits.filter((hit) => hit.url === '/buffer-post').map((hit) => hit.body), [payload, payload])
} finally {
  installer.teardown()
  await Promise.all([close(proxyServer), close(directServer), close(flakyServer)])
}
console.log('SMOKE TEST PASSED: routing, 503 retry, and one-shot POST 429 response verified')
// Let undici's agent pool drain before exiting to avoid a Windows UV assertion.
await new Promise((resolve) => setTimeout(resolve, 50))
process.exit(0)
