import React, { useState } from 'react'
import { apiGet, type RouteState } from '../api-client.ts'
import { RateMeter } from '../components/Charts.tsx'
import { formatNumber } from '../components/Evidence.tsx'
import { NativeButton, NativeTag, copyToClipboard } from '../primitives.ts'
import type { LocaleLang } from '../i18n.ts'

function SkillName(props: { row: any; onNavigate: (route: RouteState) => void }) {
  const { row, onNavigate } = props
  return (
    <>
      <button type="button" className="dsr-link" onClick={() => onNavigate({ view: 'skill', name: row.name })}>
        {row.name}
      </button>
      {row.description && <div className="dsr-muted dsr-cell-description">{row.description}</div>}
    </>
  )
}

function QueueTable(props: {
  kind: 'review' | 'repair' | 'keep' | 'unexposed'
  rows: any[]
  onNavigate: (route: RouteState) => void
  t: (key: string) => string
}) {
  const { kind, rows, onNavigate, t } = props
  const unavail = t('state.unavailable')
  if (rows.length === 0) return <p className="dsr-muted">{t(`state.emptyQueue.${kind}`)}</p>
  return (
    <div className="dsr-table-wrap" tabIndex={0} role="region" aria-label={t(`queue.${kind}`)}>
      <table className="dsr-table">
        <thead>
          <tr>
            <th>{t('label.name')}</th>
            {kind === 'review' && <th className="dsr-num">{t('label.exposures')}</th>}
            {kind === 'review' && <th className="dsr-num">{t('label.catalogEntryChars')}</th>}
            {kind === 'repair' && <th className="dsr-num">{t('label.loads')}</th>}
            {kind === 'repair' && <th className="dsr-num">{t('label.failures')}</th>}
            {kind === 'keep' && <th className="dsr-num">{t('label.loads')}</th>}
            {kind === 'keep' && <th>{t('label.triggerRate')}</th>}
            {kind === 'unexposed' && <th>{t('label.sources')}</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map(row => (
            <tr key={row.name}>
              <th scope="row"><SkillName row={row} onNavigate={onNavigate} /></th>
              {kind === 'review' && <td className="dsr-num">{row.exposures}</td>}
              {kind === 'review' && <td className="dsr-num">{formatNumber(row.catalogChars, unavail)}</td>}
              {kind === 'repair' && <td className="dsr-num">{row.loads + row.userLoads}</td>}
              {kind === 'repair' && <td className="dsr-num"><NativeTag tone="danger">{row.failures}</NativeTag></td>}
              {kind === 'keep' && <td className="dsr-num">{row.loads}{row.userLoads > 0 ? ` +${row.userLoads}` : ''}</td>}
              {kind === 'keep' && <td><RateMeter rate={row.triggerRate} unavailableLabel={unavail} /></td>}
              {kind === 'unexposed' && <td><NativeTag tone="neutral">{row.source ?? t('state.sourceUnknown')}</NativeTag></td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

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
  const summary = data?.summary ?? { counts: {} }
  const counts = summary.counts ?? {}
  const queues = data?.queues ?? {}
  const unavail = t('state.unavailable')

  async function handleCopyPrompt(kind: 'untriggered' | 'failures' | 'catalog-budget') {
    try {
      const res = await apiGet<{ prompt: string }>(`/prompt?kind=${kind}&locale=${lang}`)
      await copyToClipboard(res.prompt)
      setCopiedKind(kind)
      setTimeout(() => setCopiedKind(prev => (prev === kind ? null : prev)), 2000)
    } catch {
      setCopiedKind(null)
    }
  }

  const cards = [
    ['review', counts.review ?? 0, 'warn'],
    ['repair', counts.repair ?? 0, 'danger'],
    ['keep', counts.keep ?? 0, 'success'],
    ['observe', counts.observe ?? 0, 'info'],
    ['unexposed', counts.unexposed ?? 0, 'neutral'],
  ] as const

  return (
    <section className="dsr-view dsr-view-overview" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="dsr-toolbar" style={{ justifyContent: 'space-between' }}>
        <div className="dsr-toolbar">
          <select className="dsr-select" aria-label={t('label.project')} value={project} onChange={e => onFilterChange({ project: e.target.value })}>
            <option value="">{t('label.allProjects')}</option>
            {(data?.projects ?? []).map((name: string) => <option key={name} value={name}>{name}</option>)}
          </select>
          <label className="dsr-check-pill">
            <input type="checkbox" checked={excludeSubagents} onChange={e => onFilterChange({ excludeSubagents: e.target.checked })} />
            <span>{t('label.excludeSubagents')}</span>
          </label>
        </div>
        <div className="dsr-toolbar">
          {(['untriggered', 'failures', 'catalog-budget'] as const).map(kind => (
            <NativeButton key={kind} size="sm" onClick={() => void handleCopyPrompt(kind)}>
              {copiedKind === kind ? t('action.copied') : `${t('action.copyPrompt')}: ${t(`prompt.${kind}`)}`}
            </NativeButton>
          ))}
        </div>
      </div>

      <div className="dsr-kpi-grid">
        {cards.map(([kind, value, tone]) => (
          <div className="dsr-kpi" key={kind}>
            <div className="dsr-kpi-label"><NativeTag tone={tone}>{t(`advice.${kind}`)}</NativeTag></div>
            <div className="dsr-kpi-val">{formatNumber(value, unavail)}</div>
            <div className="dsr-kpi-sub">{t(`advice.summary.${kind}`)}</div>
          </div>
        ))}
        <div className="dsr-kpi">
          <div className="dsr-kpi-label">{t('label.reviewCatalogChars')}</div>
          <div className="dsr-kpi-val" style={{ fontSize: 20 }}>{formatNumber(summary.reviewCatalogChars, unavail)}</div>
          <div className="dsr-kpi-sub">{t('label.catalogCostNote')}</div>
        </div>
      </div>

      <p className="dsr-muted">
        {t('label.registrySummary')}: {formatNumber(summary.registered, unavail)} / {formatNumber(summary.skills, unavail)} · {t('label.reviewThreshold')}: {data?.rules?.minExposureSessions ?? 5}
      </p>

      <div className="dsr-grid-2">
        {(['review', 'repair', 'keep', 'unexposed'] as const).map(kind => (
          <div className="dsr-card" key={kind}>
            <div className="dsr-card-head">
              <h3 className="dsr-card-title">{t(`queue.${kind}`)}</h3>
              <NativeTag tone={kind === 'review' ? 'warn' : kind === 'repair' ? 'danger' : kind === 'keep' ? 'success' : 'neutral'}>
                {(queues[kind] ?? []).length}
              </NativeTag>
            </div>
            <QueueTable kind={kind} rows={queues[kind] ?? []} onNavigate={onNavigate} t={t} />
          </div>
        ))}
      </div>
    </section>
  )
}
