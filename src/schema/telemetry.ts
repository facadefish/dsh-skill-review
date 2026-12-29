/**
 * Open Skill Telemetry Schema v1 — Harness-agnostic canonical data contract.
 *
 * All consumers (DSH Web/Desktop UI, right sidebar companion, Cordis Service,
 * HTTP/SSE API, standalone CLI, and third-party plugins) share these exact types
 * and runtime validators.
 *
 * @module dsh-skill-review/schema
 */

export const TELEMETRY_SPEC_VERSION = '1.1.0' as const
export const INDEX_SCHEMA_VERSION = 7 as const

export type EvidenceKind = 'fact' | 'association' | 'inference' | 'estimate' | 'missing'
export type EvidenceSource = 'log' | 'capture' | 'registry' | 'path'
export type EvidenceReason = 'not-captured' | 'unobservable' | 'unavailable'

export interface Evidence {
  readonly kind: EvidenceKind
  readonly source: EvidenceSource | null
  readonly reason: EvidenceReason | null
  readonly at: number | null
}

export interface RatioValue {
  readonly numerator: number
  readonly denominator: number
  readonly value: number
}

export type CatalogStatus = 'in-catalog' | 'outside-catalog' | 'unobservable'

export interface CatalogEntry {
  readonly name: string
  readonly description: string
}

export interface CatalogSnapshot {
  readonly seq: number
  readonly time: number | null
  readonly turn: number | null
  readonly step: number | null
  readonly update: boolean
  readonly form: string | null
  readonly provider: string | null
  readonly chars: number
  readonly hash: string
  readonly entries: readonly CatalogEntry[]
  readonly source?: 'log' | 'capture'
}

export interface ResourceBaseDirectory {
  readonly kind: 'directory'
  readonly path: string
}

export interface ResourceBaseOpaque {
  readonly kind: 'opaque'
  readonly description: string
}

export interface ResourceBaseUrl {
  readonly kind: 'url'
  readonly url: string
}

export type SkillResourceBase = ResourceBaseDirectory | ResourceBaseOpaque | ResourceBaseUrl

export type SkillSourceKind =
  | 'project-dsh'
  | 'project-agents'
  | 'user-dsh'
  | 'user-agents'
  | 'runtime'
  | 'bundled'
  | 'custom'
  | (string & {})

export interface SessionCounts {
  readonly events: number
  readonly turns: number
  readonly catalogMessages: number
  readonly catalogChars: number
  readonly loads: number
  readonly userLoads: number
  readonly completed: number
  readonly failures: number
  readonly duplicates: number
  readonly outsideCatalogLoads: number
}

export interface InstanceTrigger {
  readonly kind: 'model' | 'user'
  readonly callId: string | null
  readonly args: string | null
  readonly seq: number
  readonly time: number | null
  readonly turn: number | null
  readonly step: number | null
  readonly userSeq: number | null
  readonly assistantSeq: number | null
}

export interface InstanceCatalogRelation {
  readonly status: CatalogStatus
  readonly catalogSeq: number | null
  readonly catalogHash: string | null
}

export type InstanceError =
  | string
  | {
      readonly reason?: string
      readonly message?: string
      readonly code?: string
      readonly [key: string]: unknown
    }

export interface InstanceLoad {
  readonly seq: number
  readonly resultSeq: number | null
  readonly ok: boolean | null
  readonly error: InstanceError | null
  readonly ms: number | null
  readonly chars: number | null
  readonly tokensEst: number | null
  readonly contentHash: string | null
  readonly version: string | null
  readonly resourceBase: SkillResourceBase | null
  readonly source: SkillSourceKind | null
  readonly provider: string | null
  readonly path: string | null
  readonly emptyContent: boolean
  readonly tier?: 'direct' | 'log' | 'capture'
}

export interface TodoSnapshot {
  readonly content: string
  readonly status: string
}

export interface InstanceMoment {
  readonly turn: number | null
  readonly step: number | null
  readonly planMode: boolean | null
  readonly todos: readonly TodoSnapshot[]
  readonly userText: string
  readonly assistantText: string
}

export interface InstanceImpact {
  readonly window: {
    readonly fromSeq: number
    readonly toSeq: number | null
  }
  readonly nextAssistantSeq: number | null
  readonly assistantExcerpt: string
  readonly toolsAfter: readonly string[]
  readonly files: readonly string[]
  readonly carryOver: readonly string[]
  readonly compactedAt: number | null
}

export interface SkillInstance {
  readonly id: string
  readonly skill: string
  readonly ordinal?: number
  readonly repeat?: boolean
  readonly sameContentAs?: string | null
  readonly injectionDuplicate?: boolean
  readonly trigger: InstanceTrigger
  readonly catalog: InstanceCatalogRelation
  readonly load: InstanceLoad
  readonly moment: InstanceMoment
  readonly impact: InstanceImpact
  readonly activity: 'active' | 'no-activity' | 'pending' | string
  readonly notes: string[]
  readonly tier?: 'log' | 'capture'
}

export interface CaptureCoverage {
  readonly fromSeq: number
  readonly toSeq: number
  readonly since: number | null
}

export interface TimelineEvent {
  readonly seq: number
  readonly time: number | null
  readonly turn: number | null
  readonly step: number | null
  readonly type: 'catalog' | 'invoke' | 'load' | 'result' | 'compact' | 'files'
  readonly skill?: string
  readonly instanceId?: string
  readonly label: string
  readonly detail: Record<string, unknown>
}

export interface TurnSpan {
  readonly turn: number
  readonly startSeq: number
  readonly endSeq: number | null
  readonly startTime: number | null
  readonly endTime: number | null
}

export interface BlankRange {
  readonly fromTurn: number
  readonly toTurn: number
  readonly fromSeq: number
  readonly toSeq: number | null
  readonly turns: number
}

export interface CompactionRecord {
  readonly seq: number
  readonly time: number | null
  readonly turn: number | null
  readonly kind: 'summary' | 'prune'
  readonly shadowed: readonly number[]
  readonly shadowedTokens: number | null
}

export interface WorkspaceFileEntry {
  readonly path: string
  readonly display: string
}

export interface WorkspaceChangeRecord {
  readonly seq: number
  readonly time: number | null
  readonly turn: number | null
  readonly files: readonly WorkspaceFileEntry[]
  readonly total: number
  readonly added: number | null
  readonly deleted: number | null
}

export interface SessionMeta {
  readonly id: string
  readonly title: string | null
  readonly cwd: string
  readonly project: string
  readonly createdAt: number | null
  readonly updatedAt: number | null
  readonly origin: string | null
  readonly parent: string | null
  readonly depth: number
  readonly agentPreset: string | null
  readonly isSeeded: boolean
  readonly subagent: boolean
  readonly harness?: string
}

export interface SessionFactRecord {
  readonly schemaVersion: number
  readonly session: SessionMeta
  readonly revision: {
    readonly mtimeMs: number | null
    readonly sizeBytes: number | null
  }
  readonly counts: SessionCounts
  readonly catalogs: CatalogSnapshot[]
  readonly invocations: Array<Record<string, unknown>>
  readonly loads: Array<Record<string, unknown>>
  readonly results: Array<Record<string, unknown>>
  readonly instances: SkillInstance[]
  readonly timeline: TimelineEvent[]
  readonly turns: TurnSpan[]
  readonly blanks: BlankRange[]
  readonly compactions: CompactionRecord[]
  readonly workspace: WorkspaceChangeRecord[]
  readonly capture?: { readonly coverage: CaptureCoverage | null }
  readonly unreadable?: string | null
  readonly notes?: string[]
}

export interface SessionSummaryRow {
  readonly id: string
  readonly title: string
  readonly cwd: string
  readonly project: string
  readonly createdAt: number | null
  readonly updatedAt: number | null
  readonly origin: string | null
  readonly parent: string | null
  readonly depth: number
  readonly turns: number
  readonly catalogMessages: number
  readonly catalogRevisions: number
  readonly catalogChars: number
  readonly loads: number
  readonly userLoads: number
  readonly completed: number
  readonly failures: number
  readonly duplicates: number
  readonly outsideCatalogLoads: number
  readonly hasInCatalogTrigger?: boolean
  readonly skills: readonly string[]
  readonly capture: CaptureCoverage | null
  readonly captureEvidence: Evidence
}

export type SkillDisposition = 'keep' | 'repair' | 'review' | 'observe' | 'unexposed'
export type SkillDispositionReason =
  | 'completed-loads'
  | 'loads-failed'
  | 'inactive-catalog'
  | 'insufficient-catalog'
  | 'loads-pending'
  | 'no-catalog-exposure'

export interface SkillAdvice {
  readonly disposition: SkillDisposition
  readonly reason: SkillDispositionReason
}

export interface SkillAggregateRow {
  readonly name: string
  readonly description: string
  readonly source: string | null
  readonly sources: readonly string[]
  readonly sourceKind: 'fact' | 'inference' | 'missing'
  readonly sourceEvidence: Evidence
  readonly provider: string | null
  readonly registered: boolean
  readonly exposures: number
  readonly catalogChars: number
  readonly sessions: number
  readonly inCatalogTriggeredSessions: number
  readonly outsideCatalogLoads: number
  readonly loads: number
  readonly userLoads: number
  readonly completed: number
  readonly failures: number
  readonly duplicates: number
  readonly instances: number
  readonly charsAvg: number | null
  readonly tokensAvg: number | null
  readonly triggerRate: RatioValue | null
  readonly failureRate: RatioValue | null
  readonly advice: SkillAdvice
}

export interface ManifestTotals {
  readonly sessions: number
  readonly skills: number
  readonly loads: number
  readonly userLoads: number
  readonly failures: number
  readonly completed: number
  readonly chars: number
  readonly injectedChars: number
}

export interface TelemetryManifest {
  readonly specVersion?: string
  readonly schemaVersion: number
  readonly builtAt: number
  readonly captureSince: number | null
  readonly registryHash: string | null
  readonly totals: ManifestTotals
  readonly sessions: SessionSummaryRow[]
  readonly skills: SkillAggregateRow[]
}

/**
 * Harness adapter contract: any Agent Harness (DSH v4/v5, Claude Code, Codex,
 * OpenClaw, etc.) can plug into the Skill Telemetry Core by implementing this
 * read-only interface.
 */
export interface HarnessLogDescriptor {
  readonly id: string
  readonly file: string
  readonly dir: string
  readonly sizeBytes: number
  readonly mtimeMs: number
  readonly harness: string
  readonly formatVersion: number | null
}

export interface CanonicalLogRead {
  readonly header: Record<string, unknown>
  readonly events: Array<Record<string, unknown>>
  readonly badLines: number
  readonly frames: number
  readonly failedFrames: number
  readonly tornRecovered: boolean
  readonly error: string | null
}

export interface HarnessLogAdapter {
  readonly id: string
  readonly displayName: string
  listLogs(root: string): HarnessLogDescriptor[]
  readLog(file: string): CanonicalLogRead
  readLogAsync?(file: string): Promise<CanonicalLogRead>
}

/** JSON Schema descriptor for external consumers & CI verification. */
export const TELEMETRY_JSON_SCHEMA = Object.freeze({
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'https://github.com/facadefish/dsh-skill-review/schema/telemetry-v1.json',
  title: 'Open Skill Telemetry Manifest v1',
  type: 'object',
  required: ['schemaVersion', 'builtAt', 'totals', 'sessions', 'skills'],
  properties: {
    specVersion: { type: 'string' },
    schemaVersion: { type: 'integer', minimum: 1 },
    builtAt: { type: 'number' },
    captureSince: { type: ['number', 'null'] },
    registryHash: { type: ['string', 'null'] },
    totals: {
      type: 'object',
      required: ['sessions', 'skills', 'loads', 'userLoads', 'failures', 'completed', 'chars', 'injectedChars'],
    },
    sessions: { type: 'array' },
    skills: { type: 'array' },
  },
})

/** Runtime structural validation for external consumers & tests. */
export function validateManifest(value: unknown): { ok: boolean; errors: string[] } {
  const errors: string[] = []
  if (!value || typeof value !== 'object') return { ok: false, errors: ['manifest must be an object'] }
  const m = value as Record<string, unknown>
  if (typeof m.schemaVersion !== 'number') errors.push('schemaVersion must be a number')
  if (typeof m.builtAt !== 'number') errors.push('builtAt must be a number')
  if (!m.totals || typeof m.totals !== 'object') {
    errors.push('totals must be an object')
  } else {
    const t = m.totals as Record<string, unknown>
    for (const key of ['sessions', 'skills', 'loads', 'userLoads', 'failures', 'completed', 'chars', 'injectedChars']) {
      if (typeof t[key] !== 'number' || !Number.isFinite(t[key] as number)) {
        errors.push(`totals.${key} must be a finite number`)
      }
    }
  }
  if (!Array.isArray(m.sessions)) errors.push('sessions must be an array')
  if (!Array.isArray(m.skills)) errors.push('skills must be an array')
  return { ok: errors.length === 0, errors }
}
