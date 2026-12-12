import React, { useState } from 'react'
import { apiGet, type RouteState } from '../api-client.ts'
import { RateMeter, WeeklyTrendChart } from '../components/Charts.tsx'
import { EvidenceBadge, formatNumber, formatRatio } from '../components/Evidence.tsx'
import { NativeButton, NativeTag, copyToClipboard } from '../primitives.ts'
import type { LocaleLang } from '../i18n.ts'

export function OverviewView(props: {
  data: any
  project: string
  excludeSubagents: boolean
  onFilterChange: (patch: { project?: string; excludeSubagents?: boolean }) => void
  onNavigate: (route: RouteState) => void
  lang: LocaleLang
  t: (k: string) => string
}) {
  const { data, project, excludeSubagents, onFilterChange, onNavigate, lang, t } = props
  const [copiedKind, setCopiedKind] = useState<string | null>(null)
  const k = data?.kpis ?? {}
  const unavail = t('state.unavailable')

  async function handleCopyPrompt(kind: 'untriggered' | 'failures' | 'catalog-budget') {
    try {
      const res = await apiGet<{ prompt: string }>(`/prompt?kind=${kind}&locale=${lang}`)
      await copyToClipboard(res.prompt)
      setCopiedKind(kind)
      setTimeout(() => setCopiedKind(prev => (prev === kind ? null : prev)), 2000)
    } catch {
      // ignore
    }
  }

  return (
    <section className="dsr-view dsr-view-overview" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Filter & Deterministic Prompt Toolbar */}
      <div className="dsr-toolbar" style={{ justifyContent: 'space-between' }}>
        <div className="dsr-toolbar">
          <select
            className="dsr-select"
            aria-label={t('label.project')}
            value={project}
            onChange={e => onFilterChange({ project: e.target.value })}
          >
            <option value="">{t('label.allProjects')}</option>
            {(data?.projects ?? []).map((p: string) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <label className="dsr-check-pill">
            <input
              type="checkbox"
              checked={excludeSubagents}
              onChange={e => onFilterChange({ excludeSubagents: e.target.checked })}
            />
            <span>{t('label.excludeSubagents')}</span>
          </label>
        </div>
        <div className="dsr-toolbar">
          <NativeButton size="sm" onClick={() => void handleCopyPrompt('untriggered')}>
            {copiedKind === 'untriggered' ? t('action.copied') : `${t('action.copyPrompt')}: ${t('prompt.untriggered')}`}
          </NativeButton>
          <NativeButton size="sm" onClick={() => void handleCopyPrompt('failures')}>
            {copiedKind === 'failures' ? t('action.copied') : `${t('action.copyPrompt')}: ${t('prompt.failures')}`}
          </NativeButton>
          <NativeButton size="sm" onClick={() => void handleCopyPrompt('catalog-budget')}>
            {copiedKind === 'catalog-budget' ? t('action.copied') : `${t('action.copyPrompt')}: ${t('prompt.budget')}`}
          </NativeButton>
        </div>
      </div>

      {/* 6 Precision KPI Cards */}
      <div className="dsr-kpi-grid">
        <div className="dsr-kpi">
          <div className="dsr-kpi-label">{t('label.activeSessions')}</div>
          <div className="dsr-kpi-val">{formatNumber(k.sessionsWithSkillActivity, unavail)}</div>
          <div className="dsr-kpi-sub">
            {t('label.sessions')}: {formatNumber(k.sessions, unavail)}
          </div>
        </div>
        <div className="dsr-kpi">
          <div className="dsr-kpi-label">{t('label.loadedSkills')}</div>
          <div className="dsr-kpi-val">{formatNumber(k.skills, unavail)}</div>
          <div className="dsr-kpi-sub">
            {t('label.totalSkills')}: {formatNumber(data?.totals?.skills, unavail)} · {t('label.untriggered')}: {(data?.untriggered ?? []).length}
          </div>
        </div>
        <div className="dsr-kpi">
          <div className="dsr-kpi-label">{t('label.loads')}</div>
          <div className="dsr-kpi-val">{formatNumber(k.loads, unavail)}</div>
          <div className="dsr-kpi-sub">
            {t('label.userLoads')}: {formatNumber(k.userLoads, unavail)} · {t('label.duplicates')}: {formatNumber(k.duplicates, unavail)}
          </div>
        </div>
        <div className="dsr-kpi">
          <div className="dsr-kpi-label">{t('label.triggerRate')}</div>
          <div className="dsr-kpi-val" style={{ fontSize: 18 }}>
            {formatRatio(k.triggerRate, unavail)}
          </div>
          <div className="dsr-kpi-sub">{data?.labels?.triggerRate ?? ''}</div>
        </div>
        <div className="dsr-kpi">
          <div className="dsr-kpi-label">{t('label.failureRate')}</div>
          <div className="dsr-kpi-val" style={{ fontSize: 18, color: (k.failures ?? 0) > 0 ? 'var(--dsr-danger)' : undefined }}>
            {formatRatio(k.failureRate, unavail)}
          </div>
          <div className="dsr-kpi-sub">{data?.labels?.failureRate ?? ''}</div>
        </div>
        <div className="dsr-kpi">
          <div className="dsr-kpi-label">{t('label.catalogChars')}</div>
          <div className="dsr-kpi-val" style={{ fontSize: 18 }}>
            {formatNumber(k.catalogChars, unavail)}
          </div>
          <div className="dsr-kpi-sub">
            {t('label.injectedChars')}: {formatNumber(data?.totals?.injectedChars, unavail)}
          </div>
        </div>
      </div>

      {/* Weekly Trend Chart */}
      <div className="dsr-card">
        <div className="dsr-card-head">
          <h3 className="dsr-card-title">{t('label.trend')}</h3>
          <div className="dsr-toolbar">
            <NativeTag tone="brand">{t('label.loads')}</NativeTag>
            <NativeTag tone="danger">{t('label.failures')}</NativeTag>
          </div>
        </div>
        <WeeklyTrendChart rows={data?.trend ?? []} t={t} />
      </div>

      {/* Two-Column Actionable Panels */}
      <div className="dsr-grid-2">
        <div className="dsr-card">
          <div className="dsr-card-head">
            <h3 className="dsr-card-title">{t('label.topSkills')}</h3>
            <button type="button" className="dsr-link" onClick={() => onNavigate({ view: 'skills' })}>
              {t('action.allSkills')}
            </button>
          </div>
          {(data?.topSkills ?? []).length === 0 ? (
            <p className="dsr-muted">{t('state.empty')}</p>
          ) : (
            <div className="dsr-table-wrap">
              <table className="dsr-table">
                <thead>
                  <tr>
                    <th>{t('label.name')}</th>
                    <th className="dsr-num">{t('label.loads')}</th>
                    <th>{t('label.triggerRate')}</th>
                    <th className="dsr-num">{t('label.failures')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(data?.topSkills ?? []).map((row: any) => (
                    <tr key={row.name}>
                      <td>
                        <button type="button" className="dsr-link" onClick={() => onNavigate({ view: 'skill', name: row.name })}>
                          {row.name}
                        </button>
                      </td>
                      <td className="dsr-num">{row.loads}</td>
                      <td>
                        <RateMeter rate={row.triggerRate} unavailableLabel={unavail} />
                      </td>
                      <td className="dsr-num">
                        {row.failures > 0 ? <NativeTag tone="danger">{row.failures}</NativeTag> : '0'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="dsr-card">
          <div className="dsr-card-head">
            <h3 className="dsr-card-title">{t('label.untriggered')}</h3>
            <NativeTag tone="warn">{(data?.untriggered ?? []).length}</NativeTag>
          </div>
          {(data?.untriggered ?? []).length === 0 ? (
            <p className="dsr-muted">{t('state.emptyFilter')}</p>
          ) : (
            <div className="dsr-table-wrap">
              <table className="dsr-table">
                <thead>
                  <tr>
                    <th>{t('label.name')}</th>
                    <th>{t('label.sources')}</th>
                    <th className="dsr-num">{t('label.exposures')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(data?.untriggered ?? []).slice(0, 12).map((row: any) => (
                    <tr key={row.name}>
                      <td>
                        <button type="button" className="dsr-link" onClick={() => onNavigate({ view: 'skill', name: row.name })}>
                          {row.name}
                        </button>
                        {row.description && (
                          <div className="dsr-muted" style={{ maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {row.description}
                          </div>
                        )}
                      </td>
                      <td>
                        <NativeTag tone="neutral">{row.source ?? t('state.sourceUnknown')}</NativeTag>
                      </td>
                      <td className="dsr-num">{row.exposures}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Project Breakdown */}
      {(data?.projectBreakdown ?? []).length > 0 && (
        <div className="dsr-card">
          <div className="dsr-card-head">
            <h3 className="dsr-card-title">{t('label.projects')}</h3>
            <EvidenceBadge evidence={{ kind: 'fact', source: 'log', reason: null, at: null }} t={t} />
          </div>
          <div className="dsr-grid-3">
            {(data.projectBreakdown as any[]).map(item => (
              <button
                key={item.project}
                type="button"
                className="dsr-kpi"
                style={{ cursor: 'pointer', textAlign: 'left' }}
                onClick={() => onFilterChange({ project: item.project === project ? '' : item.project })}
              >
                <div className="dsr-kpi-label">
                  <span>{item.project}</span>
                  <NativeTag tone={item.project === project ? 'brand' : 'neutral'}>{item.sessions}</NativeTag>
                </div>
                <div className="dsr-kpi-sub">
                  {t('label.loads')}: {item.loads} · {t('label.failures')}: {item.failures}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
