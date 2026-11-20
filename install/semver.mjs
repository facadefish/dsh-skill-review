/**
 * 零依赖 semver 子集：只覆盖 `install/targets.json` 与 dsh 版本串真正用到的语法。
 *
 * 为什么不用 `semver` 包：插件仓库是零依赖单包（`dependencies` 为空），
 * 装包器本身也不能依赖「装完才有的东西」。
 *
 * 支持：`1.2.3`、`1.2.3-rc.4`、`>=`、`>`、`<`、`<=`、`=`、`^`、`~`、
 * 空格连接的交集、`||` 连接的并集。**预发布语义按 semver 2.0**：
 * 带预发布段的版本，只有在同一组比较符里存在 `major.minor.patch` 相同且
 * 带预发布段的比较符时才算满足（`0.2.2-rc.3` 不满足 `>=0.2.1`）。
 *
 * @module install/semver
 */

/** 解析版本串；非法返回 null。 */
export function parseVersion(input) {
  if (typeof input !== 'string') return null
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(input.trim())
  if (!match) return null
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.') : [],
    raw: input.trim(),
  }
}

/** 宽松归一：`0.2.2-rc3` → `0.2.2-rc.3`（dsh 的目录名与 CLI 输出写法不一致）。 */
export function normalizeVersion(input) {
  if (typeof input !== 'string') return ''
  const trimmed = input.trim()
  const match = /^v?(\d+\.\d+\.\d+)-([0-9A-Za-z.-]+)$/.exec(trimmed)
  if (!match) return trimmed
  const pre = match[2]
    .split('.')
    .map(part => part.replace(/^([A-Za-z]+)(\d+)$/, '$1.$2'))
    .join('.')
  return `${match[1]}-${pre}`
}

function compareIdentifiers(a, b) {
  const aNum = /^\d+$/.test(a)
  const bNum = /^\d+$/.test(b)
  if (aNum && bNum) return Number(a) - Number(b)
  if (aNum) return -1 // 数字标识符优先级低于字母
  if (bNum) return 1
  return a < b ? -1 : a > b ? 1 : 0
}

/** semver 2.0 §11：返回 -1/0/1。 */
export function compareVersions(a, b) {
  const left = typeof a === 'string' ? parseVersion(a) : a
  const right = typeof b === 'string' ? parseVersion(b) : b
  if (!left || !right) throw new TypeError(`invalid version: ${left ? b : a}`)
  for (const key of ['major', 'minor', 'patch']) {
    if (left[key] !== right[key]) return left[key] < right[key] ? -1 : 1
  }
  const lp = left.prerelease
  const rp = right.prerelease
  if (lp.length === 0 && rp.length === 0) return 0
  if (lp.length === 0) return 1 // 正式版 > 预发布
  if (rp.length === 0) return -1
  const len = Math.max(lp.length, rp.length)
  for (let i = 0; i < len; i += 1) {
    if (lp[i] === undefined) return -1
    if (rp[i] === undefined) return 1
    const diff = compareIdentifiers(lp[i], rp[i])
    if (diff !== 0) return diff < 0 ? -1 : 1
  }
  return 0
}

function bump(range, part) {
  const out = { ...range }
  out.prerelease = []
  if (part === 'major') {
    out.major += 1
    out.minor = 0
    out.patch = 0
  } else if (part === 'minor') {
    out.minor += 1
    out.patch = 0
  } else {
    out.patch += 1
  }
  return out
}

/** 单个比较符 → { op, version }。`^`/`~` 在这里展开成上下界。 */
function expandComparator(token) {
  let m
  if ((m = /^(>=|<=|>|<|=)\s*(.+)$/.exec(token))) {
    return [{ op: m[1], version: parseVersion(m[2]) }]
  }
  if ((m = /^\^(.+)$/.exec(token))) {
    const base = parseVersion(m[1])
    if (!base) return null
    // ^0.x.y 的「破坏性」在下一位（0.2.2 → 0.3.0），^1.2.3 → 2.0.0。
    const upper = base.major === 0 ? bump(base, 'minor') : bump(base, 'major')
    return [{ op: '>=', version: base }, { op: '<', version: upper }]
  }
  if ((m = /^~(.+)$/.exec(token))) {
    const base = parseVersion(m[1])
    if (!base) return null
    return [{ op: '>=', version: base }, { op: '<', version: bump(base, 'minor') }]
  }
  if (/^[v]?\d+\.\d+\.\d+/.test(token)) {
    const exact = parseVersion(token)
    return exact ? [{ op: '=', version: exact }] : null
  }
  return null
}

function testComparator(version, comparator) {
  const cmp = compareVersions(version, comparator.version)
  switch (comparator.op) {
    case '>=': return cmp >= 0
    case '>': return cmp > 0
    case '<=': return cmp <= 0
    case '<': return cmp < 0
    case '=': return cmp === 0
    default: return false
  }
}

function satisfiesSet(version, comparators) {
  if (!comparators.every(c => testComparator(version, c))) return false
  if (version.prerelease.length === 0) return true
  // semver §11.4：预发布版本只在同 tuple 的预发布比较符存在时才可满足。
  return comparators.some(c =>
    c.version.major === version.major
    && c.version.minor === version.minor
    && c.version.patch === version.patch
    && c.version.prerelease.length > 0)
}

/**
 * 判断版本是否落在区间内。
 * @param {string} version
 * @param {string} range 例如 `'>=0.2.2-rc.1 <0.3.0'`
 */
export function satisfies(version, range) {
  const target = parseVersion(normalizeVersion(version))
  if (!target) return false
  return String(range).split('||').some(alternative => {
    const tokens = alternative.trim().split(/\s+/).filter(Boolean)
    if (tokens.length === 0) return false
    if (tokens.length === 1 && tokens[0] === '*') return true
    const comparators = []
    for (const token of tokens) {
      const expanded = expandComparator(token)
      if (!expanded || expanded.some(c => !c.version)) return false
      comparators.push(...expanded)
    }
    return satisfiesSet(target, comparators)
  })
}

/** 取区间里所有版本的「代表性地板」——用于打印支持矩阵。 */
export function rangeLowerBound(range) {
  const first = String(range).split('||')[0].trim().split(/\s+/)[0] ?? ''
  const m = /^(>=|>|=|\^|~)?(.+)$/.exec(first)
  return m ? normalizeVersion(m[2]) : ''
}
