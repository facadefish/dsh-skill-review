#!/usr/bin/env node
/**
 * 构建分发产物：把两个版本的插件分别打成 tarball。
 *
 *   node install/build.mjs            # 构建 dist/dsh-0.2.1 与 dist/dsh-0.2.2
 *   node install/build.mjs --check    # 只校验产物是否齐全（不构建）
 *
 * 用 `npm pack`（不是 `npm publish`——本包 private，永不发布）。
 *
 * @module install/build
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { DEFAULT_MATRIX_FILE, loadMatrix, verifyTarget } from './select.mjs'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export function artifactPath(target) {
  return path.resolve(REPO_ROOT, target.artifact)
}

/**
 * 解析 npm CLI 的 JS 入口：Direct 用 node 执行，避免 Windows 上
 * `spawnSync('npm.cmd')` 因 Node 的 .cmd 安全策略返回 EINVAL（status=null）。
 */
export function resolveNpmCli() {
  const fromEnv = process.env.npm_execpath
  if (fromEnv && /\.js$/i.test(fromEnv) && fs.existsSync(fromEnv)) return fromEnv
  const bundled = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js')
  if (fs.existsSync(bundled)) return bundled
  return null
}

function buildTarget(target) {
  const sourceDir = path.resolve(REPO_ROOT, target.source)
  const outDir = path.dirname(artifactPath(target))
  fs.mkdirSync(outDir, { recursive: true })
  const npmCli = resolveNpmCli()
  const command = npmCli ? process.execPath : process.platform === 'win32' ? 'npm.cmd' : 'npm'
  const args = npmCli
    ? [npmCli, 'pack', '--pack-destination', outDir, '--json']
    : ['pack', '--pack-destination', outDir, '--json']
  const result = spawnSync(command, args, {
    cwd: sourceDir,
    encoding: 'utf8',
    windowsHide: true,
    shell: !npmCli && process.platform === 'win32',
  })
  if (result.status !== 0) {
    const detail = result.error?.message || result.stderr || result.stdout || `status=${result.status}`
    throw new Error(`npm pack 失败（${target.source}）：${detail}`)
  }
  const packed = JSON.parse(result.stdout.trim())[0]
  const produced = path.join(outDir, packed.filename)
  const wanted = artifactPath(target)
  if (path.resolve(produced) !== path.resolve(wanted)) {
    fs.renameSync(produced, wanted)
  }
  return { id: target.id, artifact: path.relative(REPO_ROOT, wanted), bytes: fs.statSync(wanted).size }
}

function main(argv) {
  const matrix = loadMatrix(DEFAULT_MATRIX_FILE)
  const check = argv.includes('--check')
  const rows = []
  for (const target of matrix.targets) {
    const verify = verifyTarget(target, REPO_ROOT)
    if (!verify.ok) {
      console.error(`✖ ${target.id} 与源码不一致：${verify.problems.join('；')}`)
      return 1
    }
    if (check) {
      const file = artifactPath(target)
      if (!fs.existsSync(file)) {
        console.error(`✖ 缺少产物：${path.relative(REPO_ROOT, file)}`)
        return 1
      }
      rows.push({ id: target.id, artifact: path.relative(REPO_ROOT, file), bytes: fs.statSync(file).size })
    } else {
      rows.push(buildTarget(target))
    }
  }
  for (const row of rows) console.log(`${check ? '✔' : '✓'} ${row.id}\t${row.artifact}\t${row.bytes} bytes`)
  return 0
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  try {
    process.exitCode = main(process.argv.slice(2))
  } catch (error) {
    console.error(`✖ ${error?.message ?? error}`)
    process.exitCode = 1
  }
}
