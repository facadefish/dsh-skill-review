/**
 * Minimal semver range check (space-separated comparators, includePrerelease
 * semantics) so declaration tests need no runtime dependency.
 */
function parse(version) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(String(version).trim())
  if (!m) throw new Error(`bad semver: ${version}`)
  return { major: +m[1], minor: +m[2], patch: +m[3], pre: m[4] ? m[4].split('.') : [] }
}

export function compare(a, b) {
  const x = parse(a)
  const y = parse(b)
  for (const key of ['major', 'minor', 'patch']) {
    if (x[key] !== y[key]) return x[key] < y[key] ? -1 : 1
  }
  if (x.pre.length === 0 && y.pre.length === 0) return 0
  if (x.pre.length === 0) return 1
  if (y.pre.length === 0) return -1
  const len = Math.max(x.pre.length, y.pre.length)
  for (let i = 0; i < len; i++) {
    const p = x.pre[i]
    const q = y.pre[i]
    if (p === undefined) return -1
    if (q === undefined) return 1
    const pn = /^\d+$/.test(p)
    const qn = /^\d+$/.test(q)
    if (pn && qn) {
      if (+p !== +q) return +p < +q ? -1 : 1
      continue
    }
    if (pn) return -1
    if (qn) return 1
    if (p !== q) return p < q ? -1 : 1
  }
  return 0
}

export function satisfies(version, range) {
  return String(range).trim().split(/\s+/).every((part) => {
    const m = /^(>=|<=|>|<|=)?(.+)$/.exec(part)
    if (!m) return false
    const cmp = compare(version, m[2])
    switch (m[1]) {
      case '>=': return cmp >= 0
      case '<=': return cmp <= 0
      case '>': return cmp > 0
      case '<': return cmp < 0
      default: return cmp === 0
    }
  })
}
