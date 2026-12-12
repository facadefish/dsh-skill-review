import React, { useEffect, useState } from 'react'
import { apiGet, apiPost } from '../api-client.ts'
import { NativeSwitch, NativeTag } from '../primitives.ts'

export function BundleConfigCard(props: { t: (k: string) => string }) {
  const { t } = props
  const [cfg, setCfg] = useState<any>(null)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    apiGet('/config')
      .then(data => active && setCfg(data))
      .catch(err => active && setError(err?.message ?? 'load failed'))
    return () => {
      active = false
    }
  }, [])

  async function update(patch: Record<string, any>) {
    setError(null)
    try {
      const res = await apiPost('/config', patch)
      setCfg(res.config)
      setSaved(true)
      setTimeout(() => setSaved(false), 1800)
    } catch (err: any) {
      setError(err?.message ?? 'save failed')
    }
  }

  if (error) return <p className="dsr-muted">{error}</p>
  if (!cfg) return <p className="dsr-muted">{t('state.loading')}</p>

  return (
    <div className="dsr-root" style={{ height: 'auto', minHeight: 0, background: 'transparent' }}>
      <div className="dsr-config-row">
        <div>
          <div style={{ fontWeight: 550 }}>{t('settings.capture')}</div>
        </div>
        <NativeSwitch
          checked={Boolean(cfg.capture?.enabled)}
          label={t('settings.capture')}
          onChange={enabled => void update({ capture: { enabled } })}
        />
      </div>
      <div className="dsr-config-row">
        <div>
          <div style={{ fontWeight: 550 }}>{t('settings.autoRefresh')}</div>
        </div>
        <NativeSwitch
          checked={Boolean(cfg.index?.autoRefresh)}
          label={t('settings.autoRefresh')}
          onChange={autoRefresh => void update({ index: { autoRefresh } })}
        />
      </div>
      <div className="dsr-config-row">
        <div>
          <div style={{ fontWeight: 550 }}>{t('settings.rightSidebar')}</div>
        </div>
        <NativeSwitch
          checked={cfg.ui?.showRightSidebarTab !== false}
          label={t('settings.rightSidebar')}
          onChange={showRightSidebarTab => void update({ ui: { showRightSidebarTab } })}
        />
      </div>
      <div className="dsr-config-row">
        <div>
          <div style={{ fontWeight: 550 }}>{t('settings.sessionPanel')}</div>
        </div>
        <NativeSwitch
          checked={cfg.ui?.showSessionPanelCard !== false}
          label={t('settings.sessionPanel')}
          onChange={showSessionPanelCard => void update({ ui: { showSessionPanelCard } })}
        />
      </div>
      <div className="dsr-config-row">
        <div>
          <div style={{ fontWeight: 550 }}>{t('settings.agentTool')}</div>
          <div className="dsr-muted">{t('settings.agentToolHint')}</div>
        </div>
        <NativeSwitch
          checked={Boolean(cfg.agentTool?.enabled)}
          label={t('settings.agentTool')}
          onChange={enabled => void update({ agentTool: { enabled } })}
        />
      </div>
      {saved && (
        <div style={{ paddingTop: 8 }}>
          <NativeTag tone="success">{t('settings.saved')}</NativeTag>
        </div>
      )}
    </div>
  )
}
