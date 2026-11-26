/**
 * 纯函数单测：配置归一化（零依赖手写，替代 schemastery）。
 * 运行：node --test --test-isolation=none test/unit-config.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { DEFAULTS, PLUGIN_ID, PLUGIN_VERSION, SCHEMA_VERSION, layout, normalizeConfig, resolveDshHome } from '../src/lib/config.js'

const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

test('PLC 身份与默认值就这几个', () => {
  assert.equal(PLUGIN_ID, 'dsh-skill-review')
  assert.equal(PLUGIN_VERSION, '0.3.0')
  assert.equal(SCHEMA_VERSION, 3)
  assert.deepEqual(DEFAULTS.capture, { enabled: true })
  // 观察器没有 AI 配置：删掉一个从没接通的开关，比留着一个假开关更诚实。
  assert.equal('ai' in DEFAULTS, false)
  assert.equal(DEFAULTS.index.autoRefresh, true)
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
  assert.deepEqual(config.capture, { enabled: true })
  assert.equal('ai' in config, false)
  assert.equal(config.index.autoRefresh, true)
  assert.equal(config.index.maxSessions, 5000)
  // 没有 DSH_HOME 时用 home/.dsh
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

test('ai 开关与模型名；未知字段丢弃；非对象回默认', () => {
  const config = normalizeConfig(
    { 未知字段: 1, capture: 'not-an-object' },
    { env: {}, home: 'C:\\Users\\x', cwd: 'C:\\work' },
  )
  assert.deepEqual(config.capture, { enabled: true })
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
  assert.equal(normalizeConfig({ index: { maxSessions: '20' } }, opts).index.maxSessions, 5000)
  assert.equal(normalizeConfig({ index: { autoRefresh: 'off' } }, opts).index.autoRefresh, false)
})

test('layout 是数据目录内的固定六处', () => {
  const dataDir = path.resolve('C:\\data\\skill-review')
  assert.deepEqual(layout(dataDir), {
    root: dataDir,
    meta: path.join(dataDir, '_meta.json'),
    manifest: path.join(dataDir, 'manifest.json'),
    sessions: path.join(dataDir, 'sessions'),
    capture: path.join(dataDir, 'capture'),
  })
})

test('0.3.0 只保留观察器配置和单宿主范围', () => {
  const config = normalizeConfig({}, { env: {}, home: '/home/example', cwd: '/work' })
  assert.equal(SCHEMA_VERSION, 3)
  assert.equal('ai' in config, false)
  assert.equal('cacheAi' in layout(config.dataDir), false)
  assert.equal(pkg.version, '0.3.0')
  assert.equal(pkg.engines.dsh, '>=0.2.1-rc.2 <0.3.0')
  // 双版本分发包的入口一并撤掉：仓库里只剩一条代码线。
  assert.equal(pkg.scripts['legacy:sync'], undefined)
  assert.equal(pkg.scripts['dist:build'], undefined)
})
