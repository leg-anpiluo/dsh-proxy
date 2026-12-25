/**
 * dsh-proxy v4 — host-side settings wiring + bridge tests.
 *
 * Covers: settings-namespace registration and live re-apply (watch), the
 * fallback when no settings seam exists, the loopback-only bridge
 * (describe/mutate/models envelopes, ns gating, revision conflicts,
 * method/peer guards) and the model-list aggregation off the llm-pi-ai /
 * llm-deepseek namespaces. No real network is touched.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SettingsConflictError } from '@deepseek-ai/dsh-settings'
import { apply, Config, name, plainProxyConfig, resolveProxyHosts } from '../lib/index.js'
/**
 * Resolved plain configuration — the shape a pre-0.1.7 host hands over.
 * The schema itself now parses volatile fields into live references
 * (dsh >= 0.1.7 semantics), so anything asserting on plain values goes
 * through the plugin's own reader.
 */
const resolveConfig = (patch) => plainProxyConfig(Config(patch))

import {
  LLM_PROXY_NAMESPACE,
  SETTINGS_BRIDGE_PREFIX,
  listModels,
  makeBridgeHandlers,
  makeBridgeRoutes,
} from '../lib/settings.js'
import { __resetCatalogForTest, __setCatalogForTest } from '../lib/catalog.js'

/** Deep-merge helper for the fake seam's composition resolution. */
function merge(base, user) {
  const out = { ...base }
  for (const [key, value] of Object.entries(user ?? {})) {
    if (value === undefined) delete out[key]
    else if (typeof value === 'object' && value !== null && !Array.isArray(value) && typeof out[key] === 'object' && out[key] !== null) {
      out[key] = { ...out[key], ...value }
    } else out[key] = value
  }
  return out
}

/** A fake host settings seam with register/get/watch/describe/mutate. */
function makeFakeSeam({ base = {}, conflict = false, writable = true, extraNamespaces = [], emit = null, namespace = 'llm-proxy' } = {}) {
  const user = {}
  let revision = 0
  const watchers = new Set()
  const registered = new Set()
  const resolved = () => merge(base, user)
  const descriptors = [
    { ns: namespace, schema: {}, value: resolved(), base, user: { ...user }, revision },
    ...extraNamespaces,
  ]
  const seam = {
    writable,
    documentPath: 'fake-settings.yaml',
    describe({ redactSecrets } = {}) {
      assert.ok(redactSecrets === true || redactSecrets === undefined, 'describe options must be redact or absent')
      return descriptors
    },
    async mutate(ns, ops, expectedRevision) {
      if (String(ns) !== namespace) return // provider-namespace writes (retryPolicy mirror)
      if (conflict) throw new SettingsConflictError('stale revision')
      for (const op of ops) {
        const [field] = op.path
        if (op.op === 'set') user[field] = op.value
        else delete user[field]
      }
      revision += 1
      descriptors[0] = { ns: namespace, schema: {}, value: resolved(), base, user: { ...user }, revision }
      // dsh ≥ 0.1.7 announces a committed write as `loader/volatile-update`
      // on the plugin fiber; the plugin then re-reads the live accessors.
      emit?.('loader/volatile-update')
    },
  }
  return { seam, state: { user, revision, registered, watchers } }
}

/** Fake cordis ctx that resolves an inject([...]) callback synchronously. */
function makeCtx({ seam, webServer = true }) {
  const calls = []
  const listeners = new Map()
  const emit = (ev) => { for (const fn of listeners.get(ev) ?? []) fn() }
  const ctx = {
    logger: {
      info: (m) => calls.push(['info', m]),
      warn: (m) => calls.push(['warn', m]),
      error: (m) => calls.push(['error', m]),
    },
    on: (ev, fn) => {
      calls.push(['on', ev, typeof fn])
      listeners.set(ev, [...(listeners.get(ev) ?? []), fn])
      return () => {}
    },
    inject: typeof seam === 'function'
      ? (services, callback) => {
          assert.ok(Array.isArray(services) && services.includes('settings'), 'inject waits for settings')
          const sctx = { effect: (cb) => calls.push(['effect', typeof cb]) }
          for (const service of services) {
            if (service === 'settings') sctx.settings = seam()
            if (service === 'webServer' && webServer) {
              sctx.webServer = { register: (route) => calls.push(['route', route.path]) }
            }
          }
          callback(sctx)
        }
      : undefined,
  }
  return { ctx, calls, emit }
}

/** A typical llm-pi-ai namespace view (b.ai-style provider + domestic provider). */
const PI_AI_NAMESPACE = {
  ns: 'llm-pi-ai',
  schema: {},
  value: {
    providers: {
      'deepseek-v4-flash': {
        displayName: 'deepseek-v4-flash（B.AI）',
        baseURL: 'https://api.b.ai/v1',
        models: [{ id: 'deepseek-v4-flash' }],
      },
      xiaomi: {
        displayName: 'xiaomi',
        baseURL: 'https://api.xiaomimimo.com/v1',
        models: [{ id: 'mimo-v2.5' }],
      },
    },
  },
  base: {},
  user: {},
  revision: 0,
}

const DEEPSEEK_NAMESPACE = {
  ns: 'llm-deepseek',
  schema: {},
  value: {
    baseURL: 'https://api.deepseek.com',
    models: [{ id: 'deepseek-v4-flash' }, { id: 'deepseek-v4-pro' }],
  },
  base: {},
  user: {},
  revision: 0,
}

test('plugin exports name and Config schema', () => {
  assert.equal(name, 'dsh-proxy')
  assert.equal(typeof Config, 'function')
})

test('Config defaults match the documented v4 shape', () => {
  const cfg = resolveConfig({})
  assert.equal(cfg.proxyHost, '127.0.0.1')
  assert.equal(cfg.proxyPort, 7897)
  assert.deepEqual(cfg.proxiedModels, [])
  assert.equal(cfg.retries, 3)
  assert.equal(cfg.retryIntervalMs, 1000)
})

test('apply installs from the volatile document and mounts the bridge', async () => {
  const base = resolveConfig({ proxiedModels: ['deepseek-v4-flash/deepseek-v4-flash'] })
  const { seam } = makeFakeSeam({ base, extraNamespaces: [PI_AI_NAMESPACE, DEEPSEEK_NAMESPACE] })
  const { ctx, calls } = makeCtx({ seam: () => seam })
  await apply(ctx, base)
  assert.ok(calls.some(([kind, msg]) => kind === 'info' && msg.includes('served from the volatile Config')), 'volatile document logged')
  const installLogs = calls.filter(([kind, msg]) => kind === 'info' && msg.includes('RoutingDispatcher'))
  assert.equal(installLogs.length, 1, 'initial install from the resolved config')
  assert.ok(installLogs[0][1].includes('api.b.ai'), 'install log shows the proxied host')
  for (const route of ['describe', 'mutate', 'models', 'test']) {
    assert.ok(calls.some(([kind, path]) => kind === 'route' && path === `${SETTINGS_BRIDGE_PREFIX}/${route}`), `${route} route mounted`)
  }
})

test('a loader/volatile-update re-applies the dispatcher', async () => {
  const base = resolveConfig({})
  const { seam } = makeFakeSeam({ base, extraNamespaces: [PI_AI_NAMESPACE, DEEPSEEK_NAMESPACE] })
  const { ctx, calls, emit } = makeCtx({ seam: () => seam })
  await apply(ctx, base)
  const count = () => calls.filter(([kind, msg]) => kind === 'info' && msg.includes('RoutingDispatcher')).length
  const before = count()
  emit('loader/volatile-update')
  assert.equal(count(), before + 1, 'one re-install per committed change')
})

test('an unsupported (≤0.1.6 style) host is refused loudly and stays inert', async () => {
  const legacySeam = { register: () => ({ get: () => ({}), watch: () => () => {} }), describe: () => [], mutate: async () => {} }
  const { ctx, calls } = makeCtx({ seam: () => legacySeam })
  await apply(ctx, resolveConfig({}))
  assert.ok(
    calls.some(([kind, msg]) => kind === 'error' && msg.includes('requires dsh >= 0.1.7')),
    'floor violation is logged with a pointer to 2.1.x',
  )
  assert.equal(calls.filter(([kind, msg]) => kind === 'info' && msg.includes('RoutingDispatcher')).length, 0, 'no install on an unsupported host')
})

test('apply falls back to patch config without a settings seam', async () => {
  const { ctx, calls } = makeCtx({ seam: undefined })
  const config = resolveConfig({ proxiedModels: [] })
  await apply(ctx, config)
  const installLogs = calls.filter(([kind, msg]) => kind === 'info' && msg.includes('RoutingDispatcher'))
  assert.equal(installLogs.length, 1, 'install happens')
  assert.ok(calls.some(([kind, ev]) => kind === 'on' && ev === 'dispose'), 'dispose hook registered')
})

test('resolveProxyHosts maps selected model keys to baseURL hosts', () => {
  const settings = { describe: () => [PI_AI_NAMESPACE, DEEPSEEK_NAMESPACE] }
  const hosts = resolveProxyHosts(settings, ['deepseek-v4-flash/deepseek-v4-flash'], undefined)
  assert.deepEqual(hosts, ['api.b.ai'])
})

test('resolveProxyHosts ignores unknown keys and empty selections', () => {
  const settings = { describe: () => [PI_AI_NAMESPACE, DEEPSEEK_NAMESPACE] }
  assert.deepEqual(resolveProxyHosts(settings, [], undefined), [])
  assert.deepEqual(resolveProxyHosts(settings, ['nope/nope'], undefined), [])
  assert.deepEqual(resolveProxyHosts(undefined, ['deepseek-v4-flash/deepseek-v4-flash'], undefined), [])
})

test('resolveProxyHosts handles the deepseek-official route', () => {
  const settings = { describe: () => [DEEPSEEK_NAMESPACE] }
  const hosts = resolveProxyHosts(settings, ['deepseek-official/deepseek-v4-flash'], undefined)
  assert.deepEqual(hosts, ['api.deepseek.com'])
})

test('listModels aggregates llm-pi-ai and llm-deepseek models', () => {
  const settings = { describe: () => [PI_AI_NAMESPACE, DEEPSEEK_NAMESPACE] }
  const rows = listModels(settings)
  const keys = rows.map((r) => r.key).sort()
  assert.deepEqual(keys, [
    'deepseek-official/deepseek-v4-flash',
    'deepseek-official/deepseek-v4-pro',
    'deepseek-v4-flash/deepseek-v4-flash',
    'xiaomi/mimo-v2.5',
  ])
  const bai = rows.find((r) => r.key === 'deepseek-v4-flash/deepseek-v4-flash')
  assert.equal(bai.host, 'api.b.ai')
  assert.equal(bai.name, 'deepseek-v4-flash')
  assert.equal(bai.providerLabel.includes('B.AI'), true)
})

test('bridge describe serves the llm-proxy namespace view', async () => {
  const base = resolveConfig({})
  const { seam } = makeFakeSeam({ base })
  const handlers = makeBridgeHandlers(seam)
  const result = await handlers.describe()
  assert.equal(result.ok, true)
  assert.equal(result.value.writable, true)
  assert.equal(result.value.namespaces.length, 1)
  assert.equal(result.value.namespaces[0].ns, 'llm-proxy')
  assert.equal(result.value.namespaces[0].value.proxyPort, 7897)
})

test('bridge mutate persists ops and returns the updated view', async () => {
  const base = resolveConfig({})
  const { seam, state } = makeFakeSeam({ base })
  const handlers = makeBridgeHandlers(seam)
  const result = await handlers.mutate({
    ns: 'llm-proxy',
    ops: [{ op: 'set', path: ['proxyPort'], value: 7898 }],
  })
  assert.equal(result.ok, true, JSON.stringify(result))
  assert.equal(state.user.proxyPort, 7898)
  assert.equal(result.value.value.proxyPort, 7898)
  assert.equal(typeof result.value.revision, 'number')
})

test('bridge mutate refuses unknown namespaces', async () => {
  const base = resolveConfig({})
  const { seam } = makeFakeSeam({ base })
  const handlers = makeBridgeHandlers(seam)
  const result = await handlers.mutate({ ns: 'other-plugin', ops: [] })
  assert.equal(result.ok, false)
  assert.equal(result.code, 'settings-rejected')
})

test('bridge prefers the loader entry and writes it with the supplied revision', async () => {
  const { seam, state } = makeFakeSeam({
    namespace: 'dsh-proxy',
    base: resolveConfig({}),
    extraNamespaces: [{ ns: 'llm-proxy', value: { proxyPort: 1234 } }],
  })
  const mutate = seam.mutate
  seam.mutate = (namespace, ops, revision) => {
    assert.equal(namespace, 'dsh-proxy')
    assert.equal(revision, 0)
    return mutate(namespace, ops, revision)
  }
  const handlers = makeBridgeHandlers(seam)
  const described = await handlers.describe()
  assert.equal(described.value.namespaces[0].ns, 'dsh-proxy')
  assert.equal(described.value.namespaces[0].value.proxyPort, 7897)
  const result = await handlers.mutate({
    ns: 'dsh-proxy', expectedRevision: 0, ops: [{ op: 'set', path: ['proxyPort'], value: 7898 }],
  })
  assert.equal(result.value.revision, 1)
  assert.equal(state.user.proxyPort, 7898)
})

test('bridge mutate rejects malformed bodies', async () => {
  const base = resolveConfig({})
  const { seam } = makeFakeSeam({ base })
  const handlers = makeBridgeHandlers(seam)
  for (const body of [null, {}, { ns: 'llm-proxy' }, { ns: 'llm-proxy', ops: 'nope' }, { ns: 42, ops: [] }]) {
    const result = await handlers.mutate(body)
    assert.equal(result.ok, false, JSON.stringify(body))
    assert.equal(result.code, 'settings-rejected')
  }
})

test('bridge maps seam conflicts to settings-conflict', async () => {
  const base = resolveConfig({})
  const { seam } = makeFakeSeam({ base, conflict: true })
  const handlers = makeBridgeHandlers(seam)
  const result = await handlers.mutate({ ns: 'llm-proxy', ops: [{ op: 'set', path: ['proxyHost'], value: '10.0.0.1' }], expectedRevision: 1 })
  assert.equal(result.ok, false)
  assert.equal(result.code, 'settings-conflict')
})

test('bridge maps HOST-copy SettingsConflictError to settings-conflict (structural, not instanceof)', async () => {
  // The host seam throws ITS OWN dsh-settings copy; a plugin-resolved class
  // identity never matches across copies. Regression for the duck-typed
  // failureOf(): any error carrying the official name must map to
  // settings-conflict regardless of which copy constructed it.
  const base = resolveConfig({})
  const { seam } = makeFakeSeam({ base })
  seam.mutate = async () => {
    const hostCopyError = new Error('stale revision (host copy)')
    hostCopyError.name = 'SettingsConflictError'
    throw hostCopyError
  }
  const handlers = makeBridgeHandlers(seam)
  const result = await handlers.mutate({ ns: 'llm-proxy', ops: [{ op: 'set', path: ['proxyHost'], value: '10.0.0.2' }], expectedRevision: 1 })
  assert.equal(result.ok, false)
  assert.equal(result.code, 'settings-conflict')
  assert.equal(result.message, 'stale revision (host copy)')
})

test('bridge maps code-only conflict markers to settings-conflict (belt-and-suspenders)', async () => {
  // Absorbed from cross-audit: the official class also carries the stable
  // class field `code = "SETTINGS_CONFLICT"`. If a future dsh-settings ever
  // renames the Error class but keeps the wire code (or vice versa), the
  // mapping must still hold.
  const base = resolveConfig({})
  const { seam } = makeFakeSeam({ base })
  seam.mutate = async () => {
    const codeOnly = new Error('stale revision (code marker only)')
    throw codeOnly
  }
  const handlers = makeBridgeHandlers(seam)
  const untouched = await handlers.mutate({ ns: 'llm-proxy', ops: [{ op: 'set', path: ['proxyHost'], value: '10.0.0.3' }], expectedRevision: 1 })
  assert.equal(untouched.code, 'settings-rejected')
  seam.mutate = async () => {
    const codeOnly = new Error('stale revision (code marker only)')
    codeOnly.code = 'SETTINGS_CONFLICT'
    throw codeOnly
  }
  const marked = await handlers.mutate({ ns: 'llm-proxy', ops: [{ op: 'set', path: ['proxyHost'], value: '10.0.0.3' }], expectedRevision: 1 })
  assert.equal(marked.ok, false)
  assert.equal(marked.code, 'settings-conflict')
})

test('bridge routes enforce loopback + POST', async () => {
  const base = resolveConfig({})
  const { seam } = makeFakeSeam({ base })
  const routes = makeBridgeRoutes(seam)
  assert.equal(routes.length, 4)
  assert.equal(routes[3].path, SETTINGS_BRIDGE_PREFIX + '/test')

  function makeRes() {
    return {
      writeHead(status, headers) { this.status = status; this.headers = headers },
      end(payload) { this.body = payload },
    }
  }

  // Non-loopback peer → 403.
  const res1 = makeRes()
  await routes[0].handler(
    { method: 'POST', headers: { host: '127.0.0.1:3080' }, socket: { remoteAddress: '192.168.1.5' } },
    res1,
  )
  assert.equal(res1.status, 403)

  // GET on a loopback peer → 405.
  const res2 = makeRes()
  await routes[0].handler(
    { method: 'GET', headers: { host: 'localhost:3080' }, socket: { remoteAddress: '127.0.0.1' } },
    res2,
  )
  assert.equal(res2.status, 405)

  // Loopback + POST with an unreadable body → 400.
  const res3 = makeRes()
  await routes[1].handler(
    { method: 'POST', headers: { host: '127.0.0.1:3080' }, socket: { remoteAddress: '127.0.0.1' }, [Symbol.asyncIterator]: () => ({ next: async () => ({ done: true, value: undefined }) }) },
    res3,
  )
  assert.equal(res3.status, 400)

  // Loopback + POST with a valid body → 200 with a result envelope.
  const res4 = makeRes()
  await routes[1].handler(
    {
      method: 'POST',
      headers: { host: '127.0.0.1:3080' },
      socket: { remoteAddress: '127.0.0.1' },
      [Symbol.asyncIterator]: () => {
        let done = false
        return { next: async () => (done ? { done: true, value: undefined } : (done = true, { done: false, value: Buffer.from('{"ns":"llm-proxy","ops":[]}') })) }
      },
    },
    res4,
  )
  assert.equal(res4.status, 200)
  const envelope = JSON.parse(res4.body)
  assert.equal(envelope.ok, true)
  // The mutate handler returns the single namespace view, not a namespaces list.
  assert.equal(envelope.value.ns, 'llm-proxy')

  // models endpoint serves the aggregated list over loopback + POST.
  const res5 = makeRes()
  const seamWithModels = makeFakeSeam({ base, extraNamespaces: [PI_AI_NAMESPACE, DEEPSEEK_NAMESPACE] }).seam
  const routes2 = makeBridgeRoutes(seamWithModels)
  await routes2[2].handler(
    {
      method: 'POST',
      headers: { host: '127.0.0.1:3080' },
      socket: { remoteAddress: '127.0.0.1' },
      [Symbol.asyncIterator]: () => ({ next: async () => ({ done: true, value: undefined }) }),
    },
    res5,
  )
  assert.equal(res5.status, 200)
  const modelEnvelope = JSON.parse(res5.body)
  assert.equal(modelEnvelope.ok, true)
  assert.ok(Array.isArray(modelEnvelope.value.models))
  assert.ok(modelEnvelope.value.models.some((m) => m.key === 'deepseek-v4-flash/deepseek-v4-flash'))
})

// --- pi-ai catalog fallback (providers without explicit models) ------------

/** A fake catalog matching the pi-ai built-in MiMo set (id/name/baseUrl). */
function fakeXiaomiCatalog() {
  return {
    xiaomi: [
      { id: 'mimo-v2-flash', name: 'MiMo-V2-Flash', baseUrl: 'https://api.xiaomimimo.com/v1' },
      { id: 'mimo-v2-omni', name: 'MiMo-V2-Omni', baseUrl: 'https://api.xiaomimimo.com/v1' },
      { id: 'mimo-v2-pro', name: 'MiMo-V2-Pro', baseUrl: 'https://api.xiaomimimo.com/v1' },
      { id: 'mimo-v2.5', name: 'MiMo-V2.5', baseUrl: 'https://api.xiaomimimo.com/v1' },
      { id: 'mimo-v2.5-pro', name: 'MiMo-V2.5-Pro', baseUrl: 'https://api.xiaomimimo.com/v1' },
      { id: 'mimo-v2.5-pro-ultraspeed', name: 'MiMo-V2.5-Pro-UltraSpeed', baseUrl: 'https://api.xiaomimimo.com/v1' },
    ],
  }
}

/** llm-pi-ai view whose xiaomi provider declares only an apiKeyEnv. */
function xiaomiBareNamespace() {
  return {
    ns: 'llm-pi-ai',
    schema: {},
    value: { providers: { xiaomi: { apiKeyEnv: 'XIAOMI_API_KEY' } } },
    base: {},
    user: {},
    revision: 0,
  }
}

test('listModels falls back to the pi-ai catalog for providers without explicit models', () => {
  __setCatalogForTest((providerId) => fakeXiaomiCatalog()[providerId] ?? [])
  try {
    const settings = { describe: () => [xiaomiBareNamespace()] }
    const rows = listModels(settings)
    const keys = rows.map((r) => r.key).sort()
    assert.deepEqual(keys, [
      'xiaomi/mimo-v2-flash',
      'xiaomi/mimo-v2-omni',
      'xiaomi/mimo-v2-pro',
      'xiaomi/mimo-v2.5',
      'xiaomi/mimo-v2.5-pro',
      'xiaomi/mimo-v2.5-pro-ultraspeed',
    ])
    const first = rows.find((r) => r.key === 'xiaomi/mimo-v2-flash')
    assert.equal(first.modelId, 'mimo-v2-flash')
    assert.equal(first.name, 'MiMo-V2-Flash')
    assert.equal(first.providerLabel, 'xiaomi')
    // The catalog entry carries the baseURL (the profile has none).
    assert.equal(first.host, 'api.xiaomimimo.com')
  } finally {
    __resetCatalogForTest()
  }
})

test('listModels keeps the single placeholder row when the catalog is unavailable', () => {
  __setCatalogForTest(null) // simulates pi-ai not installed / import failure
  try {
    const settings = { describe: () => [xiaomiBareNamespace()] }
    const rows = listModels(settings)
    assert.deepEqual(rows.map((r) => r.key), ['xiaomi'])
    assert.equal(rows[0].modelId, '')
  } finally {
    __resetCatalogForTest()
  }
})

test('listModels catalog fallback prefers explicit models when present', () => {
  __setCatalogForTest((providerId) => fakeXiaomiCatalog()[providerId] ?? [])
  try {
    const ns = xiaomiBareNamespace()
    ns.value.providers.xiaomi = {
      apiKeyEnv: 'XIAOMI_API_KEY',
      baseURL: 'https://api.xiaomimimo.com/v1',
      models: [{ id: 'mimo-v2.5' }],
    }
    const rows = listModels({ describe: () => [ns] })
    assert.deepEqual(rows.map((r) => r.key), ['xiaomi/mimo-v2.5'])
    assert.equal(rows[0].name, 'mimo-v2.5')
  } finally {
    __resetCatalogForTest()
  }
})

test('resolveProxyHosts matches catalog-backed models without explicit models', () => {
  __setCatalogForTest((providerId) => fakeXiaomiCatalog()[providerId] ?? [])
  try {
    const settings = { describe: () => [xiaomiBareNamespace()] }
    // Catalog-backed model key resolves the host from the catalog baseURL.
    const hosts = resolveProxyHosts(settings, ['xiaomi/mimo-v2.5'], undefined)
    assert.deepEqual(hosts, ['api.xiaomimimo.com'])
    // Unknown catalog model stays unmatched.
    assert.deepEqual(resolveProxyHosts(settings, ['xiaomi/not-a-model'], undefined), [])
  } finally {
    __resetCatalogForTest()
  }
})

test('bridge trust: trustedOrigins admits a reverse-proxy origin, origin check still guards', async () => {
  const { seam } = makeFakeSeam({ base: resolveConfig({}) })
  const makeRes = () => ({
    writeHead(status, headers) { this.status = status; this.headers = headers },
    end(payload) { this.body = payload },
  })
  const post = (host, origin) => ({
    method: 'POST',
    headers: { host, ...(origin === undefined ? {} : { origin }) },
    socket: { remoteAddress: '127.0.0.1' },
  })

  // Public Host on a loopback socket is refused by default …
  const strict = makeBridgeRoutes(seam)
  const res1 = makeRes()
  await strict[0].handler(post('dsh.example.com', 'https://dsh.example.com'), res1)
  assert.equal(res1.status, 403, 'public host refused without trustedOrigins')

  // … and admitted once the origin is trusted.
  const relaxed = makeBridgeRoutes(seam, { trustedOrigins: ['https://dsh.example.com'] })
  const res2 = makeRes()
  await relaxed[0].handler(post('dsh.example.com', 'https://dsh.example.com'), res2)
  assert.equal(res2.status, 200, 'trusted public host allowed')
  assert.ok(String(res2.body).includes('namespaces'), 'describe answered')

  // Same-origin still applies: a page on another origin cannot pass.
  const res3 = makeRes()
  await relaxed[0].handler(post('dsh.example.com', 'https://evil.example.com'), res3)
  assert.equal(res3.status, 403, 'cross-site origin refused')

  // A getter keeps a live settings edit effective without a remount.
  let origins = []
  const dynamic = makeBridgeRoutes(seam, { trustedOrigins: () => origins })
  const res4 = makeRes()
  await dynamic[0].handler(post('dsh.example.com', 'https://dsh.example.com'), res4)
  assert.equal(res4.status, 403, 'getter read at request time (empty)')
  origins = ['https://dsh.example.com']
  const res5 = makeRes()
  await dynamic[0].handler(post('dsh.example.com', 'https://dsh.example.com'), res5)
  assert.equal(res5.status, 200, 'live edit admitted')
})
