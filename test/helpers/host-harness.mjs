/**
 * 假宿主测试台架：桩 ctx + 合成会话日志 + 假 req/res。
 *
 * 只给测试用；写操作全部限制在调用方给的 `.tmp/` 目录里。
 * `test/smoke-host.test.mjs` 出于「smoke 自己不带依赖」的考虑内置了一份等价桩，
 * 这里这份供后续测试（客户端挂载、守卫）复用。
 */
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { apply } from '../../plugin/dsh-skill-insight/index.js'
import { API_PREFIX } from '../../plugin/dsh-skill-insight/lib/api.js'

export { API_PREFIX }

export const SESSION_ID = 'session-smoke-0001'
export const CWD = 'C:\\proj\\smoke'
export const BASE = Date.UTC(2026, 0, 2, 3, 4, 5)
export const SKILL_BODY = '这是 alpha 技能的正文，长度足够超过二十个字符，用于通过空内容判定。'
export const REGISTRY_ROWS = [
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

function frame(text) {
  return zlib.zstdCompressSync(Buffer.from(text, 'utf8'))
}

/** 造一份两帧拼接的会话日志：证明索引逐帧解压。 */
export function writeSessionLog(file, sessionId = SESSION_ID) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const header = { type: 'session', version: 4, id: sessionId, createdAt: BASE, cwd: CWD, isSeeded: false }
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
  fs.writeFileSync(file, Buffer.concat([frame(first), frame(second)]))
}

export function makeCtx({ skills = null, tokenMeter = null, clientModules = null, origin = 'http://127.0.0.1:3080' } = {}) {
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
      // 真实宿主提供 `getOrigin()`；鉴权用它比对请求的 Origin 头。
      getOrigin: () => origin,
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
  const unload = () => {
    while (disposers.length > 0) disposers.pop()()
  }
  return { ctx, emit, registered, effects, warnings, infos, listeners, unload }
}

export function fakeSkills(rows = REGISTRY_ROWS) {
  return {
    list: async () => rows.map((row) => ({ ...row })),
    get: async (name) => rows.find((row) => row.name === name),
  }
}

export function makeRes() {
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

export async function call(handle, { method = 'GET', url, body, headers } = {}) {
  const req = { method, url, body, ...(headers ? { headers } : {}) }
  const res = makeRes()
  await handle.api.handle(req, res)
  return {
    status: res.statusCode,
    headers: res.headers,
    json: res.body === null || res.body === undefined ? null : JSON.parse(res.body),
  }
}

/** 建目录 + 写日志 + 真调 apply + 等索引跑完；返回台架对象。 */
export async function boot({ root, sessionId = SESSION_ID, options = {} } = {}) {
  const base = path.resolve(root ?? '.tmp/harness')
  const sessionsDir = path.join(base, 'sessions')
  const dataDir = path.join(base, 'data')
  fs.rmSync(base, { recursive: true, force: true })
  const logFile = path.join(sessionsDir, 'proj-smoke', sessionId, 'session.v4.jsonl.zstd')
  writeSessionLog(logFile, sessionId)
  const env = makeCtx({ skills: fakeSkills(), ...options })
  const handle = apply(env.ctx, {
    dataDir,
    sessionsRoot: sessionsDir,
    capture: { enabled: true },
    ai: { enabled: false },
    index: { autoRefresh: false },
    ...(options.config ?? {}),
  })
  await handle.indexer.waitForIdle()
  return { ...env, handle, sessionsDir, dataDir, logFile, sessionId }
}

/** 取一份客户端渲染要用的真实 API 数据。 */
export async function snapshot(handle, sessionId = SESSION_ID) {
  const get = async (query) => (await call(handle, { url: `${API_PREFIX}${query}` })).json
  const session = await get(`/session?id=${sessionId}`)
  const instanceId = session.record.instances[0].id
  return {
    status: await get('/status'),
    overview: await get('/overview'),
    skills: await get('/skills'),
    skill: await get(`/skill?name=alpha`),
    sessions: await get('/sessions'),
    session,
    instance: await get(`/instance?session=${sessionId}&id=${instanceId}`),
    sessionId,
    instanceId,
  }
}
