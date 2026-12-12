/**
 * 旧数据目录接管：v0.2.0 换了默认目录，老用户升级后历史不能凭空消失。
 *
 * 这里用真实文件系统（只写 `.tmp/unit-datadir`）：要证明的是「复制 + rename
 * 原子落位、旧目录保留、失败回退」这类行为，纯内存桩反而证明不了。
 * 最后一条用例真调 `apply()`，确认入口把 `config.dataDir` 接上了。
 *
 * 运行：node --test tests/unit-datadir.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { apply } from '../lib/index.js'
import { defaultDataDir } from '../lib/index.js'
import { adoptLegacyDataDir, LEGACY_DATA_DIR_NAME } from '../lib/index.js'
import { makeCtx } from './helpers/host-harness.mjs'

const TEST_ROOT = path.resolve('.tmp/unit-datadir')
const DSH_HOME = path.join(TEST_ROOT, 'home')
const NEW_DIR = defaultDataDir(DSH_HOME)
const LEGACY_DIR = path.join(DSH_HOME, LEGACY_DATA_DIR_NAME)

function reset() {
  fs.rmSync(TEST_ROOT, { recursive: true, force: true })
  fs.mkdirSync(DSH_HOME, { recursive: true })
}

/** 造一份「旧版留下的」数据目录：有 meta、有索引、有采集。 */
function seedLegacy() {
  fs.mkdirSync(path.join(LEGACY_DIR, 'sessions'), { recursive: true })
  fs.mkdirSync(path.join(LEGACY_DIR, 'capture'), { recursive: true })
  fs.writeFileSync(path.join(LEGACY_DIR, '_meta.json'), '{"schema":1}')
  fs.writeFileSync(path.join(LEGACY_DIR, 'sessions', 'session-a.json'), '{"id":"a"}')
  fs.writeFileSync(path.join(LEGACY_DIR, 'capture', 'session-a.jsonl'), '{"seq":1}\n')
}

const exists = (target) => fs.existsSync(target)

test('新目录不存在、旧目录存在：仅复制现役产物，跳过废弃旧缓存，旧目录完整保留', () => {
  reset()
  seedLegacy()
  const result = adoptLegacyDataDir({ dataDir: NEW_DIR, dshHome: DSH_HOME })
  assert.equal(result.migrated, true)
  assert.equal(result.dataDir, NEW_DIR)
  assert.equal(result.warning, null, '成功的迁移不该带 warning')
  assert.deepEqual(fs.readdirSync(NEW_DIR).sort(), ['_meta.json', 'capture'])
  assert.equal(fs.readFileSync(path.join(NEW_DIR, 'capture', 'session-a.jsonl'), 'utf8'), '{"seq":1}\n')
  assert.equal(exists(path.join(NEW_DIR, 'sessions')), false, '新版不读取旧 sessions/ JSON 缓存，不应同步复制阻塞启动')
  assert.equal(exists(path.join(LEGACY_DIR, 'sessions', 'session-a.json')), true, '旧目录必须原样留着当备份')
  assert.equal(exists(`${NEW_DIR}.migrating`), false, '暂存目录不该残留')
})

test('新目录已存在：以新目录为准，不与旧目录合并', () => {
  reset()
  seedLegacy()
  fs.mkdirSync(path.join(NEW_DIR, 'sessions'), { recursive: true })
  fs.writeFileSync(path.join(NEW_DIR, 'sessions', 'new-only.json'), '{"id":"new"}')
  const result = adoptLegacyDataDir({ dataDir: NEW_DIR, dshHome: DSH_HOME })
  assert.equal(result.migrated, false)
  assert.equal(result.dataDir, NEW_DIR)
  assert.deepEqual(fs.readdirSync(path.join(NEW_DIR, 'sessions')), ['new-only.json'], '旧会话不该被并进来')
  assert.equal(exists(path.join(NEW_DIR, 'capture')), false)
  assert.equal(exists(path.join(LEGACY_DIR, 'sessions', 'session-a.json')), true)
})

test('复制失败：删暂存、回退用旧目录并给出 warning', () => {
  reset()
  seedLegacy()
  const failingFs = {
    existsSync: fs.existsSync,
    mkdirSync: fs.mkdirSync,
    rmSync: fs.rmSync,
    renameSync: fs.renameSync,
    cpSync() {
      const error = new Error('no space left on device')
      error.code = 'ENOSPC'
      throw error
    },
  }
  const result = adoptLegacyDataDir({ dataDir: NEW_DIR, dshHome: DSH_HOME, fsImpl: failingFs })
  assert.equal(result.migrated, false)
  assert.equal(result.dataDir, LEGACY_DIR, '回退后读写必须还落在有数据的目录')
  assert.match(result.warning, /ENOSPC/)
  assert.equal(exists(NEW_DIR), false)
  assert.equal(exists(`${NEW_DIR}.migrating`), false)
})

test('自定义 dataDir：完全不动，即使旧目录存在', () => {
  reset()
  seedLegacy()
  const custom = path.join(TEST_ROOT, 'custom-data')
  const result = adoptLegacyDataDir({ dataDir: custom, dshHome: DSH_HOME })
  assert.deepEqual(result, { dataDir: custom, legacyDir: null, migrated: false, warning: null })
  assert.equal(exists(custom), false, '不该替用户建目录')
  assert.equal(exists(path.join(LEGACY_DIR, '_meta.json')), true, '也不该碰旧目录')
})

test('两边都不存在：原样返回，由调用方建空目录', () => {
  reset()
  const result = adoptLegacyDataDir({ dataDir: NEW_DIR, dshHome: DSH_HOME })
  assert.equal(result.dataDir, NEW_DIR)
  assert.equal(result.migrated, false)
  assert.equal(result.warning, null)
  // legacyDir 只报告「看过的旧目录」，不代表它存在。
  assert.equal(result.legacyDir, LEGACY_DIR)
  assert.equal(exists(NEW_DIR), false)
})

test('apply() 在默认目录场景下真接管旧目录（入口接线）', async () => {
  reset()
  seedLegacy()
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = DSH_HOME
  const env = makeCtx({})
  try {
    const handle = apply(env.ctx, {
      sessionsRoot: path.join(DSH_HOME, 'sessions'),
      index: { autoRefresh: false },
    })
    await handle.indexer.waitForIdle()
    assert.equal(handle.config.dataDir, NEW_DIR, '入口应把 config.dataDir 换成接管后的目录')
    assert.equal(handle.paths.root, NEW_DIR)
    assert.equal(fs.existsSync(path.join(NEW_DIR, '_meta.json')), true)
    assert.ok(
      env.infos.some((line) => line.includes('adopted the legacy data directory')),
      `宿主日志里应有接管记录，实际：${env.infos.join(' | ')}`,
    )
    handle.stop()
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
  }
})
