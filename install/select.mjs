/**
 * 版本 → 目标产物 的选择器。
 *
 * 输入 `install/targets.json` 的矩阵与本机 dsh 版本，输出要安装的目标；
 * 不支持时按 `unsupported.default`（默认 `refuse`）给出明确提示，不静默
 * 装一个不匹配的版本。
 *
 * @module install/select
 */
import fs from 'node:fs'
import path from 'node:path'
import { satisfies, normalizeVersion } from './semver.mjs'

export const DEFAULT_MATRIX_FILE = path.resolve(import.meta.dirname, 'targets.json')

export function loadMatrix(file = DEFAULT_MATRIX_FILE) {
  const matrix = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (!Array.isArray(matrix?.targets) || matrix.targets.length === 0) {
    throw new Error(`targets matrix is empty: ${file}`)
  }
  return matrix
}

/** 每个目标的 [下限, 上限) 说明，用于报错与 `--list-targets`。 */
export function describeMatrix(matrix) {
  return matrix.targets.map(target => ({
    id: target.id,
    pluginVersion: target.pluginVersion,
    dsh: target.dsh,
    label: target.label,
    artifact: target.artifact,
  }))
}

/**
 * @param {string} version 已探测到的 dsh 版本
 * @param {object} matrix `targets.json` 对象
 * @param {{onUnsupported?: 'refuse'|'legacy'|'newest'}} [options]
 * @returns {{ok: true, target: object, version: string, fallback: boolean}
 *          |{ok: false, reason: string, version: string, message: string, supported: object[]}}
 */
export function selectTarget(version, matrix, options = {}) {
  const normalized = normalizeVersion(version)
  const policy = options.onUnsupported ?? matrix?.unsupported?.default ?? 'refuse'
  const targets = matrix.targets
  for (const target of targets) {
    if (satisfies(normalized, target.dsh)) {
      return { ok: true, target, version: normalized, fallback: false }
    }
  }

  const supported = describeMatrix(matrix)
  const baseMessage = matrix?.unsupported?.message
    ?? `dsh ${normalized} 不在支持范围。支持：${supported.map(t => `${t.id} (${t.dsh})`).join('；')}`

  if (policy === 'legacy' || policy === 'newest') {
    // 显式覆盖：legacy = 矩阵里最旧的目标（列表按新→旧排列），newest = 第一个。
    const target = policy === 'legacy' ? targets[targets.length - 1] : targets[0]
    return { ok: true, target, version: normalized, fallback: true }
  }

  return {
    ok: false,
    reason: 'unsupported-dsh-version',
    version: normalized,
    message: `${baseMessage}${policy === 'refuse' ? '（默认拒绝；如确需安装，显式传 --on-unsupported=legacy|newest）' : `（未知策略 ${policy}，按拒绝处理）`}`,
    supported,
  }
}

/**
 * 目标自检：`source` 目录的 package.json 版本必须与矩阵里的 pluginVersion 一致，
 * 否则说明矩阵与产物漂移了，装出来的东西会名不副实。
 *
 * @param {object} target
 * @param {string} repoRoot
 * @returns {{ok: boolean, problems: string[]}}
 */
export function verifyTarget(target, repoRoot) {
  const problems = []
  if (!target?.source) problems.push('target.source 缺失')
  if (!target?.pluginVersion) problems.push('target.pluginVersion 缺失')
  if (problems.length) return { ok: false, problems }
  const sourceDir = path.resolve(repoRoot, target.source)
  const pkgFile = path.join(sourceDir, 'package.json')
  if (!fs.existsSync(pkgFile)) {
    problems.push(`source 目录缺少 package.json：${pkgFile}`)
    return { ok: false, problems }
  }
  let pkg = null
  try {
    pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'))
  } catch (error) {
    problems.push(`package.json 无法解析：${error?.message ?? error}`)
    return { ok: false, problems }
  }
  if (pkg.version !== target.pluginVersion) {
    problems.push(`矩阵写 ${target.pluginVersion}，${target.source}/package.json 是 ${pkg.version}`)
  }
  if (pkg.name !== 'dsh-skill-review') {
    problems.push(`${target.source}/package.json 的 name 是 ${pkg.name}，期望 dsh-skill-review`)
  }
  return { ok: problems.length === 0, problems }
}
