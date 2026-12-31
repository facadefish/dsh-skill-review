/**
 * dsh-skill-review v1.2.0 — DeepSeek Harness Host Plugin Entry.
 *
 * Responsibilities:
 * 1. Normalize config + optional runtime overrides persisted in `<dataDir>/runtime-overrides.json`.
 * 2. Sidecar append-only `session/event` capture + live SSE notifications.
 * 3. Parallel RFC 8878 + Node 24 `node:sqlite` incremental indexer (read-only on sessionsRoot).
 * 4. Read-only HTTP + SSE API (`/api/dsh-skill-review/*`) + Cordis Service `skillReview`.
 * 5. Optional read-only Agent Tool (`skill_review_facts`, disabled by default).
 *
 * @module dsh-skill-review
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  CONFIG_DEFAULTS_JSON_SCHEMA,
  PLUGIN_ID,
  PLUGIN_VERSION,
  layout,
  normalizeConfig,
  type PluginConfig,
} from './config.ts'
import { adoptLegacyDataDir } from './datadir.ts'
import { ensureDirSync, readJson } from './fsx.ts'
import { createRegistryTracker } from './registry.ts'
import { describeHost } from './compat.ts'
import { createCapture } from './capture.ts'
import { createIndexer } from '../storage/indexer.ts'
import { createApi } from './api.ts'
import { createSkillReviewService, registerOptionalAgentTool } from './service.ts'

export const name = PLUGIN_ID
export const version = PLUGIN_VERSION
export const inject = ['webServer']
export const Config = {
  '~standard': {
    version: 1 as const,
    vendor: PLUGIN_ID,
    validate(value: unknown) {
      return { value: normalizeConfig(value) }
    },
  },
}
export const ConfigSchema = CONFIG_DEFAULTS_JSON_SCHEMA

const SKILLS_CHANGE_DEBOUNCE_MS = 500
const KNOWN_CWD_LIMIT = 64
const LIVE_INDEX_DEBOUNCE_MS = 2500

export function estimateTokensOf(
  tokenMeter: { estimateMessage?: (msg: unknown) => number } | null | undefined,
  text: string,
): number {
  if (typeof text !== 'string' || text.length === 0) return 0
  if (tokenMeter && typeof tokenMeter.estimateMessage === 'function') {
    try {
      const value = tokenMeter.estimateMessage({ role: 'user', content: [{ type: 'text', text }] })
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value
    } catch {
      // fall back to char density
    }
  }
  return Math.ceil(text.length / 4)
}

function loadRuntimeOverrides(dataDir: string): Record<string, any> {
  const file = path.join(dataDir, 'runtime-overrides.json')
  const res = readJson<Record<string, any>>(file, {})
  return res.ok && res.value && typeof res.value === 'object' ? res.value : {}
}

function saveRuntimeOverrides(dataDir: string, overrides: Record<string, any>): void {
  const file = path.join(dataDir, 'runtime-overrides.json')
  fs.mkdirSync(dataDir, { recursive: true })
  fs.writeFileSync(file, JSON.stringify(overrides, null, 2), 'utf8')
}

export function apply(ctx: any, rawConfig?: Record<string, any>) {
  const baseConfig = normalizeConfig(rawConfig ?? {}, {
    env: process.env,
    home: os.homedir(),
    cwd: process.cwd(),
  })
  const logger = ctx?.logger ?? { info() {}, warn() {}, error() {}, debug() {} }
  const warn = (message: string) => logger.warn?.(`${PLUGIN_ID}: ${message}`)

  const adopted = adoptLegacyDataDir({ dataDir: baseConfig.dataDir, dshHome: baseConfig.dshHome })
  if (adopted.migrated) logger.info?.(`${PLUGIN_ID}: adopted the legacy data directory (original kept as backup)`)
  if (adopted.warning) warn(adopted.warning)
  baseConfig.dataDir = adopted.dataDir

  const paths = layout(baseConfig.dataDir)
  ensureDirSync(baseConfig.dataDir)
  ensureDirSync(paths.capture)

  // Apply user runtime overrides saved from Plugins Config Card (no restart required)
  const overrides = loadRuntimeOverrides(baseConfig.dataDir)
  const config: PluginConfig = normalizeConfig(
    {
      ...rawConfig,
      dataDir: baseConfig.dataDir,
      sessionsRoot: baseConfig.sessionsRoot,
      capture: { ...(rawConfig?.capture ?? {}), ...(overrides.capture ?? {}) },
      index: { ...(rawConfig?.index ?? {}), ...(overrides.index ?? {}) },
      http: { ...(rawConfig?.http ?? {}), ...(overrides.http ?? {}) },
      agentTool: { ...(rawConfig?.agentTool ?? {}), ...(overrides.agentTool ?? {}) },
      ui: { ...(rawConfig?.ui ?? {}), ...(overrides.ui ?? {}) },
    },
    { env: process.env, home: os.homedir(), cwd: process.cwd() },
  )

  const skillsService = ctx?.get?.('skills') ?? null
  const tokenMeter = ctx?.get?.('tokenMeter') ?? null
  const clientModules = ctx?.get?.('clientModules') ?? null
  const connectionRef: { current: any } = { current: ctx?.get?.('connection') ?? null }
  // 0.3/0.4 scope: holds a `connection` proxy whose fiber also injects
  // `connection.authentication` (native in 0.3; normalised to
  // `connection:authentication` by DSH 0.4's P19 compatibility layer).
  // 0.2.2 has no `admit()` and keeps using `requestRejection`.
  const admitRef: { current: any } = { current: null }
  const workspaceChanges = ctx?.get?.('workspaceChanges') ?? null
  const toolsService = ctx?.get?.('tools') ?? null

  const host = describeHost({
    skillsService,
    clientModules,
    webServer: ctx?.webServer,
    workspaceChanges,
    tokenMeter,
    toolsService,
    skillsChange: null,
  })

  const registry = createRegistryTracker(skillsService)
  let initialRegistryReady: Promise<unknown> = Promise.resolve()
  const knownCwds = new Set<string>([process.cwd()])
  const rememberCwd = (cwd: unknown) => {
    if (typeof cwd !== 'string' || !cwd.trim()) return
    if (knownCwds.size >= KNOWN_CWD_LIMIT && !knownCwds.has(cwd)) {
      const first = knownCwds.values().next().value
      if (first !== undefined) knownCwds.delete(first)
    }
    knownCwds.add(cwd)
  }
  const refreshRegistry = (cwd = '') => registry.refresh(cwd)
  const registryProvider = (cwd = '') => registry.get(cwd) ?? registry.latest

  const workspaceProvider = (sessionId: string, seq: number) => {
    if (typeof workspaceChanges?.summary === 'function') return workspaceChanges.summary(sessionId, seq)
    return null
  }

  let liveRefreshTimer: ReturnType<typeof setTimeout> | null = null
  let apiRef: ReturnType<typeof createApi> | null = null

  const indexer = createIndexer({
    dataDir: config.dataDir,
    sessionsRoot: config.sessionsRoot,
    maxSessions: config.index.maxSessions,
    parallelWorkers: config.index.parallelWorkers,
    logger,
    registryProvider: () => initialRegistryReady.then(() => registry.all),
    estimateTokens: text => estimateTokensOf(tokenMeter, text),
  })

  const capture = createCapture({
    captureDir: paths.capture,
    enabled: config.capture.enabled,
    maxLineBytes: config.capture.maxLineBytes,
    registryProvider,
    workspaceProvider,
    logger,
    onLiveEvent: live => {
      apiRef?.broadcastSse('capture', live)
      if (config.index.autoRefresh && !liveRefreshTimer) {
        liveRefreshTimer = setTimeout(() => {
          liveRefreshTimer = null
          try {
            indexer.refresh('incremental')
          } catch {
            // ignore
          }
        }, LIVE_INDEX_DEBOUNCE_MS)
        liveRefreshTimer.unref?.()
      }
    },
  })

  const service = createSkillReviewService(indexer, PLUGIN_VERSION)
  let disposeAgentTool: (() => void) | null = null

  function syncAgentTool(): void {
    if (config.agentTool.enabled && !disposeAgentTool) {
      disposeAgentTool = registerOptionalAgentTool(ctx, service, logger)
    } else if (!config.agentTool.enabled && disposeAgentTool) {
      try {
        disposeAgentTool()
      } catch {
        // ignore
      }
      disposeAgentTool = null
    }
  }

  function updateRuntimeConfig(patch: Record<string, any>): PluginConfig {
    if (patch?.capture && typeof patch.capture.enabled === 'boolean') {
      config.capture.enabled = patch.capture.enabled
      capture.setEnabled(config.capture.enabled)
    }
    if (patch?.index && typeof patch.index.autoRefresh === 'boolean') {
      config.index.autoRefresh = patch.index.autoRefresh
      syncAutoRefreshTimer()
    }
    if (patch?.agentTool && typeof patch.agentTool.enabled === 'boolean') {
      config.agentTool.enabled = patch.agentTool.enabled
      syncAgentTool()
    }
    if (patch?.ui && typeof patch.ui.showRightSidebarTab === 'boolean') {
      config.ui.showRightSidebarTab = patch.ui.showRightSidebarTab
    }
    saveRuntimeOverrides(config.dataDir, {
      capture: { enabled: config.capture.enabled },
      index: { autoRefresh: config.index.autoRefresh },
      agentTool: { enabled: config.agentTool.enabled },
      ui: {
        showRightSidebarTab: config.ui.showRightSidebarTab,
      },
    })
    return config
  }

  const api = createApi({
    indexer,
    capture,
    config,
    host,
    webServer: ctx?.webServer,
    connection: () => admitRef.current ?? connectionRef.current,
    clientModules,
    registryProvider: () => registry.all,
    isAgentToolRegistered: () => disposeAgentTool !== null,
    updateRuntimeConfig,
    logger,
  })
  apiRef = api

  // `connection` is optional: DSH 0.2.2+ web compositions provide it, but a
  // headless/test composition may not. Keep the plugin active either way and
  // pick the service up as soon as Cordis exposes it.
  if (typeof ctx?.inject === 'function') {
    ctx.inject(['connection'], (connectionCtx: any) => {
      connectionRef.current = connectionCtx?.connection ?? connectionCtx?.get?.('connection') ?? null
      return () => {
        connectionRef.current = null
      }
    })
    // DSH 0.3's `admit()` resolves `connection.authentication` through the
    // calling fiber. Capture a second scope that injects it so the proxy does
    // not throw on every request; DSH 0.4 normalises the dotted key to
    // `connection:authentication` (P19, temporary until a later breaking
    // release) and resolves the same service; DSH 0.2.2 has no such service
    // and keeps using the legacy `requestRejection` captured above.
    ctx.inject(['connection', 'connection.authentication'], (authenticationCtx: any) => {
      admitRef.current = authenticationCtx?.connection ?? null
      return () => {
        admitRef.current = null
      }
    })
  }

  const offIndexChange = indexer.onChange(ev => {
    api.broadcastSse('indexed', ev)
  })

  // 1) Sidecar event capture
  ctx.effect(() => {
    const off = ctx.on('session/event', (session: any, event: any) => {
      try {
        capture.record(session, event)
      } catch (err: any) {
        warn(`capture callback failed: ${err?.message ?? err}`)
      }
    })
    return () => {
      try {
        off?.()
      } catch {
        // ignore
      }
      void capture.close()
    }
  }, `${PLUGIN_ID}: session/event capture`)

  // 2) Registry snapshots & skills/change invalidation
  const REGISTRY_RETRY_MS = [1500, 4000, 10000]
  ctx.effect(() => {
    const timers: Array<ReturnType<typeof setTimeout>> = []
    const refresh = (session?: any) => {
      const cwd = session?.cwd ?? session?.header?.cwd ?? process.cwd()
      rememberCwd(cwd)
      return refreshRegistry(cwd).catch(err => warn(`registry snapshot failed: ${err?.message ?? err}`))
    }
    initialRegistryReady = refresh()
    for (const delay of REGISTRY_RETRY_MS) {
      const t = setTimeout(() => {
        if (registry.rows.length > 0) return
        const before = registry.all.hash
        void refresh()
          .then(() => indexer.waitForIdle())
          .then(() => {
            if (registry.all.hash !== before) indexer.refresh('incremental')
          })
      }, delay)
      t.unref?.()
      timers.push(t)
    }
    const off = ctx.on('session/created', refresh)
    return () => {
      for (const t of timers) clearTimeout(t)
      off?.()
    }
  }, `${PLUGIN_ID}: skills registry snapshot`)

  ctx.effect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    const schedule = () => {
      if (timer !== null) return
      timer = setTimeout(() => {
        timer = null
        const before = registry.all.hash
        void Promise.all([...knownCwds].map(cwd => refreshRegistry(cwd)))
          .then(() => {
            if (registry.all.hash === before) return undefined
            return indexer.waitForIdle().then(() => indexer.refresh('incremental'))
          })
          .catch(err => warn(`skills/change refresh failed: ${err?.message ?? err}`))
      }, SKILLS_CHANGE_DEBOUNCE_MS)
      timer.unref?.()
    }
    let off: (() => void) | null = null
    try {
      off = ctx.on('skills/change', schedule)
      host.skillsChange = true
    } catch (err: any) {
      host.skillsChange = false
      warn(`skills/change unavailable: ${err?.message ?? err}`)
    }
    return () => {
      if (timer !== null) clearTimeout(timer)
      timer = null
      try {
        off?.()
      } catch {
        // ignore
      }
    }
  }, `${PLUGIN_ID}: skills/change invalidation`)

  // 3) Background incremental SQLite indexing
  let timer: ReturnType<typeof setInterval> | null = null
  let stopped = false
  function syncAutoRefreshTimer(): void {
    if (stopped || !config.index.autoRefresh) {
      if (timer !== null) clearInterval(timer)
      timer = null
      return
    }
    if (timer !== null) return
    timer = setInterval(() => {
      if (stopped) return
      try {
        indexer.refresh('incremental')
      } catch (err: any) {
        warn(`periodic index failed: ${err?.message ?? err}`)
      }
    }, config.index.refreshIntervalMs)
    timer.unref?.()
  }
  ctx.effect(() => {
    try {
      indexer.load()
    } catch (err: any) {
      warn(`index load failed: ${err?.message ?? err}`)
    }
    try {
      indexer.refresh('incremental')
    } catch (err: any) {
      warn(`initial index failed: ${err?.message ?? err}`)
    }
    syncAutoRefreshTimer()
    return () => {
      stopped = true
      if (timer !== null) clearInterval(timer)
      timer = null
      if (liveRefreshTimer !== null) clearTimeout(liveRefreshTimer)
      liveRefreshTimer = null
      offIndexChange()
      api.closeStreams()
      indexer.close()
    }
  }, `${PLUGIN_ID}: sqlite index refresh`)

  // 4) HTTP + SSE API route registration
  ctx.effect(() => {
    const dispose = ctx.webServer.register(api.routes[0])
    return () => {
      try {
        dispose?.()
      } catch {
        // ignore
      }
    }
  }, `${PLUGIN_ID}: api route`)

  // 5) Cordis Service export for ecosystem plugins (dsh-skills-manager, dsh-context, etc.)
  ctx.effect(() => {
    if (typeof ctx.provide === 'function') {
      try {
        ctx.provide('skillReview', service)
      } catch {
        // ignore if already provided in test harness
      }
    }
    syncAgentTool()
    return () => {
      if (disposeAgentTool) {
        try {
          disposeAgentTool()
        } catch {
          // ignore
        }
        disposeAgentTool = null
      }
    }
  }, `${PLUGIN_ID}: service & optional agent tool`)

  return {
    name: PLUGIN_ID,
    version: PLUGIN_VERSION,
    config,
    paths,
    capture,
    indexer,
    api,
    service,
    registryProvider,
    refreshRegistry,
    host,
    stop() {
      stopped = true
      if (timer !== null) clearInterval(timer)
      timer = null
      if (liveRefreshTimer !== null) clearTimeout(liveRefreshTimer)
      liveRefreshTimer = null
      offIndexChange()
      api.closeStreams()
      if (disposeAgentTool) {
        try {
          disposeAgentTool()
        } catch {
          // ignore
        }
        disposeAgentTool = null
      }
      void capture.close()
      indexer.close()
    },
  }
}

export default { name, version, inject, Config, ConfigSchema, apply }

export {
  API_PREFIX,
  createApi,
} from './api.ts'
export {
  createCapture,
  listCaptured,
  readCapture,
  captureFile,
} from './capture.ts'
export {
  DEFAULTS,
  PLUGIN_ID,
  PLUGIN_VERSION,
  SCHEMA_VERSION,
  LEGACY_DATA_DIR_NAME,
  DATA_DIR_NAME,
  defaultDataDir,
  layout,
  normalizeConfig,
  resolveDshHome,
} from './config.ts'
export { adoptLegacyDataDir } from './datadir.ts'
export { describeHost, lineOf, readHostRelease, COMPAT_SCHEMA } from './compat.ts'
export {
  createRegistryTracker,
  findSkill,
  normalizeSkillRow,
  registryDigest,
  snapshotRegistry,
} from './registry.ts'
export { createIndexer, safeId, sessionFile } from '../storage/indexer.ts'
export { reviewCandidateSkills } from '../core/metrics.ts'
export { SkillReviewStore, SQLITE_APPLICATION_ID } from '../storage/sqlite-store.ts'
export { createSkillReviewService } from './service.ts'
