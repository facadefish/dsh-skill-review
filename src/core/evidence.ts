import type { Evidence, EvidenceKind, EvidenceReason, EvidenceSource } from '../schema/telemetry.ts'

export const EVIDENCE_KINDS = Object.freeze<readonly EvidenceKind[]>([
  'fact', 'association', 'inference', 'estimate', 'missing',
])
export const EVIDENCE_SOURCES = Object.freeze<readonly EvidenceSource[]>([
  'log', 'capture', 'registry', 'path',
])
export const EVIDENCE_REASONS = Object.freeze<readonly EvidenceReason[]>([
  'not-captured', 'unobservable', 'unavailable',
])

const make = (
  kind: EvidenceKind,
  source: EvidenceSource | null = null,
  reason: EvidenceReason | null = null,
  at: number | null = null,
): Evidence => ({ kind, source, reason, at })

export const fact = (source: EvidenceSource = 'log', at: number | null = null): Evidence =>
  make('fact', source, null, at)

export const association = (source: EvidenceSource = 'log'): Evidence =>
  make('association', source)

export const inference = (source: EvidenceSource = 'path'): Evidence =>
  make('inference', source)

export const estimate = (source: EvidenceSource = 'log'): Evidence =>
  make('estimate', source)

export const missing = (reason: EvidenceReason): Evidence => {
  if (!EVIDENCE_REASONS.includes(reason)) throw new Error(`未知缺失原因：${reason}`)
  return make('missing', null, reason)
}

export function coverageEvidence(coverage: 'captured' | 'not-captured' | 'unavailable'): Evidence {
  if (coverage === 'captured') return fact('capture')
  if (coverage === 'not-captured') return missing('not-captured')
  return missing('unavailable')
}

export function evidenceKey(evidence: Evidence | null | undefined): string | null {
  if (!evidence) return null
  if (evidence.kind === 'missing') return `missing:${evidence.reason}`
  return `${evidence.kind}:${evidence.source ?? 'none'}`
}

export function isEvidence(value: unknown): value is Evidence {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  if (!EVIDENCE_KINDS.includes(v.kind as EvidenceKind)) return false
  if (v.source !== null && !EVIDENCE_SOURCES.includes(v.source as EvidenceSource)) return false
  if (v.reason !== null && !EVIDENCE_REASONS.includes(v.reason as EvidenceReason)) return false
  if (v.kind === 'missing' && v.reason === null) return false
  if (v.kind !== 'missing' && v.reason !== null) return false
  return true
}
