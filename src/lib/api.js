/**
 * HTTP 接口层（§9.3）。前缀 `/api/dsh-skill-review`。
 *
 * 刻意不依赖任何框架：一个 `handler(req, res)` 只碰 Node 的
 * `IncomingMessage`/`ServerResponse` 公共面（`url`/`method`/`statusCode`/
 * `setHeader`/`end`），所以宿主里能用，进程内假 req/res 也能测。
 *
 * 这一层只做三件事：鉴权、参数校验、把请求交给 `lib/views.js`。
 * 业务口径（失败率、目录触发率、证据档位）一律不在这里算——视图层的
 * 数字全部来自 `metrics.js` 的同一个聚合函数，接口层再算一遍就必然分叉。
 *
 * 错误体固定 `{error:{code,message}}`；索引没建好时数据接口回 503
 * `{state:'indexing'}`。
 *
 * @module lib/api
 */
import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import {
  ApiError, buildInstanceView, buildOverview, buildSessionView, buildSessions, buildSkillProfile, buildSkills, weekKey,
} from './views.js'

export { ApiError, weekKey }

export const API_PREFIX = '/api/dsh-skill-review'

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    if (req?.body !== undefined && req?.body !== null) {
      if (typeof req.body === 'string') {
        if (!req.body.trim()) return resolve({})
        try {
          return resolve(JSON.parse(req.body))
        } catch (err) {
          return reject(new ApiError(400, 'bad_request', `请求体不是合法 JSON：${err.message}`))
        }
      }
      return resolve(req.body)
    }
    const chunks = []
    let size = 0
    const done = () => {
      const text = Buffer.concat(chunks).toString('utf8')
      if (!text.trim()) return resolve({})
      try {
        resolve(JSON.parse(text))
      } catch (err) {
        reject(new ApiError(400, 'bad_request', `请求体不是合法 JSON：${err.message}`))
      }
    }
    req.on?.('data', chunk => {
      size += chunk.length
      if (size > 64 * 1024) {
        reject(new ApiError(413, 'too_large', '请求体超过 64KB'))
        req.destroy?.()
        return
      }
      chunks.push(Buffer.from(chunk))
    })
    req.on?.('end', done)
    req.on?.('error', err => reject(new ApiError(400, 'bad_request', String(err?.message ?? err))))
    if (typeof req.on !== 'function') return resolve({})
  })
}

/**
 * 统一的响应出口。要点：
 * - 永远 `application/json; charset=utf-8`；
 * - `no-store`：这些页面读的是本地索引，不该被浏览器缓存成旧数字；
 * - 错误体固定 `{error:{code,message}}`，前端按 code 分支，不解析文案。
 */
export function sendJson(res, status, value) {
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

/**
 * 取请求头（大小写不敏感）。真实 `IncomingMessage.headers` 已经小写化，
 * 但假 req / 单测可能直接给 `{'Sec-Fetch-Site': ...}`，这里统一兜住。
 */
function headerOf(req, name) {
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

/** 定长比较：先各自 sha256，避免长度差异泄漏 token 长度。 */
function sameSecret(left, right) {
  const a = createHash('sha256').update(String(left)).digest()
  const b = createHash('sha256').update(String(right)).digest()
  return timingSafeEqual(a, b)
}

/**
 * 鉴权闸门（§9.3 之外的补充，见 README「隐私与安全边界」）。
 *
 * 三层，按顺序：
 * 1. `Origin` 与宿主自身 origin 不一致 → 403。浏览器跨站请求一定带 Origin，
 *    这是最便宜也最有效的一层。
 * 2. `Sec-Fetch-Site: cross-site` → 403。老浏览器/特殊场景可能只带这个。
 * 3. 可选 Bearer token（默认关）。开启后没有/错 token → 401；token 默认
 *    从 `~/.dsh/skill-review/token` 读，读不到就生成一个（0600）。
 *
 * 明确不做什么：不挡同用户的本地进程。它本来就能直接读 `~/.dsh`，token
 * 只是提高门槛，不是沙箱。
 */
function createAuthGate({ config, http, getOrigin, logger }) {
  const requireToken = http?.requireToken === true
  const configuredToken = typeof http?.token === 'string' && http.token.trim() ? http.token.trim() : null
  const tokenFile = typeof http?.tokenFile === 'string' && http.tokenFile.trim()
    ? path.resolve(http.tokenFile)
    : path.join(config?.dshHome ?? config?.dataDir ?? '.', 'skill-review', 'token')
  let cached = configuredToken

  function readToken() {
    if (cached) return cached
    try {
      const text = fs.readFileSync(tokenFile, 'utf8').trim()
      if (text) {
        cached = text
        return cached
      }
    } catch {
      // 没有文件是正常路径：下面生成。
    }
    const generated = randomBytes(32).toString('hex')
    try {
      fs.mkdirSync(path.dirname(tokenFile), { recursive: true })
      fs.writeFileSync(tokenFile, `${generated}\n`, { mode: 0o600 })
      cached = generated
      return cached
    } catch (err) {
      logger?.warn?.(`dsh-skill-review: 无法写入 token 文件 ${tokenFile}: ${err?.message ?? err}`)
      return null
    }
  }

  return function authorize(req, method) {
    const origin = headerOf(req, 'origin')
    if (origin !== null) {
      const expected = typeof getOrigin === 'function' ? getOrigin() : null
      if (!expected || origin !== String(expected)) {
        throw new ApiError(403, 'forbidden', 'Origin 不被允许')
      }
    }
    const site = headerOf(req, 'sec-fetch-site')
    if (site && site.toLowerCase() === 'cross-site') {
      throw new ApiError(403, 'forbidden', '拒绝跨站请求')
    }
    if (!requireToken || method === 'OPTIONS') return
    const header = headerOf(req, 'authorization') ?? ''
    const match = /^Bearer\s+(.+)$/i.exec(header.trim())
    if (!match) throw new ApiError(401, 'unauthorized', '缺少 Bearer token')
    const token = readToken()
    if (!token) throw new ApiError(503, 'auth_unavailable', 'token 未配置且无法生成')
    if (!sameSecret(match[1].trim(), token)) throw new ApiError(401, 'unauthorized', 'token 不正确')
  }
}

/**
 * 11 条接口的装配。前缀 `/api/dsh-skill-review` 由 webServer 的 prefix 路由
 * 兜住，本函数只认「去掉前缀之后的路径」。
 *
 * 读接口统一先 `requireReady()`：索引还没建好时返回 503 `indexing`，
 * 前端据此显示「正在建立索引」，而不是把「还没有数据」当成空结果。
 *
 * 写接口只有两个，且都不碰会话日志：
 *   POST /refresh       触发一次索引（incremental 默认 / full）
 *   POST /dev/rebuild   让宿主重新加载客户端 bundle（开发用）
 *
 * 曾经还有 `POST /ai/summarize`：它把模板句交给一个从未接通的模型通道，
 * 关着的时候只会返回 503，开着也没人接线。留着等于在页面上留一个永远
 * 按不动的按钮，所以删掉——这个插件只报事实，不做归纳。
 *
 * @param {object} deps
 * @param {object} deps.indexer
 * @param {object} deps.capture
 * @param {object} deps.config
 * @param {object|null} deps.clientModules
 * @param {(cwd?: string) => object|null} deps.registryProvider
 * @param {object|null} [deps.host] 宿主能力描述（见 lib/compat.js）
 * @param {string} [deps.version]
 * @param {object|null} [deps.http] 原始 http 配置（`requireToken`/`token`/`tokenFile`）
 * @param {(() => string|null)|null} [deps.getOrigin] 宿主自身 origin
 */
export function createApi(deps) {
  const {
    indexer, capture, config, clientModules = null, registryProvider = () => null,
    host = null, version = '0.3.0', logger = null, http = null, getOrigin = null,
  } = deps
  const authorize = createAuthGate({ config, http, getOrigin, logger })

  /**
   * 就绪闸门：一次拿齐「清单 + 记录集」。
   *
   * 两者必须同源：清单是记录集的汇总，记录集是清单里那些 id 的正文。
   * 若允许分开取，就可能出现「清单里算进了某会话、点进去却取不到记录」
   * 的窗口（取消中的刷新、旧 schema 重建）。这里按清单 id 逐个取，
   * 取不到的直接跳过——宁可少一条，也不让两处数字互相打架。
   */
  function requireReady() {
    if (!indexer.isReady()) throw new ApiError(503, 'indexing', '索引尚未就绪')
    const manifest = indexer.getManifest()
    const records = new Map()
    for (const row of manifest?.sessions ?? []) {
      const record = indexer.getSession(row.id)
      if (record) records.set(row.id, record)
    }
    return { manifest, records }
  }

  /** 会话是否在当前清单里。详情与导出都先过这一关，避免导出旧文件。 */
  function requireSession(manifest, id) {
    const row = (manifest?.sessions ?? []).find(item => item.id === id)
    if (!row) throw new ApiError(404, 'not_found', `未知会话：${id}`)
    return row
  }

  const table = [
    ['GET', '/status', async () => {
      const registry = registryProvider()
      const index = indexer.status()
      return {
        plugin: 'dsh-skill-review',
        version,
        schemaVersion: index.schemaVersion,
        dataDir: config.dataDir,
        sessionsRoot: config.sessionsRoot,
        capture: { enabled: config.capture.enabled, ...capture.status() },
        index,
        // 采集起点要透出来：界面靠它告诉用户「这个时间点之前的会话，只有
        // 旁路采集才能拿到的字段是空的」。
        captureSince: index.captureSince ?? null,
        registry: registry
          ? { hash: registry.hash, skills: registry.rows.length, at: registry.at, error: registry.error, complete: registry.complete ?? null }
          : { hash: null, skills: 0, at: null, error: 'not snapshotted', complete: null },
        // 宿主能力：release 是唯一能拿到的 dsh 版本串（来自 clientModules.graph()），
        // 拿不到时 line 为 null、lineSource 为 unknown，不按能力猜版本线。
        host,
      }
    }],
    ['POST', '/refresh', async ({ body }) => {
      const mode = body?.mode === 'full' ? 'full' : 'incremental'
      const job = indexer.refresh(mode)
      return { jobId: job?.id ?? null, state: job?.state ?? 'running', mode }
    }],
    ['GET', '/job', async ({ query }) => {
      const job = indexer.jobView(query.id)
      if (!job) throw new ApiError(404, 'not_found', '没有这个任务')
      return job
    }],
    ['GET', '/overview', async ({ query }) => {
      const { manifest, records } = requireReady()
      return buildOverview(manifest, records, query)
    }],
    ['GET', '/skills', async ({ query }) => {
      const { manifest, records } = requireReady()
      const { rows, sort } = buildSkills(manifest, records, query)
      return {
        rows,
        total: rows.length,
        sort,
        builtAt: manifest.builtAt,
        labels: { exposures: '目录里出现过这个名字的会话数', sessions: '真正加载过它的会话数' },
      }
    }],
    ['GET', '/skill', async ({ query }) => {
      const { manifest, records } = requireReady()
      if (!query.name) throw new ApiError(400, 'bad_request', '缺少 name')
      return buildSkillProfile(manifest, records, String(query.name))
    }],
    ['GET', '/sessions', async ({ query }) => {
      const { manifest } = requireReady()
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
    ['POST', '/dev/rebuild', async () => {
      // dsh 0.2.1 的 `rebuilt()` 返回布尔；0.2.2 改成返回当前 artifact rev
      // 字符串（`string|undefined`）。两者都按「非 undefined 即成功」处理，
      // rev 原样透出给界面，不再把字符串强转成 true 丢掉版本信息。
      let rebuilt = false
      let rev = null
      if (typeof clientModules?.rebuilt === 'function') {
        const value = clientModules.rebuilt('dsh-skill-review')
        rebuilt = value !== undefined && value !== null && value !== false
        if (typeof value === 'string') rev = value
      }
      return { ok: true, rebuilt, rev }
    }],
    ['GET', '/export', async ({ query, res }) => {
      const { manifest, records } = requireReady()
      // 导出必须先确认 id 在清单里：直接读记录集会导出「清单已剔除、
      // 但文件还在」的旧会话，用户拿到的数据与页面看到的不是同一份。
      const sessionId = query.session ? String(query.session) : null
      if (sessionId) requireSession(manifest, sessionId)
      const payload = sessionId
        ? { kind: 'session', exportedAt: Date.now(), session: records.get(sessionId) ?? null }
        : { kind: 'manifest', exportedAt: Date.now(), manifest }
      if (res && typeof res.setHeader === 'function') {
        res.setHeader('content-disposition', `attachment; filename="dsh-skill-review-${sessionId ? 'session' : 'manifest'}.json"`)
      }
      return payload
    }],
  ]

  const handlers = new Map(table.map(([method, path, handler]) => [`${method} ${path}`, handler]))

  function routeFor(req) {
    const url = new URL(req?.url ?? req?.path ?? '/', 'http://local')
    let pathname = url.pathname
    if (!pathname.startsWith(API_PREFIX)) throw new ApiError(404, 'not_found', `未知路径：${pathname}`)
    pathname = pathname.slice(API_PREFIX.length) || '/'
    const query = { ...Object.fromEntries(url.searchParams.entries()), ...(req?.query ?? {}) }
    const method = String(req?.method ?? 'GET').toUpperCase()
    const handler = handlers.get(`${method} ${pathname}`)
    if (!handler) throw new ApiError(404, 'not_found', `未知接口：${method} ${pathname}`)
    return { handler, query, pathname, method }
  }

  async function handle(req, res) {
    try {
      // 鉴权先于路由：跨站请求连 404/400 的形状都不该拿到。
      authorize(req, String(req?.method ?? 'GET').toUpperCase())
      const { handler, query, method } = routeFor(req)
      const body = method === 'POST' || method === 'PUT' ? await readJsonBody(req) : {}
      const value = await handler({ req, res, query, body })
      return sendJson(res, 200, value)
    } catch (err) {
      // 业务错误（ApiError）按自带状态码返回；其它异常一律 500，但不把堆栈
      // 写给客户端——这里只把 message 记进宿主日志。
      if (err instanceof ApiError) return sendJson(res, err.status, { error: { code: err.code, message: err.message } })
      const message = String(err?.message ?? err)
      logger?.warn?.(`dsh-skill-review: api failed: ${message}`)
      return sendJson(res, 500, { error: { code: 'internal', message } })
    }
  }

  return {
    handle,
    handlers,
    routes: [{ kind: 'prefix', path: API_PREFIX, handler: handle }],
    paths: [...handlers.keys()],
  }
}
