/**
 * 探测用户当前的 dsh 版本。
 *
 * 按可靠性排序，第一个能给出合法 semver 的来源胜出：
 *
 * 1. 显式参数 `--dsh-version`
 * 2. 环境变量 `DSH_VERSION`
 * 3. `$DSH_INSTALL_DIR/package.json` 的 `version`（本机就是这个：apps/cli）
 * 4. `node $DSH_INSTALL_DIR/lib/bin.js --version`
 * 5. `dsh --version`（PATH 上的 CLI）
 * 6. `$DSH_BIN --version`
 *
 * 全部失败返回 `{version:null}`，由调用方给出「无法识别版本」的明确提示，
 * 绝不猜一个版本来装。
 *
 * @module install/detect
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { normalizeVersion, parseVersion } from './semver.mjs'

/** 从可能多行的 `--version` 输出里取第一行合法 semver。 */
export function pickVersionFromOutput(output) {
  if (typeof output !== 'string') return null
  for (const line of output.split(/\r?\n/)) {
    const candidate = line.trim().replace(/^dsh\s+/i, '')
    if (parseVersion(normalizeVersion(candidate))) return normalizeVersion(candidate)
  }
  return null
}

function readJson(file, readFile) {
  try {
    return JSON.parse(readFile(file))
  } catch {
    return null
  }
}

/**
 * @param {object} [options]
 * @param {string|null} [options.explicit] `--dsh-version` 原值
 * @param {NodeJS.ProcessEnv} [options.env]
 * @param {string} [options.home]
 * @param {(file: string) => string} [options.readFile]
 * @param {(file: string) => boolean} [options.exists]
 * @param {(cmd: string, args: string[]) => string} [options.run]
 * @returns {{ version: string|null, source: string|null, detail: string|null, attempts: string[] }}
 */
export function detectDshVersion(options = {}) {
  const {
    explicit = null,
    env = process.env,
    readFile = file => fs.readFileSync(file, 'utf8'),
    exists = file => fs.existsSync(file),
    run = (cmd, args) => execFileSync(cmd, args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 15000,
      windowsHide: true,
    }).trim(),
  } = options
  const attempts = []

  const accept = (raw, source, detail) => {
    const normalized = normalizeVersion(raw)
    if (!parseVersion(normalized)) {
      attempts.push(`${source}: 无法解析版本 ${JSON.stringify(raw)}`)
      return null
    }
    return { version: normalized, source, detail, attempts }
  }

  if (explicit) {
    const hit = accept(explicit, 'explicit', '--dsh-version')
    if (hit) return hit
  }

  if (env.DSH_VERSION) {
    const hit = accept(env.DSH_VERSION, 'env', 'DSH_VERSION')
    if (hit) return hit
  }

  const installDir = env.DSH_INSTALL_DIR ? path.resolve(env.DSH_INSTALL_DIR) : null
  if (installDir) {
    const pkgFile = path.join(installDir, 'package.json')
    if (exists(pkgFile)) {
      const pkg = readJson(pkgFile, readFile)
      if (pkg?.version) {
        const hit = accept(String(pkg.version), 'install-dir-package', pkgFile)
        if (hit) return hit
      } else {
        attempts.push(`install-dir-package: ${pkgFile} 没有 version`)
      }
    } else {
      attempts.push(`install-dir-package: 不存在 ${pkgFile}`)
    }

    const bin = path.join(installDir, 'lib', 'bin.js')
    if (exists(bin)) {
      try {
        const version = pickVersionFromOutput(run(process.execPath, [bin, '--version']))
        const hit = version ? accept(version, 'install-dir-bin', bin) : null
        if (hit) return hit
        attempts.push(`install-dir-bin: ${bin} 输出里没有版本`)
      } catch (error) {
        attempts.push(`install-dir-bin: ${bin} 执行失败（${error?.message ?? error}）`)
      }
    }
  }

  for (const [source, cmd] of [['PATH', 'dsh'], ['DSH_BIN', env.DSH_BIN]]) {
    if (!cmd) continue
    try {
      const version = pickVersionFromOutput(run(cmd, ['--version']))
      const hit = version ? accept(version, source, cmd) : null
      if (hit) return hit
      attempts.push(`${source}: ${cmd} --version 输出里没有版本`)
    } catch (error) {
      attempts.push(`${source}: ${cmd} 不可执行（${error?.message ?? error}）`)
    }
  }

  return { version: null, source: null, detail: null, attempts }
}

export { os }
