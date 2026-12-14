import os from 'node:os'
import path from 'node:path'
import { INDEX_SCHEMA_VERSION } from '../schema/telemetry.ts'

declare const __PLUGIN_VERSION__: string | undefined

export const PLUGIN_ID = 'dsh-skill-review'
export const PLUGIN_VERSION = typeof __PLUGIN_VERSION__ === 'string' ? __PLUGIN_VERSION__ : '1.0.1'
export const SCHEMA_VERSION = INDEX_SCHEMA_VERSION
export const LEGACY_DATA_DIR_NAME = 'skill-insight'
export const DATA_DIR_NAME = 'skill-review'

export function defaultDataDir(dshHome: string): string {
  return path.join(dshHome, DATA_DIR_NAME)
}

export const DEFAULTS = Object.freeze({
  capture: Object.freeze({ enabled: true, maxLineBytes: 64 * 1024 }),
  index: Object.freeze({ autoRefresh: true, maxSessions: 5000, refreshIntervalMs: 5 * 60 * 1000, parallelWorkers: 4 }),
  http: Object.freeze({ requireToken: false, token: null, trustForwardedOrigin: false }),
  agentTool: Object.freeze({ enabled: false }),
  ui: Object.freeze({ showRightSidebarTab: true }),
})

export interface PluginConfig {
  dshHome: string
  dataDir: string
  sessionsRoot: string
  capture: {
    enabled: boolean
    maxLineBytes: number
  }
  index: {
    autoRefresh: boolean
    maxSessions: number
    refreshIntervalMs: number
    parallelWorkers: number
  }
  http: {
    requireToken: boolean
    token: string | null
    tokenFile: string
    trustForwardedOrigin: boolean
  }
  agentTool: {
    enabled: boolean
  }
  ui: {
    showRightSidebarTab: boolean
  }
}

export interface DataLayout {
  readonly root: string
  readonly db: string
  readonly capture: string
  readonly sessions: string
  readonly manifest: string
  readonly meta: string
  readonly token: string
}

function asBool(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  if (typeof value === 'string') {
    const s = value.trim().toLowerCase()
    if (s === 'true' || s === '1' || s === 'yes' || s === 'on') return true
    if (s === 'false' || s === '0' || s === 'no' || s === 'off') return false
  }
  return fallback
}

function asPositiveInt(value: unknown, fallback: number, max = 1_000_000): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN
  if (!Number.isFinite(n) || n <= 0) return fallback
  return Math.min(max, Math.floor(n))
}

function resolvePath(value: unknown, cwd: string, fallback: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) return fallback
  const trimmed = value.trim()
  return path.isAbsolute(trimmed) ? path.normalize(trimmed) : path.resolve(cwd, trimmed)
}

export function resolveDshHome(
  first?: { env?: NodeJS.ProcessEnv; home?: string } | NodeJS.ProcessEnv,
  homeArg?: string,
): string {
  const isOptionsObj =
    first && typeof first === 'object' && ('env' in first || 'home' in first) && homeArg === undefined
  const env = isOptionsObj ? ((first as { env?: NodeJS.ProcessEnv }).env ?? process.env) : ((first as NodeJS.ProcessEnv) ?? process.env)
  const home = isOptionsObj ? ((first as { home?: string }).home ?? os.homedir()) : (homeArg ?? os.homedir())
  const raw = env?.DSH_HOME
  if (typeof raw === 'string' && raw.trim().length > 0) return path.resolve(raw.trim())
  return path.join(home, '.dsh')
}

export function normalizeConfig(
  raw: unknown,
  options: { env?: NodeJS.ProcessEnv; home?: string; cwd?: string } = {},
): PluginConfig {
  const input = raw && typeof raw === 'object' ? (raw as Record<string, any>) : {}
  const cwd = options.cwd ?? process.cwd()
  const dshHome = resolveDshHome(options)
  const defaultDataDir = path.join(dshHome, DATA_DIR_NAME)
  const dataDir = resolvePath(input.dataDir, cwd, defaultDataDir)
  const sessionsRoot = resolvePath(input.sessionsRoot, cwd, path.join(dshHome, 'sessions'))
  const captureIn = input.capture && typeof input.capture === 'object' ? input.capture : {}
  const indexIn = input.index && typeof input.index === 'object' ? input.index : {}
  const httpIn = input.http && typeof input.http === 'object' ? input.http : {}
  const agentToolIn = input.agentTool && typeof input.agentTool === 'object' ? input.agentTool : {}
  const uiIn = input.ui && typeof input.ui === 'object' ? input.ui : {}

  const token = typeof httpIn.token === 'string' && httpIn.token.trim().length > 0 ? httpIn.token.trim() : null
  const tokenFile = resolvePath(httpIn.tokenFile, cwd, path.join(dshHome, DATA_DIR_NAME, 'token'))

  return {
    dshHome,
    dataDir,
    sessionsRoot,
    capture: {
      enabled: asBool(captureIn.enabled, true),
      maxLineBytes: asPositiveInt(captureIn.maxLineBytes, 64 * 1024, 1024 * 1024),
    },
    index: {
      autoRefresh: asBool(indexIn.autoRefresh, true),
      maxSessions: asPositiveInt(indexIn.maxSessions, 5000, 100_000),
      refreshIntervalMs: asPositiveInt(indexIn.refreshIntervalMs, 5 * 60 * 1000, 24 * 60 * 60 * 1000),
      parallelWorkers: asPositiveInt(indexIn.parallelWorkers, 4, 16),
    },
    http: {
      requireToken: asBool(httpIn.requireToken, false),
      token,
      tokenFile,
      trustForwardedOrigin: asBool(httpIn.trustForwardedOrigin, false),
    },
    agentTool: {
      enabled: asBool(agentToolIn.enabled, false),
    },
    ui: {
      showRightSidebarTab: asBool(uiIn.showRightSidebarTab, true),
    },
  }
}

export function layout(dataDir: string): DataLayout {
  return {
    root: dataDir,
    db: path.join(dataDir, 'index.sqlite'),
    capture: path.join(dataDir, 'capture'),
    sessions: path.join(dataDir, 'sessions'),
    manifest: path.join(dataDir, 'manifest.json'),
    meta: path.join(dataDir, 'meta.json'),
    token: path.join(dataDir, 'token'),
  }
}

/**
 * Runtime Config Schema descriptor compatible with DSH Settings / plugins.bundle.config.
 * When `@deepseek-ai/schemastery` is present in host, `buildCordisConfigSchema()` wraps this
 * into a native Schemastery object schema; otherwise plain config passthrough still works.
 */
export const CONFIG_DEFAULTS_JSON_SCHEMA = Object.freeze({
  type: 'object',
  properties: {
    capture: {
      type: 'object',
      properties: {
        enabled: { type: 'boolean', default: true },
      },
    },
    index: {
      type: 'object',
      properties: {
        autoRefresh: { type: 'boolean', default: true },
        maxSessions: { type: 'integer', default: 5000, minimum: 10, maximum: 100000 },
      },
    },
    http: {
      type: 'object',
      properties: {
        requireToken: { type: 'boolean', default: false },
        trustForwardedOrigin: { type: 'boolean', default: false },
      },
    },
    agentTool: {
      type: 'object',
      properties: {
        enabled: { type: 'boolean', default: false },
      },
    },
    ui: {
      type: 'object',
      properties: {
        showRightSidebarTab: { type: 'boolean', default: true },
      },
    },
  },
})
