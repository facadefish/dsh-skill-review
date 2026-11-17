/**
 * 鉴权四种场景（需求任务 6）：
 *   1. Origin 与宿主 origin 不一致 → 403
 *   2. Sec-Fetch-Site: cross-site → 403
 *   3. 没有 Origin 的本地请求（curl/脚本）→ 放行
 *   4. 可选 Bearer token：缺失/错误 → 401，正确 → 200
 *
 * 全部在进程内打 `api.handle`，不起服务、不联网。
 */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { API_PREFIX } from '../plugin/dsh-skill-insight/lib/api.js'
import { boot, call } from './helpers/host-harness.mjs'

const TMP = path.resolve('.tmp/unit-auth')
const HOME = path.join(TMP, 'dshhome')
const savedHome = process.env.DSH_HOME
// 这个文件独占 .tmp/unit-auth；整目录先清掉，避免上一次运行生成的 token 文件
// 让「首次请求才生成」的断言误判。
fs.rmSync(TMP, { recursive: true, force: true })
process.env.DSH_HOME = HOME

after(() => {
  if (savedHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = savedHome
})

const get = (handle, headers) => call(handle, { url: `${API_PREFIX}/status`, headers })

test('默认模式：坏 Origin 403、跨站 403、无 Origin 放行、同源放行', async () => {
  const host = await boot({ root: path.join(TMP, 'default') })

  const evil = await get(host.handle, { origin: 'http://evil.example' })
  assert.equal(evil.status, 403)
  assert.equal(evil.json.error.code, 'forbidden')

  const crossSite = await get(host.handle, { 'sec-fetch-site': 'cross-site' })
  assert.equal(crossSite.status, 403)

  const noOrigin = await get(host.handle)
  assert.equal(noOrigin.status, 200)

  const sameOrigin = await get(host.handle, { origin: 'http://127.0.0.1:3080' })
  assert.equal(sameOrigin.status, 200)

  const sameSite = await get(host.handle, { 'sec-fetch-site': 'same-origin' })
  assert.equal(sameSite.status, 200)
})

test('跨站检查先于路由：坏 Origin 打不存在的路径也是 403，不泄漏 404', async () => {
  const host = await boot({ root: path.join(TMP, 'route') })
  const res = await call(host.handle, {
    url: `${API_PREFIX}/no-such-route`,
    headers: { origin: 'http://evil.example' },
  })
  assert.equal(res.status, 403)
})

test('token 模式：缺失/错误/非 Bearer → 401，正确 token → 200', async () => {
  const host = await boot({
    root: path.join(TMP, 'token'),
    options: { config: { http: { requireToken: true, token: 'test-token-123' } } },
  })

  const missing = await get(host.handle)
  assert.equal(missing.status, 401)
  assert.equal(missing.json.error.code, 'unauthorized')

  const wrong = await get(host.handle, { authorization: 'Bearer nope' })
  assert.equal(wrong.status, 401)

  const basic = await get(host.handle, { authorization: 'Basic dGVzdDp0ZXN0' })
  assert.equal(basic.status, 401)

  const ok = await get(host.handle, { authorization: 'Bearer test-token-123' })
  assert.equal(ok.status, 200)
  assert.equal(ok.json.plugin, 'dsh-skill-insight')
})

test('token 模式未配置 token：首次带 Bearer 时生成 ~/.dsh 风格的 0600 文件，并能用文件里的值通过', async () => {
  const root = path.join(TMP, 'generated')
  const host = await boot({ root, options: { config: { http: { requireToken: true } } } })
  const tokenFile = path.join(HOME, 'skill-insight', 'token')

  assert.equal(fs.existsSync(tokenFile), false, '没人请求前不该生成 token')

  const probe = await get(host.handle, { authorization: 'Bearer whatever' })
  assert.equal(probe.status, 401, '错误的 token 不该被接受')
  assert.ok(fs.existsSync(tokenFile), '应生成 token 文件')
  const token = fs.readFileSync(tokenFile, 'utf8').trim()
  assert.match(token, /^[0-9a-f]{64}$/)

  const ok = await get(host.handle, { authorization: `Bearer ${token}` })
  assert.equal(ok.status, 200)
})
