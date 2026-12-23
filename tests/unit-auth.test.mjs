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
import { API_PREFIX } from '../lib/index.js'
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

test('DSH 宿主准入：403 一律拒绝；401 只拦浏览器标记，本地 CLI 与 Bearer 兜底放行', async () => {
  const forbidden = await boot({
    root: path.join(TMP, 'host-403'),
    options: { connection: { requestRejection: () => 403 } },
  })
  const blocked = await get(forbidden.handle)
  assert.equal(blocked.status, 403, '宿主 403 必须无条件拒绝，即使 curl 没有浏览器头')
  assert.equal(blocked.json.error.code, 'forbidden')

  const unauthenticated = await boot({
    root: path.join(TMP, 'host-401'),
    options: { connection: { requestRejection: () => 401 } },
  })
  const cli = await get(unauthenticated.handle)
  assert.equal(cli.status, 200, '无浏览器标记的本地 CLI 仍走插件自己的 Origin/Bearer 规则')
  const browser = await get(unauthenticated.handle, { origin: 'http://127.0.0.1:3080' })
  assert.equal(browser.status, 401, '浏览器同源请求没有宿主会话 cookie 时必须 401')
  assert.equal(browser.json.error.code, 'unauthorized')
  const cookieOnly = await get(unauthenticated.handle, { cookie: 'dsh_session=stale' })
  assert.equal(cookieOnly.status, 401, '只有 cookie 的浏览器请求同样必须 401')

  const tokenHost = await boot({
    root: path.join(TMP, 'host-401-token'),
    options: {
      connection: { requestRejection: () => 401 },
      config: { http: { requireToken: true, token: '{{SECRET_a1b2c3d4}}' } },
    },
  })
  const tokenOk = await get(tokenHost.handle, {
    origin: 'http://127.0.0.1:3080',
    authorization: 'Bearer {{SECRET_a1b2c3d4}}',
  })
  assert.equal(tokenOk.status, 200, '显式插件 Bearer token 在 0.2.2 上作为宿主会话的兜底')
  const tokenBad = await get(tokenHost.handle, {
    origin: 'http://127.0.0.1:3080',
    authorization: 'Bearer nope',
  })
  assert.equal(tokenBad.status, 401)

  const gateThrows = await boot({
    root: path.join(TMP, 'host-throws'),
    options: { connection: { requestRejection: () => { throw new Error('host down') } } },
  })
  const failedClosed = await get(gateThrows.handle)
  assert.equal(failedClosed.status, 403, '宿主准入层抛错必须失败关闭')
})

test('DSH 0.3 宿主准入：admit() peer 放行，rejection 映射 401/403/503，异常失败关闭', async () => {
  const seen = []
  const peerHost = await boot({
    root: path.join(TMP, 'admit-peer'),
    options: {
      connection: {
        admit: (request) => {
          seen.push(request)
          return { peer: { principal: { kind: 'owner' } } }
        },
      },
    },
  })
  assert.equal(peerHost.handle.api.routes[0].auth, 'anonymous', '0.3 WebServer 必须先让请求进入插件自己的 admit() 分流')
  const admitted = await get(peerHost.handle)
  assert.equal(admitted.status, 200, 'admit() 返回 peer 时必须放行')
  assert.ok(seen.length > 0, 'admit() 必须被调用')
  assert.equal(typeof seen[0].headers, 'object')
  assert.equal(seen[0].method, 'GET')
  assert.equal(seen[0].url, `${API_PREFIX}/status`)

  const denied = await boot({
    root: path.join(TMP, 'admit-403'),
    options: { connection: { admit: () => ({ rejection: 403 }) } },
  })
  assert.equal((await get(denied.handle)).status, 403, '宿主 403 必须无条件拒绝')

  const unauthenticated = await boot({
    root: path.join(TMP, 'admit-401'),
    options: { connection: { admit: () => ({ rejection: 401 }) } },
  })
  assert.equal((await get(unauthenticated.handle)).status, 200, '本地 CLI 仍走插件自己的 Origin/Bearer 规则')
  const browser = await get(unauthenticated.handle, { origin: 'http://127.0.0.1:3080' })
  assert.equal(browser.status, 401, '浏览器同源请求没有宿主会话时必须 401')
  assert.equal(browser.json.error.code, 'unauthorized')
  const cookieOnly = await get(unauthenticated.handle, { cookie: 'dsh=1' })
  assert.equal(cookieOnly.status, 401, '只有 cookie 的浏览器请求同样必须 401')

  const unavailable = await boot({
    root: path.join(TMP, 'admit-503'),
    options: { connection: { admit: () => ({ rejection: 503 }) } },
  })
  const down = await get(unavailable.handle)
  assert.equal(down.status, 503, '宿主 503 必须原样上报，不能伪装成 403')
  assert.equal(down.json.error.code, 'auth_unavailable')

  const broken = await boot({
    root: path.join(TMP, 'admit-throws'),
    options: { connection: { admit: () => { throw new Error('host down') } } },
  })
  assert.equal((await get(broken.handle)).status, 403, 'admit() 抛错必须失败关闭')

  const malformed = await boot({
    root: path.join(TMP, 'admit-malformed'),
    options: { connection: { admit: () => ({}) } },
  })
  assert.equal((await get(malformed.handle)).status, 403, 'admit() 返回既非 peer 也非 rejection 时必须失败关闭')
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
  assert.equal(ok.json.plugin, 'dsh-skill-review')
})

test('token 模式未配置 token：首次带 Bearer 时生成 ~/.dsh 风格的 0600 文件，并能用文件里的值通过', async () => {
  const root = path.join(TMP, 'generated')
  const host = await boot({ root, options: { config: { http: { requireToken: true } } } })
  const tokenFile = path.join(HOME, 'skill-review', 'token')

  assert.equal(fs.existsSync(tokenFile), false, '没人请求前不该生成 token')

  const probe = await get(host.handle, { authorization: 'Bearer whatever' })
  assert.equal(probe.status, 401, '错误的 token 不该被接受')
  assert.ok(fs.existsSync(tokenFile), '应生成 token 文件')
  const token = fs.readFileSync(tokenFile, 'utf8').trim()
  assert.match(token, /^[0-9a-f]{64}$/)

  const ok = await get(host.handle, { authorization: `Bearer ${token}` })
  assert.equal(ok.status, 200)
})

test('B1 失败关闭：webServer.getOrigin 缺失、抛错或伪造 Host/X-Forwarded-Proto 一律 403', async () => {
  const hostMissing = await boot({ root: path.join(TMP, 'no-origin') })
  hostMissing.ctx.webServer.getOrigin = undefined
  const r1 = await get(hostMissing.handle, { origin: 'http://evil.example', host: 'evil.example' })
  assert.equal(r1.status, 403, '无 getOrigin 时绝不能回退 Host 放行')
  assert.equal(r1.json.error.code, 'forbidden')

  const hostThrows = await boot({ root: path.join(TMP, 'throw-origin') })
  hostThrows.ctx.webServer.getOrigin = () => { throw new Error('origin unavailable') }
  const r2 = await get(hostThrows.handle, { origin: 'http://evil.example', host: 'evil.example' })
  assert.equal(r2.status, 403, 'getOrigin 抛错时必须失败关闭返回 403')

  const r3 = await get(hostThrows.handle, {
    origin: 'https://evil.example',
    host: 'evil.example',
    'x-forwarded-proto': 'https',
  })
  assert.equal(r3.status, 403, '默认配置下伪造 X-Forwarded-Proto 必须 403')

  // 显式开启 http.trustForwardedOrigin 后才允许反代 Host/Proto
  const hostOptIn = await boot({
    root: path.join(TMP, 'opt-in-origin'),
    options: { config: { http: { trustForwardedOrigin: true } } },
  })
  hostOptIn.ctx.webServer.getOrigin = () => { throw new Error('proxied') }
  const r4 = await get(hostOptIn.handle, {
    origin: 'https://proxy.local',
    host: 'proxy.local',
    'x-forwarded-proto': 'https',
  })
  assert.equal(r4.status, 200)
})

test('token 文件不可写时返回 503 auth_unavailable 且响应体不回显绝对路径', async () => {
  const blockerPath = path.join(TMP, 'blocked-file')
  fs.writeFileSync(blockerPath, 'not-a-directory')
  const badTokenFile = path.join(blockerPath, 'nested', 'token')
  const host = await boot({
    root: path.join(TMP, 'token-fail'),
    options: { config: { http: { requireToken: true, tokenFile: badTokenFile } } },
  })
  const res = await get(host.handle, { authorization: 'Bearer any-token' })
  assert.equal(res.status, 503)
  assert.equal(res.json.error.code, 'auth_unavailable')
  assert.ok(!JSON.stringify(res.json).includes(TMP), '错误响应体绝不可泄漏本机绝对路径')
})
