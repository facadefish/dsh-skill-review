import React, { useMemo, useState } from 'react'
import type { RouteState } from '../api-client.ts'
import { RateMeter } from '../components/Charts.tsx'
import { EvidenceBadge, formatNumber } from '../components/Evidence.tsx'
import { NativeInput, NativeTag } from '../primitives.ts'

export function SkillsView(props: {
  data: any
  sort: string
  onSortChange: (sort: string) => void
  onNavigate: (route: RouteState) => void
  t: (k: string) => string
}) {
  const { data, sort, onSortChange, onNavigate, t } = props
  const [query, setQuery] = useState('')
  const [sourceFilter, setSourceFilter] = useState('')
  const [touchedOnly, setTouchedOnly] = useState(false)
  const unavail = t('state.unavailable')

  const allRows: any[] = data?.rows ?? []
  const sources = useMemo(
    () => [...new Set(allRows.map(r => r.source).filter(Boolean))].sort(),
    [allRows],
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return allRows.filter(row => {
      if (touchedOnly && (row.loads ?? 0) + (row.userLoads ?? 0) === 0) return false
      if (sourceFilter && row.source !== sourceFilter) return false
      if (q && !`${row.name} ${row.description ?? ''} ${row.source ?? ''}`.toLowerCase().includes(q)) return false
      return true
    })
  }, [allRows, query, sourceFilter, touchedOnly])

  return (
    <section className="dsr-view dsr-view-skills" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="dsr-toolbar">
        <NativeInput
          value={query}
          onChange={setQuery}
          placeholder={t('state.skillSearchPlaceholder')}
          className="dsr-search"
        />
        <select
          className="dsr-select"
          aria-label={t('label.sources')}
          value={sourceFilter}
          onChange={e => setSourceFilter(e.target.value)}
        >
          <option value="">{t('label.allSources')}</option>
          {sources.map(src => (
            <option key={src} value={src}>
              {src}
            </option>
          ))}
        </select>
        <select
          className="dsr-select"
          aria-label="sort"
          value={sort}
          onChange={e => onSortChange(e.target.value)}
        >
          <option value="loads">{t('label.loads')}</option>
          <option value="exposures">{t('label.exposures')}</option>
          <option value="sessions">{t('label.triggeredSessions')}</option>
          <option value="failures">{t('label.failures')}</option>
          <option value="name">{t('label.name')}</option>
        </select>
        <label className="dsr-check-pill">
          <input type="checkbox" checked={touchedOnly} onChange={e => setTouchedOnly(e.target.checked)} />
          <span>{t('label.touchedOnly')}</span>
        </label>
        <NativeTag tone="neutral">{filtered.length} / {allRows.length}</NativeTag>
      </div>

      <div className="dsr-card" style={{ padding: 0, overflow: 'hidden' }}>
        {filtered.length === 0 ? (
          <div style={{ padding: 20 }}>
            <p className="dsr-muted">{t('state.emptyFilter')}</p>
          </div>
        ) : (
          <div className="dsr-table-wrap">
            <table className="dsr-table">
              <thead>
                <tr>
                  <th>{t('label.name')}</th>
                  <th>{t('label.sources')}</th>
                  <th className="dsr-num">{t('label.exposures')}</th>
                  <th className="dsr-num">{t('label.triggeredSessions')}</th>
                  <th>{t('label.triggerRate')}</th>
                  <th className="dsr-num">{t('label.loads')}</th>
                  <th>{t('label.failureRate')}</th>
                  <th className="dsr-num">{t('label.duplicates')}</th>
                  <th className="dsr-num">{t('label.tokensAvg')}</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(row => (
                  <tr key={row.name}>
                    <td>
                      <button type="button" className="dsr-link" onClick={() => onNavigate({ view: 'skill', name: row.name })}>
                        {row.name}
                      </button>
                      {row.description && (
                        <div className="dsr-muted" style={{ maxWidth: 360, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {row.description}
                        </div>
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <NativeTag tone="neutral">{row.source ?? t('state.sourceUnknown')}</NativeTag>
                        <EvidenceBadge evidence={row.sourceEvidence} t={t} />
                      </div>
                    </td>
                    <td className="dsr-num">{row.exposures}</td>
                    <td className="dsr-num">{row.sessions}</td>
                    <td>
                      <RateMeter rate={row.triggerRate} unavailableLabel={unavail} />
                    </td>
                    <td className="dsr-num">
                      {row.loads}
                      {row.userLoads > 0 && <span className="dsr-muted"> (+{row.userLoads})</span>}
                    </td>
                    <td>
                      <RateMeter
                        rate={row.failureRate}
                        unavailableLabel={unavail}
                        tone={(row.failures ?? 0) > 0 ? 'danger' : 'ok'}
                      />
                    </td>
                    <td className="dsr-num">{row.duplicates}</td>
                    <td className="dsr-num">{formatNumber(row.tokensAvg, unavail)}</td>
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
