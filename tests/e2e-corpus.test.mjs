/**
 * 合成语料 e2e：真 indexer 跑 `test/fixtures/corpus/`，把七项汇总与每会话
 * 十五个字段全部写死。
 *
 * 为什么不用 `boot()`：这里要证明「DSH_HOME 指到 .tmp 也能跑」——不显式传
 * dataDir，让插件自己从 DSH_HOME 推出来。任何一处偷偷写回真实 `~/.dsh`，
 * 这个用例都会把数据目录断言打红。
 *
 * 语料由 `test/helpers/make-corpus.mjs` 生成（每份 3 帧），内容全是合成值。
 */
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { apply } from '../lib/index.js'
import { readSessionLog, listSessionLogs, republishCount, effectiveCatalogEntries } from '../lib/core.js'
import { makeCtx, fakeSkills } from './helpers/host-harness.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const TMP = path.resolve('.tmp', path.basename(fileURLToPath(import.meta.url), '.test.mjs'))
const CORPUS = path.join(HERE, 'fixtures', 'corpus')
const HOME = path.join(TMP, 'dshhome')

let handle
const savedHome = process.env.DSH_HOME

before(async () => {
  fs.rmSync(TMP, { recursive: true, force: true })
  process.env.DSH_HOME = HOME
  const env = makeCtx({ skills: fakeSkills() })
  handle = apply(env.ctx, {
    sessionsRoot: CORPUS,
    capture: { enabled: true },
    ai: { enabled: false },
    index: { autoRefresh: false },
  })
  await handle.indexer.waitForIdle()
})

after(() => {
  handle?.stop?.()
  if (savedHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = savedHome
})

const expected = {
  'session-syn-0001': {
    events: 8, turns: 2, catalogMessages: 2, catalogChars: 182,
    loads: 1, userLoads: 0, completed: 1, failures: 0, duplicates: 0, outsideCatalogLoads: 0,
    changes: 1, loadedOnlyInCatalog: ['alpha'], neverLoaded: ['beta', 'gamma'], loadNames: ['alpha'],
  },
  'session-syn-0002': {
    events: 9, turns: 1, catalogMessages: 1, catalogChars: 72,
    loads: 2, userLoads: 0, completed: 2, failures: 0, duplicates: 1, outsideCatalogLoads: 0,
    changes: 0, loadedOnlyInCatalog: ['alpha'], neverLoaded: ['beta'], loadNames: ['alpha'],
  },
  'session-syn-0003': {
    events: 6, turns: 1, catalogMessages: 1, catalogChars: 56,
    loads: 1, userLoads: 0, completed: 1, failures: 1, duplicates: 0, outsideCatalogLoads: 0,
    changes: 0, loadedOnlyInCatalog: ['gamma'], neverLoaded: [], loadNames: ['gamma'],
  },
  'session-syn-0004': {
    events: 6, turns: 1, catalogMessages: 1, catalogChars: 76,
    loads: 0, userLoads: 0, completed: 0, failures: 0, duplicates: 0, outsideCatalogLoads: 0,
    changes: 0, loadedOnlyInCatalog: [], neverLoaded: ['delta', 'epsilon'], loadNames: [],
  },
}

const ids = Object.keys(expected)

test('语料每份都是 3 帧 zstd（证明索引器逐帧解压，而不是只解第一帧）', () => {
  const logs = listSessionLogs(CORPUS)
  assert.equal(logs.length, ids.length)
  for (const log of logs) {
    const read = readSessionLog(log.file)
    assert.equal(read.error, null)
    assert.equal(read.frames, 3, `${log.file} 应该是 3 帧`)
    assert.equal(read.failedFrames, 0)
  }
})

test('数据目录来自 DSH_HOME，落在 .tmp 而不是真实 ~/.dsh', () => {
  assert.equal(handle.config.dshHome, HOME)
  assert.equal(handle.config.dataDir, path.join(HOME, 'skill-review'))
  assert.ok(handle.config.dataDir.startsWith(TMP), `dataDir=${handle.config.dataDir}`)
  assert.ok(fs.existsSync(path.join(HOME, 'skill-review')))
})

test('每个会话的十四个字段与写死的期望一致（全部 10 个 counts + 哈希变更 + 有效目录）', () => {
  const manifest = handle.indexer.getManifest()
  assert.equal(manifest.totals.sessions, ids.length)
  for (const id of ids) {
    const record = handle.indexer.getSession(id)
    assert.ok(record, `缺少会话 ${id}`)
    const want = expected[id]

    const counts = {
      events: record.counts.events,
      turns: record.counts.turns,
      catalogMessages: record.counts.catalogMessages,
      catalogChars: record.counts.catalogChars,
      loads: record.counts.loads,
      userLoads: record.counts.userLoads,
      completed: record.counts.completed,
      failures: record.counts.failures,
      duplicates: record.counts.duplicates,
      outsideCatalogLoads: record.counts.outsideCatalogLoads,
    }
    for (const [field, value] of Object.entries(counts)) {
      assert.equal(value, want[field], `${id} 的 ${field}`)
    }

    assert.equal(republishCount(record.catalogs), want.changes, `${id} 的目录哈希变化数`)

    const loaded = new Set([...record.loads.map(row => row.name), ...record.invocations.map(row => row.name)])
    const effectiveEntries = effectiveCatalogEntries(record.catalogs)?.entries.map(entry => entry.name) ?? []
    assert.deepEqual(effectiveEntries.filter(name => loaded.has(name)), want.loadedOnlyInCatalog, `${id} 的 loadedOnlyInCatalog`)
    assert.deepEqual(effectiveEntries.filter(name => !loaded.has(name)), want.neverLoaded, `${id} 的 neverLoaded`)
    assert.deepEqual([...loaded].sort(), [...want.loadNames].sort(), `${id} 的 loadNames`)
  }
})

test('六项汇总与写死的期望一致', () => {
  const records = ids.map(id => handle.indexer.getSession(id))
  const totals = {
    sessionsWithSkillActivity: records.filter(row => row.counts.catalogMessages > 0 || row.counts.loads > 0 || row.counts.userLoads > 0).length,
    totalCatalogMessages: records.reduce((sum, row) => sum + row.counts.catalogMessages, 0),
    totalCatalogChars: records.reduce((sum, row) => sum + row.counts.catalogChars, 0),
    totalModelLoads: records.reduce((sum, row) => sum + row.counts.loads, 0),
    totalUserLoads: records.reduce((sum, row) => sum + row.counts.userLoads, 0),
    totalFailures: records.reduce((sum, row) => sum + row.counts.failures, 0),
  }
  assert.deepEqual(totals, {
    sessionsWithSkillActivity: 4,
    totalCatalogMessages: 5,
    totalCatalogChars: 386,
    totalModelLoads: 4,
    totalUserLoads: 0,
    totalFailures: 1,
  })
})
