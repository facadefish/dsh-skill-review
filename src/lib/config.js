/**
 * 配置归一化：手写、零依赖。
 *
 * 插件不导出 `Config` schema，所以 cordis 会把 YAML 里那段原样递进来
 * （`vendor/cordis/lib/index.js:956`：没有 Config 就 `return config`）。
 * 好处是不用装 schemastery；代价是类型/默认值/非法值都得自己收口，
 * 这就是本文件唯一的职责。所有解析都不访问文件系统，方便单测。
 *
 * @module lib/config
 */
import os from 'node:os'
import path from 'node:path'

export const PLUGIN_ID = 'dsh-skill-review'
export const PLUGIN_VERSION = '0.2.0'
/** 落盘格式版本；结构一变就 +1，旧数据在 status 里会标 schema 过期。 */
export const SCHEMA_VERSION = 2
/** 默认数据目录名（`<dshHome>/skill-review`）；旧版本用 insight 后缀，见 `lib/datadir`。 */
export const DATA_DIR_NAME = 'skill-review'

export const DEFAULTS = Object.freeze({
  dataDir: '',
  sessionsRoot: '',
  capture: Object.freeze({ enabled: true }),
  ai: Object.freeze({ enabled: false, model: '' }),
  index: Object.freeze({ autoRefresh: true }),
})

const MAX_SESSIONS_DEFAULT = 5000

function asObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

function asBool(value, fallback) {
  if (typeof value === 'boolean') return value
  if (value === 'true' || value === 'on' || value === 1 || value === '1') return true
  if (value === 'false' || value === 'off' || value === 0 || value === '0') return false
  return fallback
}

function asString(value, fallback = '') {
  return typeof value === 'string' ? value.trim() : fallback
}

/** `$DSH_HOME` 优先，其次 `~/.dsh`（宿主默认布局）。 */
export function resolveDshHome(env = process.env, home = os.homedir()) {
  const fromEnv = asString(env?.DSH_HOME)
  return fromEnv ? path.resolve(fromEnv) : path.join(home, '.dsh')
}

/** 默认数据目录：旧目录接管（`lib/datadir`）也拿它判断「用户有没有自定义路径」。 */
export function defaultDataDir(dshHome) {
  return path.join(dshHome, DATA_DIR_NAME)
}

/**
 * 把任意 YAML 片段收敛成完整配置。未知字段丢弃；类型不对回落到默认值。
 *
 * @param {unknown} raw
 * @param {{env?: object, home?: string, cwd?: string}} [options]
 */
export function normalizeConfig(raw, options = {}) {
  const env = options.env ?? process.env
  const home = options.home ?? os.homedir()
  const cwd = options.cwd ?? process.cwd()
  const source = asObject(raw)
  const dshHome = resolveDshHome(env, home)

  const dataDirRaw = asString(source.dataDir)
  const sessionsRaw = asString(source.sessionsRoot)
  const dataDir = dataDirRaw ? path.resolve(cwd, dataDirRaw) : defaultDataDir(dshHome)
  const sessionsRoot = sessionsRaw ? path.resolve(cwd, sessionsRaw) : path.join(dshHome, 'sessions')

  const capture = asObject(source.capture)
  const ai = asObject(source.ai)
  const index = asObject(source.index)

  return {
    dataDir,
    sessionsRoot,
    dshHome,
    capture: { enabled: asBool(capture.enabled, DEFAULTS.capture.enabled) },
    ai: {
      enabled: asBool(ai.enabled, DEFAULTS.ai.enabled),
      model: asString(ai.model, DEFAULTS.ai.model),
    },
    index: {
      autoRefresh: asBool(index.autoRefresh, DEFAULTS.index.autoRefresh),
      maxSessions: Number.isFinite(index.maxSessions) && index.maxSessions > 0
        ? Math.floor(index.maxSessions)
        : MAX_SESSIONS_DEFAULT,
    },
  }
}

/** 数据目录内的固定布局（§5）。 */
export function layout(dataDir) {
  return {
    root: dataDir,
    meta: path.join(dataDir, '_meta.json'),
    manifest: path.join(dataDir, 'manifest.json'),
    sessions: path.join(dataDir, 'sessions'),
    capture: path.join(dataDir, 'capture'),
    captureRegistry: path.join(dataDir, 'capture', 'registry'),
    cacheAi: path.join(dataDir, 'cache', 'ai'),
  }
}