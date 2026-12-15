/**
 * dsh-skill-review v1.1.0 — DSH Web/Desktop Client Entry.
 *
 * Registers 3 verified DSH 0.2.2 / 0.2.3 / 0.3 host surfaces:
 *   1. `main` + `sidebar.panellist` — Precision Telemetry Workbench
 *   2. `sidebar.right.pane.tab` (+ `sidebar.right.pane.tab.title` & `sidebarRightTabs`) — Live companion
 *   3. `plugins.bundle.config` — Live settings card in DSH Plugins page
 */
import React from 'react'
import {
  apiDownload,
  apiGet,
  apiPost,
  clearStoredToken,
  getStoredToken,
  parseHash,
  routeToHash,
  setStoredToken,
} from './api-client.ts'
import { createTranslator, detectLang, DICT } from './i18n.ts'
import { PRECISION_CSS } from './styles.ts'
import { MainWorkspace } from './surfaces/MainWorkspace.tsx'
import { RightSidebarTab } from './surfaces/RightSidebarTab.tsx'
import { BundleConfigCard } from './surfaces/BundleConfigCard.tsx'

export const name = 'dsh-skill-review'
export const inject = ['slots', 'locale']

const STYLE_ID = 'dsh-skill-review-precision-styles'
const MAIN_KEY = 'dsh-skill-review'
const RIGHT_TAB_ID = 'dsh-skill-review-live'

function SidebarIcon(props: { size?: number }) {
  const size = typeof props?.size === 'number' && props.size > 0 ? props.size : 18
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="13" width="4" height="8" rx="1" />
      <rect x="10" y="9" width="4" height="12" rx="1" />
      <rect x="17" y="4" width="4" height="17" rx="1" />
    </svg>
  )
}

function mountStyles(): () => void {
  if (typeof document === 'undefined') return () => {}
  let el = document.getElementById(STYLE_ID) as HTMLStyleElement | null
  if (!el) {
    el = document.createElement('style')
    el.id = STYLE_ID
    el.textContent = PRECISION_CSS
    document.head?.appendChild(el)
  }
  return () => {
    const existing = document.getElementById(STYLE_ID)
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing)
  }
}

export function apply(ctx: any) {
  let disposed = false
  const logger = (() => {
    try {
      return ctx?.logger ?? null
    } catch {
      return null
    }
  })()
  const warn = (msg: string) => {
    if (typeof logger?.warn === 'function') logger.warn(`${MAIN_KEY}: ${msg}`)
    else console.warn(`${MAIN_KEY}: ${msg}`)
  }

  // Capture locale service synchronously while ctx is active — Cordis throws if
  // `ctx.locale` is accessed later inside callbacks after a scope becomes inactive.
  const localeService = (() => {
    try {
      return ctx?.locale ?? null
    } catch {
      return null
    }
  })()

  let currentLang = detectLang(localeService)
  let currentT = createTranslator(currentLang)
  const t = (key: string) => currentT(key)

  const disposers: Array<() => void> = []
  const keep = (d: unknown) => {
    if (typeof d === 'function') disposers.push(d as () => void)
  }

  // Register client locale dictionaries and subscribe to host locale switches
  try {
    if (typeof localeService?.register === 'function') {
      keep(localeService.register(MAIN_KEY, DICT))
    }
  } catch (err: any) {
    warn(`locale.register unavailable: ${err?.message ?? err}`)
  }
  try {
    if (typeof localeService?.subscribe === 'function') {
      keep(
        localeService.subscribe(() => {
          if (disposed) return
          currentLang = detectLang(localeService)
          currentT = createTranslator(currentLang)
        }),
      )
    } else if (typeof ctx?.on === 'function') {
      keep(
        ctx.on('locale/change', (snapshot?: unknown) => {
          if (disposed) return
          currentLang = detectLang(snapshot ?? localeService)
          currentT = createTranslator(currentLang)
        }),
      )
    }
  } catch {
    // optional locale subscription
  }

  keep(mountStyles())

  const safeGet = (serviceName: string) => {
    try {
      return ctx?.get?.(serviceName) ?? ctx?.[serviceName] ?? null
    } catch {
      return null
    }
  }

  const uiWorkspace = safeGet('uiWorkspace')
  const openSession =
    typeof uiWorkspace?.openSession === 'function'
      ? (sessionId: string) => uiWorkspace.openSession(sessionId)
      : undefined

  // Real DSH layout service (`layout.selectPanel(panelId)`)
  const openMainPanel = (panelKey: string, hash?: string) => {
    try {
      if (hash && typeof window !== 'undefined') window.location.hash = hash
      const layout = safeGet('layout')
      if (typeof layout?.selectPanel === 'function') {
        layout.selectPanel(panelKey)
      } else {
        warn(`layout.selectPanel unavailable for panel "${panelKey}"`)
      }
    } catch (err: any) {
      warn(`layout.selectPanel("${panelKey}") failed: ${err?.message ?? err}`)
    }
  }

  const openFullAudit = (sessionId: string) => {
    openMainPanel(MAIN_KEY, routeToHash({ view: 'session', id: sessionId }))
  }

  const openSkillsManager = (skillName: string) => {
    openMainPanel('skills-manager', `#/skill/${encodeURIComponent(skillName)}`)
  }

  const registerSlot = (slotName: string, factory: () => unknown) => {
    if (typeof ctx?.slots?.inject === 'function') {
      keep(ctx.slots.inject(slotName, factory))
    } else {
      keep(factory())
    }
  }

  // 1) Main full-screen Precision Telemetry Workbench + Left Sidebar Entry
  if (ctx?.slots && typeof ctx.slots.register === 'function') {
    registerSlot('main', () => {
      const disposeSlot = ctx.slots.register(
        { name: 'main', key: MAIN_KEY, locale: MAIN_KEY },
        () =>
          React.createElement(MainWorkspace, {
            onOpenSession: openSession,
            onOpenSkillsManager: openSkillsManager,
            lang: currentLang,
            t,
          }),
      )
      return () => {
        try {
          if (typeof disposeSlot === 'function') disposeSlot()
        } finally {
          try {
            const layout = ctx?.get?.('layout') ?? ctx?.layout ?? null
            const active = layout?.panelInfo?.getSnapshot?.()?.activePanelId
            if (active === MAIN_KEY) layout.selectPanel(null)
          } catch {
            // layout service unavailable during teardown
          }
        }
      }
    })

    registerSlot('sidebar.panellist', () =>
      ctx.slots.register(
        {
          name: 'sidebar.panellist',
          id: MAIN_KEY,
          order: 35,
          label: () => t('nav.title'),
          locale: MAIN_KEY,
        },
        (slotProps: { size?: number } = {}) => React.createElement(SidebarIcon, { size: slotProps.size }),
      ),
    )

    // 2) Plugins page native config card (`plugins.bundle.config`)
    try {
      registerSlot('plugins.bundle.config', () =>
        ctx.slots.register(
          { name: 'plugins.bundle.config', key: MAIN_KEY, locale: MAIN_KEY },
          (slotProps: { view?: string } = {}) =>
            slotProps?.view === 'summary' ? null : React.createElement(BundleConfigCard, { t }),
        ),
      )
    } catch (err: any) {
      warn(`plugins.bundle.config registration skipped: ${err?.message ?? err}`)
    }
  }

  // 3) In-conversation Right Sidebar Companion (`sidebarRightTabs` + `sidebar.right.pane.tab`)
  if (typeof ctx?.inject === 'function') {
    try {
      const fork = ctx.inject(['sidebarRightTabs'], (subCtx: any) => {
        const subDisposers: Array<() => void> = []
        const track = (d: unknown) => {
          if (typeof d === 'function') subDisposers.push(d as () => void)
        }
        try {
          const tabs = subCtx?.sidebarRightTabs
          if (tabs && typeof tabs.register === 'function') {
            track(
              tabs.register({
                id: RIGHT_TAB_ID,
                kind: MAIN_KEY,
                title: () => t('sidebar.title'),
                guide: [
                  {
                    id: RIGHT_TAB_ID,
                    order: 30,
                    title: () => t('sidebar.title'),
                    description: () => t('sidebar.guideDesc'),
                    icon: SidebarIcon,
                  },
                ],
              }),
            )
            track(
              subCtx.slots.register(
                { name: 'sidebar.right.pane.tab', key: RIGHT_TAB_ID, locale: MAIN_KEY },
                (slotProps: { sessionId?: string } = {}) =>
                  React.createElement(RightSidebarTab, {
                    sessionId: slotProps?.sessionId ?? null,
                    onOpenFullAudit: openFullAudit,
                    t,
                  }),
              ),
            )
            track(
              subCtx.slots.register({ name: 'sidebar.right.pane.tab.title', key: RIGHT_TAB_ID }, () => t('sidebar.title')),
            )
          }
        } catch (err: any) {
          warn(`right sidebar registration failed: ${err?.message ?? err}`)
          for (const d of subDisposers) d()
        }
        return () => {
          for (const d of subDisposers) d()
        }
      })
      if (fork && typeof fork.dispose === 'function') keep(() => fork.dispose())
    } catch (err: any) {
      warn(`sidebarRightTabs injection unavailable: ${err?.message ?? err}`)
    }
  }

  const cleanup = () => {
    disposed = true
    for (const d of disposers) {
      try {
        d()
      } catch {
        // ignore double dispose
      }
    }
    disposers.length = 0
  }

  if (typeof ctx?.effect === 'function') {
    ctx.effect(() => cleanup, `${MAIN_KEY}: client cleanup`)
  }
  return cleanup
}

export const __test__ = {
  DICT,
  CSS: PRECISION_CSS,
  parseHash,
  routeToHash,
  detectLang,
  apiGet,
  apiPost,
  apiDownload,
  getStoredToken,
  setStoredToken,
  clearStoredToken,
  SidebarIcon,
  MainWorkspace,
  RightSidebarTab,
  BundleConfigCard,
}

export default { name, inject, apply, __test__ }
