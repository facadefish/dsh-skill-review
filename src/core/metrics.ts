import {
  INDEX_SCHEMA_VERSION,
  TELEMETRY_SPEC_VERSION,
  type SessionFactRecord,
  type SessionSummaryRow,
  type SkillAggregateRow,
  type TelemetryManifest,
} from '../schema/telemetry.ts'
import { republishCount } from './catalog.ts'
import { coverageEvidence, fact, inference, missing } from './evidence.ts'
import { countInstances } from './instances.ts'
import { projectOf } from './parse.ts'
import { classifySkill, compareSkillDisposition } from './recommendations.ts'
import { ratio } from './summarize.ts'

function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function avg(values: readonly (number | null | undefined)[]): number | null {
  const list = values.filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
  if (list.length === 0) return null
  return Math.round(list.reduce((a, b) => a + b, 0) / list.length)
}

export interface RegistryRowLite {
  readonly name: string
  readonly description?: string
  readonly source?: string | null
  readonly provider?: string | null
}

export interface RegistrySnapshotLite {
  readonly hash?: string | null
  readonly rows?: readonly RegistryRowLite[]
}

export function sessionRow(record: SessionFactRecord): SessionSummaryRow {
  const session = record.session ?? ({} as SessionFactRecord['session'])
  const counts = record.counts ?? ({} as SessionFactRecord['counts'])
  const catalogs = record.catalogs ?? []
  const instances = record.instances ?? []
  const coverage = record?.capture?.coverage ?? null
  const captured = Boolean(coverage)
  const instanceCounts = countInstances(instances)
  const names = [...new Set(instances.map(instance => instance.skill).filter(Boolean))]
  const updatedAt = finite(record?.revision?.mtimeMs) ?? finite(session.updatedAt) ?? null
  const fallbackTitle = `${session.project ?? projectOf(session.cwd)} · ${
    session.createdAt ? new Date(session.createdAt).toISOString().slice(0, 16).replace('T', ' ') : '时间未知'
  }`
  return {
    id: session.id ?? 'unknown',
    title: typeof session.title === 'string' && session.title.trim() ? session.title.trim() : fallbackTitle,
    cwd: session.cwd ?? '',
    project: session.project ?? projectOf(session.cwd),
    createdAt: finite(session.createdAt),
    updatedAt,
    origin: session.origin ?? null,
    parent: session.parent ?? null,
    depth: session.depth ?? 0,
    turns: counts.turns ?? 0,
    catalogMessages: counts.catalogMessages ?? 0,
    catalogRevisions: catalogs.length > 0 ? republishCount(catalogs) + 1 : 0,
    catalogChars: counts.catalogChars ?? 0,
    loads: instanceCounts.loads,
    userLoads: instanceCounts.userLoads,
    completed: instanceCounts.completed,
    failures: instanceCounts.failures,
    duplicates: instanceCounts.duplicates,
    outsideCatalogLoads: instanceCounts.outsideCatalogLoads,
    hasInCatalogTrigger: instances.some(instance => instance.catalog?.status === 'in-catalog'),
    skills: names,
    capture: coverage,
    captureEvidence: coverageEvidence(captured ? 'captured' : 'not-captured'),
  }
}

/** Single canonical aggregation formula for all skill-level numbers. */
export function skillAggregates(
  records: readonly SessionFactRecord[] = [],
  options: { registry?: RegistrySnapshotLite | null } = {},
): SkillAggregateRow[] {
  const registry = options.registry ?? null
  const registryByName = new Map((registry?.rows ?? []).filter(row => row.name).map(row => [row.name, row]))
  const skills = new Map<string, {
    name: string
    description: string
    sources: Set<string>
    provider: string | null
    exposureSessions: Set<string>
    catalogChars: number
    triggeredSessions: Set<string>
    inCatalogTriggeredSessions: Set<string>
    outsideCatalogLoads: number
    loads: number
    userLoads: number
    completed: number
    failures: number
    duplicates: number
    instances: number
    chars: number[]
    tokens: number[]
  }>()

  const touch = (name: string) => {
    let row = skills.get(name)
    if (!row) {
      row = {
        name,
        description: '',
        sources: new Set(),
        provider: null,
        exposureSessions: new Set(),
        catalogChars: 0,
        triggeredSessions: new Set(),
        inCatalogTriggeredSessions: new Set(),
        outsideCatalogLoads: 0,
        loads: 0,
        userLoads: 0,
        completed: 0,
        failures: 0,
        duplicates: 0,
        instances: 0,
        chars: [],
        tokens: [],
      }
      skills.set(name, row)
    }
    return row
  }

  for (const name of registryByName.keys()) touch(name)

  for (const record of records) {
    const sid = record?.session?.id ?? 'unknown'
    for (const catalog of record.catalogs ?? []) {
      for (const entry of catalog.entries ?? []) {
        if (!entry?.name) continue
        const row = touch(entry.name)
        row.exposureSessions.add(sid)
        row.catalogChars += entry.name.length + (entry.description?.length ?? 0)
        if (!row.description && entry.description) row.description = entry.description
      }
    }
    for (const instance of record.instances ?? []) {
      const name = instance?.skill
      if (!name) continue
      const row = touch(name)
      row.instances += 1
      row.triggeredSessions.add(sid)
      if (instance.catalog?.status === 'in-catalog') row.inCatalogTriggeredSessions.add(sid)
      if (instance.catalog?.status === 'outside-catalog') row.outsideCatalogLoads += 1
      if (instance.trigger?.kind === 'user') {
        row.userLoads += 1
      } else {
        row.loads += 1
        if (typeof instance.load?.chars === 'number') row.chars.push(instance.load.chars)
        if (typeof instance.load?.tokensEst === 'number') row.tokens.push(instance.load.tokensEst)
      }
      if (typeof instance.load?.ok === 'boolean') row.completed += 1
      if (instance.load?.ok === false) row.failures += 1
      if (instance.repeat === true) row.duplicates += 1
      if (!row.description) {
        const hit = (record.catalogs ?? []).find(catalog => (catalog.entries ?? []).some(entry => entry.name === name))
        const entry = hit?.entries?.find(e => e.name === name)
        if (entry?.description) row.description = entry.description
      }
      if (instance?.load?.source) row.sources.add(instance.load.source)
      if (instance?.load?.provider) row.provider = instance.load.provider
    }
  }

  return [...skills.values()]
    .map(row => {
      const registryRow = registryByName.get(row.name) ?? null
      const sources = [...row.sources]
      const source = sources[0] ?? registryRow?.source ?? null
      const sourceKind: 'fact' | 'inference' | 'missing' = sources.length > 0
        ? 'fact'
        : registryRow?.source ? (row.instances === 0 ? 'fact' : 'inference') : 'missing'
      const sourceEvidence = sources.length > 0
        ? fact('log')
        : sourceKind === 'fact' ? fact('registry')
          : sourceKind === 'inference' ? inference('registry') : missing('unavailable')
      const aggregate = {
        name: row.name,
        description: row.description || registryRow?.description || '',
        source,
        sources,
        sourceKind,
        sourceEvidence,
        provider: row.provider ?? registryRow?.provider ?? null,
        registered: registryByName.has(row.name),
        exposures: row.exposureSessions.size,
        catalogChars: row.catalogChars,
        sessions: row.triggeredSessions.size,
        inCatalogTriggeredSessions: row.inCatalogTriggeredSessions.size,
        outsideCatalogLoads: row.outsideCatalogLoads,
        loads: row.loads,
        userLoads: row.userLoads,
        completed: row.completed,
        failures: row.failures,
        duplicates: row.duplicates,
        instances: row.instances,
        charsAvg: avg(row.chars),
        tokensAvg: avg(row.tokens),
        triggerRate: ratio(row.inCatalogTriggeredSessions.size, row.exposureSessions.size),
        failureRate: ratio(row.failures, row.completed),
      }
      return { ...aggregate, advice: classifySkill(aggregate) }
    })
    .sort(compareSkillDisposition)
}

export function buildManifest(
  records: readonly SessionFactRecord[],
  options: { builtAt?: number; registry?: RegistrySnapshotLite | null } = {},
): TelemetryManifest {
  const registry = options.registry ?? null
  const sessions = records
    .map(record => sessionRow(record))
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))

  const captureSince = records.reduce<number | null>((min, record) => {
    const since = record?.capture?.coverage?.since
    if (typeof since !== 'number' || !Number.isFinite(since)) return min
    return min == null ? since : Math.min(min, since)
  }, null)

  const skillRows = skillAggregates(records, { registry })

  const totals = {
    sessions: sessions.length,
    skills: skillRows.length,
    loads: sessions.reduce((sum, row) => sum + row.loads, 0),
    userLoads: sessions.reduce((sum, row) => sum + row.userLoads, 0),
    failures: sessions.reduce((sum, row) => sum + row.failures, 0),
    completed: sessions.reduce((sum, row) => sum + row.completed, 0),
    chars: sessions.reduce((sum, row) => sum + (row.catalogChars ?? 0), 0),
    injectedChars: records.reduce(
      (sum, record) =>
        sum +
        (record?.instances ?? []).reduce(
          (inner, instance) => inner + (instance?.trigger?.kind === 'user' ? 0 : (instance?.load?.chars ?? 0)),
          0,
        ),
      0,
    ),
  }

  return {
    specVersion: TELEMETRY_SPEC_VERSION,
    schemaVersion: INDEX_SCHEMA_VERSION,
    builtAt: options.builtAt ?? Date.now(),
    captureSince,
    registryHash: registry?.hash ?? null,
    totals,
    sessions,
    skills: skillRows,
  }
}

export function reviewCandidateSkills(manifest: TelemetryManifest | null | undefined) {
  return (manifest?.skills ?? [])
    .filter(row => row.advice.disposition === 'review')
    .map(row => ({
      name: row.name,
      exposures: row.exposures,
      catalogChars: row.catalogChars,
      description: row.description,
      source: row.source,
    }))
}
