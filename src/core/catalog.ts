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

/** Replay catalog snapshots by seq to determine 3-state relation at invocation time. */
export function catalogAt(
  catalogs: readonly CatalogSnapshot[] | null | undefined,
  compactions: readonly CompactionRecord[] | null | undefined,
  seq: number,
  skillName: string,
): InstanceCatalogRelation {
  let entries = new Map<string, CatalogEntry>()
  let active: { seq: number; entries: Map<string, CatalogEntry> } | null = null

  for (const row of [...(catalogs ?? [])].sort((a, b) => a.seq - b.seq)) {
    if (row.seq >= seq) break
    if (!active || row.update === true) entries = new Map()
    for (const entry of row.entries ?? []) entries.set(entry.name, entry)
    active = { seq: row.seq, entries }
  }
  if (!active) return { status: 'outside-catalog', catalogSeq: null, catalogHash: null }

  const catalogSeq = active.seq
  const catalogHash = catalogDigest([...active.entries.values()])
  const shadowed = (compactions ?? []).some(
    row => row.seq < seq && Array.isArray(row.shadowed) && row.shadowed.includes(catalogSeq),
  )
  const status = shadowed
    ? 'unobservable'
    : active.entries.has(skillName) ? 'in-catalog' : 'outside-catalog'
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
