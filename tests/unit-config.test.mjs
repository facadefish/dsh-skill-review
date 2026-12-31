import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { DEFAULTS, PLUGIN_ID, PLUGIN_VERSION, SCHEMA_VERSION, layout, normalizeConfig, resolveDshHome } from '../lib/index.js'
import * as plugin from '../lib/index.js'

const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

test('插件身份与默认值', () => {
  assert.equal(PLUGIN_ID, 'dsh-skill-review')
  assert.equal(PLUGIN_VERSION, '1.2.0')
  assert.equal(SCHEMA_VERSION, 7)
  assert.equal(DEFAULTS.capture.enabled, true)
  assert.equal('ai' in DEFAULTS, false)
  assert.equal(DEFAULTS.index.autoRefresh, true)
  assert.equal(DEFAULTS.agentTool.enabled, false)
  assert.equal(DEFAULTS.ui.showRightSidebarTab, true)
})

test('入口导出 DSH Cordis 认识的 Standard Schema Config', () => {
  const schema = plugin.Config
  assert.equal(schema?.['~standard']?.version, 1)
  const result = schema['~standard'].validate({ capture: { enabled: 'off' } })
  assert.equal(result.issues, undefined)
  assert.equal(result.value.capture.enabled, false)
  assert.equal(result.value.index.autoRefresh, true)
})

test('$DSH_HOME 优先，否则 ~/.dsh', () => {
  assert.equal(resolveDshHome({ DSH_HOME: 'C:\\dsh-home' }, 'C:\\Users\\x'), path.resolve('C:\\dsh-home'))
  assert.equal(resolveDshHome({}, 'C:\\Users\\x'), path.join('C:\\Users\\x', '.dsh'))
  assert.equal(resolveDshHome({ DSH_HOME: '   ' }, 'C:\\Users\\x'), path.join('C:\\Users\\x', '.dsh'))
})

test('空配置落到 $DSH_HOME 下的固定位置', () => {
  const config = normalizeConfig({}, { env: { DSH_HOME: 'C:\\dsh' }, home: 'C:\\Users\\x', cwd: 'C:\\work' })
  assert.equal(config.dshHome, path.resolve('C:\\dsh'))
  assert.equal(config.dataDir, path.join(path.resolve('C:\\dsh'), 'skill-review'))
  assert.equal(config.sessionsRoot, path.join(path.resolve('C:\\dsh'), 'sessions'))
  assert.equal(config.capture.enabled, true)
  assert.equal('ai' in config, false)
  assert.equal(config.index.autoRefresh, true)
  assert.equal(config.index.maxSessions, 5000)
  assert.equal(config.agentTool.enabled, false)
  const fallback = normalizeConfig({}, { env: {}, home: 'C:\\Users\\x', cwd: 'C:\\work' })
  assert.equal(fallback.dataDir, path.join('C:\\Users\\x', '.dsh', 'skill-review'))
})

test('dataDir / sessionsRoot 可覆盖；相对路径按 cwd 解析', () => {
  const cwd = path.resolve(path.sep, 'work')
  const sessionsRoot = path.resolve(cwd, '..', 'logs', 'sessions')
  const config = normalizeConfig(
    { dataDir: '.tmp/dev-data', sessionsRoot },
    { env: {}, home: path.resolve(path.sep, 'home', 'x'), cwd },
  )
  assert.equal(config.dataDir, path.resolve(cwd, '.tmp/dev-data'))
  assert.equal(config.sessionsRoot, sessionsRoot)
})

test('布尔宽容：字符串/数字都认，垃圾回默认', () => {
  const cases = [
    [{ capture: { enabled: 'false' } }, false],
    [{ capture: { enabled: 'off' } }, false],
    [{ capture: { enabled: 0 } }, false],
    [{ capture: { enabled: '0' } }, false],
    [{ capture: { enabled: 'true' } }, true],
    [{ capture: { enabled: 'on' } }, true],
    [{ capture: { enabled: 1 } }, true],
    [{ capture: { enabled: '随便' } }, true],
    [{ capture: {} }, true],
  ]
  for (const [raw, expected] of cases) {
    const config = normalizeConfig(raw, { env: {}, home: 'C:\\Users\\x', cwd: 'C:\\work' })
    assert.equal(config.capture.enabled, expected, JSON.stringify(raw))
  }
})

test('未知字段丢弃；非对象回默认', () => {
  const config = normalizeConfig(
    { 未知字段: 1, capture: 'not-an-object' },
    { env: {}, home: 'C:\\Users\\x', cwd: 'C:\\work' },
  )
  assert.equal(config.capture.enabled, true)
  assert.ok(!('未知字段' in config))

  for (const raw of [null, undefined, 42, 'x', []]) {
    const fallback = normalizeConfig(raw, { env: {}, home: 'C:\\Users\\x', cwd: 'C:\\work' })
    assert.equal(fallback.capture.enabled, true)
    assert.equal('ai' in fallback, false)
  }
})

test('index.maxSessions 只认正数', () => {
  const cwd = 'C:\\work'
  const opts = { env: {}, home: 'C:\\Users\\x', cwd }
  assert.equal(normalizeConfig({ index: { maxSessions: 12 } }, opts).index.maxSessions, 12)
  assert.equal(normalizeConfig({ index: { maxSessions: 12.9 } }, opts).index.maxSessions, 12)
  assert.equal(normalizeConfig({ index: { maxSessions: 0 } }, opts).index.maxSessions, 5000)
  assert.equal(normalizeConfig({ index: { maxSessions: -3 } }, opts).index.maxSessions, 5000)
  assert.equal(normalizeConfig({ index: { maxSessions: '20' } }, opts).index.maxSessions, 20)
  assert.equal(normalizeConfig({ index: { autoRefresh: 'off' } }, opts).index.autoRefresh, false)
})

test('layout 包含 SQLite 索引库与采集目录', () => {
  const dataDir = path.resolve('C:\\data\\skill-review')
  const lay = layout(dataDir)
  assert.equal(lay.root, dataDir)
  assert.equal(lay.db, path.join(dataDir, 'index.sqlite'))
  assert.equal(lay.capture, path.join(dataDir, 'capture'))
  assert.equal(lay.token, path.join(dataDir, 'token'))
})

test('1.2.0 公开包清单与 DSH 0.2.2 / 0.2.3 / 0.3 / 0.4 兼容声明', () => {
  assert.equal(pkg.version, '1.2.0')
  assert.equal(pkg.private, undefined)
  assert.equal(pkg.publishConfig?.access, 'public')
  assert.equal(pkg.dsh?.manifestVersion, 1)
  assert.equal(pkg.dsh?.compatibility?.dshReleases, undefined, '不声明宿主不读取的假字段 dshReleases')
  assert.equal(pkg.engines.dsh, '>=0.2.2-rc.1 <0.5.0-0', 'engines.dsh 覆盖 0.2.2/0.2.3/0.3.x/0.4.x，不覆盖 0.5 线')
  assert.deepEqual(pkg.dsh?.client?.inject, ['@deepseek-ai/dsh-client-ui-slots', '@deepseek-ai/dsh-client-locale'])
  assert.equal(pkg.exports['./icon'], './icon.svg')
  assert.equal(pkg.exports['./locale/*.json'], './locale/*.json')
  assert.equal(pkg.bin['dsh-skill-review'], './lib/cli.js')
})
