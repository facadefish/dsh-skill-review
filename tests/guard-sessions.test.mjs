/**
 * 会话日志只读守卫：证明插件从来不往 `~/.dsh` 里写东西。
 *
 * 做法不是「前后比对目录」（宿主正在写日志，会误判），而是把 fs 的写入口全部
 * 装上探针，真跑一次对**真实** `~/.dsh/sessions` 的全量索引，然后断言：
 *   1. 索引确实读到了真日志（会话数、有技能活动的会话数都 > 0）；
 *   2. 所有写操作落点都在这次测试自己的 `.tmp/guard-sessions` 里，没有一处落在 `~/.dsh`。
 *
 * 运行：node --test --test-isolation=none test/guard-sessions.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { boot, call } from './helpers/host-harness.mjs'

const REAL_SESSIONS = path.join(os.homedir(), '.dsh', 'sessions')
const DSH_HOME = path.join(os.homedir(), '.dsh')
const TEST_ROOT = path.resolve('.tmp/guard-sessions')

const SYNC_WRITES = [
  'writeFileSync', 'appendFileSync', 'mkdirSync', 'rmSync', 'rmdirSync',
  'unlinkSync', 'renameSync', 'copyFileSync', 'truncateSync', 'createWriteStream',
]
const ASYNC_WRITES = [
  'writeFile', 'appendFile', 'mkdir', 'rm', 'rmdir', 'unlink', 'rename', 'copyFile', 'truncate',
]

/** 给 fs 的写入口装探针；返回记录与还原函数。 */
function installWriteSpy() {
  const writes = []
  const originals = []
  const record = (api, target) => {
    if (typeof target === 'string') writes.push({ api, target: path.resolve(target) })
  }
  const patch = (object, name, wrap) => {
    const original = object[name]
    assert.equal(typeof original, 'function', `fs.${name} 不存在，探针列表过期了`)
    originals.push([object, name, original])
    object[name] = wrap(original)
  }
  for (const name of SYNC_WRITES) {
    patch(fs, name, (original) => (target, ...rest) => {
      record(`fs.${name}`, target)
      return original.call(fs, target, ...rest)
    })
  }
  patch(fs, 'openSync', (original) => (target, flags, ...rest) => {
    if (typeof flags === 'string' && /[wa+]/.test(flags)) record('fs.openSync', target)
    return original.call(fs, target, flags, ...rest)
  })
  for (const name of ASYNC_WRITES) {
    patch(fsp, name, (original) => (target, ...rest) => {
      record(`fs.promises.${name}`, target)
      return original.call(fsp, target, ...rest)
    })
  }
  return {
    writes,
    restore() {
      for (const [object, name, original] of originals) object[name] = original
    },
  }
}

const isInside = (parent, target) => {
  const relative = path.relative(parent, target)
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
}

test('全量索引真日志时不往 ~/.dsh 写任何东西', async (t) => {
  if (!fs.existsSync(REAL_SESSIONS)) {
    t.skip(`CI/新机器没有真实会话目录（${REAL_SESSIONS}），无法证明只读；本机跑才有意义`)
    return
  }
  assert.ok(fs.existsSync(REAL_SESSIONS), `找不到真实会话目录：${REAL_SESSIONS}`)
  assert.equal(fsp, fs.promises, 'fs.promises 与 node:fs/promises 不是同一个对象，探针会漏')

  const spy = installWriteSpy()
  t.after(() => spy.restore())

  const host = await boot({ root: '.tmp/guard-sessions', options: { config: { sessionsRoot: REAL_SESSIONS } } })
  t.after(() => host.handle.stop())

  assert.equal(host.handle.config.sessionsRoot, REAL_SESSIONS, '索引应指向真实会话目录')
  const manifest = host.handle.indexer.getManifest()
  assert.ok(manifest, '索引没有产出 manifest')
  assert.ok(manifest.totals.sessions > 100, `应读到上百个真实会话，实际 ${manifest.totals.sessions}`)

  const overview = (await call(host.handle, { url: '/api/dsh-skill-review/overview' })).json
  assert.ok(overview.kpis.sessionsWithSkillActivity >= 40,
    `有技能活动的会话数应 >= 40（实测 48），实际 ${overview.kpis.sessionsWithSkillActivity}`)
  assert.ok(overview.totals.chars > 100000, `目录字符数应上万，实际 ${overview.totals.chars}`)

  // 写探针：至少写过（不然是空跑），且一次都没写进 ~/.dsh
  assert.ok(spy.writes.length > 0, '探针没有记录到任何写入，索引可能没跑')
  assert.ok(spy.writes.every((entry) => isInside(TEST_ROOT, entry.target)),
    `出现测试目录以外的写入：${spy.writes.filter((entry) => !isInside(TEST_ROOT, entry.target)).map((entry) => `${entry.api} -> ${entry.target}`).join('; ')}`)
  assert.deepEqual(spy.writes.filter((entry) => isInside(DSH_HOME, entry.target)), [],
    '插件往 ~/.dsh 写了东西')

  // 索引产物确实落在测试目录（SQLite 派生索引）
  assert.ok(fs.existsSync(path.join(TEST_ROOT, 'data', 'index.sqlite')), '索引产物应落在测试目录')
})

test('只读打开：真实日志目录的所有权没有被插件动过', async (t) => {
  if (!fs.existsSync(REAL_SESSIONS)) {
    t.skip(`CI/新机器没有真实会话目录（${REAL_SESSIONS}），跳过只读检查`)
    return
  }
  const before = fs.statSync(REAL_SESSIONS)
  const host = await boot({ root: '.tmp/guard-sessions-2', options: { config: { sessionsRoot: REAL_SESSIONS } } })
  t.after(() => host.handle.stop())
  const after = fs.statSync(REAL_SESSIONS)
  assert.equal(after.mtimeMs, before.mtimeMs, '插件不该改动真实会话目录本身')
  assert.equal(isInside(path.resolve('.tmp'), host.handle.paths.capture), true, '采集目录必须在工作区 .tmp 里')
})
