import React, { useState } from 'react'
import type { RouteState } from '../api-client.ts'
import { formatNumber, formatRatio } from '../components/Evidence.tsx'
import { NativeButton, NativeInput, NativeTag } from '../primitives.ts'

function formatDelta(n: number | null | undefined, suffix = ''): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—'
  if (n === 0) return `0${suffix}`
  return `${n > 0 ? '+' : ''}${n}${suffix}`
}

export function CompareView(props: {
  data: any
  splitAt: string
  skillFilter: string
  onApply: (next: { splitAt: string; skill: string }) => void
  onNavigate: (route: RouteState) => void
  t: (k: string) => string
}) {
  const { data, splitAt, skillFilter, onApply, onNavigate, t } = props
  const [draftDate, setDraftDate] = useState(splitAt)
  const [draftSkill, setDraftSkill] = useState(skillFilter)
  const unavail = t('state.unavailable')

  const before = data?.before ?? {}
  const after = data?.after ?? {}
  const delta = data?.delta ?? {}
  const catalogDiff = data?.catalogDiff ?? null

  return (
    <section className="dsr-view dsr-view-compare" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="dsr-card">
        <div className="dsr-toolbar" style={{ justifyContent: 'space-between' }}>
          <div className="dsr-toolbar">
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span className="dsr-muted">{t('label.splitAt')}</span>
              <NativeInput
                type="date"
                value={draftDate}
                onChange={setDraftDate}
                ariaLabel={t('label.splitAt')}
              />
            </label>
            <NativeInput
              value={draftSkill}
              onChange={setDraftSkill}
              placeholder={t('state.skillSearchPlaceholder')}
            />
            <NativeButton
              variant="primary"
              onClick={() => onApply({ splitAt: draftDate, skill: draftSkill.trim() })}
            >
              {t('action.search')}
            </NativeButton>
          </div>
          <NativeTag tone="neutral">
            {before.sessions ?? 0} → {after.sessions ?? 0} {t('label.sessions')}
          </NativeTag>
        </div>
      </div>

      {/* Side-by-side summary KPIs */}
      <div className="dsr-grid-3">
        <div className="dsr-card">
          <h3 className="dsr-card-title">{t('label.before')}</h3>
          <div className="dsr-mono">
            {t('label.sessions')}: {formatNumber(before.sessions, unavail)} · {t('label.loads')}: {formatNumber(before.loads, unavail)}
          </div>
          <div className="dsr-muted">
            {t('label.failureRate')}: {formatRatio(before.failureRate, unavail)} · {t('label.duplicates')}: {formatNumber(before.duplicates, unavail)}
          </div>
        </div>
        <div className="dsr-card">
          <h3 className="dsr-card-title">{t('label.after')}</h3>
          <div className="dsr-mono">
            {t('label.sessions')}: {formatNumber(after.sessions, unavail)} · {t('label.loads')}: {formatNumber(after.loads, unavail)}
          </div>
          <div className="dsr-muted">
            {t('label.failureRate')}: {formatRatio(after.failureRate, unavail)} · {t('label.duplicates')}: {formatNumber(after.duplicates, unavail)}
          </div>
        </div>
        <div className="dsr-card">
          <h3 className="dsr-card-title">{t('label.delta')}</h3>
          <div className="dsr-mono">
            {t('label.loads')}: {formatDelta(delta.loads)} · {t('label.failures')}: {formatDelta(delta.failures)}
          </div>
          <div className="dsr-muted">
            {t('label.failureRate')}: {formatDelta(delta.failureRatePp, 'pp')} · {t('label.catalogChars')}: {formatDelta(delta.catalogChars)}
          </div>
        </div>
      </div>

      {/* Skill Delta Table */}
      <div className="dsr-card" style={{ padding: 0, overflow: 'hidden' }}>
        <div className="dsr-table-wrap">
          <table className="dsr-table">
            <thead>
              <tr>
                <th>{t('label.name')}</th>
                <th className="dsr-num">{t('label.before')} ({t('label.loads')})</th>
                <th className="dsr-num">{t('label.after')} ({t('label.loads')})</th>
                <th className="dsr-num">Δ {t('label.loads')}</th>
                <th className="dsr-num">Δ {t('label.triggerRate')}</th>
                <th className="dsr-num">Δ {t('label.failureRate')}</th>
                <th className="dsr-num">Δ {t('label.charsAvg')}</th>
              </tr>
            </thead>
            <tbody>
              {(data?.skills ?? []).map((row: any) => (
                <tr key={row.name}>
                  <td>
                    <button type="button" className="dsr-link dsr-mono" onClick={() => onNavigate({ view: 'skill', name: row.name })}>
                      {row.name}
                    </button>
                    {row.descriptionChanged && <>{' '}<NativeTag tone="info">desc Δ</NativeTag></>}
                  </td>
                  <td className="dsr-num">{row.before?.loads ?? 0}</td>
                  <td className="dsr-num">{row.after?.loads ?? 0}</td>
                  <td className="dsr-num">{formatDelta(row.delta?.loads)}</td>
                  <td className="dsr-num">{formatDelta(row.delta?.triggerRatePp, 'pp')}</td>
                  <td className="dsr-num">{formatDelta(row.delta?.failureRatePp, 'pp')}</td>
                  <td className="dsr-num">{formatDelta(row.delta?.charsAvg)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Catalog Description Diff */}
      {catalogDiff && (catalogDiff.added.length > 0 || catalogDiff.removed.length > 0 || catalogDiff.changed.length > 0) && (
        <div className="dsr-card">
          <div className="dsr-card-head">
            <h3 className="dsr-card-title">{t('label.catalogDiff')}</h3>
            <div className="dsr-toolbar">
              <NativeTag tone="success">+{catalogDiff.added.length}</NativeTag>
              <NativeTag tone="danger">-{catalogDiff.removed.length}</NativeTag>
              <NativeTag tone="info">~{catalogDiff.changed.length}</NativeTag>
            </div>
          </div>
          {catalogDiff.changed.map((ch: any) => (
            <div key={ch.name} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span className="dsr-mono" style={{ fontWeight: 600 }}>{ch.name}</span>
              <div className="dsr-diff-box">
                <div className="dsr-diff-del">- {ch.before}</div>
                <div className="dsr-diff-add">+ {ch.after}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
