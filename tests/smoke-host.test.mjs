/**
 * 假宿主 smoke：真调 `apply()`，桩 ctx 覆盖它的 inject 面（get/on/effect/logger/webServer），
 * 用 `.tmp/` 下合成的一份多帧 zstd 会话日志喂索引，再用假 req/res 在进程内打全部路由。
 *
 * 运行：node --test --test-isolation=none test/smoke-host.test.mjs
 *
 * 这条测试只碰 `.tmp/`，不写 `$DSH_HOME`，不装插件，不起服务。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import zlib from 'node:zlib'
import { apply } from '../lib/index.js'
import { API_PREFIX, createApi } from '../lib/index.js'
import { normalizeSkillRow, registryDigest } from '../lib/index.js'

const SESSION_ID = 'session-smoke-0001'
const CWD = 'C:\\proj\\smoke'
const BASE = Date.UTC(2026, 0, 2, 3, 4, 5)
const ROOT = path.resolve('.tmp/smoke-host')
const SESSIONS_DIR = path.join(ROOT, 'sessions')
const DATA_DIR = path.join(ROOT, 'data')
const LOG_FILE = path.join(SESSIONS_DIR, 'proj-smoke', SESSION_ID, 'session.v4.jsonl.zstd')

const SKILL_BODY = '这是 alpha 技能的正文，长度足够超过二十个字符，用于通过空内容判定。'
const REGISTRY_ROWS = [
  {
    name: 'alpha',
    description: '示例技能：写文档',
    whenToUse: '需要写文档时',
    invocation: { modelInvocable: true, userInvocable: false },
    source: 'project-dsh',
    provider: 'filesystem',
    resourceBase: { kind: 'directory', path: 'C:/skills/alpha' },
    path: 'C:/skills/alpha/SKILL.md',
    metadata: { version: '1.2.0' },
  },
  {
    name: 'beta',
    description: '示例技能：看图',
    invocation: { modelInvocable: true, userInvocable: false },
    source: 'bundled',
    provider: 'filesystem',
    path: 'C:/skills/beta/SKILL.md',
  },
]

function resetTemp() {
  fs.rmSync(ROOT, { recursive: true, force: true })
  fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true })
}

function frame(text) {
  return zlib.zstdCompressSync(Buffer.from(text, 'utf8'))
}

/** 两帧拼接的会话日志：证明索引器逐帧解压而不是只读第一帧。 */
function writeSessionLog() {
  const header = { type: 'session', version: 4, id: SESSION_ID, createdAt: BASE, cwd: CWD, isSeeded: false }
  const catalogText = '<available_skills>\n- alpha: 示例技能：写文档\n- beta: 示例技能：看图\n</available_skills>'
  const resultText = `<skill_content name="alpha">\n<skill_resources>\nBase directory for this skill: C:/skills/alpha\n</skill_resources>\n<skill_instructions>\n${SKILL_BODY}\n</skill_instructions>\n</skill_content>`
  const lines = [
    JSON.stringify(header),
    JSON.stringify({ type: 'turn/start', seq: 1, time: BASE + 10, data: { turn: 1 } }),
    JSON.stringify({ type: 'user/message', seq: 2, time: BASE + 20, data: { content: [{ type: 'text', text: '请用 alpha 技能写 README' }], source: { kind: 'user' } } }),
    JSON.stringify({ type: 'user/message', seq: 3, time: BASE + 30, data: { content: [{ type: 'text', text: catalogText }], source: { kind: 'skill-catalog', form: 'table', entries: [{ name: 'alpha', description: '示例技能：写文档' }, { name: 'beta', description: '示例技能：看图' }] } } }),
    JSON.stringify({ type: 'tool/call', seq: 4, time: BASE + 40, data: { turn: 1, step: 1, callId: 'call-1', name: 'skill', arguments: '{"name":"alpha"}' } }),
    JSON.stringify({ type: 'tool/result', seq: 5, time: BASE + 90, data: { turn: 1, step: 1, message: { role: 'tool', content: [{ type: 'text', text: resultText }], source: { callId: 'call-1' } } } }),
    JSON.stringify({ type: 'assistant/message', seq: 6, time: BASE + 120, data: { turn: 1, step: 1, message: { role: 'assistant', content: [{ type: 'text', text: '已按 alpha 写好 README' }] } } }),
    JSON.stringify({ type: 'turn/end', seq: 7, time: BASE + 150, data: { turn: 1 } }),
  ]
  const split = 5
  const first = `${lines.slice(0, split).join('\n')}\n`
  const second = `${lines.slice(split).join('\n')}\n`
  fs.writeFileSync(LOG_FILE, Buffer.concat([frame(first), frame(second)]))
}

function makeCtx({ skills = null, tokenMeter = null, clientModules = null } = {}) {
  const listeners = new Map()
  const registered = []
  const effects = []
  const disposers = []
  const warnings = []
  const infos = []
  const logger = {
    info: (m) => infos.push(String(m)),
    warn: (m) => warnings.push(String(m)),
    error: (m) => warnings.push(String(m)),
    debug: () => {},
  }
  const ctx = {
    logger,
    get: (service) => ({ skills, tokenMeter, clientModules })[service] ?? null,
    on: (event, listener) => {
      const bucket = listeners.get(event) ?? []
      bucket.push(listener)
      listeners.set(event, bucket)
      return () => {
        const now = listeners.get(event) ?? []
        const index = now.indexOf(listener)
        if (index >= 0) now.splice(index, 1)
      }
    },
    effect: (body, label) => {
      const disposer = body()
      const entry = { label, dispose: typeof disposer === 'function' ? disposer : null }
      effects.push(entry)
      disposers.push(() => entry.dispose?.())
      return () => entry.dispose?.()
    },
    webServer: {
      register: (route) => {
        registered.push(route)
        return () => {
          const index = registered.indexOf(route)
          if (index >= 0) registered.splice(index, 1)
        }
      },
    },
  }
  const emit = (event, ...args) => {
    for (const listener of [...(listeners.get(event) ?? [])]) listener(...args)
  }
  // cordis 卸载插件时按反序调用 effect 的 disposer，这里照做一遍。
  const unload = () => {
    while (disposers.length > 0) disposers.pop()()
  }
  return { ctx, emit, registered, effects, warnings, infos, listeners, unload }
}

function fakeSkills(rows = REGISTRY_ROWS) {
  return {
    list: async () => rows.map((row) => ({ ...row })),
    get: async (name) => rows.find((row) => row.name === name),
  }
}

function makeRes() {
  return {
    statusCode: 0,
    headers: {},
    headersSent: false,
    body: null,
    setHeader(key, value) {
      this.headers[String(key).toLowerCase()] = value
    },
    end(chunk) {
      this.body = chunk
    },
  }
}

async function call(handle, { method = 'GET', url, body } = {}) {
  const req = { method, url, body }
  const res = makeRes()
  await handle.api.handle(req, res)
  return {
    status: res.statusCode,
    headers: res.headers,
    json: res.body === null || res.body === undefined ? null : JSON.parse(res.body),
  }
}

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

async function boot(options = {}) {
  resetTemp()
  writeSessionLog()
  const env = makeCtx({ skills: fakeSkills(), ...options })
  const handle = apply(env.ctx, {
    dataDir: DATA_DIR,
    sessionsRoot: SESSIONS_DIR,
    capture: { enabled: true },
    ai: { enabled: false },
    index: { autoRefresh: false },
  })
  assert.ok(handle && typeof handle.stop === 'function', 'apply 应返回可停止的句柄')
  await handle.indexer.waitForIdle()
  return { handle, ...env }
}

test('apply 在假宿主上注册唯一一条前缀路由，卸载后清空', async (t) => {
  const env = await boot()
  t.after(() => env.handle.stop())
  assert.equal(env.registered.length, 1)
  const route = env.registered[0]
  assert.equal(route.kind, 'prefix')
  assert.equal(route.path, API_PREFIX)
  assert.equal(typeof route.handler, 'function')
  assert.equal(env.handle.api.routes.length, 1)
  assert.equal(env.handle.api.routes[0].path, API_PREFIX)
  // 六个 effect 都挂上了（采集 / 注册表 / skills:change / SQLite 索引 / API / Cordis Service），且都给了 label
  assert.equal(env.effects.length, 6)
  for (const effect of env.effects) assert.equal(typeof effect.label, 'string')
  assert.equal(env.effects.filter((e) => e.dispose).length, 6, '每个 effect 都应返回 disposer')
  // 卸载：按 cordis 的方式反序执行 effect 的 disposer
  env.unload()
  assert.equal(env.registered.length, 0)
  assert.equal((env.listeners.get('session/event') ?? []).length, 0)
  assert.equal((env.listeners.get('session/start') ?? []).length, 0)
  assert.equal((env.listeners.get('skills/change') ?? []).length, 0)
  // 句柄自己的 stop() 只管定时器和索引，重复调用不抛错
  env.handle.stop()
  env.handle.stop()
})

test('索引合成日志：多帧解压、目录曝光、一次加载，且不写会话日志', async (t) => {
  const env = await boot()
  t.after(() => env.handle.stop())
  const before = sha256File(LOG_FILE)

  const status = await call(env.handle, { url: `${API_PREFIX}/status` })
  assert.equal(status.status, 200)
  assert.equal(status.json.plugin, 'dsh-skill-review')
  assert.equal(status.json.index.state, 'ready')
  assert.equal(status.json.index.indexed, 1)
  assert.equal(status.json.capture.enabled, true)
  // 指纹算在规范化后的行上：宿主给什么字段顺序/多余字段都不该改变身份。
  assert.equal(status.json.registry.hash, registryDigest(REGISTRY_ROWS.map(normalizeSkillRow)))
  assert.equal(status.json.registry.skills, 2)

  const overview = await call(env.handle, { url: `${API_PREFIX}/overview` })
  assert.equal(overview.status, 200)
  assert.equal(overview.json.totals.sessions, 1)
  assert.equal(overview.json.totals.loads, 1)
  assert.equal(overview.json.totals.failures, 0)
  assert.equal(overview.json.summary.counts.keep, 1)
  assert.ok(overview.json.totals.chars > 0)
  assert.equal(overview.json.summary.skills, 2)
  assert.ok(Array.isArray(overview.json.queues.review))
  assert.ok(Array.isArray(overview.json.queues.keep))
  assert.equal(overview.json.rules.minExposureSessions, 5)

  const skills = await call(env.handle, { url: `${API_PREFIX}/skills` })
  assert.equal(skills.status, 200)
  const alpha = skills.json.rows.find((row) => row.name === 'alpha')
  assert.ok(alpha, '技能列表应含 alpha')
  assert.equal(alpha.exposures, 1)
  assert.equal(alpha.sessions, 1)
  assert.equal(alpha.loads, 1)

  const profile = await call(env.handle, { url: `${API_PREFIX}/skill?name=alpha` })
  assert.equal(profile.status, 200)
  assert.equal(profile.json.row.name, 'alpha')
  assert.equal(profile.json.summary.includes('触发'), true)
  assert.equal(profile.json.instances.length, 1)
  assert.equal(profile.json.instances[0].session, SESSION_ID)

  const sessions = await call(env.handle, { url: `${API_PREFIX}/sessions` })
  assert.equal(sessions.status, 200)
  assert.equal(sessions.json.rows.length, 1)
  assert.equal(sessions.json.rows[0].id, SESSION_ID)
  assert.equal(sessions.json.rows[0].project, 'smoke')

  const session = await call(env.handle, { url: `${API_PREFIX}/session?id=${SESSION_ID}` })
  assert.equal(session.status, 200)
  assert.equal(session.json.record.instances.length, 1)
  assert.ok(session.json.record.timeline.length >= 3)
  assert.match(session.json.sentences.session, /本会话/)
  assert.equal(session.json.sentences.instances.length, 1)

  const instanceId = session.json.record.instances[0].id
  const instance = await call(env.handle, { url: `${API_PREFIX}/instance?session=${SESSION_ID}&id=${instanceId}` })
  assert.equal(instance.status, 200)
  assert.equal(instance.json.sections.length, 5)
  assert.equal(instance.json.sentences.length, 5)
  assert.equal(instance.json.instance.load.ok, true)
  assert.equal(instance.json.instance.load.chars > 0, true)
  assert.equal(instance.json.instance.load.tier, 'direct')
  assert.ok(instance.json.instance.load.contentHash)

  assert.equal(sha256File(LOG_FILE), before, '会话日志必须一个字节都没变')
})

test('采集旁路：落 .tmp 数据目录、同 seq 重放只记一次、坏回调不裸抛', async (t) => {
  const env = await boot()
  t.after(() => env.handle.stop())
  const session = { id: SESSION_ID, header: { id: SESSION_ID } }

  env.emit('session/event', session, { type: 'turn/start', seq: 201, time: BASE + 200, data: { turn: 2 } })
  env.emit('session/event', session, { type: 'tool/call', seq: 202, time: BASE + 210, data: { turn: 2, step: 1, callId: 'call-2', name: 'skill', arguments: '{"name":"beta"}' } })
  env.emit('session/event', session, { type: 'tool/call', seq: 202, time: BASE + 210, data: { turn: 2, step: 1, callId: 'call-2', name: 'skill', arguments: '{"name":"beta"}' } })
  env.emit('session/event', { get id() { throw new Error('boom-id') } }, { type: 'turn/start', seq: 900, time: BASE + 300, data: { turn: 3 } })

  const capture = env.handle.capture
  await capture.flush()
  const stats = capture.status()
  assert.equal(stats.enabled, true)
  assert.equal(stats.errors, 0)
  assert.equal(stats.skipped, 1, '同 seq 重放应被跳过并计数')
  assert.ok(stats.lines >= 2)

  const file = capture.captureFile(SESSION_ID)
  assert.ok(file.startsWith(DATA_DIR), '采集文件必须落在配置的数据目录里')
  assert.ok(fs.existsSync(file), '采集文件应已落盘')
  const rows = fs.readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line))
  assert.ok(rows.every((row) => row.v === 1 && typeof row.seq === 'number' && typeof row.t === 'string'))
  assert.ok(rows.some((row) => row.t === 'load' && row.name === 'beta'))
  assert.ok(env.warnings.some((line) => line.includes('capture callback failed')), '回调里的异常要记录而不是裸抛')

  // 采集补进去的那次调用，刷新后应能出现在索引里（tier=capture）
  const refreshed = env.handle.indexer.refresh('incremental')
  assert.equal(typeof refreshed?.id, 'string')
  await env.handle.indexer.waitForIdle()
  const session2 = await call(env.handle, { url: `${API_PREFIX}/session?id=${SESSION_ID}` })
  assert.equal(session2.status, 200)
  assert.ok(session2.json.record.instances.length >= 2)
})

test('错误体：400 / 404 / 500 都是 {error:{code,message}}', async (t) => {
  const env = await boot()
  t.after(() => env.handle.stop())

  const missingName = await call(env.handle, { url: `${API_PREFIX}/skill` })
  assert.equal(missingName.status, 400)
  assert.equal(missingName.json.error.code, 'bad_request')

  const badBody = await call(env.handle, { method: 'POST', url: `${API_PREFIX}/refresh`, body: '{不是 JSON' })
  assert.equal(badBody.status, 400)
  assert.equal(badBody.json.error.code, 'bad_request')

  const unknownSkill = await call(env.handle, { url: `${API_PREFIX}/skill?name=${encodeURIComponent('没有这个技能')}` })
  assert.equal(unknownSkill.status, 404)
  assert.equal(unknownSkill.json.error.code, 'not_found')

  const unknownApi = await call(env.handle, { url: `${API_PREFIX}/nope` })
  assert.equal(unknownApi.status, 404)

  const unknownJob = await call(env.handle, { url: `${API_PREFIX}/job?id=job-none` })
  assert.equal(unknownJob.status, 404)

  const boom = await call(env.handle, { method: 'GET', url: undefined, body: undefined })
  assert.equal(boom.status, 404, '缺 url 时按未知路径处理')

  const throwing = { method: 'GET', get url() { throw new Error('boom-url') } }
  const res = makeRes()
  await env.handle.api.handle(throwing, res)
  assert.equal(res.statusCode, 500)
  assert.equal(JSON.parse(res.body).error.code, 'internal')
  assert.ok(env.warnings.some((line) => line.includes('api failed')))

  const outside = await call(env.handle, { url: '/api/other/thing' })
  assert.equal(outside.status, 404)
})

test('POST 两个动作：refresh / dev/rebuild、GET /export 带附件头', async (t) => {
  const env = await boot()
  t.after(() => env.handle.stop())

  const refresh = await call(env.handle, { method: 'POST', url: `${API_PREFIX}/refresh`, body: { mode: 'full' } })
  assert.equal(refresh.status, 200)
  assert.equal(typeof refresh.json.jobId, 'string')
  assert.equal(refresh.json.mode, 'full')
  await env.handle.indexer.waitForIdle()

  const job = await call(env.handle, { url: `${API_PREFIX}/job?id=${refresh.json.jobId}` })
  assert.equal(job.status, 200)
  assert.equal(job.json.state, 'done')
  assert.equal(job.json.mode, 'full')

  // 模型归纳接口已删除：它必须是不存在，而不是悄悄回一个降级结果。
  const ai = await call(env.handle, { method: 'POST', url: `${API_PREFIX}/ai/summarize`, body: { scope: 'overview' } })
  assert.equal(ai.status, 404)

  const rebuild = await call(env.handle, { method: 'POST', url: `${API_PREFIX}/dev/rebuild` })
  assert.equal(rebuild.status, 200)
  assert.equal(rebuild.json.ok, true)
  assert.equal(rebuild.json.rebuilt, false, '假宿主没挂 clientModules，应为 false 而不是抛错')

  const exported = await call(env.handle, { url: `${API_PREFIX}/export?session=${SESSION_ID}` })
  assert.equal(exported.status, 200)
  assert.equal(exported.json.kind, 'session')
  assert.match(String(exported.headers['content-disposition']), /dsh-skill-review-session\.json/)

  const manifestExport = await call(env.handle, { url: `${API_PREFIX}/export` })
  assert.equal(manifestExport.status, 200)
  assert.equal(manifestExport.json.kind, 'manifest')
})

test('索引未就绪时数据接口回 503 {state}', async () => {
  const api = createApi({
    indexer: {
      isReady: () => false,
      getManifest: () => ({ sessions: [], skills: [], totals: {} }),
      status: () => ({ state: 'empty', ready: false, schemaVersion: 2, captureSince: null }),
      jobView: () => null,
    },
    capture: { status: () => ({ enabled: true, lines: 0 }) },
    config: { dataDir: DATA_DIR, sessionsRoot: SESSIONS_DIR, capture: { enabled: true }, ai: { enabled: false, model: '' } },
    ai: null,
    clientModules: null,
    registryProvider: () => null,
    version: '0.2.0',
    logger: { warn: () => {}, info: () => {} },
  })
  const res = makeRes()
  await api.handle({ method: 'GET', url: `${API_PREFIX}/overview` }, res)
  assert.equal(res.statusCode, 503)
  assert.equal(JSON.parse(res.body).error.code, 'indexing')

  const statusRes = makeRes()
  await api.handle({ method: 'GET', url: `${API_PREFIX}/status` }, statusRes)
  assert.equal(statusRes.statusCode, 200, 'status 在未就绪时也要能看')
  assert.equal(JSON.parse(statusRes.body).index.state, 'empty')
})

test('索引器跳过没变的日志：第二次刷新不重复解析', async (t) => {
  const env = await boot()
  t.after(() => env.handle.stop())
  const first = env.handle.indexer.status()
  assert.equal(first.indexed, 1)
  env.handle.indexer.refresh('incremental')
  await env.handle.indexer.waitForIdle()
  const second = env.handle.indexer.status()
  assert.equal(second.indexed, 1, '增量刷新不应把同一会话算两次')
  assert.equal(second.totals.sessions, 1)
})

test('晚到的注册表快照只刷新快照，不重建历史索引', async (t) => {
  resetTemp()
  writeSessionLog()
  // 前一次 list() 返回空（模拟 skills 提供方还没挂上），之后才给出真行。
  let calls = 0
  const rows = REGISTRY_ROWS
  const lateSkills = {
    list: async () => {
      calls += 1
      return calls <= 1 ? [] : rows.map((row) => ({ ...row }))
    },
    get: async (name) => rows.find((row) => row.name === name),
  }
  const env = makeCtx({ skills: lateSkills })
  const handle = apply(env.ctx, {
    dataDir: DATA_DIR,
    sessionsRoot: SESSIONS_DIR,
    capture: { enabled: true },
    ai: { enabled: false },
    index: { autoRefresh: false },
  })
  t.after(() => handle.stop())
  await handle.indexer.waitForIdle()

  const before = handle.indexer.status().job?.id ?? null
  assert.equal(handle.registryProvider().rows.length, 0, '启动时快照应为空')

  // 晚到的注册表是「现在」的事实：它可以被后续刷新读到，但历史实例的
  // 「来源」不能靠它回填——那等于用今天的事实伪造昨天的记录。
  await handle.refreshRegistry()
  assert.ok(handle.registryProvider().rows.length > 0, '重试后应拿到注册表行')
  await handle.indexer.waitForIdle()
  assert.equal(handle.indexer.status().job?.id ?? before, before, '晚到的注册表不应踢索引刷新')
})

test('注册表按 cwd 分开存，两个工作区互不覆盖', async (t) => {
  resetTemp()
  writeSessionLog()
  const seen = []
  const skills = {
    list: async options => {
      seen.push(options?.cwd ?? '')
      return options?.cwd === 'C:\\proj\\b'
        ? [{ name: 'beta', description: '只属于 B', source: 'project-dsh', provider: 'filesystem' }]
        : REGISTRY_ROWS.map((row) => ({ ...row }))
    },
    get: async (name) => REGISTRY_ROWS.find((row) => row.name === name),
  }
  const env = makeCtx({ skills })
  const handle = apply(env.ctx, {
    dataDir: DATA_DIR,
    sessionsRoot: SESSIONS_DIR,
    capture: { enabled: true },
    ai: { enabled: false },
    index: { autoRefresh: false },
  })
  t.after(() => handle.stop())
  await handle.indexer.waitForIdle()

  await handle.refreshRegistry('C:\\proj\\a')
  await handle.refreshRegistry('C:\\proj\\b')
  assert.ok(seen.includes('C:\\proj\\b'), '应当按 cwd 分别取过快照')
  assert.deepEqual(handle.registryProvider('C:\\proj\\b').rows.map(row => row.name), ['beta'])
  assert.ok(handle.registryProvider('C:\\proj\\a').rows.length > 1, 'A 项目的快照不能被 B 覆盖')
})

test('启动索引还在跑时，晚到的注册表快照不会打断任务，也不补跑', async (t) => {
  resetTemp()
  writeSessionLog()
  // 复制 120 份日志，把启动索引拉长到足够让「重试」落在任务运行期间。
  const seed = fs.readFileSync(LOG_FILE)
  for (let i = 0; i < 120; i += 1) {
    const dir = path.join(SESSIONS_DIR, 'bulk-' + i, 'session-bulk-' + i)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'session.v4.jsonl.zstd'), seed)
  }
  let calls = 0
  const rows = REGISTRY_ROWS
  const lateSkills = {
    list: async () => {
      calls += 1
      return calls <= 1 ? [] : rows.map((row) => ({ ...row }))
    },
    get: async (name) => rows.find((row) => row.name === name),
  }
  const env = makeCtx({ skills: lateSkills })
  const handle = apply(env.ctx, {
    dataDir: DATA_DIR,
    sessionsRoot: SESSIONS_DIR,
    capture: { enabled: true },
    ai: { enabled: false },
    index: { autoRefresh: false },
  })
  t.after(() => handle.stop())

  const bootJob = handle.indexer.status().job?.id ?? null
  assert.equal(handle.indexer.status().job?.state, 'running', '121 份日志的启动任务应当还在跑')
  await handle.refreshRegistry()
  assert.ok(handle.registryProvider().rows.length > 0, '重试后应拿到注册表行')
  // 注册表是「现在」的事实，不能用来回填历史实例的来源；所以它不该踢出
  // 第二个索引任务，正在跑的启动任务也不该被打断。
  for (let i = 0; i < 3; i += 1) await handle.indexer.waitForIdle()
  assert.equal(handle.indexer.status().job?.id ?? null, bootJob, '晚到的注册表不应补跑索引')
  assert.equal(handle.indexer.status().job?.state, 'done')
  assert.equal(handle.indexer.status().indexed, 121)
})

test('取消 full refresh 不覆盖上一份完整 manifest', async (t) => {
  const env = await boot()
  t.after(() => env.handle.stop())
  const indexer = env.handle.indexer
  // 多放几份日志，让任务必然跨过至少一次 await，取消才有机会落地。
  const seed = fs.readFileSync(LOG_FILE)
  for (let i = 0; i < 6; i += 1) {
    const dir = path.join(SESSIONS_DIR, 'bulk-' + i, 'session-bulk-' + i)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'session.v4.jsonl.zstd'), seed)
  }
  indexer.refresh('full')
  await indexer.waitForIdle()
  const before = structuredClone(indexer.getManifest())
  assert.equal(before.sessions.length, 7)

  const job = indexer.refresh('full')
  indexer.cancel()
  await indexer.waitForIdle()

  assert.equal(job.state, 'cancelled')
  // 取消等于「这一轮什么都没发生」：清单与内存记录集都不许动。
  assert.deepEqual(indexer.getManifest(), before)
  assert.equal(indexer.getSession(SESSION_ID).session.id, SESSION_ID)
})

test('真实 Cordis 语义下可选 tools 缺失不会阻断启动或 agent tool 配置', async (t) => {
  resetTemp()
  writeSessionLog()
  const env = makeCtx()
  Object.defineProperty(env.ctx, 'tools', {
    get() { throw new Error('cannot get property "tools" without inject') },
  })
  const handle = apply(env.ctx, {
    dataDir: DATA_DIR,
    sessionsRoot: SESSIONS_DIR,
    index: { autoRefresh: false },
    agentTool: { enabled: true },
  })
  t.after(() => handle.stop())
  await handle.indexer.waitForIdle()
  assert.equal(handle.config.agentTool.enabled, true)
  assert.equal(handle.api.routes[0].auth, 'anonymous')
})

test('旧 schema 的 SQLite 索引视为不可读，下次刷新全量重建', async (t) => {
  const env = await boot()
  const layout = env.handle.indexer.layout
  env.handle.stop()

  // 模拟升级前留下的 schema 2 派生库：PRAGMA user_version 不匹配时自动清空重建。
  const { DatabaseSync } = await import('node:sqlite')
  const rawDb = new DatabaseSync(layout.db)
  rawDb.exec('PRAGMA user_version = 2')
  rawDb.close()

  const env2 = makeCtx()
  const handle2 = apply(env2.ctx, {
    dataDir: DATA_DIR,
    sessionsRoot: SESSIONS_DIR,
    capture: { enabled: true },
    index: { autoRefresh: false },
  })
  t.after(() => handle2.stop())

  await handle2.indexer.waitForIdle()
  assert.equal(handle2.indexer.isReady(), true)
  assert.equal(handle2.indexer.getManifest().schemaVersion, 7)
  assert.equal(handle2.indexer.getSession(SESSION_ID).session.id, SESSION_ID)
})
