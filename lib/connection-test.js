/**
 * dsh-proxy — per-model connection test.
 *
 * The 设置 card's「测试连接」button asks the host to probe one model key
 * (`<providerId>/<modelId>`) with a short model request. The current DeepSeek
 * routes use the registered DSH adapter; other routes use chat completions.
 * Both requests go through the global dispatcher.
 *
 * The native adapter owns its authentication. For legacy probes, the host
 * reads the API key from settings or resolves its credential reference. The
 * browser only receives the probe outcome.
 */
import { catalogBuiltinModels } from './catalog.js'
import { LLM_PROXY_ENTRY_ID, LLM_PROXY_NAMESPACE, listModels } from './settings.js'
import { DEEPSEEK_ACCOUNT_PROVIDER_ID, DEEPSEEK_OFFICIAL_PROVIDER_ID, deepSeekConnection, deepSeekRoute } from './deepseek-official.js'
import { errorCodeOf } from './failover-dispatcher.js'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'

/** Strip trailing slashes from a URL. */
function trimSlash(url) {
  return url.replace(/\/+$/, '')
}

/** The chat-completions endpoint for a baseURL (already-suffixed URLs pass through). */
export function chatCompletionsURL(baseURL) {
  const base = trimSlash(baseURL)
  if (base.endsWith('/chat/completions')) return base
  return base + '/chat/completions'
}

/**
 * Read one credential ref from the DSH credentials file
 * (`$DSH_HOME/.credentials.yaml`, i.e. `<dir of settings.yaml>/.credentials.yaml`).
 * The file format is a flat `refs:` map, e.g.:
 *
 * ```yaml
 * version: 1
 * refs:
 *   DEEPSEEK_V4_FLASH_API_KEY: sk-...
 * ```
 */
function resolveCredentialFromFile(settings, refName) {
  try {
    const candidates = []
    // 1. $HOME/.dsh (the canonical DSH_HOME; homedir() avoids Windows path
    //    literal pitfalls with non-ASCII usernames)
    const home = homedir()
    if (typeof home === 'string' && home.length > 0) candidates.push(join(home, '.dsh'))
    // 2. The directory holding the settings document (custom DSH_HOME)
    if (settings && typeof settings.documentPath === 'string' && settings.documentPath.length > 0) {
      candidates.push(dirname(settings.documentPath))
    }
    const prefix = '  ' + refName + ':'
    for (const dshHome of candidates) {
      const credFile = join(dshHome, '.credentials.yaml')
      let raw
      try {
        raw = readFileSync(credFile, 'utf8')
      } catch {
        continue // try the next candidate
      }
      for (const line of raw.split(/\r?\n/)) {
        if (line.startsWith(prefix)) {
          let value = line.slice(prefix.length).trim()
          const first = value[0]
          const last = value[value.length - 1]
          if ((first === "'" && last === "'") || (first === '"' && last === '"')) {
            value = value.slice(1, -1)
          }
          if (value.length > 0) return value
        }
      }
    }
  } catch {
    // File not found, unreadable, or malformed
  }
  return undefined
}

/** Resolve the API key for a provider profile (inline value → env → DSH credentials file). */
function resolveApiKey(profile, env, settingsSeam) {
  if (typeof profile.apiKey === 'string' && profile.apiKey.length > 0) return profile.apiKey
  if (typeof profile.apiKeyEnv === 'string' && profile.apiKeyEnv.length > 0) {
    // 1. Environment variable
    if (typeof env?.[profile.apiKeyEnv] === 'string' && env[profile.apiKeyEnv].length > 0) return env[profile.apiKeyEnv]
    // 2. DSH credentials file ($DSH_HOME/.credentials.yaml)
    const cred = resolveCredentialFromFile(settingsSeam, profile.apiKeyEnv)
    if (cred !== undefined) return cred
  }
  return undefined
}

/**
 * Resolve the connection facts (baseURL + apiKey) for one model row from the
 * UNREDACTED settings seam — the key is read here and never leaves this module.
 * Applies the same catalog fallbacks as `listModels` (pi-ai built-in catalog,
 * llm-deepseek official built-in defaults).
 *
 * @returns `{ baseURL, apiKey }`, or undefined when the seam has no usable entry.
 */
function resolveModelConnection(settings, providerId, modelId, env, settingsSeam) {
  try {
    const descriptors = settings.describe()
    for (const descriptor of descriptors) {
      const ns = String(descriptor.ns)
      const value = descriptor.value
      if (typeof value !== 'object' || value === null) continue
      if (ns === 'llm-pi-ai' && typeof value.providers === 'object' && value.providers !== null) {
        const profile = value.providers[providerId]
        if (typeof profile !== 'object' || profile === null) continue
        const models = Array.isArray(profile.models) ? profile.models : []
        const explicitIds = models.length > 0 ? models.map((m) => m?.id).filter(Boolean) : []
        // Catalog-backed provider: the model may not appear in the user
        // document, so fall back to the catalog row's baseURL when needed.
        let baseURL = typeof profile.baseURL === 'string' && profile.baseURL.length > 0
          ? profile.baseURL
          : ''
        if (baseURL.length === 0 && explicitIds.length === 0) {
          const catalog = catalogBuiltinModels(providerId)
          const catalogRows = Array.isArray(catalog) && catalog.length > 0 ? catalog : []
          const modelRow = catalogRows.find((m) => m?.id === modelId)
          baseURL = modelRow?.baseUrl ?? catalogRows[0]?.baseUrl ?? ''
        }
        if (baseURL.length === 0) continue
        return { baseURL, apiKey: resolveApiKey(profile, env, settingsSeam) }
      }
      if (ns === 'llm-deepseek' && providerId === DEEPSEEK_OFFICIAL_PROVIDER_ID) {
        // `llm-deepseek: {}` still resolves built-in defaults for models and
        // apiKeyEnv, but NOT for baseURL (no schema default) — mirror the
        // adapter's own fallback so the official models are testable.
        const { models, baseURL, apiKeyEnv } = deepSeekConnection(value)
        if (!models.some((m) => m?.id === modelId)) continue
        return { baseURL, apiKey: resolveApiKey({ ...value, baseURL, apiKeyEnv }, env, settingsSeam) }
      }
    }
  } catch {
    /* malformed settings seam */
  }
  return undefined
}

/**
 * Resolve the target for a model key across the provider namespaces.
 * Matching runs against the SAME model list the settings card renders
 * (`listModels`: llm-pi-ai explicit + pi-ai catalog fallback, llm-deepseek
 * official built-in defaults), so every model the UI can select is testable.
 * Reads the UNREDACTED descriptor on purpose — this runs on the host only and
 * its result never leaves this module.
 *
 * @returns `{ providerId, modelId, baseURL, apiKey }` or `{ error }`.
 */
export function findTestTarget(settings, key, env = process.env, settingsSeam = settings) {
  if (typeof key !== 'string' || key.length === 0) {
    return { error: { code: 'unknown-model', message: 'model key is empty' } }
  }
  try {
    const rows = listModels(settings)
    const row = rows.find((candidate) => candidate.key === key)
    if (row === undefined || typeof row.modelId !== 'string' || row.modelId.length === 0) {
      return { error: { code: 'unknown-model', message: '未找到该模型，请先在 设置 → 模型 中配置' } }
    }
    const connection = resolveModelConnection(settingsSeam, row.providerId, row.modelId, env, settingsSeam)
    if (connection === undefined) {
      return { error: { code: 'unknown-model', message: '未找到该模型，请先在 设置 → 模型 中配置' } }
    }
    return { providerId: row.providerId, modelId: row.modelId, ...connection }
  } catch {
    return { error: { code: 'unknown-model', message: '未找到该模型，请先在 设置 → 模型 中配置' } }
  }
}

/** Cap for bytes read from a provider error body. */
const MAX_ERROR_BODY_BYTES = 4096

/** Cap for the body text kept on the outcome (truncated). */
const MAX_ERROR_BODY_CHARS = 2000

/** Read a provider response body text, capped; never rejects. */
async function readBodyText(response) {
  try {
    if (typeof response.text === 'function') {
      const text = await response.text()
      return text.slice(0, MAX_ERROR_BODY_CHARS)
    }
    if (response.body !== null && typeof response.body?.[Symbol.asyncIterator] === 'function') {
      let out = ''
      for await (const chunk of response.body) {
        out += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk)
        if (out.length >= MAX_ERROR_BODY_BYTES) break
      }
      return out.slice(0, MAX_ERROR_BODY_CHARS)
    }
  } catch {
    /* body unreadable */
  }
  return ''
}

/** Strip control chars and mask the key + sk- tokens from a provider body. */
function sanitizeBody(body, apiKey) {
  if (typeof body !== 'string' || body.length === 0) return ''
  let text = body.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ').trim()
  if (typeof apiKey === 'string' && apiKey.length > 0) {
    text = text.split(apiKey).join('***')
  }
  return text.replace(/sk-[A-Za-z0-9_-]{8,}/g, 'sk-***')
}

/** Current plugin config (proxiedModels) off the seam. */
function pluginConfig(settings) {
  try {
    const descriptors = settings.describe()
    const descriptor = descriptors.find((candidate) => candidate.ns === LLM_PROXY_ENTRY_ID)
      ?? descriptors.find((candidate) => candidate.ns === LLM_PROXY_NAMESPACE)
    return descriptor?.value ?? {}
  } catch {
    return {}
  }
}

/** Whether the key is selected in 走代理的模型 (whole provider also counts). */
function isProxied(settings, key) {
  const list = Array.isArray(pluginConfig(settings).proxiedModels) ? pluginConfig(settings).proxiedModels : []
  return list.includes(key) || list.includes(key.split('/')[0])
}

/** Default probe timeout (ms). */
export const DEFAULT_TEST_TIMEOUT_MS = 20000

/** Use the registered adapter for the host's current protocol and credential. */
async function probeDeepSeekAdapter(llm, key, provider, model, viaProxy, timeoutMs) {
  const started = Date.now()
  const signal = AbortSignal.timeout(timeoutMs)
  let failure
  try {
    for await (const chunk of llm.stream({
      provider,
      model,
      messages: [{ role: 'user', content: [{ type: 'text', text: 'ping' }] }],
      maxTokens: 8,
      signal,
    })) {
      if (chunk.type !== 'finish') continue
      const latencyMs = Date.now() - started
      if (chunk.reason.kind !== 'error' && chunk.reason.kind !== 'aborted') {
        return { key, ok: true, latencyMs, viaProxy, code: 'ok', message: '连接成功' }
      }
      failure = chunk.reason.failure
      break
    }
  } catch (error) {
    failure = error
  }
  const result = { key, ok: false, latencyMs: Date.now() - started, viaProxy }
  const code = errorCodeOf(failure)
  if (signal.aborted || failure?.name === 'TimeoutError' || code === 'UND_ERR_CONNECT_TIMEOUT') {
    return { ...result, code: 'timeout', message: 'DSH 模型请求超时' }
  }
  const status = failure?.status
  if (typeof status === 'number') result.status = status
  if (code === 'ACCOUNT_SIGN_IN_REQUIRED') {
    return { ...result, code: 'missing-credential', message: '请先在 DSH 登录 DeepSeek 账号' }
  }
  if (code === 'MISSING_CREDENTIAL') {
    return { ...result, code: 'missing-credential', message: '请在 DSH 的模型设置中配置 DeepSeek API Key' }
  }
  if (code === 'ACCOUNT_TOKEN_INVALID') {
    return { ...result, code: 'auth', message: 'DeepSeek 账号登录已失效，请重新登录' }
  }
  if (code === 'INVALID_CREDENTIAL') {
    return { ...result, code: 'auth', message: 'DeepSeek API Key 无效，请检查模型设置中的 API Key' }
  }
  if (typeof status === 'number') {
    return { ...result, code: 'http', message: `DSH 模型请求失败（HTTP ${status}）` }
  }
  if (['ECONNRESET', 'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_SOCKET'].includes(code)) {
    return { ...result, code: 'network', message: 'DSH 无法连接模型，请检查代理或网络' }
  }
  return { ...result, code: 'provider', message: 'DSH 模型请求失败，请检查模型和网络配置' }
}

/**
 * Probe one model with its host adapter or a minimal chat-completions request.
 * @param settings - the host settings seam.
 * @param key - `<providerId>/<modelId>`.
 * @param options - `{ fetchImpl, env, timeoutMs }` (defaults: global fetch / process.env / 20s).
 * @returns a structured outcome; `ok` is the probe result, not the RPC envelope.
 */
export async function runConnectionTest(settings, key, options = {}) {
  const {
    fetchImpl = globalThis.fetch,
    env = process.env,
    timeoutMs = DEFAULT_TEST_TIMEOUT_MS,
  } = options
  const slash = typeof key === 'string' ? key.indexOf('/') : -1
  const providerId = slash > 0 ? key.slice(0, slash) : undefined
  const isDeepSeek = providerId === DEEPSEEK_OFFICIAL_PROVIDER_ID || providerId === DEEPSEEK_ACCOUNT_PROVIDER_ID
  if (isDeepSeek && slash < key.length - 1) {
    const route = deepSeekRoute(options.getDeepSeekAuth?.(), providerId)
    if (route !== undefined) {
      if (route.origin === undefined) {
        return { key, ok: false, code: 'provider-config', message: 'DSH 无法解析该 DeepSeek 线路的地址，请检查模型设置' }
      }
      const llm = options.getLlm?.()
      if (typeof llm?.stream !== 'function') {
        return { key, ok: false, code: 'provider', message: 'DSH 模型服务尚未就绪' }
      }
      const viaProxy = options.routeUsesProxy?.(route.origin) ?? isProxied(settings, key)
      return probeDeepSeekAdapter(llm, key, providerId, key.slice(slash + 1), viaProxy, timeoutMs)
    }
  }
  const started = Date.now()
  const target = findTestTarget(settings, key, env, settings)
  if (target.error !== undefined) {
    return { key, ok: false, code: target.error.code, message: target.error.message }
  }
  if (target.apiKey === undefined) {
    return { key, ok: false, code: 'missing-credential', message: '未找到该模型的 API Key（检查 设置 → 模型 或 apiKeyEnv 环境变量）' }
  }
  const url = chatCompletionsURL(target.baseURL)
  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer ' + target.apiKey,
      },
      body: JSON.stringify({
        model: target.modelId,
        messages: [{ role: 'user', content: 'ping' }],
        // Some providers (e.g. B.AI) reject max_tokens <= 2 with HTTP 400;
        // 8 is still a tiny ping but above every known minimum.
        max_tokens: 8,
        stream: false,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    })
    const latencyMs = Date.now() - started
    const viaProxy = options.routeUsesProxy?.(target.baseURL) ?? isProxied(settings, key)
    const status = response.status
    if (status >= 200 && status < 300) {
      return { key, ok: true, status, latencyMs, viaProxy, code: 'ok', message: 'HTTP ' + status }
    }
    // Failure: read the provider error body (capped + sanitized) so HTTP
    // 400/401/... show the REAL reason instead of just the status code.
    const body = sanitizeBody(await readBodyText(response), target.apiKey)
    const detail = body.length > 0 ? ' — ' + body : ''
    if (status === 401 || status === 403) {
      return { key, ok: false, status, latencyMs, viaProxy, code: 'auth', message: 'HTTP ' + status + ' 认证失败（检查 API Key）' + detail, body }
    }
    if (status === 404) {
      return { key, ok: false, status, latencyMs, viaProxy, code: 'not-found', message: 'HTTP 404：端点或模型不存在（检查 baseURL / 模型 ID）' + detail, body }
    }
    if (status === 429) {
      return { key, ok: false, status, latencyMs, viaProxy, code: 'rate-limit', message: 'HTTP 429 触发限流' + detail, body }
    }
    if (status >= 500) {
      return { key, ok: false, status, latencyMs, viaProxy, code: 'server', message: 'HTTP ' + status + ' 服务端错误' + detail, body }
    }
    return { key, ok: false, status, latencyMs, viaProxy, code: 'http', message: 'HTTP ' + status + detail, body }
  } catch (error) {
    const latencyMs = Date.now() - started
    const name = error?.name
    const code = error?.code
    if (name === 'AbortError' || name === 'TimeoutError') {
      return {
        key, ok: false, code: 'timeout',
        message: '请求超时（' + Math.round(timeoutMs / 1000) + 's）——直连不通？请先把它勾进「走代理的模型」',
      }
    }
    return {
      key, ok: false, code: 'network',
      message: '网络错误' + (code !== undefined ? '（' + code + '）' : '') + '——代理地址或目标不可达',
    }
  }
}
