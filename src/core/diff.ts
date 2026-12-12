import type { CatalogEntry, CatalogSnapshot, RatioValue, SessionFactRecord, SkillAggregateRow } from '../schema/telemetry.ts'
import { diffCatalogEntries, effectiveCatalogEntries, type CatalogEntryDiff } from './catalog.ts'
import { skillAggregates } from './metrics.ts'
import { ratio } from './summarize.ts'

export interface WindowMetricsSummary {
  readonly label: string
  readonly from: number | null
  readonly to: number | null
  readonly sessions: number
  readonly loads: number
  readonly userLoads: number
  readonly completed: number
  readonly failures: number
  readonly duplicates: number
  readonly catalogChars: number
  readonly injectedChars: number
  readonly failureRate: RatioValue | null
}

export interface SkillDeltaRow {
  readonly name: string
  readonly before: SkillAggregateRow | null
  readonly after: SkillAggregateRow | null
  readonly delta: {
    readonly exposures: number
    readonly sessions: number
    readonly loads: number
    readonly failures: number
    readonly duplicates: number
    readonly triggerRatePp: number | null
    readonly failureRatePp: number | null
    readonly charsAvg: number | null
  }
  readonly descriptionChanged: boolean
}

export interface WindowComparisonResult {
  readonly before: WindowMetricsSummary
  readonly after: WindowMetricsSummary
  readonly delta: {
    readonly sessions: number
    readonly loads: number
    readonly failures: number
    readonly duplicates: number
    readonly catalogChars: number
    readonly injectedChars: number
    readonly failureRatePp: number | null
  }
  readonly skills: SkillDeltaRow[]
  readonly catalogDiff: CatalogEntryDiff | null
}

function ppDelta(before: RatioValue | null, after: RatioValue | null): number | null {
  if (!before || !after) return null
  return Math.round((after.value - before.value) * 1000) / 10
}

function summarizeWindow(label: string, records: readonly SessionFactRecord[], from: number | null, to: number | null): WindowMetricsSummary {
  let loads = 0
  let userLoads = 0
  let completed = 0
  let failures = 0
  let duplicates = 0
  let catalogChars = 0
  let injectedChars = 0

  for (const record of records) {
    loads += record.counts?.loads ?? 0
    userLoads += record.counts?.userLoads ?? 0
    completed += record.counts?.completed ?? 0
    failures += record.counts?.failures ?? 0
    duplicates += record.counts?.duplicates ?? 0
    catalogChars += record.counts?.catalogChars ?? 0
    for (const instance of record.instances ?? []) {
      if (instance.trigger?.kind !== 'user') injectedChars += instance.load?.chars ?? 0
    }
  }

  return {
    label,
    from,
    to,
    sessions: records.length,
    loads,
    userLoads,
    completed,
    failures,
    duplicates,
    catalogChars,
    injectedChars,
    failureRate: ratio(failures, completed),
  }
}

/**
 * Replay all catalog snapshots in chronological order across a window (`update: true` replaces,
 * `update: false` merges onto the active catalog, optionally seeded from a prior window).
 */
function effectiveCatalogOfWindow(
  records: readonly SessionFactRecord[],
  seed?: ReadonlyMap<string, CatalogEntry> | null,
): { entries: CatalogEntry[]; map: Map<string, CatalogEntry> } | null {
  const ordered: Array<{ time: number; seq: number; catalog: CatalogSnapshot }> = []
  for (const record of records) {
    const fallbackTime = record.session?.updatedAt ?? record.session?.createdAt ?? 0
    for (const catalog of record.catalogs ?? []) {
      ordered.push({
        time: catalog.time ?? fallbackTime,
        seq: catalog.seq ?? 0,
        catalog,
      })
    }
  }
  if (ordered.length === 0) return null
  ordered.sort((a, b) => a.time - b.time || a.seq - b.seq)
  const map = seed ? new Map<string, CatalogEntry>(seed) : new Map<string, CatalogEntry>()
  let active = Boolean(seed)
  for (const item of ordered) {
    if (!active || item.catalog.update === true) {
      map.clear()
      active = true
    }
    for (const entry of item.catalog.entries ?? []) {
      map.set(entry.name, entry)
    }
  }
  return { entries: [...map.values()], map }
}

/**
 * Deterministic side-by-side comparison between two session slices (e.g. before vs after
 * a SKILL.md revision or two time windows). Pure factual deltas — zero scoring.
 */
export function compareSessionWindows(
  beforeRecords: readonly SessionFactRecord[],
  afterRecords: readonly SessionFactRecord[],
  options: {
    beforeLabel?: string
    afterLabel?: string
    beforeRange?: [number | null, number | null]
    afterRange?: [number | null, number | null]
    skillName?: string | null
  } = {},
): WindowComparisonResult {
  const beforeSummary = summarizeWindow(
    options.beforeLabel ?? 'Before',
    beforeRecords,
    options.beforeRange?.[0] ?? null,
    options.beforeRange?.[1] ?? null,
  )
  const afterSummary = summarizeWindow(
    options.afterLabel ?? 'After',
    afterRecords,
    options.afterRange?.[0] ?? null,
    options.afterRange?.[1] ?? null,
  )

  const beforeSkills = new Map(skillAggregates(beforeRecords).map(row => [row.name, row]))
  const afterSkills = new Map(skillAggregates(afterRecords).map(row => [row.name, row]))
  const allNames = new Set([...beforeSkills.keys(), ...afterSkills.keys()])

  const skillDeltas: SkillDeltaRow[] = []
  for (const name of allNames) {
    if (options.skillName && name !== options.skillName) continue
    const before = beforeSkills.get(name) ?? null
    const after = afterSkills.get(name) ?? null
    skillDeltas.push({
      name,
      before,
      after,
      delta: {
        exposures: (after?.exposures ?? 0) - (before?.exposures ?? 0),
        sessions: (after?.sessions ?? 0) - (before?.sessions ?? 0),
        loads: (after?.loads ?? 0) - (before?.loads ?? 0),
        failures: (after?.failures ?? 0) - (before?.failures ?? 0),
        duplicates: (after?.duplicates ?? 0) - (before?.duplicates ?? 0),
        triggerRatePp: ppDelta(before?.triggerRate ?? null, after?.triggerRate ?? null),
        failureRatePp: ppDelta(before?.failureRate ?? null, after?.failureRate ?? null),
        charsAvg:
          before?.charsAvg != null && after?.charsAvg != null
            ? after.charsAvg - before.charsAvg
            : null,
      },
      descriptionChanged: Boolean(before && after && before.description !== after.description),
    })
  }

  skillDeltas.sort(
    (a, b) =>
      Math.abs(b.delta.loads) - Math.abs(a.delta.loads) ||
      Math.abs(b.delta.failures) - Math.abs(a.delta.failures) ||
      a.name.localeCompare(b.name),
  )

  const beforeCatalog = effectiveCatalogOfWindow(beforeRecords)
  const afterCatalog = effectiveCatalogOfWindow(afterRecords, beforeCatalog?.map ?? null)
  const catalogDiff = beforeCatalog && afterCatalog ? diffCatalogEntries(beforeCatalog.entries, afterCatalog.entries) : null

  return {
    before: beforeSummary,
    after: afterSummary,
    delta: {
      sessions: afterSummary.sessions - beforeSummary.sessions,
      loads: afterSummary.loads - beforeSummary.loads,
      failures: afterSummary.failures - beforeSummary.failures,
      duplicates: afterSummary.duplicates - beforeSummary.duplicates,
      catalogChars: afterSummary.catalogChars - beforeSummary.catalogChars,
      injectedChars: afterSummary.injectedChars - beforeSummary.injectedChars,
      failureRatePp: ppDelta(beforeSummary.failureRate, afterSummary.failureRate),
    },
    skills: skillDeltas,
    catalogDiff,
  }
}

export interface SkillCatalogRevisionItem {
  readonly hash: string
  readonly firstSeenAt: number | null
  readonly lastSeenAt: number | null
  readonly description: string
  readonly sessions: number
  readonly loads: number
  readonly failures: number
}

/** Extract chronological description revisions for one skill across all indexed sessions. */
export function skillRevisionHistory(records: readonly SessionFactRecord[], skillName: string): SkillCatalogRevisionItem[] {
  const byDesc = new Map<string, {
    hash: string
    firstSeenAt: number | null
    lastSeenAt: number | null
    description: string
    sessionIds: Set<string>
    loads: number
    failures: number
  }>()

  for (const record of records) {
    const sid = record.session.id
    const catalogs = record.catalogs ?? []
    for (const catalog of catalogs) {
      const entry = catalog.entries?.find(e => e.name === skillName)
      if (!entry) continue
      const desc = entry.description ?? ''
      const time = catalog.time ?? record.session.createdAt ?? null
      let item = byDesc.get(desc)
      if (!item) {
        item = {
          hash: catalog.hash,
          firstSeenAt: time,
          lastSeenAt: time,
          description: desc,
          sessionIds: new Set(),
          loads: 0,
          failures: 0,
        }
        byDesc.set(desc, item)
      }
      item.sessionIds.add(sid)
      if (time != null) {
        if (item.firstSeenAt == null || time < item.firstSeenAt) item.firstSeenAt = time
        if (item.lastSeenAt == null || time > item.lastSeenAt) item.lastSeenAt = time
      }
    }
    for (const inst of record.instances ?? []) {
      if (inst.skill !== skillName) continue
      const active = effectiveCatalogEntries(catalogs, { upToSeq: (inst.trigger?.seq ?? 0) - 1 })
      const activeEntry = active?.map.get(skillName)
      if (!activeEntry) continue
      const item = byDesc.get(activeEntry.description ?? '')
      if (!item) continue
      if (inst.trigger.kind !== 'user') item.loads += 1
      if (inst.load.ok === false) item.failures += 1
    }
  }

  return [...byDesc.values()]
    .map(row => ({
      hash: row.hash,
      firstSeenAt: row.firstSeenAt,
      lastSeenAt: row.lastSeenAt,
      description: row.description,
      sessions: row.sessionIds.size,
      loads: row.loads,
      failures: row.failures,
    }))
    .sort((a, b) => (a.firstSeenAt ?? 0) - (b.firstSeenAt ?? 0))
}
