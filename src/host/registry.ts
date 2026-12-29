import { sha256 } from '../core/text.ts'
import type { RegistryRowLite, RegistrySnapshotLite } from '../core/metrics.ts'

export interface NormalizedRegistryRow extends RegistryRowLite {
  readonly name: string
  readonly description: string
  readonly whenToUse: string | null
  readonly invocation: {
    readonly modelInvocable: boolean
    readonly userInvocable: boolean
  }
  readonly source: string | null
  readonly provider: string | null
  readonly path: string | null
  readonly resourceBase: {
    readonly kind: string
    readonly path: string | null
    readonly url: string | null
    readonly description: string | null
  } | null
  readonly metadata: Record<string, unknown> | null
}

export interface RegistrySnapshot extends RegistrySnapshotLite {
  readonly rows: NormalizedRegistryRow[]
  readonly hash: string
  readonly byName: Map<string, NormalizedRegistryRow>
  readonly complete: boolean | null
  readonly method: 'snapshot' | 'list' | 'none'
  readonly at: number
  readonly error: string | null
}

export function normalizeSkillRow(skill: any): NormalizedRegistryRow {
  const rb = skill?.resourceBase
  return {
    name: String(skill?.name ?? '?'),
    description: String(skill?.description ?? ''),
    whenToUse: typeof skill?.whenToUse === 'string' ? skill.whenToUse : null,
    invocation: {
      modelInvocable: skill?.invocation?.modelInvocable !== false && skill?.invocation?.model !== false,
      userInvocable: skill?.invocation?.userInvocable !== false && skill?.invocation?.user !== false,
    },
    source: typeof skill?.source === 'string' ? skill.source : null,
    provider: typeof skill?.provider === 'string' ? skill.provider : null,
    resourceBase:
      rb && typeof rb === 'object'
        ? {
            kind: rb.kind ?? 'opaque',
            path: rb.path ?? null,
            url: rb.url ?? null,
            description: rb.description ?? null,
          }
        : null,
    path: typeof skill?.path === 'string' ? skill.path : null,
    metadata: skill?.metadata && typeof skill.metadata === 'object' ? skill.metadata : null,
  }
}

export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return `[${value.map(item => stableStringify(item)).join(',')}]`
  const keys = Object.keys(value as Record<string, unknown>).sort()
  return `{${keys.map(key => `${JSON.stringify(key)}:${stableStringify((value as Record<string, unknown>)[key])}`).join(',')}}`
}

export function registryDigest(rows: readonly NormalizedRegistryRow[]): string {
  const lines = rows
    .map(row => `${row.name}\u0000${row.description}\u0000${stableStringify(row)}`)
    .sort()
  return sha256(lines.join('\n'))
}

function emptySnapshot(error: string | null, at: number): RegistrySnapshot {
  return {
    rows: [],
    hash: registryDigest([]),
    byName: new Map(),
    complete: null,
    method: 'none',
    at,
    error,
  }
}

export function findSkill(snapshot: RegistrySnapshot | null | undefined, name: string): NormalizedRegistryRow | null {
  if (!snapshot || !name) return null
  return snapshot.byName?.get(name) ?? snapshot.rows?.find(row => row.name === name) ?? null
}

export async function snapshotRegistry(
  skillsService: any,
  options: { cwd?: string; at?: number; logger?: { warn?: (m: string) => void } | null; now?: () => number } = {},
): Promise<RegistrySnapshot> {
  const at = typeof options?.at === 'number' ? options.at : (typeof options?.now === 'function' ? options.now() : Date.now())
  if (!skillsService) return emptySnapshot('skills service unavailable', at)
  const lookup = options?.cwd ? { cwd: options.cwd } : {}

  if (typeof skillsService.snapshot === 'function') {
    try {
      const snap = await skillsService.snapshot(lookup)
      const rawList = Array.isArray(snap?.skills)
        ? snap.skills
        : Array.isArray(snap?.entries)
          ? snap.entries
          : null
      if (rawList) {
        const rows = rawList
          .map(normalizeSkillRow)
          .filter((r: NormalizedRegistryRow) => r.name.length > 0)
          .sort((a: NormalizedRegistryRow, b: NormalizedRegistryRow) => a.name.localeCompare(b.name))
        const byName = new Map<string, NormalizedRegistryRow>(rows.map((r: NormalizedRegistryRow) => [r.name, r]))
        const complete = typeof snap?.complete === 'boolean' ? snap.complete : null
        return { rows, hash: registryDigest(rows), byName, complete, method: 'snapshot', at, error: null }
      }
    } catch (err: any) {
      options?.logger?.warn?.(`dsh-skill-review: skills.snapshot failed: ${err?.message ?? err}`)
    }
  }

  if (typeof skillsService.list === 'function') {
    try {
      const rawList = await skillsService.list(lookup)
      if (Array.isArray(rawList)) {
        const rows = rawList
          .map(normalizeSkillRow)
          .filter((r: NormalizedRegistryRow) => r.name.length > 0)
          .sort((a: NormalizedRegistryRow, b: NormalizedRegistryRow) => a.name.localeCompare(b.name))
        const byName = new Map<string, NormalizedRegistryRow>(rows.map((r: NormalizedRegistryRow) => [r.name, r]))
        return { rows, hash: registryDigest(rows), byName, complete: null, method: 'list', at, error: null }
      }
    } catch (err: any) {
      const msg = String(err?.message ?? err)
      options?.logger?.warn?.(`dsh-skill-review: skills.list failed: ${msg}`)
      return emptySnapshot(msg, at)
    }
  }

  return emptySnapshot('no snapshot() or list() on skills service', at)
}

/** Per-cwd registry tracker: isolates workspace snapshots without clobbering populated data with empty probes. */
export function createRegistryTracker(
  input?: any,
  now: () => number = () => Date.now(),
) {
  const skillsService = input && typeof input === 'object' && 'skillsService' in input ? input.skillsService : input
  const logger = input && typeof input === 'object' && 'logger' in input ? input.logger : null
  const snapshots = new Map<string, RegistrySnapshot>()
  const generations = new Map<string, number>()
  let latest: RegistrySnapshot = emptySnapshot(null, now())

  async function refresh(cwd = ''): Promise<RegistrySnapshot> {
    const key = String(cwd ?? '')
    const generation = (generations.get(key) ?? 0) + 1
    generations.set(key, generation)
    const value = await snapshotRegistry(skillsService, { cwd: key, logger, now })
    if (generations.get(key) !== generation) return snapshots.get(key) ?? latest
    if (value.rows.length > 0 || value.complete === true || !snapshots.has(key)) {
      snapshots.set(key, value)
      if (value.rows.length > 0 || latest.rows.length === 0) latest = value
    }
    return snapshots.get(key) ?? value
  }

  function get(cwd = ''): RegistrySnapshot | null {
    const key = String(cwd ?? '')
    return snapshots.get(key) ?? null
  }

  function all(): RegistrySnapshot {
    const current = [...snapshots.values()]
    if (current.length === 0) return emptySnapshot(null, now())
    const rowsByName = new Map<string, NormalizedRegistryRow>()
    for (const snapshot of current) {
      for (const row of snapshot.rows) rowsByName.set(row.name, row)
    }
    const rows = [...rowsByName.values()].sort((a, b) => a.name.localeCompare(b.name))
    return {
      rows,
      hash: registryDigest(rows),
      byName: new Map(rows.map(row => [row.name, row])),
      complete: current.every(snapshot => snapshot.complete === true)
        ? true
        : current.some(snapshot => snapshot.complete === null) ? null : false,
      method: current.some(snapshot => snapshot.method === 'snapshot') ? 'snapshot' : 'list',
      at: Math.max(...current.map(snapshot => snapshot.at)),
      error: current.map(snapshot => snapshot.error).filter(Boolean).join('; ') || null,
    }
  }

  return {
    refresh,
    get,
    size: () => snapshots.size,
    get rows() {
      return latest.rows
    },
    get hash() {
      return latest.hash
    },
    get latest() {
      return latest
    },
    get all() {
      return all()
    },
  }
}
