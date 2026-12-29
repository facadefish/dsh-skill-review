import React, { useState } from 'react'
import { apiGet, type RouteState } from '../api-client.ts'
import { AdviceReason, DispositionTag } from '../components/Disposition.tsx'
import { EvidenceBadge, formatNumber, formatRatio, formatTimeShort } from '../components/Evidence.tsx'
import { NativeButton, NativeTag, copyToClipboard } from '../primitives.ts'
import type { LocaleLang } from '../i18n.ts'

export function SkillDetailView(props: {
  data: any
  onNavigate: (route: RouteState) => void
  onOpenSkillsManager?: (skillName: string) => void
  lang: LocaleLang
  t: (k: string) => string
}) {
  const { data, onNavigate, onOpenSkillsManager, lang, t } = props
  const [copied, setCopied] = useState(false)
  const row = data?.row ?? {}
  const advice = row.advice ?? { disposition: 'observe', reason: 'insufficient-catalog' }
  const unavail = t('state.unavailable')

  async function handleCopyDiagnostic() {
    const kind = advice.disposition === 'repair' ? 'failures' : 'untriggered'
    try {
      const res = await apiGet<{ prompt: string }>(`/prompt?kind=${kind}&skill=${encodeURIComponent(row.name)}&locale=${lang}`)
      await copyToClipboard(res.prompt)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  return (
    <section className="dsr-view dsr-view-skill" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="dsr-card">
        <div className="dsr-card-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <NativeButton variant="ghost" onClick={() => onNavigate({ view: 'skills' })}>← {t('action.back')}</NativeButton>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 650 }} className="dsr-mono">{row.name}</h2>
            <DispositionTag advice={advice} t={t} />
          </div>
          <div className="dsr-toolbar">
            {(advice.disposition === 'repair' || advice.disposition === 'review') && (
              <NativeButton onClick={() => void handleCopyDiagnostic()}>{copied ? t('action.copied') : t('action.copyPrompt')}</NativeButton>
            )}
            <NativeButton onClick={() => onNavigate({ view: 'compare', skill: row.name })}>{t('action.compareSkill')}</NativeButton>
            {onOpenSkillsManager && <NativeButton variant="primary" onClick={() => onOpenSkillsManager(row.name)}>{t('action.openSkillsManager')}</NativeButton>}
          </div>
        </div>
        <AdviceReason advice={advice} t={t} />
        {row.description && <p className="dsr-muted">{row.description}</p>}
        <div className="dsr-cell-meta">
          <NativeTag tone="neutral">{row.source ?? t('state.sourceUnknown')}</NativeTag>
          <EvidenceBadge evidence={row.sourceEvidence} t={t} />
          <NativeTag tone={row.registered ? 'brand' : 'neutral'}>{row.registered ? t('label.registered') : t('label.notInCurrentRegistry')}</NativeTag>
        </div>
        <p className="dsr-muted">{data?.summary}</p>
      </div>

      <div className="dsr-kpi-grid">
        <div className="dsr-kpi"><div className="dsr-kpi-label">{t('label.exposures')}</div><div className="dsr-kpi-val">{formatNumber(row.exposures, unavail)}</div></div>
        <div className="dsr-kpi">
          <div className="dsr-kpi-label">{t('label.triggeredSessions')}</div>
          <div className="dsr-kpi-val">{formatNumber(row.sessions, unavail)}</div>
          <div className="dsr-kpi-sub">{t('label.triggeredInCatalog')}: {formatNumber(row.inCatalogTriggeredSessions, unavail)}</div>
        </div>
        <div className="dsr-kpi"><div className="dsr-kpi-label">{t('label.triggerRate')}</div><div className="dsr-kpi-val" style={{ fontSize: 17 }}>{formatRatio(row.triggerRate, unavail)}</div></div>
        <div className="dsr-kpi">
          <div className="dsr-kpi-label">{t('label.loads')}</div>
          <div className="dsr-kpi-val">{formatNumber(row.loads, unavail)}</div>
          <div className="dsr-kpi-sub">{t('label.userLoads')}: {formatNumber(row.userLoads, unavail)} · {t('label.duplicates')}: {formatNumber(row.duplicates, unavail)}</div>
        </div>
        <div className="dsr-kpi"><div className="dsr-kpi-label">{t('label.failureRate')}</div><div className="dsr-kpi-val" style={{ fontSize: 17, color: (row.failures ?? 0) > 0 ? 'var(--dsr-danger)' : undefined }}>{formatRatio(row.failureRate, unavail)}</div></div>
        <div className="dsr-kpi"><div className="dsr-kpi-label">{t('label.catalogEntryChars')}</div><div className="dsr-kpi-val" style={{ fontSize: 18 }}>{formatNumber(row.catalogChars, unavail)}</div></div>
      </div>

      {(data?.revisions ?? []).length > 0 && (
        <div className="dsr-card">
          <div className="dsr-card-head"><h3 className="dsr-card-title">{t('label.revisions')}</h3><NativeTag tone="info">{data.revisions.length}</NativeTag></div>
          {data.revisions.map((rev: any, idx: number, arr: any[]) => {
            const prev = idx > 0 ? arr[idx - 1] : null
            return (
              <div key={`${rev.hash}-${idx}`} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <NativeTag tone="brand">v{idx + 1}</NativeTag>
                  <span className="dsr-mono dsr-muted">{formatTimeShort(rev.firstSeenAt, unavail)} → {formatTimeShort(rev.lastSeenAt, unavail)}</span>
                  <NativeTag tone="neutral">{t('label.sessions')}: {rev.sessions}</NativeTag>
                  <NativeTag tone="neutral">{t('label.loads')}: {rev.loads}</NativeTag>
                  {rev.failures > 0 && <NativeTag tone="danger">{t('label.failures')}: {rev.failures}</NativeTag>}
                </div>
                <div className="dsr-diff-box">
                  {prev && <div className="dsr-diff-del">- {prev.description}</div>}
                  <div className="dsr-diff-add">{prev ? '+ ' : ''}{rev.description}</div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {(data?.failureReasons ?? []).length > 0 && (
        <div className="dsr-card">
          <h3 className="dsr-card-title">{t('label.failureReasons')}</h3>
          {data.failureReasons.map((item: any) => (
            <div key={item.reason} className="dsr-tl-row" style={{ gridTemplateColumns: '1fr auto' }}>
              <span className="dsr-mono">{item.reason}</span><NativeTag tone="danger">×{item.count}</NativeTag>
            </div>
          ))}
        </div>
      )}

      <div className="dsr-card">
        <div className="dsr-card-head"><h3 className="dsr-card-title">{t('label.instances')}</h3><NativeTag tone="neutral">{(data?.instances ?? []).length}</NativeTag></div>
        {(data?.instances ?? []).length === 0 ? (
          <p className="dsr-muted">{t('state.neverLoaded')}</p>
        ) : (
          <div className="dsr-table-wrap" tabIndex={0} role="region" aria-label={t('label.instances')}>
            <table className="dsr-table">
              <thead><tr><th>{t('label.session')}</th><th>{t('label.trigger')}</th><th>{t('label.catalogStatus')}</th><th>{t('label.result')}</th><th className="dsr-num">{t('label.chars')}</th></tr></thead>
              <tbody>
                {data.instances.map((inst: any) => (
                  <tr key={`${inst.session}-${inst.id}`}>
                    <th scope="row">
                      <button type="button" className="dsr-link" onClick={() => onNavigate({ view: 'instance', sessionId: inst.session, instanceId: inst.id })}>{inst.sessionTitle || inst.session}</button>
                      <div className="dsr-muted dsr-mono">{inst.project} · #{inst.trigger?.seq}</div>
                    </th>
                    <td><NativeTag tone={inst.trigger?.kind === 'user' ? 'warn' : 'brand'}>{inst.trigger?.kind === 'user' ? t('badge.user') : t('badge.model')}</NativeTag>{inst.repeat && <>{' '}<NativeTag tone="warn">{t('badge.duplicate')}</NativeTag></>}</td>
                    <td><NativeTag tone={inst.catalog?.status === 'in-catalog' ? 'success' : inst.catalog?.status === 'outside-catalog' ? 'warn' : 'neutral'}>{t(`catalog.${inst.catalog?.status ?? 'unobservable'}`)}</NativeTag></td>
                    <td><NativeTag tone={inst.load?.ok === false ? 'danger' : inst.load?.ok === true ? 'success' : 'neutral'}>{inst.load?.ok === false ? t('badge.failure') : inst.load?.ok === true ? t('badge.ok') : t('badge.incomplete')}</NativeTag></td>
                    <td className="dsr-num">{formatNumber(inst.load?.chars, unavail)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="dsr-card">
        <h3 className="dsr-card-title">{t('label.howNumbers')}</h3>
        {(data?.evidence ?? []).map((item: any, idx: number) => (
          <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: 8 }}><EvidenceBadge evidence={item.evidence} t={t} /><span className="dsr-muted">{item.text}</span></div>
        ))}
      </div>
    </section>
  )
}
