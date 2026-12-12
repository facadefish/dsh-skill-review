import React from 'react'
import type { Evidence as EvidenceObj, RatioValue } from '../../schema/telemetry.ts'

export function formatRatio(r: RatioValue | null | undefined, unavailableLabel: string): string {
  if (!r || !Number.isFinite(r.denominator) || r.denominator <= 0) return unavailableLabel
  const pct = Math.round(r.value * 100)
  return `${r.numerator}/${r.denominator} (${pct}%)`
}

export function formatNumber(v: number | null | undefined, unavailableLabel: string): string {
  if (typeof v !== 'number' || !Number.isFinite(v)) return unavailableLabel
  return v.toLocaleString()
}

export function formatTimeShort(ts: number | null | undefined, unavailableLabel: string): string {
  if (typeof ts !== 'number' || !Number.isFinite(ts)) return unavailableLabel
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return unavailableLabel
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  const h = String(d.getHours()).padStart(2, '0')
  const min = String(d.getMinutes()).padStart(2, '0')
  return `${m}-${day} ${h}:${min}`
}

export function EvidenceBadge(props: {
  evidence?: EvidenceObj | null
  t: (k: string) => string
}) {
  const { evidence, t } = props
  if (!evidence) return null
  const label =
    evidence.kind === 'missing' && evidence.reason
      ? t(`evidence.reason.${evidence.reason}`)
      : t(`evidence.kind.${evidence.kind}`)
  return (
    <span
      className="dsr-evidence"
      data-kind={evidence.kind}
      data-source={evidence.source ?? undefined}
      data-reason={evidence.reason ?? undefined}
      title={`${evidence.kind}${evidence.source ? `:${evidence.source}` : ''}${evidence.reason ? ` (${evidence.reason})` : ''}`}
    >
      {label}
    </span>
  )
}
