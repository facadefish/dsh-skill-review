import React, { useEffect, useState } from 'react'
import { apiGet } from '../api-client.ts'
import { NativeTag } from '../primitives.ts'

export function SessionPanelCard(props: {
  sessionId?: string | null
  onOpenFullAudit?: (sessionId: string) => void
  t: (k: string) => string
}) {
  const { sessionId, onOpenFullAudit, t } = props
  const [summary, setSummary] = useState<any>(null)

  useEffect(() => {
    if (!sessionId) return
    let active = true
    apiGet(`/session?id=${encodeURIComponent(sessionId)}`)
      .then(res => active && setSummary(res?.summary ?? null))
      .catch(() => active && setSummary(null))
    return () => {
      active = false
    }
  }, [sessionId])

  if (!sessionId || !summary) return null

  return (
    <div className="dsr-root" style={{ height: 'auto', minHeight: 0, background: 'transparent' }}>
      <div
        className="dsr-mini-kpi"
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <NativeTag tone="brand">{t('label.loads')}: {summary.loads ?? 0}</NativeTag>
          {(summary.failures ?? 0) > 0 && <NativeTag tone="danger">{t('label.failures')}: {summary.failures}</NativeTag>}
          <NativeTag tone="neutral">{t('label.catalogRevisions')}: {summary.catalogRevisions ?? 0}</NativeTag>
        </div>
        {onOpenFullAudit && (
          <button type="button" className="dsr-link" onClick={() => onOpenFullAudit(sessionId)}>
            {t('nav.title')} →
          </button>
        )}
      </div>
    </div>
  )
}
