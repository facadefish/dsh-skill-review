/**
 * 纯函数单测：配置归一化（零依赖手写，替代 schemastery）。
 * 运行：node --test --test-isolation=none test/unit-config.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { DEFAULTS, PLUGIN_ID, PLUGIN_VERSION, SCHEMA_VERSION, layout, normalizeConfig, resolveDshHome } from '../src/lib/config.js'

test('PLC 身份与默认值就这几个', () => {
  assert.equal(PLUGIN_ID, 'dsh-skill-review')
  assert.equal(PLUGIN_VERSION, '0.2.0')
  assert.equal(SCHEMA_VERSION, 2)
  assert.deepEqual(DEFAULTS.capture, { enabled: true })
  assert.deepEqual(DEFAULTS.ai, { enabled: false, model: '' })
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
  assert.deepEqual(config.ai, { enabled: false, model: '' })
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
    { ai: { enabled: true, model: ' some-model ' }, 未知字段: 1, capture: 'not-an-object' },
    { env: {}, home: 'C:\\Users\\x', cwd: 'C:\\work' },
  )
  assert.deepEqual(config.ai, { enabled: true, model: 'some-model' })
  assert.deepEqual(config.capture, { enabled: true })
  assert.ok(!('未知字段' in config))

  for (const raw of [null, undefined, 42, 'x', []]) {
    const fallback = normalizeConfig(raw, { env: {}, home: 'C:\\Users\\x', cwd: 'C:\\work' })
    assert.equal(fallback.capture.enabled, true)
    assert.equal(fallback.ai.enabled, false)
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

test('layout 是数据目录内的固定七处', () => {
  const dataDir = path.resolve('C:\\data\\skill-review')
  assert.deepEqual(layout(dataDir), {
    root: dataDir,
    meta: path.join(dataDir, '_meta.json'),
    manifest: path.join(dataDir, 'manifest.json'),
    sessions: path.join(dataDir, 'sessions'),
    capture: path.join(dataDir, 'capture'),
    captureRegistry: path.join(dataDir, 'capture', 'registry'),
    cacheAi: path.join(dataDir, 'cache', 'ai'),
  })
})
