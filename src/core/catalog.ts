import type { CatalogEntry, CatalogSnapshot, CompactionRecord, InstanceCatalogRelation } from '../schema/telemetry.ts'
import { sha256 } from './text.ts'

export function catalogDigest(entries: readonly Pick<CatalogEntry, 'name' | 'description'>[]): string {
  const rows = entries.map(entry => `${entry.name}\u0000${entry.description ?? ''}`).sort()
  return sha256(rows.join('\n'))
}

/** Count adjacent catalog hash changes (true revisions minus 1). */
export function republishCount(catalogs: readonly Pick<CatalogSnapshot, 'hash'>[] = []): number {
  let count = 0
  for (let index = 1; index < catalogs.length; index += 1) {
    if (catalogs[index - 1].hash !== catalogs[index].hash) count += 1
  }
  return count
}

export interface EffectiveCatalogState {
  readonly seq: number
  readonly time: number | null
  readonly hash: string
  readonly entries: CatalogEntry[]
  readonly map: Map<string, CatalogEntry>
}

/**
 * Replay catalog snapshots (`update: true` = full replace, `update: false` = merge patch)
 * up to an optional `upToSeq` (inclusive). Optionally seed from a prior effective catalog map.
 */
export function effectiveCatalogEntries(
  catalogs: readonly CatalogSnapshot[] | null | undefined,
  options: { upToSeq?: number; seed?: ReadonlyMap<string, CatalogEntry> | null } = {},
): EffectiveCatalogState | null {
  const sorted = [...(catalogs ?? [])].sort((a, b) => a.seq - b.seq)
  let entries = options.seed ? new Map<string, CatalogEntry>(options.seed) : new Map<string, CatalogEntry>()
  let active: { seq: number; time: number | null; entries: Map<string, CatalogEntry> } | null = options.seed
    ? { seq: -1, time: null, entries }
    : null
  let sawAny = false

  for (const row of sorted) {
    if (options.upToSeq !== undefined && row.seq > options.upToSeq) break
    sawAny = true
    if (!active || row.update === true) entries = new Map()
    for (const entry of row.entries ?? []) entries.set(entry.name, entry)
    active = { seq: row.seq, time: row.time ?? null, entries }
  }
  if (!sawAny || !active) return null
  const list = [...active.entries.values()]
  return {
    seq: active.seq,
    time: active.time,
    hash: catalogDigest(list),
    entries: list,
    map: active.entries,
  }
}

/** Replay catalog snapshots by seq to determine 3-state relation at invocation time. */
export function catalogAt(
  catalogs: readonly CatalogSnapshot[] | null | undefined,
  compactions: readonly CompactionRecord[] | null | undefined,
  seq: number,
  skillName: string,
): InstanceCatalogRelation {
  const active = effectiveCatalogEntries(catalogs, { upToSeq: seq - 1 })
  if (!active) return { status: 'outside-catalog', catalogSeq: null, catalogHash: null }

  const catalogSeq = active.seq
  const catalogHash = active.hash
  const shadowed = (compactions ?? []).some(
    row => row.seq < seq && Array.isArray(row.shadowed) && row.shadowed.includes(catalogSeq),
  )
  const status = shadowed
    ? 'unobservable'
    : active.map.has(skillName) ? 'in-catalog' : 'outside-catalog'
  return { status, catalogSeq, catalogHash }
}

export interface CatalogEntryDiff {
  readonly added: CatalogEntry[]
  readonly removed: CatalogEntry[]
  readonly changed: Array<{
    readonly name: string
    readonly before: string
    readonly after: string
  }>
  readonly unchangedCount: number
}

/** Deterministic diff between two catalog entry lists (zero scoring). */
export function diffCatalogEntries(
  beforeEntries: readonly CatalogEntry[],
  afterEntries: readonly CatalogEntry[],
): CatalogEntryDiff {
  const beforeMap = new Map(beforeEntries.map(e => [e.name, e.description ?? '']))
  const afterMap = new Map(afterEntries.map(e => [e.name, e.description ?? '']))
  const added: CatalogEntry[] = []
  const removed: CatalogEntry[] = []
  const changed: Array<{ name: string; before: string; after: string }> = []
  let unchangedCount = 0

  for (const [name, desc] of afterMap) {
    if (!beforeMap.has(name)) {
      added.push({ name, description: desc })
    } else if (beforeMap.get(name) !== desc) {
      changed.push({ name, before: beforeMap.get(name) ?? '', after: desc })
    } else {
      unchangedCount += 1
    }
  }
  for (const [name, desc] of beforeMap) {
    if (!afterMap.has(name)) removed.push({ name, description: desc })
  }

  added.sort((a, b) => a.name.localeCompare(b.name))
  removed.sort((a, b) => a.name.localeCompare(b.name))
  changed.sort((a, b) => a.name.localeCompare(b.name))
  return { added, removed, changed, unchangedCount }
}
