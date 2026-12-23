/**
 * API 契约单测：路由表齐全、参数校验给 400/404 而不是静默放过、
 * 刷新作业能查到终态、导出能不带参数导整份清单，
 * 以及「同一口径」——总览与技能列表的失败率/目录触发率必须逐位相等。
 *
 * 运行：node --test --test-isolation=none test/unit-api.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { EventEmitter } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { boot, call, makeRes, BASE } from './helpers/host-harness.mjs'
import { API_PREFIX } from '../lib/index.js'
import { weekKey } from '../lib/core.js'
import { missing } from '../lib/core.js'
import { catalogDigest } from '../lib/core.js'

/**
 * 用给定的两批目录条目重写会话日志：两条 skill-catalog 消息，没有调用。
 * 只保留判断 republish 所需的最小事件，避免别的口径干扰断言。
 */
function writeCatalogLog(file, sessionId, firstEntries, secondEntries) {
  const header = { type: 'session', version: 4, id: sessionId, createdAt: BASE, cwd: 'C:\\\\proj\\\\smoke', isSeeded: false }
  const catalogEvent = (seq, entries, update) => JSON.stringify({
    type: 'user/message',
    seq,
    time: BASE + seq * 10,
    data: {
      content: [{ type: 'text', text: entries.map(([name, description]) => `- ${name}: ${description}`).join('\n') }],
      source: {
        kind: 'skill-catalog',
        form: 'table',
        update,
        entries: entries.map(([name, description]) => ({ name, description })),
      },
    },
  })
  const lines = [
    JSON.stringify(header),
    JSON.stringify({ type: 'turn/start', seq: 1, time: BASE + 10, data: { turn: 1 } }),
    catalogEvent(2, firstEntries, false),
    catalogEvent(3, secondEntries, true),
    JSON.stringify({ type: 'turn/end', seq: 4, time: BASE + 40, data: { turn: 1 } }),
  ]
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const text = `${lines.join('\n')}\n`
  // 写成两帧，顺带保证索引器的逐帧解压路径也被这条用例覆盖。
  const split = text.indexOf('\n', text.indexOf('"seq":3')) + 1
  fs.writeFileSync(file, Buffer.concat([
    zlib.zstdCompressSync(Buffer.from(text.slice(0, split), 'utf8')),
    zlib.zstdCompressSync(Buffer.from(text.slice(split), 'utf8')),
  ]))
}

const SPEC_ROUTES = [
  'GET /status', 'POST /refresh', 'GET /job', 'GET /jobs', 'GET /overview', 'GET /skills', 'GET /skill',
  'GET /sessions', 'GET /session', 'GET /instance', 'GET /compare', 'GET /prompt', 'GET /report',
  'GET /config', 'POST /config', 'POST /dev/rebuild', 'GET /export', 'GET /stream',
]

test('路由表覆盖接口契约里的每一条', async (t) => {
  const host = await boot({ root: '.tmp/unit-api' })
  t.after(() => host.handle.stop())
  assert.deepEqual(host.handle.api.routes, [{ kind: 'prefix', path: API_PREFIX, auth: 'anonymous', handler: host.handle.api.handle }])
  // DSH 0.3 默认在路由前强制浏览器认证；anonymous 让本插件的 admit() + CLI/token 规则实际执行。
  const paths = [...host.handle.api.paths]
  for (const route of SPEC_ROUTES) assert.ok(paths.includes(route), `缺路由：${route}`)
  assert.equal(paths.length, SPEC_ROUTES.length, `路由数量对不上：${paths.join(', ')}`)
  assert.equal(API_PREFIX, '/api/dsh-skill-review')
  // 克制观察器不再提供模型归纳：这条路必须是 404，而不是悄悄回 503。
  assert.ok(!paths.includes('POST /ai/summarize'), 'AI 归纳接口应已删除')
})

test('POST 流式请求体按 UTF-8 字节执行 64KB 上限', async (t) => {
  const host = await boot({ root: '.tmp/unit-api-body-bytes' })
  t.after(() => host.handle.stop())
  const req = new EventEmitter()
  Object.assign(req, {
    method: 'POST',
    url: `${API_PREFIX}/config`,
    headers: {},
    destroyed: false,
    destroy() { this.destroyed = true },
  })
  const res = makeRes()
  const pending = host.handle.api.handle(req, res)
  const body = JSON.stringify({ capture: { enabled: true }, padding: '界'.repeat(22_000) })
  assert.ok(body.length < 64 * 1024)
  assert.ok(Buffer.byteLength(body) > 64 * 1024)
  req.emit('data', body)
  req.emit('end')
  await pending

  assert.equal(res.statusCode, 413)
  assert.equal(JSON.parse(res.body).error.code, 'too_large')
  assert.equal(req.destroyed, true)
})

test('运行时切换 autoRefresh 会立即启动和停止周期索引', async (t) => {
  const host = await boot({
    root: '.tmp/unit-api-auto-refresh',
    options: { config: { index: { autoRefresh: false, refreshIntervalMs: 20 } } },
  })
  t.after(() => host.handle.stop())
  const initialJob = host.handle.indexer.status().job?.id

  const enabled = await call(host.handle, {
    method: 'POST',
    url: `${API_PREFIX}/config`,
    body: { index: { autoRefresh: true } },
  })
  assert.equal(enabled.status, 200)
  let nextJob = initialJob
  for (let i = 0; i < 12 && nextJob === initialJob; i += 1) {
    await delay(25)
    nextJob = host.handle.indexer.status().job?.id
  }
  assert.notEqual(nextJob, initialJob, '开启后应实际创建周期索引任务')

  await call(host.handle, {
    method: 'POST',
    url: `${API_PREFIX}/config`,
    body: { index: { autoRefresh: false } },
  })
  await host.handle.indexer.waitForIdle()
  const stoppedJob = host.handle.indexer.status().job?.id
  await delay(70)
  assert.equal(host.handle.indexer.status().job?.id, stoppedJob, '关闭后不应继续周期索引')
})

test('overview 与 skills 使用相同失败率和目录触发率', async (t) => {
  const host = await boot({ root: '.tmp/unit-api-same-rate' })
  t.after(() => host.handle.stop())
  const overview = (await call(host.handle, { url: `${API_PREFIX}/overview` })).json
  const skills = (await call(host.handle, { url: `${API_PREFIX}/skills` })).json
  const alpha = skills.rows.find(row => row.name === 'alpha')
  assert.ok(alpha, 'alpha 应在技能列表里')

  // 合成日志：一次目录内成功调用，没有失败结果 → 分母为 0，比率不可获得。
  // 关键是两处必须完全相等，而不是「各自看起来合理」。
  assert.deepEqual(overview.kpis.failureRate, alpha.failureRate)
  assert.deepEqual(overview.kpis.triggerRate, alpha.triggerRate)
  assert.equal(alpha.inCatalogTriggeredSessions, 1)
  assert.equal(alpha.outsideCatalogLoads, 0)

  // 同一会话求和必须等于总览合计，否则页面上的加总对不上明细。
  const sumLoads = skills.rows.reduce((sum, row) => sum + row.loads, 0)
  assert.equal(overview.kpis.loads, sumLoads)
})

test('overview 的目录版本数按目录哈希变化算，不按消息条数', async (t) => {
  // 设计文档 observer-facts-design.md:74 的口径：
  // 目录版本数 = 首个目录之后，相邻目录哈希发生变化的事件数 + 1；相同哈希不计。
  // 这条必须在 API 层验，因为「按条数」和「按哈希」在单测里都能自证，
  // 只有走过 parse → record → metrics → views 的完整链路才分得清。
  const host = await boot({ root: '.tmp/unit-api-republish' })
  t.after(() => host.handle.stop())

  // 同一份目录内容重发两次：两条消息、一个哈希 → 版本数必须是 1。
  writeCatalogLog(host.logFile, host.sessionId, [
    ['alpha', '示例技能：写文档'],
    ['beta', '示例技能：看图'],
  ], [
    ['alpha', '示例技能：写文档'],
    ['beta', '示例技能：看图'],
  ])
  await host.handle.indexer.refresh({ mode: 'full' })
  await host.handle.indexer.waitForIdle()
  const sameHash = (await call(host.handle, { url: `${API_PREFIX}/overview` })).json
  assert.equal(sameHash.kpis.catalogMessages, 2, '两条目录消息都要数进 catalogMessages')
  const sameHashRow = (await call(host.handle, { url: `${API_PREFIX}/sessions` })).json.rows
    .find(row => row.id === host.sessionId)
  assert.equal(sameHashRow.catalogRevisions, 1, '同哈希重发不算新版本')

  // 换成真正不同的内容：相邻哈希变了 → 版本数必须是 2。
  writeCatalogLog(host.logFile, host.sessionId, [
    ['alpha', '示例技能：写文档'],
    ['beta', '示例技能：看图'],
  ], [
    ['alpha', '示例技能：写文档（已改写）'],
    ['gamma', '示例技能：新增'],
  ])
  await host.handle.indexer.refresh({ mode: 'full' })
  await host.handle.indexer.waitForIdle()
  const diffHash = (await call(host.handle, { url: `${API_PREFIX}/overview` })).json
  assert.equal(diffHash.kpis.catalogMessages, 2)
  const diffHashRow = (await call(host.handle, { url: `${API_PREFIX}/sessions` })).json.rows
    .find(row => row.id === host.sessionId)
  assert.equal(diffHashRow.catalogRevisions, 2, '相邻哈希变化才算新版本')
})

test('有采集行时目录版本数仍按哈希，不被采集条数覆盖', async (t) => {
  // mergeCapture() 会用采集行重算 counts；旧实现在那里按 row.update 计数，
  // 一旦这个会话有采集文件，就会把 parse 按哈希算出的 0 覆盖成「带 update 的条数」。
  // 这里专门造一份「采集行说目录重发过、但内容哈希没变」的数据。
  const host = await boot({ root: '.tmp/unit-api-republish-capture' })
  t.after(() => host.handle.stop())

  writeCatalogLog(host.logFile, host.sessionId, [
    ['alpha', '示例技能：写文档'],
  ], [
    ['alpha', '示例技能：写文档'],
  ])
  // 采集行：一条目录，带 update:true，但哈希与日志里的两条完全相同。
  // 旧实现在 mergeCapture() 里数「带 update 的条数」→ 会把这里算成 2；
  // 按哈希算则整段只有一个版本。
  const sameHash = catalogDigest([{ name: 'alpha', description: '示例技能：写文档' }])
  const captureDir = path.join(host.dataDir, 'capture')
  fs.mkdirSync(captureDir, { recursive: true })
  fs.writeFileSync(
    path.join(captureDir, `${host.sessionId}.jsonl`),
    JSON.stringify({ t: 'catalog', seq: 30, time: BASE + 300, update: true, entries: [['alpha', '示例技能：写文档']], hash: sameHash, chars: 10 }) + '\n',
    'utf8',
  )

  await host.handle.indexer.refresh({ mode: 'full' })
  await host.handle.indexer.waitForIdle()
  const session = (await call(host.handle, { url: `${API_PREFIX}/session?id=${host.sessionId}` })).json
  const row = (await call(host.handle, { url: `${API_PREFIX}/sessions` })).json.rows
    .find(item => item.id === host.sessionId)

  assert.equal(session.record.counts.catalogMessages, 3, '采集行应并入目录列表')
  assert.equal(row.catalogRevisions, 1, '合并采集行之后仍按哈希算版本，不按 update 条数')
})

/** 一条用户 `/alpha` 调用、没有模型加载的最小日志。 */
function writeInvocationLog(file, sessionId) {
  const header = { type: 'session', version: 4, id: sessionId, createdAt: BASE, cwd: 'C:\\\\proj\\\\smoke', isSeeded: false }
  const lines = [
    JSON.stringify(header),
    JSON.stringify({ type: 'turn/start', seq: 1, time: BASE + 10, data: { turn: 1 } }),
    JSON.stringify({
      type: 'user/message',
      seq: 2,
      time: BASE + 20,
      data: { content: [{ type: 'text', text: '/alpha 写一份说明' }], source: { kind: 'skill-invocation', name: 'alpha', form: 'slash' } },
    }),
    JSON.stringify({ type: 'turn/end', seq: 3, time: BASE + 30, data: { turn: 1 } }),
  ]
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, zlib.zstdCompressSync(Buffer.from(`${lines.join('\n')}\n`, 'utf8')))
}

/**
 * 一条「目录事件 + 用户 `/alpha` 调用」的最小日志。
 * `shadow: true` 时在调用前插一条压缩事件，把目录事件（seq 2）遮蔽掉，
 * 用来覆盖「目录关系不可观察」这一档证据。
 */
function writeCatalogInvocationLog(file, sessionId, { shadow = false } = {}) {
  const header = { type: 'session', version: 4, id: sessionId, createdAt: BASE, cwd: 'C:\\\\proj\\\\smoke', isSeeded: false }
  const catalogEvent = (seq, entries) => JSON.stringify({
    type: 'user/message',
    seq,
    time: BASE + seq * 10,
    data: {
      content: [{ type: 'text', text: entries.map(([name, description]) => `- ${name}: ${description}`).join('\n') }],
      source: { kind: 'skill-catalog', form: 'table', entries: entries.map(([name, description]) => ({ name, description })) },
    },
  })
  const invocationEvent = (seq, name) => JSON.stringify({
    type: 'user/message',
    seq,
    time: BASE + seq * 10,
    data: { content: [{ type: 'text', text: `/${name} 写一份说明` }], source: { kind: 'skill-invocation', name, form: 'slash' } },
  })
  const lines = [JSON.stringify(header), JSON.stringify({ type: 'turn/start', seq: 1, time: BASE + 10, data: { turn: 1 } })]
  lines.push(catalogEvent(2, [['alpha', '示例技能：写文档']]))
  if (shadow) {
    lines.push(JSON.stringify({ type: 'compaction/summary', seq: 3, time: BASE + 30, data: { shadowedSeqs: [2], shadowedTokenCount: 12 } }))
    lines.push(invocationEvent(4, 'alpha'))
    lines.push(JSON.stringify({ type: 'turn/end', seq: 5, time: BASE + 50, data: { turn: 1 } }))
  } else {
    lines.push(invocationEvent(3, 'alpha'))
    lines.push(JSON.stringify({ type: 'turn/end', seq: 4, time: BASE + 40, data: { turn: 1 } }))
  }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, zlib.zstdCompressSync(Buffer.from(`${lines.join('\n')}\n`, 'utf8')))
}

test('有采集行时 userLoads 只有一套口径', async (t) => {
  // mergeCapture() 曾经用 record.invocations.length 覆盖 userLoads，而清单行用
  // countInstances(instances).userLoads。采集补进来的用户调用只进了 invocations、
  // 没进实例，于是同一个会话在会话页与清单里显示两个不同的数。
  const host = await boot({ root: '.tmp/unit-api-userloads-capture' })
  t.after(() => host.handle.stop())

  writeInvocationLog(host.logFile, host.sessionId)
  // 采集行：一次日志里没有的用户调用（日志被截断时才会出现）。
  const captureDir = path.join(host.dataDir, 'capture')
  fs.mkdirSync(captureDir, { recursive: true })
  fs.writeFileSync(
    path.join(captureDir, `${host.sessionId}.jsonl`),
    JSON.stringify({ t: 'invoke', seq: 40, time: BASE + 400, turn: 2, name: 'gamma', form: 'slash', chars: 12 }) + '\n',
    'utf8',
  )

  await host.handle.indexer.refresh({ mode: 'full' })
  await host.handle.indexer.waitForIdle()
  const overview = (await call(host.handle, { url: `${API_PREFIX}/overview` })).json
  const sessions = (await call(host.handle, { url: `${API_PREFIX}/sessions` })).json
  const session = (await call(host.handle, { url: `${API_PREFIX}/session?id=${host.sessionId}` })).json
  const row = sessions.rows.find(item => item.id === host.sessionId)

  assert.equal(session.record.counts.userLoads, 2, '日志 1 次 + 采集 1 次')
  assert.equal(row.userLoads, 2, '清单行必须与记录同口径')
  assert.equal(overview.kpis.userLoads, 2, '总览必须与记录同口径')
  assert.ok(
    session.record.instances.some(item => item.trigger.kind === 'user' && item.skill === 'gamma'),
    '采集补的用户调用要进实例列表，否则页面上看不到这次调用',
  )
})

test('会话页的实例目录证据由接口给出', async (t) => {
  // 客户端拿不到 lib/ 的模块，只渲染接口给的 evidence 对象。曾经
  // buildSessionView() 把 catalogEvidence 算进一个局部数组，却没把该数组
  // 随 `record.instances` 返回——客户端读到 undefined，Evidence 组件返回 null，
  // 实例列表的目录证据徽标整块消失。这条用例钉住「证据必须出现在响应里」。
  const plain = await boot({ root: '.tmp/unit-api-session-evidence' })
  t.after(() => plain.handle.stop())
  writeCatalogInvocationLog(plain.logFile, plain.sessionId)
  await plain.handle.indexer.refresh({ mode: 'full' })
  await plain.handle.indexer.waitForIdle()
  const session = (await call(plain.handle, { url: `${API_PREFIX}/session?id=${plain.sessionId}` })).json
  const instance = session.record.instances[0]
  assert.equal(instance.catalog.status, 'in-catalog')
  assert.deepEqual(instance.catalogEvidence, { kind: 'fact', source: 'log', reason: null, at: null })

  // 目录被压缩遮蔽：不是「事实」，也不是「没有」，而是「不可观察」。
  const shadowed = await boot({ root: '.tmp/unit-api-session-evidence-shadowed' })
  t.after(() => shadowed.handle.stop())
  writeCatalogInvocationLog(shadowed.logFile, shadowed.sessionId, { shadow: true })
  await shadowed.handle.indexer.refresh({ mode: 'full' })
  await shadowed.handle.indexer.waitForIdle()
  const hidden = (await call(shadowed.handle, { url: `${API_PREFIX}/session?id=${shadowed.sessionId}` })).json
  const hiddenInstance = hidden.record.instances[0]
  assert.equal(hiddenInstance.catalog.status, 'unobservable')
  assert.deepEqual(hiddenInstance.catalogEvidence, { kind: 'missing', source: null, reason: 'unobservable', at: null })
})

test('部分采集的实例返回稳定缺失代码', () => {
  assert.deepEqual(missing('not-captured'), {
    kind: 'missing', source: null, reason: 'not-captured', at: null,
  })
  assert.deepEqual(missing('unobservable'), {
    kind: 'missing', source: null, reason: 'unobservable', at: null,
  })
  assert.throws(() => missing('whatever'), /未知缺失原因/)
})

test('时间参数解析不了就 400，不静默当成没有过滤', async (t) => {
  const host = await boot({ root: '.tmp/unit-api-filter' })
  t.after(() => host.handle.stop())
  const bad = async (query) => call(host.handle, { url: `${API_PREFIX}/overview?${query}` })

  for (const query of ['from=abc', 'to=not-a-date', 'from=', 'to=%20']) {
    const res = await bad(query)
    if (query === 'from=' || query === 'to=%20') {
      assert.equal(res.status, 200, `${query} 是空值，按「不过滤」处理`)
      continue
    }
    assert.equal(res.status, 400, `${query} 应该 400`)
    assert.equal(res.json.error.code, 'bad_request')
    assert.match(res.json.error.message, /无法解析/)
  }

  const ok = await bad('from=2020-01-01&to=2030-01-01')
  assert.equal(ok.status, 200)
  assert.equal(ok.json.filters.from, '2020-01-01')
  const epoch = await bad(`from=${Date.UTC(2020, 0, 1)}`)
  assert.equal(epoch.status, 200)
})

test('缺参数 400、未知技能 404、未知接口 404，错误体形状统一', async (t) => {
  const host = await boot({ root: '.tmp/unit-api-errors' })
  t.after(() => host.handle.stop())
  const get = (path) => call(host.handle, { url: `${API_PREFIX}${path}` })

  const missingParam = await get('/skill')
  assert.equal(missingParam.status, 400)
  assert.deepEqual(Object.keys(missingParam.json), ['error'])
  assert.deepEqual(Object.keys(missingParam.json.error).sort(), ['code', 'message'])

  const unknownSkill = await get('/skill?name=%E6%B2%A1%E6%9C%89%E8%BF%99%E4%B8%AA%E6%8A%80%E8%83%BD')
  assert.equal(unknownSkill.status, 404)
  assert.equal(unknownSkill.json.error.code, 'not_found')

  const unknownRoute = await get('/nope')
  assert.equal(unknownRoute.status, 404)
  assert.equal(unknownRoute.json.error.code, 'not_found')

  const outside = await call(host.handle, { url: '/api/other/status' })
  assert.equal(outside.status, 404)
})

test('导出不在清单里的会话给 404，不导出盘上的旧文件', async (t) => {
  const host = await boot({ root: '.tmp/unit-api-export-scope' })
  t.after(() => host.handle.stop())

  const ghost = await call(host.handle, { url: `${API_PREFIX}/export?session=session-ghost-9999` })
  assert.equal(ghost.status, 404)
  assert.equal(ghost.json.error.code, 'not_found')

  const ghostSession = await call(host.handle, { url: `${API_PREFIX}/session?id=session-ghost-9999` })
  assert.equal(ghostSession.status, 404)
})

test('刷新作业查到终态，导出不带参数导整份清单', async (t) => {
  const host = await boot({ root: '.tmp/unit-api-job' })
  t.after(() => host.handle.stop())

  const started = await call(host.handle, { method: 'POST', url: `${API_PREFIX}/refresh`, body: { mode: 'full' } })
  assert.equal(started.status, 200)
  assert.ok(started.json.jobId, '刷新应返回 jobId')
  await host.handle.indexer.waitForIdle()

  const job = await call(host.handle, { url: `${API_PREFIX}/job?id=${encodeURIComponent(started.json.jobId)}` })
  assert.equal(job.status, 200)
  assert.equal(job.json.state, 'done')
  assert.equal(job.json.mode, 'full')
  assert.equal(job.json.total >= 1, true)

  const missingJob = await call(host.handle, { url: `${API_PREFIX}/job?id=nope` })
  assert.equal(missingJob.status, 404)

  const exported = await call(host.handle, { url: `${API_PREFIX}/export` })
  assert.equal(exported.status, 200)
  assert.equal(exported.json.kind, 'manifest')
  assert.equal(exported.json.redacted, true)
  assert.equal(exported.headers['x-dsh-skill-review-redacted'], 'true')

  const exportedRaw = await call(host.handle, { url: `${API_PREFIX}/export?raw=1` })
  assert.equal(exportedRaw.status, 200)
  assert.equal(exportedRaw.json.kind, 'manifest')
  assert.equal(exportedRaw.json.redacted, false)
  assert.equal(Array.isArray(exportedRaw.json.manifest.sessions), true)

  const bySession = await call(host.handle, { url: `${API_PREFIX}/export?session=session-smoke-0001` })
  assert.equal(bySession.status, 200)
  assert.equal(bySession.json.kind, 'session')
  assert.equal(bySession.json.redacted, true)
  assert.match(bySession.headers['content-disposition'] ?? '', /attachment/)
})

test('weekKey 取本地周一 00:00，非法输入不编造', () => {
  // 本地（东八区）：2026-01-02 是周五 → 本周一是 2025-12-29。
  assert.equal(weekKey(Date.UTC(2026, 0, 2, 3, 4, 5)), '2025-12-29')
  // 本地周一当天任意时刻都归到同一个周一。
  const monday = new Date(2026, 0, 5, 9, 30, 0).getTime()
  assert.equal(weekKey(monday), '2026-01-05')
  assert.equal(weekKey(new Date(2026, 0, 11, 23, 59, 0).getTime()), '2026-01-05')
  assert.equal(weekKey(new Date(2026, 0, 12, 0, 0, 0).getTime()), '2026-01-12')
  assert.equal(weekKey(Number.NaN), null)
  assert.equal(weekKey(undefined), null)
})

/**
 * 一个会话、一份目录（含两个技能）、两条用户调用。
 * 用来验证触发率的分子按会话去重：两个技能都触发，仍然只算一个会话。
 */
function writeTwoSkillLog(file, sessionId) {
  const header = { type: 'session', version: 4, id: sessionId, createdAt: BASE, cwd: 'C:\\\\proj\\\\smoke', isSeeded: false }
  const entries = [['alpha', '示例技能：写文档'], ['beta', '示例技能：看图']]
  const lines = [
    JSON.stringify(header),
    JSON.stringify({ type: 'turn/start', seq: 1, time: BASE + 10, data: { turn: 1 } }),
    JSON.stringify({
      type: 'user/message',
      seq: 2,
      time: BASE + 20,
      data: {
        content: [{ type: 'text', text: entries.map(([name, description]) => `- ${name}: ${description}`).join('\n') }],
        source: { kind: 'skill-catalog', form: 'table', entries: entries.map(([name, description]) => ({ name, description })) },
      },
    }),
    JSON.stringify({
      type: 'user/message',
      seq: 3,
      time: BASE + 30,
      data: { content: [{ type: 'text', text: '/alpha 写一份说明' }], source: { kind: 'skill-invocation', name: 'alpha', form: 'slash' } },
    }),
    JSON.stringify({
      type: 'user/message',
      seq: 4,
      time: BASE + 40,
      data: { content: [{ type: 'text', text: '/beta 看图' }], source: { kind: 'skill-invocation', name: 'beta', form: 'slash' } },
    }),
    JSON.stringify({ type: 'turn/end', seq: 5, time: BASE + 50, data: { turn: 1 } }),
  ]
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, zlib.zstdCompressSync(Buffer.from(`${lines.join('\n')}\n`, 'utf8')))
}

test('同一会话里两个技能都触发，触发率分子只算一个会话', async (t) => {
  const host = await boot({ root: '.tmp/unit-api-trigger-rate' })
  t.after(() => host.handle.stop())

  writeTwoSkillLog(host.logFile, host.sessionId)
  await host.handle.indexer.refresh({ mode: 'full' })
  await host.handle.indexer.waitForIdle()

  const overview = (await call(host.handle, { url: `${API_PREFIX}/overview` })).json
  const rate = overview.kpis.triggerRate

  // 旧口径：分子把 alpha、beta 各算一次 → 2 ÷ 1 = 200%。
  assert.equal(rate.numerator, 1, '同一会话里的两个技能只能算一个会话')
  assert.equal(rate.denominator, 1)
  assert.equal(rate.value, 1)
  assert.ok(rate.value <= 1, '触发率不可能超过 100%')
})
