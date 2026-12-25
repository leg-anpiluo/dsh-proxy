/**
 * dsh-proxy — host-side settings wiring.
 *
 * The bridge reads and writes this plugin's volatile settings document through
 * the host settings service. It also serves the model catalog and connection
 * probes for the settings card. Routes require a same-origin request and
 * accept loopback or the configured trusted origins.
 */
import { catalogBuiltinModels, ensureCatalog } from './catalog.js'
import { runConnectionTest } from './connection-test.js'
import { DEEPSEEK_ACCOUNT_PROVIDER_ID, DEEPSEEK_OFFICIAL_PROVIDER_ID, deepSeekConnection, deepSeekRoute, nativeDeepSeekModels } from './deepseek-official.js'

// No import from '@deepseek-ai/dsh-settings' on purpose: the settings SEAM
// instance is injected by the host (its own dsh-settings copy), while this
// plugin would resolve a DIFFERENT copy from its own node_modules — the two
// module graphs share no class identity. 0.1.2-rc.1 also stopped exporting
// `settingsNamespace`. Everything the plugin needs from the package is
// reproduced locally with the exact host semantics:
const NAMESPACE_PATTERN = /^[a-z][a-z0-9-]*$/

/** Validate a namespace id like the host's parseSettingsNamespace (same pattern). */
function settingsNamespace(value) {
  if (typeof value !== 'string' || !NAMESPACE_PATTERN.test(value)) {
    throw new TypeError(`settings namespace "${value}" must match ${String(NAMESPACE_PATTERN)}`)
  }
  return value
}

/** Settings namespace owned by this plugin (kebab-case per brand rules). */
export const LLM_PROXY_NAMESPACE = settingsNamespace('llm-proxy')
export const LLM_PROXY_ENTRY_ID = settingsNamespace('dsh-proxy')

/** Bridge route prefix (same-origin, loopback-only). */
export const SETTINGS_BRIDGE_PREFIX = '/api/dsh-proxy/settings'

/**
 * Model keys referenced by `proxiedModels`. One row per configured model:
 * `key` is `<providerId>/<modelId>`, the same spelling `proxiedModels` uses.
 * `name` is the display name of the model itself; `providerLabel` groups
 * models by provider in the UI.
 *
 * A provider whose profile declares no explicit `models` falls back to the
 * pi-ai built-in catalog (the same source the official DSH model selector
 * uses), so e.g. the `xiaomi` profile — configured with only an apiKeyEnv —
 * still lists every MiMo model instead of a single placeholder row.
 */
export function listModels(settings, deepseekAuth) {
  const rows = []
  try {
    const descriptors = settings.describe({ redactSecrets: true })
    for (const descriptor of descriptors) {
      const ns = String(descriptor.ns)
      const value = descriptor.value
      if (typeof value !== 'object' || value === null) continue
      if (ns === 'llm-pi-ai' && typeof value.providers === 'object' && value.providers !== null) {
        for (const [providerId, profile] of Object.entries(value.providers)) {
          if (typeof profile !== 'object' || profile === null) continue
          const baseURL = typeof profile.baseURL === 'string' ? profile.baseURL : ''
          const models = Array.isArray(profile.models) ? profile.models : []
          const modelIds = models.length > 0 ? models.map((m) => m?.id).filter(Boolean) : []
          const providerLabel = typeof profile.displayName === 'string' && profile.displayName.length > 0
            ? profile.displayName
            : providerId
          if (modelIds.length > 0) {
            for (const model of models) {
              const modelId = model?.id
              if (typeof modelId !== 'string' || modelId.length === 0) continue
              rows.push({
                key: `${providerId}/${modelId}`,
                providerId,
                modelId,
                name: typeof model.name === 'string' && model.name.length > 0 ? model.name : modelId,
                providerLabel,
                host: hostOf(baseURL),
                inputModalities: Array.isArray(model.input) ? model.input.map(String) : [],
              })
            }
          } else {
            // No explicit models: mirror the official selector's fallback to
            // the pi-ai built-in catalog (catalog rows keep the provider's own
            // baseURL when the catalog entry has none).
            const catalog = catalogBuiltinModels(providerId)
            const catalogModels = Array.isArray(catalog) && catalog.length > 0
              ? catalog.map((model) => {
                  const overrides = (typeof profile.modelOverrides === 'object' && profile.modelOverrides !== null)
                    ? profile.modelOverrides[model?.id]
                    : undefined
                  return {
                    key: `${providerId}/${model?.id}`,
                    providerId,
                    modelId: model?.id,
                    name: typeof model?.name === 'string' && model.name.length > 0 ? model.name : model?.id,
                    providerLabel,
                    host: hostOf(typeof model?.baseUrl === 'string' && model.baseUrl.length > 0 ? model.baseUrl : baseURL),
                    inputModalities: Array.isArray(overrides?.input)
                      ? overrides.input.map(String)
                      : (Array.isArray(model?.input) ? model.input.map(String) : []),
                  }
                }).filter((row) => typeof row.modelId === 'string' && row.modelId.length > 0)
              : []
            if (catalogModels.length > 0) {
              rows.push(...catalogModels)
            } else {
              rows.push({
                key: providerId,
                providerId,
                modelId: '',
                name: providerLabel,
                providerLabel,
                host: hostOf(baseURL),
                inputModalities: [],
              })
            }
          }
        }
      } else if (ns === 'llm-deepseek') {
        // The official adapter resolves built-in defaults for the model
        // catalog and apiKeyEnv, but NOT for baseURL (its schema field has no
        // default). Fall back to the official built-in view so an empty
        // `llm-deepseek: {}` still lists the real DeepSeek models with the
        // public endpoint — exactly what the official model selector shows.
        const route = deepSeekRoute(deepseekAuth, DEEPSEEK_OFFICIAL_PROVIDER_ID)
        const legacy = deepSeekConnection(value)
        const models = route === undefined ? legacy.models : nativeDeepSeekModels(value)
        const host = hostOf(route === undefined ? legacy.baseURL : route.origin)
        const providerLabel = 'DeepSeek'
        const modelRows = []
        for (const model of models) {
          const modelId = model?.id
          if (typeof modelId !== 'string' || modelId.length === 0) continue
          modelRows.push({
            key: `${DEEPSEEK_OFFICIAL_PROVIDER_ID}/${modelId}`,
            providerId: DEEPSEEK_OFFICIAL_PROVIDER_ID,
            modelId,
            name: typeof model.name === 'string' && model.name.length > 0 ? model.name : modelId,
            providerLabel,
            host,
            inputModalities: Array.isArray(model.inputModalities) ? model.inputModalities.map(String) : [],
          })
        }
        if (modelRows.length > 0) {
          rows.push(...modelRows)
        } else {
          rows.push({
            key: DEEPSEEK_OFFICIAL_PROVIDER_ID,
            providerId: DEEPSEEK_OFFICIAL_PROVIDER_ID,
            modelId: '',
            name: providerLabel,
            providerLabel,
            host,
          })
        }
      }
    }
  } catch (error) {
    /* malformed settings seam: return what we have */
  }
  return rows
}

async function discoverDeepSeekModels(llm, auth, providerId) {
  const route = deepSeekRoute(auth, providerId)
  if (route === undefined) return { rows: [] }
  const account = providerId === DEEPSEEK_ACCOUNT_PROVIDER_ID
  const warning = account ? 'deepSeekAccountCatalogUnavailable' : 'deepSeekApiCatalogUnavailable'
  const host = hostOf(route.origin)
  if (host === '' || typeof llm?.listModels !== 'function') return { rows: [], warning }
  try {
    const models = await llm.listModels(providerId)
    const rows = models.map((model) => ({
      key: `${providerId}/${model.id}`,
      providerId,
      modelId: model.id,
      name: model.name,
      providerLabel: account ? 'DeepSeek Account' : 'DeepSeek',
      host,
      inputModalities: model.inputModalities ?? [],
    }))
    return { rows, warning: account && rows.length === 0 ? warning : undefined }
  } catch {
    return { rows: [], warning }
  }
}

/** Hostname for a baseURL, or '' when unparseable. */
function hostOf(baseURL) {
  try {
    return new URL(baseURL).hostname
  } catch {
    return ''
  }
}

/** Cap on JSON request bodies (a single mutate is tiny). */
const MAX_JSON_BODY_BYTES = 64 * 1024

/** Whether a socket address is a literal loopback peer. */
function isLoopbackAddress(address) {
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

/** Whether a normalized hostname is a literal loopback authority. */
function isLoopbackHostname(hostname) {
  if (hostname === 'localhost' || hostname === '[::1]') return true
  const parts = hostname.split('.')
  return parts.length === 4
    && parts[0] === '127'
    && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)
}

/** Parse one bare Host authority; undefined for anything non-canonical. */
function parseAuthority(authority) {
  if (authority.trim() !== authority) return undefined
  const match = authority.startsWith('[')
    ? /^\[[^\]]+\](?::([0-9]+))?$/.exec(authority)
    : /^[^:@/?#\s]+(?::([0-9]+))?$/.exec(authority)
  if (match === null) return undefined
  try {
    const url = new URL('http://' + authority)
    if (url.username !== '' || url.password !== '' || url.pathname !== '/' || url.search !== '' || url.hash !== '') return undefined
    const rawPort = match[1]
    if (rawPort !== undefined && (String(Number(rawPort)) !== rawPort || Number(rawPort) > 65535)) return undefined
    return { canonical: url.hostname.toLowerCase() + (rawPort === undefined ? '' : ':' + rawPort), url }
  } catch {
    return undefined
  }
}

/** Browser same-origin marker (loopback hosts are always same-origin here). */
function isSameOriginRequest(request, hostUrl) {
  if (request.headers['sec-fetch-site'] === 'cross-site') return false
  const origin = request.headers.origin
  if (origin === undefined) return true
  try {
    return new URL(origin).host === hostUrl.host
  } catch {
    return false
  }
}

/**
 * Hot-path trust decision: loopback socket + canonical Host + same-origin.
 *
 * A deployment behind a reverse proxy still reaches this bridge from a
 * loopback socket, but Host/Origin name the public domain, which the loopback
 * hostname check refuses. `trustedOrigins` (the Config field of the same name)
 * names such public origins explicitly; the same-origin check stays in force,
 * so a page on an attacker origin — whose Origin is always its own — still
 * cannot pass.
 * @param request - incoming request.
 * @param trustedOrigins - configured public origins to accept.
 */
function isTrustedBridgeRequest(request, trustedOrigins = []) {
  if (!isLoopbackAddress(request.socket?.remoteAddress)) return false
  const host = request.headers.host
  if (typeof host !== 'string') return false
  const parsed = parseAuthority(host)
  if (parsed === undefined || parsed.canonical !== host.toLowerCase()) return false
  if (!isSameOriginRequest(request, parsed.url)) return false
  if (isLoopbackHostname(parsed.url.hostname)) return true
  if (!Array.isArray(trustedOrigins)) return false
  return trustedOrigins.some((origin) => {
    if (typeof origin !== 'string') return false
    try {
      return new URL(origin).host === parsed.url.host
    } catch {
      return false
    }
  })
}

/** One JSON response. */
function writeJson(res, status, body) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'referrer-policy': 'no-referrer',
  })
  res.end(payload)
}

/** Read a JSON request body (undefined when too large or unparseable). */
async function readJsonBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_JSON_BODY_BYTES) return undefined
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    return undefined
  }
}

/** Project one settings descriptor onto the bridge wire view. */
function toView(descriptor) {
  return {
    ns: String(descriptor.ns),
    schema: descriptor.schema,
    value: descriptor.value,
    ...(descriptor.base === undefined ? {} : { base: descriptor.base }),
    ...(descriptor.user === undefined ? {} : { user: descriptor.user }),
    ...(descriptor.secrets === undefined ? {} : {
      secrets: descriptor.secrets.map((secret) => ({ path: [...secret.path], set: secret.set })),
    }),
    revision: descriptor.revision,
  }
}

/** Map a seam failure onto the official-shaped refusal envelope. */
function failureOf(error) {
  // Structural (not instanceof on the CLASS) on purpose: the seam throws the
  // HOST copy's SettingsConflictError, whose class identity differs from any
  // copy this plugin could resolve — cross-copy instanceof is always false.
  // Both 0.1.2-rc.1 and 0.1.0-rc.8 set `this.name = "SettingsConflictError"`
  // in the constructor and carry the stable `code = "SETTINGS_CONFLICT"`
  // class field; matching either marker (absorbed from cross-audit) keeps
  // working if a future version ever changes just one of the two.
  const isConflict = error instanceof Error
    && (error.name === 'SettingsConflictError' || error.code === 'SETTINGS_CONFLICT')
  if (isConflict) {
    return { ok: false, code: 'settings-conflict', message: error.message }
  }
  const message = error instanceof Error ? error.message : String(error)
  return { ok: false, code: 'settings-rejected', message }
}

/** Find the bridge view for the plugin namespace (undefined when disposed). */
function viewOf(settings) {
  const descriptors = settings.describe({ redactSecrets: true })
  const descriptor = descriptors.find((candidate) => candidate.ns === LLM_PROXY_ENTRY_ID)
    ?? descriptors.find((candidate) => candidate.ns === LLM_PROXY_NAMESPACE)
  return descriptor === undefined ? undefined : toView(descriptor)
}

const settingsNotExposed = () => ({ ok: false, code: 'settings-not-exposed', message: 'dsh-proxy settings document is unavailable' })

/**
 * Build bridge handlers over this plugin's settings document.
 * @param settings - the host settings seam (`ctx.settings`).
 * @returns describe/mutate handlers returning official-shaped envelopes.
 */
export function makeBridgeHandlers(settings, deps = {}) {
  return {
    async describe() {
      const view = viewOf(settings)
      if (view === undefined) {
        return settingsNotExposed()
      }
      return {
        ok: true,
        value: {
          namespaces: [view],
          writable: settings.writable !== false,
        },
      }
    },
    async mutate(body) {
      if (body === null || typeof body !== 'object' || !Array.isArray(body.ops)
        || (body.ns !== LLM_PROXY_ENTRY_ID && body.ns !== LLM_PROXY_NAMESPACE)) {
        return { ok: false, code: 'settings-rejected', message: 'malformed bridge settings request' }
      }
      const current = viewOf(settings)
      if (current === undefined) return settingsNotExposed()
      const expectedRevision = typeof body.expectedRevision === 'number' ? body.expectedRevision : undefined
      try {
        await settings.mutate(current.ns, body.ops, expectedRevision)
      } catch (error) {
        return failureOf(error)
      }
      const view = viewOf(settings)
      if (view === undefined) {
        return settingsNotExposed()
      }
      return { ok: true, value: view }
    },
    async models() {
      await ensureCatalog()
      const auth = deps.getDeepSeekAuth?.()
      const llm = deps.getLlm?.()
      const [official, account] = await Promise.all([
        discoverDeepSeekModels(llm, auth, DEEPSEEK_OFFICIAL_PROVIDER_ID),
        discoverDeepSeekModels(llm, auth, DEEPSEEK_ACCOUNT_PROVIDER_ID),
      ])
      let models = listModels(settings, auth)
      if (official.rows.length > 0) {
        models = models.filter((row) => row.providerId !== DEEPSEEK_OFFICIAL_PROVIDER_ID)
      }
      models.push(...official.rows, ...account.rows)
      const warnings = [official.warning, account.warning].filter(Boolean)
      return { ok: true, value: { models, warnings } }
    },
    async test(body) {
      if (body === null || typeof body !== 'object' || typeof body.key !== 'string') {
        return { ok: false, code: 'settings-rejected', message: 'malformed bridge test request' }
      }
      // Probe rides the plugin's own global dispatcher (proxy + retry) and
      // only structured outcome fields come back — secrets never leave the host.
      const outcome = await runConnectionTest(settings, body.key, deps)
      return { ok: true, value: outcome }
    },
  }
}

/**
 * Build the loopback-default bridge routes for the plugin namespace.
 * @param settings - the host settings seam (`ctx.settings`).
 * @param deps - bridge dependencies; `trustedOrigins` widens the trust check
 *   for reverse-proxy deployments (see `isTrustedBridgeRequest`) and may be an
 *   array or a getter, so a live settings edit takes effect without a remount.
 * @returns exact-path route registrations for `ctx.webServer.register`.
 */
export function makeBridgeRoutes(settings, deps = {}) {
  const handlers = makeBridgeHandlers(settings, deps)
  const trustedOriginsOf = () => {
    const value = typeof deps.trustedOrigins === 'function' ? deps.trustedOrigins() : deps.trustedOrigins
    return Array.isArray(value) ? value : []
  }
  const guard = (req, res) => {
    if (!isTrustedBridgeRequest(req, trustedOriginsOf())) {
      writeJson(res, 403, { error: 'forbidden' })
      return false
    }
    if (req.method !== 'POST') {
      writeJson(res, 405, { error: 'method not allowed: ' + (req.method ?? '') })
      return false
    }
    return true
  }
  return [
    {
      kind: 'exact',
      path: `${SETTINGS_BRIDGE_PREFIX}/describe`,
      handler: async (req, res) => {
        if (!guard(req, res)) return
        writeJson(res, 200, await handlers.describe())
      },
    },
    {
      kind: 'exact',
      path: `${SETTINGS_BRIDGE_PREFIX}/mutate`,
      handler: async (req, res) => {
        if (!guard(req, res)) return
        const body = await readJsonBody(req)
        if (body === undefined) {
          writeJson(res, 400, { ok: false, code: 'settings-rejected', message: 'unreadable JSON body' })
          return
        }
        writeJson(res, 200, await handlers.mutate(body))
      },
    },
    {
      kind: 'exact',
      path: `${SETTINGS_BRIDGE_PREFIX}/models`,
      handler: async (req, res) => {
        if (!guard(req, res)) return
        writeJson(res, 200, await handlers.models())
      },
    },
    {
      kind: 'exact',
      path: `${SETTINGS_BRIDGE_PREFIX}/test`,
      handler: async (req, res) => {
        if (!guard(req, res)) return
        const body = await readJsonBody(req)
        if (body === undefined) {
          writeJson(res, 400, { ok: false, code: 'settings-rejected', message: 'unreadable JSON body' })
          return
        }
        writeJson(res, 200, await handlers.test(body))
      },
    },
  ]
}
