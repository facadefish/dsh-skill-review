import React from 'react'
import type { RatioValue } from '../../schema/telemetry.ts'
import { formatRatio } from './Evidence.tsx'

export function RateMeter(props: {
  rate: RatioValue | null | undefined
  unavailableLabel: string
  tone?: 'brand' | 'danger' | 'ok'
}) {
  const { rate, unavailableLabel, tone = 'brand' } = props
  if (!rate || rate.denominator <= 0) {
    return <span className="dsr-muted">{unavailableLabel}</span>
  }
  const widthPct = Math.max(2, Math.min(100, Math.round(rate.value * 100)))
  return (
    <span className="dsr-meter">
      <span className="dsr-meter-track">
        <span
          className={`dsr-meter-fill ${tone === 'danger' ? 'is-danger' : tone === 'ok' ? 'is-ok' : ''}`}
          style={{ width: `${widthPct}%` }}
        />
      </span>
      <span className="dsr-mono">{formatRatio(rate, unavailableLabel)}</span>
    </span>
  )
}

/**
 * Multi-track SVG swimlane aligning Catalog revisions, Skill Loads, and Compactions
 * along the session's sequence axis.
 */
export function SessionSwimlane(props: {
  catalogs: ReadonlyArray<{ seq: number; entries?: readonly unknown[] }>
  instances: ReadonlyArray<{ id: string; skill: string; trigger: { seq: number; kind: string }; load: { ok: boolean | null } }>
  compactions: ReadonlyArray<{ seq: number; kind: string }>
  onSelectInstance?: (id: string) => void
  t: (k: string) => string
}) {
  const { catalogs, instances, compactions, onSelectInstance, t } = props
  const allSeqs = [
    ...catalogs.map(c => c.seq),
    ...instances.map(i => i.trigger.seq),
    ...compactions.map(c => c.seq),
  ].filter(Number.isFinite)

  if (allSeqs.length === 0) return null
  const minSeq = Math.min(...allSeqs)
  const maxSeq = Math.max(minSeq + 1, ...allSeqs)
  const width = 760
  const height = 104
  const padL = 88
  const padR = 20
  const xOf = (seq: number) => padL + ((seq - minSeq) / (maxSeq - minSeq)) * (width - padL - padR)

  const tracks = [
    { label: t('timeline.catalog'), y: 24 },
    { label: t('timeline.load'), y: 54 },
    { label: t('timeline.compact'), y: 84 },
  ]

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      style={{ width: '100%', height: 108, display: 'block' }}
      role="img"
      aria-label={t('label.swimlane')}
    >
      {tracks.map(tr => (
        <g key={tr.label}>
          <text x={8} y={tr.y + 4} fontSize="11" fill="var(--dsr-text-2)">
            {tr.label}
          </text>
          <line x1={padL} y1={tr.y} x2={width - padR} y2={tr.y} stroke="var(--dsr-border)" />
        </g>
      ))}
      {catalogs.map((c, idx) => (
        <g key={`cat-${c.seq}-${idx}`}>
          <title>{`#${c.seq} ${t('timeline.catalog')} (${c.entries?.length ?? 0})`}</title>
          <rect x={xOf(c.seq) - 3} y={16} width={6} height={16} rx={2} fill="var(--dsr-info)" />
        </g>
      ))}
      {instances.map(inst => {
        const fill =
          inst.load.ok === false
            ? 'var(--dsr-danger)'
            : inst.trigger.kind === 'user'
              ? 'var(--dsr-warn)'
              : 'var(--dsr-ok)'
        return (
          <g
            key={inst.id}
            style={{ cursor: onSelectInstance ? 'pointer' : 'default' }}
            onClick={() => onSelectInstance?.(inst.id)}
          >
            <title>{`#${inst.trigger.seq} ${inst.skill}`}</title>
            <circle cx={xOf(inst.trigger.seq)} cy={54} r={5.5} fill={fill} stroke="var(--dsr-bg)" strokeWidth={1.5} />
          </g>
        )
      })}
      {compactions.map((c, idx) => (
        <g key={`cmp-${c.seq}-${idx}`}>
          <title>{`#${c.seq} ${c.kind}`}</title>
          <polygon
            points={`${xOf(c.seq)},77 ${xOf(c.seq) + 6},90 ${xOf(c.seq) - 6},90`}
            fill="var(--dsr-warn)"
          />
        </g>
      ))}
    </svg>
  )
}
