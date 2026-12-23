/**
 * Local-first HTTP + SSE API layer (`/api/dsh-skill-review/*`).
 *
 * Security boundary:
 *   1. DSH host admission (`connection.requestRejection` on 0.2.x,
 *      `connection.admit` on 0.3+) -> 403 for untrusted Host/Origin,
 *      401 when the host has no authenticated browser session
 *   2. Cross-origin `Origin` header -> 403
 *   3. `Sec-Fetch-Site: cross-site` -> 403
 *   4. Optional Bearer token mode (`http.requireToken`, 0600 lazy token file) -> 401
 * Host admission is enforced for every request; a host 401 is relaxed for
 * non-browser local clients and for a valid plugin Bearer token so the documented
 * CLI/script use keeps working on DSH 0.2.2. Auth always executes BEFORE routing
 * so cross-site probes never see 400/404 shapes.
 */
import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import {
  buildCompareView,
  buildInstanceView,
  buildOverview,
  buildSessions,
  buildSessionView,
  buildSkillProfile,
  buildSkills,
} from '../core/views.ts'
import { buildDiagnosticPrompt, type DiagnosticTemplateKind } from '../core/prompts.ts'
import { buildMarkdownReport, buildRedactedJsonReport, buildRedactedSessionReport, buildStaticHtmlReport } from '../core/report.ts'
import { ApiError } from './http-errors.ts'
import { PLUGIN_ID, PLUGIN_VERSION, type PluginConfig } from './config.ts'
import type { HostDescription } from './compat.ts'
import type { createIndexer } from '../storage/indexer.ts'
import type { createCapture } from './capture.ts'
import type { RegistrySnapshot } from './registry.ts'

export const API_PREFIX = '/api/dsh-skill-review'

function readJsonBody(req: any): Promise<Record<string, any>> {
  return new Promise((resolve, reject) => {
    if (req?.body !== undefined && req?.body !== null) {
      if (typeof req.body === 'string') {
        if (!req.body.trim()) return resolve({})
        try {
          return resolve(JSON.parse(req.body))
        } catch (err: any) {
          return reject(new ApiError(400, 'bad_request', `请求体不是合法 JSON：${err.message}`))
        }
      }
      return resolve(req.body)
    }
    const chunks: Buffer[] = []
    let size = 0
    let tooLarge = false
    const done = () => {
      if (tooLarge) return
      const text = Buffer.concat(chunks).toString('utf8')
      if (!text.trim()) return resolve({})
      try {
        resolve(JSON.parse(text))
      } catch (err: any) {
        reject(new ApiError(400, 'bad_request', `请求体不是合法 JSON：${err.message}`))
      }
    }
    if (typeof req?.on !== 'function') return resolve({})
    req.on('data', (chunk: Buffer | string) => {
      if (tooLarge) return
      const buffer = Buffer.from(chunk)
      size += buffer.byteLength
      if (size > 64 * 1024) {
        tooLarge = true
        reject(new ApiError(413, 'too_large', '请求体超过 64KB'))
        req.destroy?.()
        return
      }
      chunks.push(buffer)
    })
    req.on('end', done)
    req.on('error', (err: any) => {
      if (!tooLarge) reject(new ApiError(400, 'bad_request', String(err?.message ?? err)))
    })
  })
}

export function sendJson(res: any, status: number, value: unknown): string {
  const body = JSON.stringify(value)
  if (res && typeof res.setHeader === 'function' && !res.headersSent) {
    res.setHeader('content-type', 'application/json; charset=utf-8')
    res.setHeader('cache-control', 'no-store')
  }
  if (res) {
    res.statusCode = status
    if (typeof res.end === 'function') res.end(body)
  }
  return body
}

function sendRaw(res: any, status: number, contentType: string, body: string, filename?: string): string {
  if (res && typeof res.setHeader === 'function' && !res.headersSent) {
    res.setHeader('content-type', contentType)
    res.setHeader('cache-control', 'no-store')
    if (filename) res.setHeader('content-disposition', `attachment; filename="${filename}"`)
  }
  if (res) {
    res.statusCode = status
    if (typeof res.end === 'function') res.end(body)
  }
  return body
}

function headerOf(req: any, name: string): string | null {
  const headers = req?.headers
  if (!headers) return null
  if (typeof headers.get === 'function') {
    const value = headers.get(name)
    return value == null ? null : String(value)
  }
  const wanted = name.toLowerCase()
  for (const [key, value] of Object.entries(headers)) {
    if (String(key).toLowerCase() !== wanted) continue
    if (Array.isArray(value)) return value.length > 0 ? String(value[0]) : null
    return value == null ? null : String(value)
  }
  return null
}

function sameSecret(left: string, right: string): boolean {
  const a = createHash('sha256').update(String(left)).digest()
  const b = createHash('sha256').update(String(right)).digest()
  return timingSafeEqual(a, b)
}

export interface HostAdmission {
  requestRejection?: (request: any) => number | undefined
  admit?: (request: any) => { peer?: unknown; rejection?: number } | null | undefined
}

export type HostAdmissionSource = HostAdmission | (() => HostAdmission | null) | null

export interface CreateApiOptions {
  indexer: ReturnType<typeof createIndexer>
  capture?: ReturnType<typeof createCapture> | null
  config: PluginConfig
  host?: HostDescription | null
  webServer?: { getOrigin?: () => string } | null
  connection?: HostAdmissionSource
  clientModules?: { rebuilt?: (id: string) => unknown } | null
  registryProvider?: () => RegistrySnapshot | null
  isAgentToolRegistered?: () => boolean
  updateRuntimeConfig?: (patch: Record<string, any>) => PluginConfig
  logger?: { warn?: (m: string) => void } | null
}

export function createApi(options: CreateApiOptions) {
  const {
    indexer,
    capture = null,
    config,
    host = null,
    webServer = null,
    connection: connectionSource = null,
    clientModules = null,
    registryProvider = () => null,
    isAgentToolRegistered = () => false,
    updateRuntimeConfig,
    logger = null,
  } = options

  let cachedToken: string | null = null
  const sseClients = new Set<any>()

  function broadcastSse(event: string, data: unknown): void {
    if (sseClients.size === 0) return
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
    for (const res of [...sseClients]) {
      try {
        res.write(payload)
      } catch {
        sseClients.delete(res)
      }
    }
  }

  function resolveToken(): string | null {
    if (config.http.token) return config.http.token
    if (cachedToken) return cachedToken
    const file = config.http.tokenFile
    try {
      const existing = fs.readFileSync(file, 'utf8').trim()
      if (existing.length > 0) {
        cachedToken = existing
        return existing
      }
    } catch {
      // generate lazily below
    }
    const generated = randomBytes(32).toString('hex')
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, `${generated}\n`, { mode: 0o600 })
      try {
        fs.chmodSync(file, 0o600)
      } catch {
        // Windows chmod no-op
      }
      cachedToken = generated
      return generated
    } catch (err: any) {
      logger?.warn?.(`dsh-skill-review: failed to write token file: ${err?.code ?? err?.message ?? err}`)
      return null
    }
  }

  function expectedOrigin(req: any): string | null {
    try {
      const fromServer = webServer?.getOrigin?.()
      if (typeof fromServer === 'string' && fromServer.trim()) return fromServer.trim().replace(/\/+$/, '')
    } catch (err: any) {
      logger?.warn?.(`dsh-skill-review: webServer.getOrigin failed: ${err?.message ?? err}`)
    }
    // Fail closed by default: only trust Host / X-Forwarded-Proto when explicitly opted in.
    if (config?.http?.trustForwardedOrigin !== true) return null
    const hostHeader = headerOf(req, 'host')
    if (!hostHeader) return null
    const proto = headerOf(req, 'x-forwarded-proto') || 'http'
    return `${proto}://${hostHeader}`
  }

  function browserOriginated(req: any): boolean {
    return headerOf(req, 'origin') !== null
      || headerOf(req, 'sec-fetch-site') !== null
      || headerOf(req, 'sec-fetch-mode') !== null
      || headerOf(req, 'sec-fetch-dest') !== null
      || headerOf(req, 'cookie') !== null
  }

  function hasValidBearer(req: any): boolean {
    const auth = headerOf(req, 'authorization')
    if (!auth || !auth.startsWith('Bearer ')) return false
    const expected = resolveToken()
    if (!expected) return false
    const candidate = auth.slice('Bearer '.length).trim()
    return Boolean(candidate) && sameSecret(candidate, expected)
  }

  /** Ask the DSH host's Connection service; never trust a route outside it. */
  function hostRejection(req: any): number | undefined {
    const connection = typeof connectionSource === 'function' ? connectionSource() : connectionSource
    const legacyGate = connection?.requestRejection
    if (typeof legacyGate === 'function') {
      try {
        const result = legacyGate.call(connection, req)
        return typeof result === 'number' ? result : undefined
      } catch (err: any) {
        logger?.warn?.(`dsh-skill-review: connection.requestRejection failed: ${err?.message ?? err}`)
        return 403
      }
    }
    // DSH 0.3 replaced requestRejection(reason-code) with admit() returning
    // either the admitted Peer or a numeric rejection.
    const admit = connection?.admit
    if (typeof admit !== 'function') return undefined
    try {
      const result = admit.call(connection, {
        headers: req?.headers ?? {},
        method: typeof req?.method === 'string' ? req.method : undefined,
        url: typeof req?.url === 'string' ? req.url : undefined,
        socket: req?.socket ? { destroyed: Boolean(req.socket.destroyed) } : undefined,
      })
      if (result === null || result === undefined) return 403
      if (typeof result !== 'object') return 403
      if ('peer' in result) return undefined
      const rejection = Number((result as any).rejection)
      return rejection === 401 || rejection === 403 || rejection === 503 ? rejection : 403
    } catch (err: any) {
      logger?.warn?.(`dsh-skill-review: connection.admit failed: ${err?.message ?? err}`)
      return 403
    }
  }

  function enforceHostAdmission(req: any, method: string): void {
    if (method === 'OPTIONS') return
    const rejection = hostRejection(req)
    if (rejection === undefined) return
    if (rejection === 403) throw new ApiError(403, 'forbidden', 'DSH 宿主拒绝了该请求')
    if (rejection === 503) throw new ApiError(503, 'auth_unavailable', 'DSH 宿主认证服务暂不可用')
    if (rejection !== 401) throw new ApiError(403, 'forbidden', 'DSH 宿主拒绝了该请求')
    // 0.2.2 has no Bearer-based host session. Keep documented CLI/script calls
    // (no browser markers) and an explicit plugin token working; browsers must
    // carry the host's own session cookie.
    if (!browserOriginated(req)) return
    if (config?.http?.requireToken && hasValidBearer(req)) return
    throw new ApiError(401, 'unauthorized', 'DSH 宿主会话未认证')
  }

  function authorize(req: any, method: string): void {
    if (method === 'OPTIONS') return
    const origin = headerOf(req, 'origin')
    if (origin !== null) {
      const expected = expectedOrigin(req)
      if (!expected || origin.replace(/\/+$/, '') !== expected) {
        throw new ApiError(403, 'forbidden', '跨站请求被拒绝')
      }
    }
    const fetchSite = headerOf(req, 'sec-fetch-site')
    if (fetchSite && fetchSite.toLowerCase() === 'cross-site') {
      throw new ApiError(403, 'forbidden', '跨站请求被拒绝')
    }
    if (config?.http?.requireToken) {
      const auth = headerOf(req, 'authorization')
      if (!auth || !auth.startsWith('Bearer ')) {
        throw new ApiError(401, 'unauthorized', '缺少 Bearer token')
      }
      const expected = resolveToken()
      if (!expected) {
        throw new ApiError(503, 'auth_unavailable', 'token 未配置且无法生成')
      }
      const candidate = auth.slice('Bearer '.length).trim()
      if (!candidate || !sameSecret(candidate, expected)) {
        throw new ApiError(401, 'unauthorized', 'Bearer token 无效')
      }
    }
  }

  function requireReady() {
    const manifest = indexer.getManifest()
    if (!indexer.isReady() || !manifest) {
      throw new ApiError(503, 'indexing', '索引正在建立，请稍后重试')
    }
    return { manifest, records: indexer.getRecordLookup() }
  }

  function requireSession(manifest: NonNullable<ReturnType<typeof indexer.getManifest>>, id: string) {
    const found = (manifest.sessions ?? []).some(row => row.id === id)
    if (!found) throw new ApiError(404, 'not_found', `未知会话：${id}`)
  }

  type RouteHandler = (ctx: { req: any; res: any; query: Record<string, string>; body: Record<string, any> }) => Promise<any>

  const table: Array<[string, string, RouteHandler]> = [
    ['GET', '/status', async () => {
      const reg = registryProvider()
      return {
        plugin: PLUGIN_ID,
        version: PLUGIN_VERSION,
        index: indexer.status(),
        capture: capture ? capture.status() : { enabled: false },
        registry: reg
          ? { count: reg.rows.length, skills: reg.rows.length, hash: reg.hash, complete: reg.complete, method: reg.method, at: reg.at, error: reg.error }
          : null,
        host,
        config: {
          captureEnabled: config?.capture?.enabled ?? true,
          autoRefresh: config?.index?.autoRefresh ?? true,
          maxSessions: config?.index?.maxSessions ?? 5000,
          requireToken: config?.http?.requireToken ?? false,
          trustForwardedOrigin: config?.http?.trustForwardedOrigin ?? false,
          agentToolConfigured: config?.agentTool?.enabled ?? false,
          agentToolRegistered: isAgentToolRegistered(),
          agentToolEnabled: Boolean(config?.agentTool?.enabled) && isAgentToolRegistered(),
          showRightSidebarTab: config?.ui?.showRightSidebarTab ?? true,
        },
      }
    }],
    ['GET', '/job', async ({ query }) => {
      const found = indexer.jobView(query.id)
      if (!found) throw new ApiError(404, 'not_found', `未知作业：${query.id ?? ''}`)
      return found
    }],
    ['GET', '/jobs', async ({ query }) => ({ job: indexer.jobView(query.id) })],
    ['POST', '/refresh', async ({ body }) => {
      const mode = body?.mode === 'full' ? 'full' : 'incremental'
      const job = indexer.refresh(mode)
      return { ok: true, jobId: job.id, mode: job.mode, job }
    }],
    ['GET', '/overview', async ({ query }) => {
      const { manifest, records } = requireReady()
      return buildOverview(manifest, records, query)
    }],
    ['GET', '/skills', async ({ query }) => {
      const { manifest, records } = requireReady()
      return buildSkills(manifest, records, query)
    }],
    ['GET', '/skill', async ({ query }) => {
      const { manifest, records } = requireReady()
      if (!query.name) throw new ApiError(400, 'bad_request', '缺少 name')
      return buildSkillProfile(manifest, records, String(query.name), query)
    }],
    ['GET', '/sessions', async ({ query }) => {
      const { manifest } = requireReady()
      if (query.q && query.fts !== '0') {
        const ids = new Set(indexer.searchSessions(String(query.q), 1000))
        if (ids.size > 0) {
          const filteredManifest = {
            ...manifest,
            sessions: manifest.sessions.filter(row => ids.has(row.id)),
          }
          return buildSessions(filteredManifest, { ...query, q: undefined })
        }
      }
      return buildSessions(manifest, query)
    }],
    ['GET', '/session', async ({ query }) => {
      const { manifest, records } = requireReady()
      if (!query.id) throw new ApiError(400, 'bad_request', '缺少 id')
      requireSession(manifest, String(query.id))
      return buildSessionView(manifest, records, String(query.id))
    }],
    ['GET', '/instance', async ({ query }) => {
      const { manifest, records } = requireReady()
      if (!query.session || !query.id) throw new ApiError(400, 'bad_request', '缺少 session 或 id')
      requireSession(manifest, String(query.session))
      return buildInstanceView(manifest, records, String(query.session), String(query.id))
    }],
    ['GET', '/compare', async ({ query }) => {
      const { manifest, records } = requireReady()
      for (const field of ['from', 'to', 'splitAt'] as const) {
        const raw = query[field]
        if (raw === undefined || raw === null || String(raw).trim() === '') continue
        const s = String(raw).trim()
        const num = Number(s)
        const parsed = Number.isFinite(num) ? num : Date.parse(s)
        if (!Number.isFinite(parsed)) {
          throw new ApiError(400, 'bad_request', `无效的时间参数 ${field}`)
        }
      }
      return buildCompareView(manifest, records, query)
    }],
    ['GET', '/prompt', async ({ query }) => {
      const { manifest, records } = requireReady()
      const kind = (['untriggered', 'failures', 'catalog-budget'].includes(String(query.kind))
        ? String(query.kind)
        : 'untriggered') as DiagnosticTemplateKind
      const locale = query.locale === 'en' ? 'en' : 'zh'
      let skillRow = null
      let failureReasons: Array<{ reason: string; count: number }> = []
      if (query.skill) {
        const profile = buildSkillProfile(manifest, records, String(query.skill))
        skillRow = profile.row
        failureReasons = profile.failureReasons
      }
      return buildDiagnosticPrompt(kind, { manifest, skill: skillRow, failureReasons, locale })
    }],
    ['GET', '/report', async ({ query, res }) => {
      const { manifest } = requireReady()
      const format = String(query.format ?? 'md').toLowerCase()
      const locale = query.locale === 'en' ? 'en' : 'zh'
      if (format === 'json') return buildRedactedJsonReport(manifest)
      if (format === 'html') {
        return { __raw: true, contentType: 'text/html; charset=utf-8', body: buildStaticHtmlReport(manifest, locale), filename: 'dsh-skill-review-report.html' }
      }
      return { __raw: true, contentType: 'text/markdown; charset=utf-8', body: buildMarkdownReport(manifest, locale), filename: 'dsh-skill-review-report.md' }
    }],
    ['GET', '/config', async () => ({
      capture: { enabled: config.capture.enabled },
      index: { autoRefresh: config.index.autoRefresh, maxSessions: config.index.maxSessions },
      http: { requireToken: config.http.requireToken, trustForwardedOrigin: config.http.trustForwardedOrigin },
      agentTool: { enabled: config.agentTool.enabled, registered: isAgentToolRegistered() },
      ui: {
        showRightSidebarTab: config.ui.showRightSidebarTab,
      },
    })],
    ['POST', '/config', async ({ body }) => {
      const next = updateRuntimeConfig ? updateRuntimeConfig(body ?? {}) : config
      broadcastSse('config', {
        captureEnabled: next.capture.enabled,
        agentToolEnabled: Boolean(next.agentTool.enabled) && isAgentToolRegistered(),
        showRightSidebarTab: next.ui.showRightSidebarTab,
      })
      return {
        ok: true,
        config: {
          capture: { enabled: next.capture.enabled },
          index: { autoRefresh: next.index.autoRefresh, maxSessions: next.index.maxSessions },
          http: { requireToken: next.http.requireToken, trustForwardedOrigin: next.http.trustForwardedOrigin },
          agentTool: { enabled: next.agentTool.enabled, registered: isAgentToolRegistered() },
          ui: {
            showRightSidebarTab: next.ui.showRightSidebarTab,
          },
        },
      }
    }],
    ['POST', '/dev/rebuild', async () => {
      let rebuilt = false
      let rev: string | null = null
      if (typeof clientModules?.rebuilt === 'function') {
        const value = clientModules.rebuilt(PLUGIN_ID)
        rebuilt = value !== undefined && value !== null && value !== false
        if (typeof value === 'string') rev = value
      }
      return { ok: true, rebuilt, rev }
    }],
    ['GET', '/export', async ({ query, res }) => {
      const { manifest, records } = requireReady()
      const sessionId = query.session ? String(query.session) : null
      if (sessionId) requireSession(manifest, sessionId)
      const wantRaw = String(query.raw ?? '') === '1' || String(query.raw ?? '').toLowerCase() === 'true'
      const payload = wantRaw
        ? sessionId
          ? { kind: 'session', exportedAt: Date.now(), redacted: false, session: records.get(sessionId) ?? null }
          : { kind: 'manifest', exportedAt: Date.now(), redacted: false, manifest }
        : sessionId
          ? buildRedactedSessionReport(records.get(sessionId) ?? null)
          : { kind: 'manifest', ...buildRedactedJsonReport(manifest) }
      if (res && typeof res.setHeader === 'function') {
        res.setHeader('x-dsh-skill-review-redacted', wantRaw ? 'false' : 'true')
        res.setHeader(
          'content-disposition',
          `attachment; filename="dsh-skill-review-${sessionId ? 'session' : 'manifest'}${wantRaw ? '-raw' : ''}.json"`,
        )
      }
      return payload
    }],
  ]

  const handlers = new Map<string, RouteHandler>(table.map(([method, routePath, handler]) => [`${method} ${routePath}`, handler]))

  function routeFor(req: any) {
    const url = new URL(req?.url ?? req?.path ?? '/', 'http://local')
    let pathname = url.pathname
    if (!pathname.startsWith(API_PREFIX)) throw new ApiError(404, 'not_found', `未知路径：${pathname}`)
    pathname = pathname.slice(API_PREFIX.length) || '/'
    const query: Record<string, string> = { ...Object.fromEntries(url.searchParams.entries()), ...(req?.query ?? {}) }
    const method = String(req?.method ?? 'GET').toUpperCase()
    return { pathname, query, method }
  }

  function handleSse(req: any, res: any): void {
    if (!res || typeof res.write !== 'function') {
      sendJson(res, 200, { ok: true, stream: 'unsupported-in-mock' })
      return
    }
    if (typeof res.setHeader === 'function' && !res.headersSent) {
      res.setHeader('content-type', 'text/event-stream; charset=utf-8')
      res.setHeader('cache-control', 'no-cache, no-transform')
      res.setHeader('connection', 'keep-alive')
    }
    res.statusCode = 200
    res.write(`event: hello\ndata: ${JSON.stringify({ version: PLUGIN_VERSION, ready: indexer.isReady() })}\n\n`)
    sseClients.add(res)
    const heartbeat = setInterval(() => {
      try {
        res.write(': keepalive\n\n')
      } catch {
        clearInterval(heartbeat)
        sseClients.delete(res)
      }
    }, 25_000)
    heartbeat.unref?.()
    const cleanup = () => {
      clearInterval(heartbeat)
      sseClients.delete(res)
    }
    req?.on?.('close', cleanup)
    res?.on?.('close', cleanup)
  }

  async function handle(req: any, res: any) {
    try {
      const method = String(req?.method ?? 'GET').toUpperCase()
      enforceHostAdmission(req, method)
      authorize(req, method)
      const { pathname, query } = routeFor(req)
      if (method === 'GET' && pathname === '/stream') {
        handleSse(req, res)
        return
      }
      const handler = handlers.get(`${method} ${pathname}`)
      if (!handler) throw new ApiError(404, 'not_found', `未知接口：${method} ${pathname}`)
      const body = method === 'POST' || method === 'PUT' ? await readJsonBody(req) : {}
      const value = await handler({ req, res, query, body })
      if (value && typeof value === 'object' && value.__raw === true) {
        return sendRaw(res, 200, value.contentType, value.body, value.filename)
      }
      return sendJson(res, 200, value)
    } catch (err: any) {
      if (err instanceof ApiError) {
        if (err.status === 503 && err.code === 'indexing') {
          return sendJson(res, 503, { state: 'indexing', error: { code: err.code, message: err.message } })
        }
        return sendJson(res, err.status, { error: { code: err.code, message: err.message } })
      }
      const message = String(err?.message ?? err)
      logger?.warn?.(`dsh-skill-review: api failed: ${message}`)
      return sendJson(res, 500, { error: { code: 'internal', message: '服务内部错误' } })
    }
  }

  function closeStreams(): void {
    for (const res of [...sseClients]) {
      try {
        res.end?.()
      } catch {
        // ignore
      }
    }
    sseClients.clear()
  }

  return {
    handle,
    handlers,
    broadcastSse,
    closeStreams,
    routes: [{ kind: 'prefix', path: API_PREFIX, auth: 'anonymous', handler: handle }],
    paths: [...handlers.keys(), 'GET /stream'],
  }
}
