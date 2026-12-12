import React, { useCallback, useEffect, useState } from 'react'
import { apiGet, isAuthError, onTokenChange, useLiveStream } from '../api-client.ts'
import { formatNumber } from '../components/Evidence.tsx'
import { NativeButton, NativeTag } from '../primitives.ts'

export function RightSidebarTab(props: {
  sessionId?: string | null
  onOpenFullAudit?: (sessionId: string) => void
  t: (k: string) => string
}) {
  const { sessionId, onOpenFullAudit, t } = props
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(false)
  const [authRequired, setAuthRequired] = useState(false)
  const [tick, setTick] = useState(0)
  const unavail = t('state.unavailable')

  useEffect(() => onTokenChange(() => setTick(v => v + 1)), [])

  const handleStream = useCallback(
    (ev: { type: string; data: any }) => {
      if (ev.type === 'indexed' || (ev.type === 'capture' && (!sessionId || ev.data?.sessionId === sessionId))) {
        setTick(v => v + 1)
      }
    },
    [sessionId],
  )
  const { connected } = useLiveStream(handleStream, !authRequired)

  useEffect(() => {
    if (!sessionId) {
      setData(null)
      return
    }
    let active = true
    setLoading(true)
    apiGet(`/session?id=${encodeURIComponent(sessionId)}`)
      .then(res => {
        if (!active) return
        setData(res)
        setAuthRequired(false)
      })
      .catch(err => {
        if (!active) return
        if (isAuthError(err)) setAuthRequired(true)
        setData(null)
      })
      .finally(() => active && setLoading(false))
    return () => {
      active = false
    }
  }, [sessionId, tick])

  if (!sessionId) {
    return (
      <div className="dsr-root" style={{ height: 'auto' }}>
        <div className="dsr-sidebar">
          <p className="dsr-muted">{t('state.noSessionSelected')}</p>
        </div>
      </div>
    )
  }

  const counts = data?.record?.counts ?? {}
  const instances: any[] = data?.record?.instances ?? []
  const catalogs: any[] = data?.record?.catalogs ?? []
  const lastCatalog = catalogs.length > 0 ? catalogs[catalogs.length - 1] : null
  const estTokens = instances.reduce((sum, i) => sum + (i.load?.tokensEst ?? 0), 0)

  return (
    <div className="dsr-root" style={{ height: 'auto' }}>
      <div className="dsr-sidebar">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <span className="dsr-live-pill">
            <span className={`dsr-dot ${connected ? 'is-live' : ''}`} />
            <span>{connected ? t('state.live') : t('state.offline')}</span>
          </span>
          {onOpenFullAudit && (
            <NativeButton size="sm" onClick={() => onOpenFullAudit(sessionId)}>
              {t('nav.title')} →
            </NativeButton>
          )}
        </div>

        {authRequired ? (
          <p className="dsr-muted">{t('auth.requiredTitle')}</p>
        ) : loading && !data ? (
          <p className="dsr-muted">{t('state.loading')}</p>
        ) : !data ? (
          <p className="dsr-muted">{t('state.empty')}</p>
        ) : (
          <>
            <div className="dsr-sidebar-kpis">
              <div className="dsr-mini-kpi">
                <div className="k">{t('label.loads')}</div>
                <div className="v">{formatNumber(counts.loads, unavail)}</div>
              </div>
              <div className="dsr-mini-kpi">
                <div className="k">{t('label.failures')}</div>
                <div className="v" style={{ color: (counts.failures ?? 0) > 0 ? 'var(--dsr-danger)' : undefined }}>
                  {formatNumber(counts.failures, unavail)}
                </div>
              </div>
              <div className="dsr-mini-kpi">
                <div className="k">{t('label.catalogMessages')}</div>
                <div className="v">{lastCatalog ? lastCatalog.entries?.length ?? 0 : 0}</div>
              </div>
              <div className="dsr-mini-kpi">
                <div className="k">Tokens (est.)</div>
                <div className="v">{formatNumber(estTokens, unavail)}</div>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontWeight: 600, fontSize: 12 }}>{t('label.instances')}</div>
              {instances.length === 0 ? (
                <p className="dsr-muted">{t('state.neverLoaded')}</p>
              ) : (
                instances.slice(-15).reverse().map(inst => (
                  <div
                    key={inst.id}
                    className="dsr-mini-kpi"
                    style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}
                  >
                    <span className="dsr-mono" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {inst.skill}
                    </span>
                    <span style={{ display: 'inline-flex', gap: 4 }}>
                      {inst.repeat && <NativeTag tone="warn">{t('badge.duplicate')}</NativeTag>}
                      <NativeTag tone={inst.load?.ok === false ? 'danger' : inst.load?.ok === true ? 'success' : 'neutral'}>
                        {inst.load?.ok === false ? t('badge.failure') : inst.load?.ok === true ? t('badge.ok') : t('badge.incomplete')}
                      </NativeTag>
                    </span>
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
