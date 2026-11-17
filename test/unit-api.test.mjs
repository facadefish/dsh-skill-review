/**
 * API 契约单测：路由表齐全、参数校验给 400/404 而不是静默放过、
 * 刷新作业能查到终态、导出能不带参数导整份清单。
 *
 * 运行：node --test --test-isolation=none test/unit-api.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { boot, call } from './helpers/host-harness.mjs'
import { API_PREFIX, weekKey } from '../plugin/dsh-skill-insight/lib/api.js'

const SPEC_ROUTES = [
  'GET /status', 'POST /refresh', 'GET /job', 'GET /overview', 'GET /skills', 'GET /skill',
  'GET /sessions', 'GET /session', 'GET /instance', 'POST /ai/summarize', 'POST /dev/rebuild',
  'GET /export',
]

test('路由表覆盖接口契约里的每一条', async (t) => {
  const host = await boot({ root: '.tmp/unit-api' })
  t.after(() => host.handle.stop())
  assert.deepEqual(host.handle.api.routes, [{ kind: 'prefix', path: API_PREFIX, handler: host.handle.api.handle }])
  const paths = [...host.handle.api.paths]
  for (const route of SPEC_ROUTES) assert.ok(paths.includes(route), `缺路由：${route}`)
  assert.equal(paths.length, SPEC_ROUTES.length, `路由数量对不上：${paths.join(', ')}`)
  assert.equal(API_PREFIX, '/api/dsh-skill-insight')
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

  const missing = await get('/skill')
  assert.equal(missing.status, 400)
  assert.deepEqual(Object.keys(missing.json), ['error'])
  assert.deepEqual(Object.keys(missing.json.error).sort(), ['code', 'message'])

  const unknownSkill = await get('/skill?name=%E6%B2%A1%E6%9C%89%E8%BF%99%E4%B8%AA%E6%8A%80%E8%83%BD')
  assert.equal(unknownSkill.status, 404)
  assert.equal(unknownSkill.json.error.code, 'not_found')

  const unknownRoute = await get('/nope')
  assert.equal(unknownRoute.status, 404)
  assert.equal(unknownRoute.json.error.code, 'not_found')

  const outside = await call(host.handle, { url: '/api/other/status' })
  assert.equal(outside.status, 404)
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
  assert.equal(Array.isArray(exported.json.manifest.sessions), true)

  const bySession = await call(host.handle, { url: `${API_PREFIX}/export?session=session-smoke-0001` })
  assert.equal(bySession.status, 200)
  assert.equal(bySession.json.kind, 'session')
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
