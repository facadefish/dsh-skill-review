#!/usr/bin/env node
/**
 * 按用户 dsh 版本安装对应插件版本。
 *
 *   node install/install.mjs                        # 自动探测 → 选目标 → 安装到 $DSH_PROFILE（默认 web）
 *   node install/install.mjs --dry-run              # 只打印计划，不动 profile
 *   node install/install.mjs --dsh-version 0.2.1    # 手动指定 dsh 版本（离线/容器场景）
 *   node install/install.mjs --list-targets         # 打印支持矩阵
 *   node install/install.mjs --link                 # 以 link:<source> 安装源码目录（开发用）
 *
 * 关键点：
 * - `dsh plugin` 只在转发 pnpm 参数**之前**读 `--profile`（0.2.1-alpha.1 起），
 *   所以命令固定是 `dsh plugin --profile <p> add|remove ...`。
 * - 0.2.1-alpha.2 起对已安装包直接 `add` 会失败（`already-installed`），
 *   因此执行顺序固定为「先 remove（不存在则忽略）→ 再 add」。
 * - 安装源地址/registry 仍是占位符（`targets.json.source`），默认走本地产物；
 *   缺产物时给出可执行的下一步，不瞎猜 URL。
 *
 * @module install/install
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { detectDshVersion } from './detect.mjs'
import { DEFAULT_MATRIX_FILE, describeMatrix, loadMatrix, selectTarget, verifyTarget } from './select.mjs'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export const EXIT = {
  ok: 0,
  usage: 1,
  unsupported: 2,
  undetected: 3,
  installFailed: 4,
}

/** 极简参数解析：`--k v`、`--k=v`、布尔开关。 */
export function parseArgs(argv) {
  const out = { _: [] }
  const booleanFlags = new Set(['dry-run', 'link', 'json', 'list-targets', 'check', 'help'])
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (!arg.startsWith('--')) {
      out._.push(arg)
      continue
    }
    const eq = arg.indexOf('=')
    if (eq !== -1) {
      out[arg.slice(2, eq)] = arg.slice(eq + 1)
      continue
    }
    const key = arg.slice(2)
    if (booleanFlags.has(key)) {
      out[key] = true
      continue
    }
    const next = argv[i + 1]
    if (next === undefined || next.startsWith('--')) {
      out[key] = true
      continue
    }
    out[key] = next
    i += 1
  }
  return out
}

/** dsh CLI 的可执行入口：显式 `--dsh` > $DSH_INSTALL_DIR/lib/bin.js > PATH 上的 dsh。 */
export function resolveDshCli({ explicit = null, env = process.env, exists = fs.existsSync } = {}) {
  if (explicit) return { command: process.execPath, prefixArgs: [path.resolve(explicit)], source: 'explicit' }
  if (env.DSH_INSTALL_DIR) {
    const bin = path.join(path.resolve(env.DSH_INSTALL_DIR), 'lib', 'bin.js')
    if (exists(bin)) return { command: process.execPath, prefixArgs: [bin], source: 'DSH_INSTALL_DIR' }
  }
  return { command: 'dsh', prefixArgs: [], source: 'PATH' }
}

/**
 * 组装安装计划（纯函数，便于单测）。
 *
 * @param {object} input
 * @param {object} input.target
 * @param {string} input.spec 安装 spec（tarball 路径 / `link:` 目录 / registry 名）
 * @param {string} input.profile
 * @param {{command: string, prefixArgs: string[]}} input.cli
 * @returns {{remove: string[], add: string[], display: string[]}}
 */
export function buildPlan({ target, spec, profile, cli }) {
  const base = [cli.command, ...cli.prefixArgs, 'plugin', '--profile', profile]
  const remove = [...base, 'remove', 'dsh-skill-review']
  const add = [...base, 'add', spec]
  return {
    remove,
    add,
    display: [`${remove.map(quote).join(' ')}   # 已安装时先卸载（不存在则忽略）`, `${add.map(quote).join(' ')}`],
    target: target.id,
    pluginVersion: target.pluginVersion,
  }
}

function quote(value) {
  return /[\s"]/.test(value) ? `"${value.replace(/"/g, '\\"')}"` : value
}

function resolveSpec({ target, from, link, repoRoot = REPO_ROOT, exists = fs.existsSync }) {
  if (from) return { spec: from, kind: from.startsWith('http') ? 'url' : 'path' }
  const sourceDir = path.resolve(repoRoot, target.source)
  if (link) {
    if (!exists(sourceDir)) throw new Error(`源码目录不存在：${sourceDir}`)
    return { spec: `link:${sourceDir}`, kind: 'link' }
  }
  const artifact = path.resolve(repoRoot, target.artifact)
  if (exists(artifact)) return { spec: artifact, kind: 'tarball' }
  return { spec: null, kind: 'missing', artifact, sourceDir }
}

function printHelp() {
  console.log(`按 dsh 版本安装 dsh-skill-review

用法：node install/install.mjs [选项]

  --profile <name>        dsh profile（默认 $DSH_PROFILE，否则 web）
  --dsh-version <ver>     手动指定 dsh 版本（跳过自动探测）
  --dsh <path>            dsh CLI 的 lib/bin.js 路径
  --from <path|url|spec>  直接指定安装源，跳过产物解析
  --link                  以 link:源码目录 安装（开发用）
  --on-unsupported <p>    refuse（默认）| legacy | newest
  --dry-run               只打印计划
  --check                 只做版本探测与目标选择
  --list-targets          打印支持矩阵
  --json                  机器可读输出
`)
}

function main(argv) {
  const args = parseArgs(argv)
  if (args.help) {
    printHelp()
    return EXIT.ok
  }
  const matrix = loadMatrix(args.matrix ? path.resolve(args.matrix) : DEFAULT_MATRIX_FILE)

  if (args['list-targets']) {
    if (args.json) console.log(JSON.stringify({ targets: describeMatrix(matrix) }, null, 2))
    else for (const row of describeMatrix(matrix)) console.log(`${row.id}\t插件 ${row.pluginVersion}\tdsh ${row.dsh}\t${row.label}`)
    return EXIT.ok
  }

  const detected = detectDshVersion({ explicit: typeof args['dsh-version'] === 'string' ? args['dsh-version'] : null })
  if (!detected.version) {
    const message = `无法识别当前 dsh 版本。可用 --dsh-version 显式指定。${detected.attempts.length ? `探测记录：${detected.attempts.join(' / ')}` : ''}`
    if (args.json) console.log(JSON.stringify({ ok: false, reason: 'undetected', message }, null, 2))
    else console.error(`✖ ${message}`)
    return EXIT.undetected
  }

  const selection = selectTarget(detected.version, matrix, {
    onUnsupported: typeof args['on-unsupported'] === 'string' ? args['on-unsupported'] : undefined,
  })
  if (!selection.ok) {
    if (args.json) console.log(JSON.stringify({ ok: false, ...selection, detected }, null, 2))
    else {
      console.error(`✖ ${selection.message}`)
      for (const row of selection.supported) console.error(`  - ${row.id}: dsh ${row.dsh}（插件 ${row.pluginVersion}）`)
    }
    return EXIT.unsupported
  }

  const target = selection.target
  const check = verifyTarget(target, REPO_ROOT)
  if (!check.ok) {
    const message = `目标 ${target.id} 与源码不一致：${check.problems.join('；')}`
    if (args.json) console.log(JSON.stringify({ ok: false, reason: 'target-drift', message }, null, 2))
    else console.error(`✖ ${message}`)
    return EXIT.usage
  }

  const profile = typeof args.profile === 'string' ? args.profile : (process.env.DSH_PROFILE || 'web')
  const cli = resolveDshCli({ explicit: typeof args.dsh === 'string' ? args.dsh : null })
  const resolved = resolveSpec({ target, from: typeof args.from === 'string' ? args.from : null, link: Boolean(args.link) })

  const summary = {
    ok: true,
    detected,
    target: { id: target.id, pluginVersion: target.pluginVersion, dsh: target.dsh, label: target.label },
    fallback: selection.fallback,
    profile,
    spec: resolved.spec,
    specKind: resolved.kind,
    cli,
  }

  if (args.check) {
    if (args.json) console.log(JSON.stringify(summary, null, 2))
    else console.log(`dsh ${detected.version}（${detected.source}）→ 插件 ${target.pluginVersion}（${target.id}）${selection.fallback ? ' [回退]' : ''}`)
    return EXIT.ok
  }

  if (!resolved.spec) {
    const message = [
      `缺少 ${target.id} 的安装产物：${resolved.artifact}`,
      `先构建：node install/build.mjs；或开发时用 --link；或 --from 指定安装源。`,
      `若改走远端分发，请在 install/targets.json 的 source.baseUrl 填入地址（当前：${matrix.source?.baseUrl ?? '未配置'}）。`,
    ].join('\n')
    if (args.json) console.log(JSON.stringify({ ok: false, reason: 'missing-artifact', message }, null, 2))
    else console.error(`✖ ${message}`)
    return EXIT.installFailed
  }

  const plan = buildPlan({ target, spec: resolved.spec, profile, cli })
  if (args['dry-run']) {
    if (args.json) console.log(JSON.stringify({ ...summary, plan }, null, 2))
    else {
      console.log(`dsh ${detected.version}（来源 ${detected.source}）→ 插件 ${target.pluginVersion}（${target.id}）${selection.fallback ? ' [回退]' : ''}`)
      for (const line of plan.display) console.log(`  ${line}`)
    }
    return EXIT.ok
  }

  const run = cmd => spawnSync(cmd[0], cmd.slice(1), { stdio: 'inherit', windowsHide: true })
  // 先卸载：已安装时 add 会因 already-installed 失败；未安装时 remove 失败可忽略。
  const removed = run(plan.remove)
  const added = run(plan.add)
  if (added.status !== 0) {
    const message = `安装失败（add 退出码 ${added.status}）。可回退：\`${plan.remove.map(quote).join(' ')}\` 后用 --on-unsupported=legacy 重装旧版。`
    if (args.json) console.log(JSON.stringify({ ok: false, reason: 'install-failed', message }, null, 2))
    else console.error(`✖ ${message}`)
    return EXIT.installFailed
  }
  if (args.json) console.log(JSON.stringify({ ...summary, plan, removedStatus: removed.status, ok: true }, null, 2))
  else console.log(`✔ 已安装 dsh-skill-review@${target.pluginVersion}（dsh ${detected.version}，profile ${profile}）`)
  return EXIT.ok
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  try {
    process.exitCode = main(process.argv.slice(2))
  } catch (error) {
    console.error(`✖ ${error?.stack ?? error}`)
    process.exitCode = EXIT.usage
  }
}
