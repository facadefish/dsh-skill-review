import React from 'react'
import type { RouteState } from '../api-client.ts'
import { SessionSwimlane } from '../components/Charts.tsx'
import { EvidenceBadge, formatNumber } from '../components/Evidence.tsx'
import { NativeButton, NativeTag } from '../primitives.ts'

export function SessionDetailView(props: {
  data: any
  onNavigate: (route: RouteState) => void
  onOpenSession?: (sessionId: string) => void
  t: (k: string) => string
}) {
  const { data, onNavigate, onOpenSession, t } = props
  const rec = data?.record ?? {}
  const summary = data?.summary ?? {}
  const counts = rec.counts ?? {}
  const unavail = t('state.unavailable')

  const toneForTimeline = (type: string) => {
    if (type === 'catalog') return 'info' as const
    if (type === 'load') return 'brand' as const
    if (type === 'invoke') return 'warn' as const
    if (type === 'result') return 'success' as const
    if (type === 'compact') return 'warn' as const
    return 'neutral' as const
  }

  return (
    <section className="dsr-view dsr-view-session" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Session Header */}
      <div className="dsr-card">
        <div className="dsr-card-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <NativeButton variant="ghost" onClick={() => onNavigate({ view: 'sessions' })}>
              ← {t('action.back')}
            </NativeButton>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 650 }}>
              {summary.title || rec.session?.id}
            </h2>
            <NativeTag tone="neutral">{summary.project || rec.session?.project}</NativeTag>
            <EvidenceBadge evidence={data?.capture?.evidence} t={t} />
          </div>
          {onOpenSession && rec.session?.id && (
            <NativeButton variant="primary" onClick={() => onOpenSession(rec.session.id)}>
              {t('action.openSession')}
            </NativeButton>
          )}
        </div>
        <p className="dsr-muted">{data?.sentences?.session}</p>
      </div>

      {/* Capture Notice Banner */}
      {data?.notice && (
        <div className="dsr-banner" role="note">
          <span>{data.notice}</span>
          <EvidenceBadge evidence={data?.capture?.evidence} t={t} />
        </div>
      )}

      {/* 6 Session KPIs */}
      <div className="dsr-kpi-grid">
        <div className="dsr-kpi">
          <div className="dsr-kpi-label">{t('label.turns')}</div>
          <div className="dsr-kpi-val">{formatNumber(counts.turns, unavail)}</div>
        </div>
        <div className="dsr-kpi">
          <div className="dsr-kpi-label">{t('label.catalogRevisions')}</div>
          <div className="dsr-kpi-val">{formatNumber(summary.catalogRevisions, unavail)}</div>
          <div className="dsr-kpi-sub">{t('label.catalogMessages')}: {formatNumber(counts.catalogMessages, unavail)}</div>
        </div>
        <div className="dsr-kpi">
          <div className="dsr-kpi-label">{t('label.loads')}</div>
          <div className="dsr-kpi-val">{formatNumber(counts.loads, unavail)}</div>
          <div className="dsr-kpi-sub">{t('label.userLoads')}: {formatNumber(counts.userLoads, unavail)}</div>
        </div>
        <div className="dsr-kpi">
          <div className="dsr-kpi-label">{t('label.failures')}</div>
          <div className="dsr-kpi-val" style={{ color: (counts.failures ?? 0) > 0 ? 'var(--dsr-danger)' : undefined }}>
            {formatNumber(counts.failures, unavail)}
          </div>
        </div>
        <div className="dsr-kpi">
          <div className="dsr-kpi-label">{t('label.duplicates')}</div>
          <div className="dsr-kpi-val">{formatNumber(counts.duplicates, unavail)}</div>
        </div>
        <div className="dsr-kpi">
          <div className="dsr-kpi-label">{t('label.catalogChars')}</div>
          <div className="dsr-kpi-val" style={{ fontSize: 18 }}>{formatNumber(counts.catalogChars, unavail)}</div>
        </div>
      </div>

      {/* Turn × Catalog × Skill Load × Compaction SVG Swimlane */}
      <div className="dsr-card">
        <div className="dsr-card-head">
          <h3 className="dsr-card-title">{t('label.swimlane')}</h3>
          <EvidenceBadge evidence={{ kind: 'fact', source: 'log', reason: null, at: null }} t={t} />
        </div>
        <SessionSwimlane
          catalogs={rec.catalogs ?? []}
          instances={rec.instances ?? []}
          compactions={rec.compactions ?? []}
          onSelectInstance={id => onNavigate({ view: 'instance', sessionId: rec.session.id, instanceId: id })}
          t={t}
        />
      </div>

      {/* Instances List */}
      <div className="dsr-card">
        <div className="dsr-card-head">
          <h3 className="dsr-card-title">{t('label.instances')}</h3>
          <NativeTag tone="neutral">{(rec.instances ?? []).length}</NativeTag>
        </div>
        {(rec.instances ?? []).length === 0 ? (
          <p className="dsr-muted">{t('state.neverLoaded')}</p>
        ) : (
          <div className="dsr-table-wrap">
            <table className="dsr-table">
              <thead>
                <tr>
                  <th>{t('label.instance')}</th>
                  <th>{t('label.trigger')}</th>
                  <th>{t('label.catalogStatus')}</th>
                  <th>{t('label.result')}</th>
                  <th className="dsr-num">{t('label.chars')}</th>
                </tr>
              </thead>
              <tbody>
                {(rec.instances as any[]).map(inst => (
                  <tr key={inst.id}>
                    <td>
                      <button
                        type="button"
                        className="dsr-link dsr-mono"
                        onClick={() => onNavigate({ view: 'instance', sessionId: rec.session.id, instanceId: inst.id })}
                      >
                        {inst.skill}
                      </button>
                      <span className="dsr-muted dsr-mono"> #{inst.trigger?.seq}</span>
                    </td>
                    <td>
                      <NativeTag tone={inst.trigger?.kind === 'user' ? 'warn' : 'brand'}>
                        {inst.trigger?.kind === 'user' ? t('badge.user') : t('badge.model')}
                      </NativeTag>
                      {inst.repeat && <>{' '}<NativeTag tone="warn">{t('badge.duplicate')}</NativeTag></>}
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <NativeTag tone={inst.catalog?.status === 'in-catalog' ? 'success' : inst.catalog?.status === 'outside-catalog' ? 'warn' : 'neutral'}>
                          {t(`catalog.${inst.catalog?.status ?? 'unobservable'}`)}
                        </NativeTag>
                        <EvidenceBadge evidence={inst.catalogEvidence} t={t} />
                      </div>
                    </td>
                    <td>
                      <NativeTag tone={inst.load?.ok === false ? 'danger' : inst.load?.ok === true ? 'success' : 'neutral'}>
                        {inst.load?.ok === false ? t('badge.failure') : inst.load?.ok === true ? t('badge.ok') : t('badge.incomplete')}
                      </NativeTag>
                    </td>
                    <td className="dsr-num">{formatNumber(inst.load?.chars, unavail)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Fully Translated Chronological Timeline */}
      <div className="dsr-card">
        <div className="dsr-card-head">
          <h3 className="dsr-card-title">{t('label.timeline')}</h3>
          <NativeTag tone="neutral">{(rec.timeline ?? []).length}</NativeTag>
        </div>
        <div className="dsr-timeline">
          {(rec.timeline ?? []).map((ev: any, idx: number) => (
            <div key={`${ev.seq}-${ev.type}-${idx}`} className="dsr-tl-row">
              <span className="dsr-mono dsr-muted">#{ev.seq}</span>
              <NativeTag tone={toneForTimeline(ev.type)}>{t(`timeline.${ev.type}`)}</NativeTag>
              <div>
                {ev.instanceId ? (
                  <button
                    type="button"
                    className="dsr-link"
                    onClick={() => onNavigate({ view: 'instance', sessionId: rec.session.id, instanceId: ev.instanceId })}
                  >
                    {ev.label}
                  </button>
                ) : (
                  <span>{ev.label}</span>
                )}
              </div>
              {ev.turn != null && <span className="dsr-mono dsr-muted">T{ev.turn}</span>}
            </div>
          ))}
        </div>
      </div>

      {/* Blank Ranges */}
      {(rec.blanks ?? []).length > 0 && (
        <div className="dsr-card">
          <h3 className="dsr-card-title">{t('label.blanks')}</h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {(rec.blanks as any[]).map((b, i) => (
              <NativeTag key={i} tone="neutral">
                T{b.fromTurn}–T{b.toTurn} ({b.turns} {t('label.turnsUnit')})
              </NativeTag>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
