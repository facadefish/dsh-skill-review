import React, { useCallback, useEffect, useState } from 'react'
import {
  API_BASE,
  apiDownload,
  apiGet,
  apiPost,
  clearStoredToken,
  getStoredToken,
  isAuthError,
  onTokenChange,
  parseHash,
  routeToHash,
  setStoredToken,
  useLiveStream,
  type RouteState,
} from '../api-client.ts'
import { CommandPalette } from '../components/CommandPalette.tsx'
import type { LocaleLang } from '../i18n.ts'
import { NativeButton, NativeTag } from '../primitives.ts'
import { OverviewView } from '../views/OverviewView.tsx'
import { SkillsView } from '../views/SkillsView.tsx'
import { SkillDetailView } from '../views/SkillDetailView.tsx'
import { SessionsView } from '../views/SessionsView.tsx'
import { SessionDetailView } from '../views/SessionDetailView.tsx'
import { InstanceDetailView } from '../views/InstanceDetailView.tsx'
import { CompareView } from '../views/CompareView.tsx'
import { BundleConfigCard } from './BundleConfigCard.tsx'

declare const __PLUGIN_VERSION__: string | undefined

export function MainWorkspace(props: {
  initialRoute?: RouteState
  onOpenSession?: (sessionId: string) => void
  onOpenSkillsManager?: (skillName: string) => void
  lang: LocaleLang
  t: (k: string) => string
}) {
  const { initialRoute, onOpenSession, onOpenSkillsManager, lang, t } = props
  const [route, setRoute] = useState<RouteState>(() =>
    initialRoute ?? (typeof window !== 'undefined' ? parseHash(window.location.hash) : { view: 'overview' }),
  )
  const [status, setStatus] = useState<any>(null)
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [authRequired, setAuthRequired] = useState(false)
  const [tokenInput, setTokenInput] = useState('')
  const [authError, setAuthError] = useState<string | null>(null)
  const [hasToken, setHasToken] = useState(() => Boolean(getStoredToken()))
  const [indexing, setIndexing] = useState(false)
  const [tick, setTick] = useState(0)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [paletteIndex, setPaletteIndex] = useState<{ skills: any[]; sessions: any[] }>({ skills: [], sessions: [] })

  // View-local filters
  const [ovProject, setOvProject] = useState('')
  const [ovExcludeSubagents, setOvExcludeSubagents] = useState(false)
  const [skillSort, setSkillSort] = useState('action')
  const [compareSplitAt, setCompareSplitAt] = useState('')
  const [compareSkill, setCompareSkill] = useState('')

  const navigate = useCallback((next: RouteState) => {
    setRoute(next)
    if (next.view === 'compare' && next.skill) setCompareSkill(next.skill)
    if (typeof window !== 'undefined') {
      const nextHash = routeToHash(next)
      if (window.location.hash !== nextHash) window.location.hash = nextHash
    }
  }, [])

  // Sync browser hash navigation
  useEffect(() => {
    if (typeof window === 'undefined') return
    const onHash = () => setRoute(parseHash(window.location.hash))
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  // ⌘K / Ctrl+K keyboard shortcut
  useEffect(() => {
    if (typeof window === 'undefined') return
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen(prev => !prev)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(
    () =>
      onTokenChange(() => {
        setHasToken(Boolean(getStoredToken()))
        setTick(v => v + 1)
      }),
    [],
  )

  const onStreamEvent = useCallback((ev: { type: string }) => {
    if (ev.type === 'indexed' || ev.type === 'config') setTick(v => v + 1)
  }, [])
  const { connected } = useLiveStream(onStreamEvent, !authRequired)

  // Fetch status
  useEffect(() => {
    let active = true
    apiGet('/status')
      .then(s => {
        if (!active) return
        setStatus(s)
        setAuthRequired(false)
        setAuthError(null)
      })
      .catch(err => {
        if (!active) return
        if (isAuthError(err)) setAuthRequired(true)
      })
    return () => {
      active = false
    }
  }, [tick])

  // Fetch active view data
  useEffect(() => {
    let active = true
    setLoading(true)
    setError(null)
    setIndexing(false)

    let endpoint = '/overview'
    if (route.view === 'overview') {
      const params = new URLSearchParams()
      if (ovProject) params.set('project', ovProject)
      if (ovExcludeSubagents) params.set('excludeSubagents', '1')
      const qs = params.toString()
      endpoint = qs ? `/overview?${qs}` : '/overview'
    } else if (route.view === 'skills') {
      endpoint = `/skills?sort=${encodeURIComponent(skillSort)}`
    } else if (route.view === 'skill') {
      endpoint = `/skill?name=${encodeURIComponent(route.name)}`
    } else if (route.view === 'sessions') {
      endpoint = '/sessions'
    } else if (route.view === 'session') {
      endpoint = `/session?id=${encodeURIComponent(route.id)}`
    } else if (route.view === 'instance') {
      endpoint = `/instance?session=${encodeURIComponent(route.sessionId)}&id=${encodeURIComponent(route.instanceId)}`
    } else if (route.view === 'compare') {
      const params = new URLSearchParams()
      if (compareSplitAt) params.set('splitAt', compareSplitAt)
      if (compareSkill) params.set('skill', compareSkill)
      const qs = params.toString()
      endpoint = qs ? `/compare?${qs}` : '/compare'
    }

    apiGet(endpoint)
      .then(res => {
        if (!active) return
        setData(res)
        setAuthRequired(false)
        setAuthError(null)
        setLoading(false)
      })
      .catch(err => {
        if (!active) return
        if (isAuthError(err)) {
          setAuthRequired(true)
          setError(null)
        } else if (err?.status === 503 || err?.code === 'indexing') {
          setIndexing(true)
          setTimeout(() => active && setTick(v => v + 1), 1500)
        } else {
          setError(err?.message ?? t('state.error'))
        }
        setLoading(false)
      })
    return () => {
      active = false
    }
  }, [route, ovProject, ovExcludeSubagents, skillSort, compareSplitAt, compareSkill, tick, t])

  // Populate palette index lazily when opened
  useEffect(() => {
    if (!paletteOpen) return
    let active = true
    Promise.all([apiGet('/skills').catch(() => ({ rows: [] })), apiGet('/sessions?limit=80').catch(() => ({ rows: [] }))]).then(
      ([sk, se]) => {
        if (active) setPaletteIndex({ skills: sk.rows ?? [], sessions: se.rows ?? [] })
      },
    )
    return () => {
      active = false
    }
  }, [paletteOpen])

  async function triggerRefresh(mode: 'incremental' | 'full' = 'incremental') {
    try {
      await apiPost('/refresh', { mode })
      setTick(v => v + 1)
    } catch (err: any) {
      setError(err?.message ?? t('state.error'))
    }
  }

  const topActive =
    route.view === 'skill' ? 'skills' : route.view === 'session' || route.view === 'instance' ? 'sessions' : route.view
  const versionLabel = typeof __PLUGIN_VERSION__ === 'string' ? `v${__PLUGIN_VERSION__}` : 'v1.2.0'

  return (
    <div className="dsr-root">
      <header className="dsr-topbar">
        <div className="dsr-brand-group">
          <div className="dsr-title-wrap">
            <h1 className="dsr-title">{t('app.title')}</h1>
            <span className="dsr-version">{versionLabel}</span>
          </div>
          <nav className="dsr-nav" aria-label={t('nav.title')}>
            {(['overview', 'skills', 'sessions', 'compare'] as const).map(tab => (
              <button
                key={tab}
                type="button"
                className={`dsr-nav-item ${topActive === tab ? 'is-active' : ''}`}
                onClick={() => navigate({ view: tab })}
              >
                {t(`nav.${tab}`)}
              </button>
            ))}
          </nav>
        </div>

        <div className="dsr-actions">
          <span className="dsr-live-pill" title={status?.index?.storage?.engine ?? 'node:sqlite'}>
            <span className={`dsr-dot ${indexing ? 'is-busy' : connected ? 'is-live' : ''}`} />
            <span>
              {indexing
                ? t('state.indexing')
                : status?.index?.sessions != null
                  ? `${status.index.sessions} ${t('label.sessions')}`
                  : t('state.live')}
            </span>
          </span>
          <NativeButton onClick={() => setPaletteOpen(true)} title={t('action.quickJump')}>
            <span>{t('action.quickJump')}</span>
            <kbd className="dsr-kbd">⌘K</kbd>
          </NativeButton>
          <NativeButton onClick={() => void triggerRefresh('incremental')}>
            {t('action.refresh')}
          </NativeButton>
          <a
            className="dsr-btn"
            href={`${API_BASE}/report?format=md&locale=${lang}`}
            download="dsh-skill-review-report.md"
            style={{ textDecoration: 'none' }}
            onClick={e => {
              if (!getStoredToken()) return
              e.preventDefault()
              void apiDownload(`/report?format=md&locale=${lang}`, 'dsh-skill-review-report.md').catch(err => {
                if (isAuthError(err)) setAuthRequired(true)
              })
            }}
          >
            {t('action.exportMd')}
          </a>
          <NativeButton variant="ghost" onClick={() => setSettingsOpen(true)}>
            {t('action.settings')}
          </NativeButton>
        </div>
      </header>

      <main className="dsr-body">
        <div className="dsr-container">
          {authRequired ? (
            <div className="dsr-card" style={{ maxWidth: 520, margin: '24px auto' }}>
              <div className="dsr-card-head">
                <h3 className="dsr-card-title">{t('auth.requiredTitle')}</h3>
              </div>
              <p className="dsr-muted">{t('auth.requiredHint')}</p>
              <form
                className="dsr-toolbar"
                onSubmit={async e => {
                  e.preventDefault()
                  const candidate = tokenInput.trim()
                  if (!candidate) return
                  setAuthError(null)
                  setStoredToken(candidate)
                  try {
                    const s = await apiGet('/status')
                    setStatus(s)
                    setAuthRequired(false)
                    setTokenInput('')
                    setTick(v => v + 1)
                  } catch (err) {
                    clearStoredToken()
                    setAuthError(isAuthError(err) ? t('auth.invalid') : String((err as Error)?.message ?? err))
                  }
                }}
              >
                <input
                  type="password"
                  className="dsr-input"
                  style={{ flex: 1, minWidth: 220 }}
                  placeholder={t('auth.placeholder')}
                  value={tokenInput}
                  onChange={e => setTokenInput(e.target.value)}
                  autoComplete="off"
                />
                <NativeButton variant="primary" type="submit">
                  {t('auth.unlock')}
                </NativeButton>
              </form>
              {authError && <p style={{ color: 'var(--dsr-danger)', margin: '8px 0 0' }}>{authError}</p>}
            </div>
          ) : indexing ? (
            <div className="dsr-card">
              <p className="dsr-muted">{t('state.indexing')}</p>
            </div>
          ) : error ? (
            <div className="dsr-card">
              <div className="dsr-card-head">
                <strong style={{ color: 'var(--dsr-danger)' }}>{t('state.error')}: {error}</strong>
                <NativeButton onClick={() => setTick(v => v + 1)}>{t('action.reload')}</NativeButton>
              </div>
            </div>
          ) : loading && !data ? (
            <div className="dsr-card">
              <p className="dsr-muted">{t('state.loading')}</p>
            </div>
          ) : route.view === 'overview' ? (
            <OverviewView
              data={data}
              project={ovProject}
              excludeSubagents={ovExcludeSubagents}
              onFilterChange={patch => {
                if (patch.project !== undefined) setOvProject(patch.project)
                if (patch.excludeSubagents !== undefined) setOvExcludeSubagents(patch.excludeSubagents)
              }}
              onNavigate={navigate}
              lang={lang}
              t={t}
            />
          ) : route.view === 'skills' ? (
            <SkillsView data={data} sort={skillSort} onSortChange={setSkillSort} onNavigate={navigate} t={t} />
          ) : route.view === 'skill' ? (
            <SkillDetailView
              data={data}
              onNavigate={navigate}
              onOpenSkillsManager={onOpenSkillsManager}
              lang={lang}
              t={t}
            />
          ) : route.view === 'sessions' ? (
            <SessionsView data={data} onNavigate={navigate} t={t} />
          ) : route.view === 'session' ? (
            <SessionDetailView data={data} onNavigate={navigate} onOpenSession={onOpenSession} t={t} />
          ) : route.view === 'instance' ? (
            <InstanceDetailView data={data} onNavigate={navigate} onOpenSession={onOpenSession} t={t} />
          ) : (
            <CompareView
              data={data}
              splitAt={compareSplitAt}
              skillFilter={compareSkill}
              onApply={next => {
                setCompareSplitAt(next.splitAt)
                setCompareSkill(next.skill)
              }}
              onNavigate={navigate}
              t={t}
            />
          )}
        </div>
      </main>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onNavigate={navigate}
        onRefresh={() => void triggerRefresh('incremental')}
        skills={paletteIndex.skills}
        sessions={paletteIndex.sessions}
        t={t}
      />

      {settingsOpen && (
        <div
          className="dsr-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={t('action.settings')}
          onClick={e => {
            if (e.target === e.currentTarget) setSettingsOpen(false)
          }}
        >
          <div className="dsr-modal">
            <div className="dsr-modal-head">
              <h3 className="dsr-card-title">{t('action.settings')}</h3>
              <NativeButton variant="ghost" onClick={() => setSettingsOpen(false)}>
                {t('action.close')}
              </NativeButton>
            </div>
            <div className="dsr-modal-body">
              <BundleConfigCard t={t} />
              <div className="dsr-card" style={{ marginTop: 6 }}>
                <h4 className="dsr-card-title">{t('label.indexState')}</h4>
                <div className="dsr-toolbar">
                  <NativeTag tone="neutral">{t('label.storageEngine')}: {status?.index?.storage?.engine ?? 'node:sqlite'}</NativeTag>
                  <NativeTag tone="neutral">{t('label.hostLine')}: {status?.host?.release ?? 'unknown'}</NativeTag>
                  <NativeTag tone="neutral">
                    {t('state.captureWritten')}: {status?.capture?.lines ?? 0} {t('label.lines')}
                  </NativeTag>
                </div>
                <div className="dsr-toolbar">
                  <NativeButton onClick={() => void triggerRefresh('full')}>{t('action.fullRebuild')}</NativeButton>
                  <a
                    className="dsr-btn"
                    href={`${API_BASE}/report?format=json`}
                    download="dsh-skill-review-report.json"
                    style={{ textDecoration: 'none' }}
                    onClick={e => {
                      if (!getStoredToken()) return
                      e.preventDefault()
                      void apiDownload('/report?format=json', 'dsh-skill-review-report.json').catch(err => {
                        if (isAuthError(err)) setAuthRequired(true)
                      })
                    }}
                  >
                    {t('action.exportJson')}
                  </a>
                  <a
                    className="dsr-btn"
                    href={`${API_BASE}/report?format=html&locale=${lang}`}
                    download="dsh-skill-review-report.html"
                    style={{ textDecoration: 'none' }}
                    onClick={e => {
                      if (!getStoredToken()) return
                      e.preventDefault()
                      void apiDownload(`/report?format=html&locale=${lang}`, 'dsh-skill-review-report.html').catch(err => {
                        if (isAuthError(err)) setAuthRequired(true)
                      })
                    }}
                  >
                    {t('action.exportHtml')}
                  </a>
                  {hasToken && (
                    <NativeButton
                      variant="ghost"
                      onClick={() => {
                        clearStoredToken()
                        setSettingsOpen(false)
                      }}
                    >
                      {t('auth.clear')}
                    </NativeButton>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
