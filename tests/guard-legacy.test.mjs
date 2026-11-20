/**
 * 冻结守卫：`legacy/v0.2.1/` 是旧版设计的逐字节快照，任何改动都必须显式重算锁。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { LEGACY_DIR, LOCK_FILE, computeLock, verifyLock } from '../tools/legacy-lock.mjs'

test('legacy/v0.2.1 与锁文件一致（无改动、无缺失、无新增）', () => {
  const result = verifyLock()
  assert.ok(result.lock, '缺少 legacy/v0.2.1.lock.json，先跑 node tools/legacy-lock.mjs --write')
  assert.deepEqual(
    { changed: result.changed, missing: result.missing, extra: result.extra },
    { changed: [], missing: [], extra: [] },
    'legacy/v0.2.1 被改动：请还原；确需变更时跑 node tools/legacy-lock.mjs --write 并说明理由',
  )
  assert.equal(result.ok, true)
})

test('legacy 快照是完整的 0.2.1 线插件（源码 + 清单 + 补丁）', () => {
  for (const rel of [
    'package.json',
    'cordis.patch.yml',
    'src/index.js',
    'src/client.js',
    'src/lib/api.js',
    'src/lib/capture.js',
    'src/lib/config.js',
    'src/lib/indexer.js',
    'src/lib/registry.js',
    'src/lib/parse.js',
    'src/lib/summarize.js',
  ]) {
    assert.ok(fs.existsSync(path.join(LEGACY_DIR, rel)), `缺少 ${rel}`)
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(LEGACY_DIR, 'package.json'), 'utf8'))
  assert.equal(pkg.name, 'dsh-skill-review')
  assert.equal(pkg.version, '0.2.0')
  assert.equal(pkg.engines.dsh, '>=0.2.0-rc.2')
  assert.equal(pkg.private, true)
})

test('锁文件覆盖 legacy 目录的每一个文件，且不互相包含', () => {
  const lock = JSON.parse(fs.readFileSync(LOCK_FILE, 'utf8'))
  const actual = computeLock()
  assert.deepEqual(Object.keys(lock.files).sort(), Object.keys(actual.files).sort())
  assert.equal(lock.dir, 'legacy/v0.2.1')
  assert.equal(lock.schema, 1)
})
