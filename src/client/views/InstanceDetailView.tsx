import React from 'react'
import type { RouteState } from '../api-client.ts'
import { EvidenceBadge } from '../components/Evidence.tsx'
import { NativeButton, NativeTag } from '../primitives.ts'

export function InstanceDetailView(props: {
  data: any
  onNavigate: (route: RouteState) => void
  onOpenSession?: (sessionId: string) => void
  t: (k: string) => string
}) {
  const { data, onNavigate, onOpenSession, t } = props
  const inst = data?.instance ?? {}
  const session = data?.session ?? {}

  return (
    <section className="dsr-view dsr-view-instance" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Header */}
      <div className="dsr-card">
        <div className="dsr-card-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <NativeButton
              variant="ghost"
              onClick={() => session.id && onNavigate({ view: 'session', id: session.id })}
            >
              ← {t('action.back')}
            </NativeButton>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 650 }} className="dsr-mono">
              {inst.skill}
            </h2>
            <NativeTag tone="neutral">{inst.id}</NativeTag>
            <EvidenceBadge evidence={data?.catalogEvidence} t={t} />
          </div>
          <div className="dsr-toolbar">
            {inst.skill && (
              <NativeButton onClick={() => onNavigate({ view: 'skill', name: inst.skill })}>
                {inst.skill} →
              </NativeButton>
            )}
            {onOpenSession && session.id && (
              <NativeButton variant="primary" onClick={() => onOpenSession(session.id)}>
                {t('action.openSession')}
              </NativeButton>
            )}
          </div>
        </div>
        <p className="dsr-muted">
          {session.title || session.id} {session.project ? `· ${session.project}` : ''}
        </p>
      </div>

      {data?.notice && (
        <div className="dsr-banner" role="note">
          <span>{data.notice}</span>
          <EvidenceBadge evidence={data?.capture?.evidence} t={t} />
        </div>
      )}

      {/* 5-sentence factual summary */}
      <div className="dsr-card">
        <ul style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {(data?.sentences ?? []).map((sentence: string, i: number) => (
            <li key={i}>{sentence}</li>
          ))}
        </ul>
      </div>

      {/* 5 Evidence Sections */}
      <div className="dsr-grid-2">
        {(data?.sections ?? []).map((section: any) => (
          <div key={section.key} className="dsr-card">
            <div className="dsr-card-head">
              <h3 className="dsr-card-title">{t(`section.${section.key}`) !== `section.${section.key}` ? t(`section.${section.key}`) : section.title}</h3>
              <EvidenceBadge evidence={section.evidence} t={t} />
            </div>
            <div className="dsr-table-wrap">
              <table className="dsr-table">
                <tbody>
                  {(section.rows ?? []).map((row: any, idx: number) => (
                    <tr key={idx}>
                      <th style={{ width: '34%', textTransform: 'none' }}>{row.key}</th>
                      <td style={{ wordBreak: 'break-word' }}>{row.value}</td>
                      <td style={{ width: '1%', whiteSpace: 'nowrap' }}>
                        <EvidenceBadge evidence={row.evidence} t={t} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>

      {/* Evidence Provenance */}
      <div className="dsr-card">
        <h3 className="dsr-card-title">{t('label.howNumbers')}</h3>
        {(data?.evidence ?? []).map((item: any, idx: number) => (
          <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <EvidenceBadge evidence={item.evidence} t={t} />
            <span className="dsr-muted">{item.text}</span>
          </div>
        ))}
      </div>
    </section>
  )
}
