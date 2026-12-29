import React, { useMemo, useState } from 'react'
import type { RouteState } from '../api-client.ts'
import { RateMeter } from '../components/Charts.tsx'
import { DispositionTag } from '../components/Disposition.tsx'
import { EvidenceBadge, formatNumber } from '../components/Evidence.tsx'
import { NativeInput, NativeTag } from '../primitives.ts'

const DISPOSITIONS = ['repair', 'review', 'observe', 'unexposed', 'keep'] as const

export function SkillsView(props: {
  data: any
  sort: string
  onSortChange: (sort: string) => void
  onNavigate: (route: RouteState) => void
  t: (k: string) => string
}) {
  const { data, sort, onSortChange, onNavigate, t } = props
  const [query, setQuery] = useState('')
  const [disposition, setDisposition] = useState('')
  const unavail = t('state.unavailable')
  const allRows: any[] = data?.rows ?? []

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return allRows.filter(row => {
      if (disposition && row.advice?.disposition !== disposition) return false
      if (q && !`${row.name} ${row.description ?? ''} ${row.source ?? ''}`.toLowerCase().includes(q)) return false
      return true
    })
  }, [allRows, query, disposition])

  return (
    <section className="dsr-view dsr-view-skills" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="dsr-toolbar">
        <NativeInput value={query} onChange={setQuery} placeholder={t('state.skillSearchPlaceholder')} className="dsr-search" />
        <select className="dsr-select" aria-label={t('label.disposition')} value={disposition} onChange={e => setDisposition(e.target.value)}>
          <option value="">{t('label.allDispositions')}</option>
          {DISPOSITIONS.map(value => <option key={value} value={value}>{t(`advice.${value}`)}</option>)}
        </select>
        <select className="dsr-select" aria-label={t('label.sort')} value={sort} onChange={e => onSortChange(e.target.value)}>
          <option value="action">{t('label.actionPriority')}</option>
          <option value="catalogChars">{t('label.catalogEntryChars')}</option>
          <option value="exposures">{t('label.exposures')}</option>
          <option value="loads">{t('label.loads')}</option>
          <option value="failures">{t('label.failures')}</option>
          <option value="name">{t('label.name')}</option>
        </select>
        <NativeTag tone="neutral">{filtered.length} / {allRows.length}</NativeTag>
      </div>

      <p className="dsr-muted">{t('label.reviewThreshold')}: {data?.rules?.minExposureSessions ?? 5} · {t('label.catalogCostNote')}</p>

      <div className="dsr-card" style={{ padding: 0, overflow: 'hidden' }}>
        {filtered.length === 0 ? (
          <div style={{ padding: 20 }}><p className="dsr-muted">{t('state.emptyFilter')}</p></div>
        ) : (
          <div className="dsr-table-wrap" tabIndex={0} role="region" aria-label={t('nav.skills')}>
            <table className="dsr-table">
              <thead>
                <tr>
                  <th>{t('label.disposition')}</th>
                  <th>{t('label.name')}</th>
                  <th className="dsr-num">{t('label.exposures')}</th>
                  <th>{t('label.triggerRate')}</th>
                  <th className="dsr-num">{t('label.loads')}</th>
                  <th>{t('label.failureRate')}</th>
                  <th className="dsr-num">{t('label.catalogEntryChars')}</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(row => (
                  <tr key={row.name}>
                    <td><DispositionTag advice={row.advice} t={t} /></td>
                    <th scope="row">
                      <button type="button" className="dsr-link" onClick={() => onNavigate({ view: 'skill', name: row.name })}>{row.name}</button>
                      {row.description && <div className="dsr-muted dsr-cell-description">{row.description}</div>}
                      <div className="dsr-cell-meta">
                        <NativeTag tone="neutral">{row.source ?? t('state.sourceUnknown')}</NativeTag>
                        <EvidenceBadge evidence={row.sourceEvidence} t={t} />
                      </div>
                    </th>
                    <td className="dsr-num">{row.exposures}</td>
                    <td><RateMeter rate={row.triggerRate} unavailableLabel={unavail} /></td>
                    <td className="dsr-num">{row.loads}{row.userLoads > 0 && <span className="dsr-muted"> (+{row.userLoads})</span>}</td>
                    <td><RateMeter rate={row.failureRate} unavailableLabel={unavail} tone={(row.failures ?? 0) > 0 ? 'danger' : 'ok'} /></td>
                    <td className="dsr-num">{formatNumber(row.catalogChars, unavail)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}
