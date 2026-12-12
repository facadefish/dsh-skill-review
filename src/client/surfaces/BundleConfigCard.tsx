import React, { useEffect, useState } from 'react'
import { apiGet, apiPost, isAuthError, onTokenChange, setStoredToken } from '../api-client.ts'
import { NativeButton, NativeSwitch, NativeTag } from '../primitives.ts'

export function BundleConfigCard(props: { t: (k: string) => string }) {
  const { t } = props
  const [cfg, setCfg] = useState<any>(null)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [authRequired, setAuthRequired] = useState(false)
  const [tokenDraft, setTokenDraft] = useState('')
  const [tick, setTick] = useState(0)

  useEffect(() => onTokenChange(() => setTick(v => v + 1)), [])

  useEffect(() => {
    let active = true
    apiGet('/config')
      .then(data => {
        if (!active) return
        setCfg(data)
        setAuthRequired(false)
        setError(null)
      })
      .catch(err => {
        if (!active) return
        if (isAuthError(err)) {
          setAuthRequired(true)
          setError(null)
        } else {
          setError(err?.message ?? 'load failed')
        }
      })
    return () => {
      active = false
    }
  }, [tick])

  async function update(patch: Record<string, any>) {
    setError(null)
    try {
      const res = await apiPost('/config', patch)
      setCfg(res.config)
      setSaved(true)
      setTimeout(() => setSaved(false), 1800)
    } catch (err: any) {
      if (isAuthError(err)) setAuthRequired(true)
      else setError(err?.message ?? 'save failed')
    }
  }

  if (authRequired) {
    return (
      <div className="dsr-root" style={{ height: 'auto', minHeight: 0, background: 'transparent' }}>
        <div style={{ fontWeight: 600, marginBottom: 4 }}>{t('auth.requiredTitle')}</div>
        <p className="dsr-muted" style={{ marginTop: 0 }}>{t('auth.requiredHint')}</p>
        <form
          className="dsr-toolbar"
          onSubmit={e => {
            e.preventDefault()
            if (!tokenDraft.trim()) return
            setStoredToken(tokenDraft.trim())
            setTokenDraft('')
            setTick(v => v + 1)
          }}
        >
          <input
            type="password"
            className="dsr-input"
            style={{ flex: 1 }}
            placeholder={t('auth.placeholder')}
            value={tokenDraft}
            onChange={e => setTokenDraft(e.target.value)}
            autoComplete="off"
          />
          <NativeButton variant="primary" type="submit">
            {t('auth.unlock')}
          </NativeButton>
        </form>
      </div>
    )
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
