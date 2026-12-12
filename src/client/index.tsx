/**
 * dsh-skill-review v1.0.0 — DSH Web/Desktop Client Entry.
 *
 * Registers up to 4 native DSH host surfaces with clean graceful degradation:
 *   1. `main` + `sidebar.panellist` — Precision Telemetry Workbench
 *   2. `sidebar.right.pane.tab` + `sidebarRightTabs` — Live in-conversation companion
 *   3. `conversation.session.panel.section` — Compact session skill badge strip
 *   4. `plugins.bundle.config` — Live settings card in DSH Plugins page
 */
import React from 'react'
import { parseHash, routeToHash, type RouteState } from './api-client.ts'
import { createTranslator, detectLang, DICT } from './i18n.ts'
import { PRECISION_CSS } from './styles.ts'
import { MainWorkspace } from './surfaces/MainWorkspace.tsx'
import { RightSidebarTab } from './surfaces/RightSidebarTab.tsx'
import { SessionPanelCard } from './surfaces/SessionPanelCard.tsx'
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
  const lang = detectLang(ctx?.locale)
  const t = createTranslator(lang)

  // Register client locale dictionaries if host locale runtime supports it
  try {
    if (typeof ctx?.locale?.register === 'function') {
      ctx.locale.register(MAIN_KEY, 'zh', DICT.zh)
      ctx.locale.register(MAIN_KEY, 'en', DICT.en)
    }
  } catch {
    // ignore locale registration variations across host builds
  }

  const disposers: Array<() => void> = []
  const keep = (d: unknown) => {
    if (typeof d === 'function') disposers.push(d as () => void)
  }

  keep(mountStyles())

  const uiWorkspace = ctx?.get?.('uiWorkspace') ?? ctx?.uiWorkspace ?? null
  const openSession =
    typeof uiWorkspace?.openSession === 'function'
      ? (sessionId: string) => uiWorkspace.openSession(sessionId)
      : undefined

  // Deep link into @michengai/dsh-skills-manager if mounted in host
  const openMainPanel = (panelKey: string, hash?: string) => {
    try {
      if (hash && typeof window !== 'undefined') window.location.hash = hash
      const nav = ctx?.get?.('uiLayout') ?? ctx?.uiLayout ?? uiWorkspace
      if (typeof nav?.openPanel === 'function') nav.openPanel(panelKey)
      else if (typeof nav?.setActiveMain === 'function') nav.setActiveMain(panelKey)
    } catch {
      // ignore if host layout controller differs
    }
  }

  const openFullAudit = (sessionId: string) => {
    openMainPanel(MAIN_KEY, routeToHash({ view: 'session', id: sessionId }))
  }

  const openSkillsManager = (skillName: string) => {
    openMainPanel('skills-manager', `#/skill/${encodeURIComponent(skillName)}`)
  }

  // 1) Main full-screen Precision Telemetry Workbench + Left Sidebar Entry
  if (ctx?.slots && typeof ctx.slots.register === 'function') {
    keep(
      ctx.slots.register(
        { name: 'main', key: MAIN_KEY, locale: MAIN_KEY },
        () =>
          React.createElement(MainWorkspace, {
            onOpenSession: openSession,
            onOpenSkillsManager: openSkillsManager,
            lang,
            t,
          }),
      ),
    )
    keep(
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
      keep(
        ctx.slots.register(
          { name: 'plugins.bundle.config', key: MAIN_KEY, locale: MAIN_KEY },
          (slotProps: { view?: string } = {}) =>
            slotProps?.view === 'summary' ? null : React.createElement(BundleConfigCard, { t }),
        ),
      )
    } catch {
      // optional slot in minimal hosts
    }

    // 3) Conversation Session Panel Summary Card (`conversation.session.panel.section`)
    try {
      keep(
        ctx.slots.register(
          {
            name: 'conversation.session.panel.section',
            id: MAIN_KEY,
            order: 30,
            label: () => t('nav.title'),
            locale: MAIN_KEY,
          },
          (slotProps: { sessionId?: string } = {}) =>
            React.createElement(SessionPanelCard, {
              sessionId: slotProps?.sessionId ?? null,
              onOpenFullAudit: openFullAudit,
              t,
            }),
        ),
      )
    } catch {
      // optional slot
    }
  }

  // 4) In-conversation Right Sidebar Companion (`sidebarRightTabs` + `sidebar.right.pane.tab`)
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
        } catch {
          for (const d of subDisposers) d()
        }
        return () => {
          for (const d of subDisposers) d()
        }
      })
      if (fork && typeof fork.dispose === 'function') keep(() => fork.dispose())
    } catch {
      // optional right sidebar integration
    }
  }

  const cleanup = () => {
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
  SidebarIcon,
  MainWorkspace,
  RightSidebarTab,
  SessionPanelCard,
  BundleConfigCard,
}

export default { name, inject, apply, __test__ }
