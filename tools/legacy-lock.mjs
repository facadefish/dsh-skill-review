#!/usr/bin/env node
/**
 * 冻结旧版设计：`legacy/v0.2.1/` 的逐文件哈希锁。
 *
 * 这个目录是 **dsh 0.2.1 时代的插件设计与实现**，逐字节保留，供旧版用户安装，
 * 也是新版行为的对照基线。任何改动（哪怕只是格式化）都必须显式重算锁，并在
 * 提交说明里写清理由——不允许悄悄漂移。
 *
 * 用法：
 *   node tools/legacy-lock.mjs            校验（默认；不一致退出码 1）
 *   node tools/legacy-lock.mjs --write    重算并写回 `legacy/v0.2.1.lock.json`
 *   node tools/legacy-lock.mjs --list     列出文件与哈希
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const LOCK_SCHEMA = 1
const HERE = path.dirname(fileURLToPath(import.meta.url))
export const REPO_ROOT = path.resolve(HERE, '..')
export const LEGACY_DIR = path.join(REPO_ROOT, 'legacy', 'v0.2.1')
export const LOCK_FILE = path.join(REPO_ROOT, 'legacy', 'v0.2.1.lock.json')

/** 递归列出目录下的常规文件，返回相对 POSIX 路径（排序稳定）。 */
export function listFiles(root) {
  const out = []
  const walk = (dir, prefix) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true })
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name
      const abs = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(abs, rel)
      else if (entry.isFile()) out.push(rel)
    }
  }
  walk(root, '')
  return out
}

export function sha256File(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

/** 计算整棵树的锁（不读旧锁）。 */
export function computeLock(root = LEGACY_DIR) {
  const files = {}
  let bytes = 0
  for (const rel of listFiles(root)) {
    const abs = path.join(root, rel)
    files[rel] = sha256File(abs)
    bytes += fs.statSync(abs).size
  }
  return { schema: LOCK_SCHEMA, dir: 'legacy/v0.2.1', files, bytes, generatedAt: null }
}

/**
 * 校验冻结目录与锁是否一致。
 * @returns {{ ok: boolean, missing: string[], changed: string[], extra: string[], lock: object|null }}
 */
export function verifyLock(root = LEGACY_DIR, lockFile = LOCK_FILE) {
  if (!fs.existsSync(lockFile)) {
    return { ok: false, missing: [], changed: [], extra: [], lock: null, error: `lock file not found: ${lockFile}` }
  }
  const lock = JSON.parse(fs.readFileSync(lockFile, 'utf8'))
  const actual = computeLock(root)
  const expected = lock.files ?? {}
  const missing = Object.keys(expected).filter(rel => !(rel in actual.files))
  const extra = Object.keys(actual.files).filter(rel => !(rel in expected))
  const changed = Object.keys(expected).filter(rel => rel in actual.files && expected[rel] !== actual.files[rel])
  return { ok: missing.length === 0 && extra.length === 0 && changed.length === 0, missing, changed, extra, lock }
}

function main(argv) {
  const write = argv.includes('--write')
  const list = argv.includes('--list')
  if (write) {
    if (!fs.existsSync(LEGACY_DIR)) {
      console.error(`legacy dir not found: ${LEGACY_DIR}`)
      return 1
    }
    const lock = computeLock()
    lock.generatedAt = new Date().toISOString()
    fs.writeFileSync(LOCK_FILE, `${JSON.stringify(lock, null, 2)}\n`, 'utf8')
    console.log(`wrote ${path.relative(REPO_ROOT, LOCK_FILE)} (${Object.keys(lock.files).length} files, ${lock.bytes} bytes)`)
    return 0
  }
  if (list) {
    const lock = computeLock()
    for (const [rel, hash] of Object.entries(lock.files)) console.log(`${hash}  ${rel}`)
    return 0
  }
  const result = verifyLock()
  if (!result.lock) {
    console.error(result.error)
    return 1
  }
  if (!result.ok) {
    if (result.changed.length) console.error(`changed: ${result.changed.join(', ')}`)
    if (result.missing.length) console.error(`missing: ${result.missing.join(', ')}`)
    if (result.extra.length) console.error(`extra: ${result.extra.join(', ')}`)
    console.error('legacy/v0.2.1 是冻结目录：请还原改动；确需变更时跑 --write 并说明理由。')
    return 1
  }
  console.log(`legacy/v0.2.1 ok (${Object.keys(result.lock.files).length} files)`)
  return 0
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  process.exitCode = main(process.argv.slice(2))
}
