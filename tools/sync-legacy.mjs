#!/usr/bin/env node
/**
 * 从指定的 Git 提交重建 `legacy/v0.2.1/` 冻结快照。
 *
 *   node tools/sync-legacy.mjs --commit 404b907 --force
 *
 * 默认拒绝：`legacy/` 是逐字节冻结的旧版设计，只有明确要求升级旧版基线时才重建。
 * 重建后必须重算锁：本脚本会直接调用 `legacy-lock.mjs --write`。
 *
 * @module tools/sync-legacy
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { LEGACY_DIR, REPO_ROOT, verifyLock } from './legacy-lock.mjs'

/** 不随 legacy 快照发布的管理文件（nested AGENTS.md 会被宿主当工作区指令注入）。 */
const EXCLUDED = ['.github', '.gitattributes', '.gitignore', 'AGENTS.md', 'CONTRIBUTING.md', 'NOTES.md', 'REVIEW.md']

const README = `# legacy/v0.2.1 — 0.2.1 线冻结快照

本目录是 \`dsh-skill-review\` 在 **dsh 0.2.1 时代**的完整实现（插件 0.2.0），
用于给仍在 0.2.1 线的用户提供兼容版本。

- 来源：Git 提交 \`__COMMIT__\`（升级前的工作树）
- 适配宿主：dsh \`>=0.2.0-rc.2 <0.2.2\`
- **逐字节冻结**：不要改这里；新功能只进仓库根的 0.2.2 线。
- 完整性由 \`legacy/v0.2.1.lock.json\` + \`tests/guard-legacy.test.mjs\` 守卫。

安装：\`node install/run.mjs --dsh-version 0.2.1\`。
`

function fail(message) {
  console.error(`✖ ${message}`)
  process.exitCode = 1
  return 1
}

function main(argv) {
  const commitIndex = argv.indexOf('--commit')
  const commit = commitIndex === -1 ? null : argv[commitIndex + 1]
  const force = argv.includes('--force')
  if (!commit) return fail('需要 --commit <git 提交>（例如 node tools/sync-legacy.mjs --commit 404b907 --force）')

  if (fs.existsSync(LEGACY_DIR) && fs.readdirSync(LEGACY_DIR).length > 0 && !force) {
    return fail(`${LEGACY_DIR} 已存在且非空；冻结基线不允许静默覆盖，确需重建加 --force`)
  }

  const archive = spawnSync('git', ['archive', '--format=tar', commit], { cwd: REPO_ROOT, encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 })
  if (archive.status !== 0) return fail(`git archive ${commit} 失败：${archive.stderr?.toString() ?? ''}`)

  fs.rmSync(LEGACY_DIR, { recursive: true, force: true })
  fs.mkdirSync(LEGACY_DIR, { recursive: true })
  const untar = spawnSync('tar', ['-x', '-C', LEGACY_DIR], { input: archive.stdout, encoding: 'buffer' })
  if (untar.status !== 0) return fail(`解包失败：${untar.stderr?.toString() ?? ''}`)

  for (const entry of EXCLUDED) {
    fs.rmSync(path.join(LEGACY_DIR, entry), { recursive: true, force: true })
  }
  fs.writeFileSync(path.join(LEGACY_DIR, 'README.legacy.md'), README.replace('__COMMIT__', commit), 'utf8')

  const lock = spawnSync(process.execPath, [path.join(REPO_ROOT, 'tools', 'legacy-lock.mjs'), '--write'], { stdio: 'inherit' })
  if (lock.status !== 0) return fail('重算锁文件失败')

  const verify = verifyLock()
  if (!verify.ok) return fail(`重建后校验未通过：${verify.changed.concat(verify.missing, verify.extra).join(', ')}`)
  console.log(`✓ legacy 快照已重建（来源 ${commit}）`)
  return 0
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  process.exitCode = main(process.argv.slice(2))
}
