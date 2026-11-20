/**
 * dsh-skill-review —— 宿主侧入口（零构建，纯 ESM）。
 *
 * 这个插件只做三件事：
 * 1. 旁路采集：`ctx.on('session/event')` 收到什么就按行追加到
 *    `<dataDir>/capture/<sessionId>.jsonl`，绝不写会话日志、绝不造新事件类型。
 * 2. 只读索引：直接读 `~/.dsh/sessions` 里的 `session.v4.jsonl.zstd`，
 *    增量重建 `manifest.json` 与 `sessions/<id>.json`。
 * 3. 本地事实 API：在 `/api/dsh-skill-review` 前缀下提供只读查询。
 *
 * @module dsh-skill-review
 */
import os from 'node:os'
import {
  normalizeConfig, layout, PLUGIN_ID, PLUGIN_VERSION,
} from './lib/config.js'
import { adoptLegacyDataDir } from './lib/datadir.js'
import { ensureDirSync } from './lib/fsx.js'
import { snapshotRegistry } from './lib/registry.js'
import { describeHost } from './lib/compat.js'
import { createCapture } from './lib/capture.js'
import { createIndexer } from './lib/indexer.js'
import { createApi } from './lib/api.js'
import { createAi } from './lib/ai.js'

export const name = PLUGIN_ID
export const version = PLUGIN_VERSION
export const inject = ['webServer']

const REFRESH_INTERVAL_MS = 5 * 60 * 1000
// `skills/change` 会成串到达（一次安装可能触发多次 provider 变更），合并成一次重读。
const SKILLS_CHANGE_DEBOUNCE_MS = 500

/**
 * 估算注入正文的 token 数。
 *
 * 有 `tokenMeter.estimateMessage` 时按宿主同一套固定密度估价
 * （`packages/llm/token-meter/lib/index.js` 的 `estimateMessage`：
 * text 块 = ⌈字符数/4⌉ + 4，再加 4 的角色框架），否则退到同样的 ⌈字符数/4⌉。
 * 两种情况都只是估算，界面上必须标「估算」。
 *
 * @param {{estimateMessage?: Function}|undefined} tokenMeter
 * @param {string} text
 * @returns {number|null}
 */
export function estimateTokensOf(tokenMeter, text) {
  if (typeof text !== 'string' || text.length === 0) return 0
  if (tokenMeter && typeof tokenMeter.estimateMessage === 'function') {
    try {
      const value = tokenMeter.estimateMessage({ role: 'user', content: [{ type: 'text', text }] })
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value
    } catch {
      // 形状不被接受就退回密度估算，不把异常抛给会话事件回调。
    }
  }
  return Math.ceil(text.length / 4)
}

/**
 * 挂载插件。
 *
 * @param {any} ctx cordis 上下文
 * @param {any} rawConfig 插件配置（本插件没有 Config schema，Cordis 原样传入）
 */
export function apply(ctx, rawConfig) {
  const config = normalizeConfig(rawConfig ?? {}, {
    env: process.env,
    home: os.homedir(),
    cwd: process.cwd(),
  })
  const logger = ctx.logger ?? { info() {}, warn() {}, error() {}, debug() {} }
  const warn = message => logger.warn?.(`${PLUGIN_ID}: ${message}`)

  // v0.2.0 换了默认数据目录。老用户升级后旧目录还在，这里一次性复制成新目录
  // （旧目录保留作备份），复制失败就回退到旧目录继续读写，并在宿主日志里说清楚。
  const adopted = adoptLegacyDataDir({ dataDir: config.dataDir, dshHome: config.dshHome })
  if (adopted.migrated) logger.info?.(`${PLUGIN_ID}: adopted the legacy data directory (original kept as backup)`)
  if (adopted.warning) warn(adopted.warning)
  config.dataDir = adopted.dataDir

  const paths = layout(config.dataDir)
  ensureDirSync(config.dataDir)
  ensureDirSync(paths.capture)
  ensureDirSync(paths.captureRegistry)
  ensureDirSync(paths.sessions)
  ensureDirSync(paths.cacheAi)

  // 可选依赖：技能注册表、token 计量、客户端模块表都可能因为 profile 的精简
  // 配置而不存在。用 ctx.get 拿而不写进 inject，是为了让插件在缺服务时仍能
  // 启动——只是对应能力降级（来源显示不可观察、token 用密度估算、rebuild 失效）。
  const skillsService = ctx.get?.('skills') ?? null
  const tokenMeter = ctx.get?.('tokenMeter') ?? null
  const clientModules = ctx.get?.('clientModules') ?? null
  // 文件清单只存在于宿主内存（`workspace/changes` 事件体只有 turn），
  // 只有这个服务在场时采集器才能把清单抄下来。缺席时该字段不采集。
  const workspaceChanges = ctx.get?.('workspaceChanges') ?? null

  // 宿主能力探测：0.2.1 线没有 `skills.snapshot()` / `skills/change`，0.2.2 线有。
  // 探测结果进 `/status`，界面据此说明哪些列不可观察；`skills/change` 的真实
  // 订阅结果在 effect 里回填（订阅失败不该让整个插件挂掉）。
  const host = describeHost({ skillsService, clientModules, webServer: ctx.webServer, workspaceChanges, tokenMeter })

  let registry = { at: Date.now(), hash: null, rows: [], error: null, complete: null }
  /**
   * 刷新注册表快照。注意「空结果不覆盖旧快照」：宿主初始化早期 skills.list()
   * 可能还没加载完，这时拿空表当事实会把已经采到的来源信息冲掉；只有拿到
   * 非空行才整体替换，拿不到就只更新时间与错误信息。
   */
  let registryCalls = 0
  let registryKicked = false
  const refreshRegistry = async () => {
    registryCalls += 1
    const before = registry.rows.length
    const next = await snapshotRegistry(skillsService, { cwd: process.cwd(), at: Date.now(), logger })
    if (next && Array.isArray(next.rows) && next.rows.length > 0) registry = next
    else if (next) registry = { ...registry, at: next.at, error: next.error ?? registry.error }
    // 服务晚到（启动瞬间拿空表，重试才拿到）时补一次索引刷新：不补的话，
    // 「来源」要等下一个刷新周期才会从路径推断升级成注册表事实，而首次建索引
    // 恰好发生在这段空窗里。只在重试成功后补，且只补一次，不与启动刷新打架。
    if (!registryKicked && registryCalls > 1 && before === 0 && registry.rows.length > 0) {
      registryKicked = true
      try {
        // 启动那次索引通常还在跑，而 refresh() 在任务在飞时只会把现有任务原样返回：
        // 当场踢这一脚会落空，「来源」要等到下一个刷新周期（默认 5 分钟）才升级。
        // 先等当前任务收尾再补一次，保证用的是刚拿到的注册表快照。
        void indexer
          .waitForIdle()
          .then(() => indexer.refresh('incremental'))
          .catch(error => warn(`post-registry index refresh failed: ${error?.message ?? error}`))
      } catch (error) {
        warn(`post-registry index refresh failed: ${error?.message ?? error}`)
      }
    }
    return registry
  }
  const registryProvider = () => registry

  const capture = createCapture({
    captureDir: paths.capture,
    enabled: config.capture.enabled,
    logger,
    registryProvider,
    // 包装成「拿得到就返回，拿不到/抛错就 null」——采集回调里绝不能因为
    // 宿主服务异常而中断整条事件链。
    workspaceProvider: workspaceChanges
      ? (sessionId, seq) => {
          try {
            return workspaceChanges.summary(sessionId, seq) ?? null
          } catch {
            return null
          }
        }
      : null,
  })

  const indexer = createIndexer({
    dataDir: config.dataDir,
    sessionsRoot: config.sessionsRoot,
    logger,
    registryProvider,
    estimateTokens: text => estimateTokensOf(tokenMeter, text),
    maxSessions: config.index.maxSessions,
  })

  const ai = createAi({ dataDir: config.dataDir, config: config.ai, logger })

  const api = createApi({
    indexer,
    capture,
    config,
    ai,
    clientModules,
    registryProvider,
    host,
    version: PLUGIN_VERSION,
    logger,
    // 鉴权只读原始配置：normalizeConfig 会丢掉未知键，而 `http` 是宿主
    // 可选的运维开关，不该混进业务配置对象里。
    http: rawConfig?.http ?? null,
    getOrigin: () => {
      try {
        return ctx.webServer?.getOrigin?.() ?? null
      } catch {
        return null
      }
    },
  })

  // 1) 旁路采集：任何异常都在这里吃掉，绝不让会话事件冒泡失败。
  ctx.effect(() => {
    const off = ctx.on('session/event', (session, event) => {
      try {
        void capture.record(session, event)
      } catch (error) {
        warn(`capture callback failed: ${error?.message ?? error}`)
      }
    })
    return () => {
      try {
        off?.()
      } catch {
        // 卸载阶段的 disposer 失败不需要再抛。
      }
      capture.flush()
    }
  }, `${PLUGIN_ID}: session/event capture`)

  // 2) 注册表快照：启动时一次，之后每个新会话创建时再刷一次（技能可能热装）。
  //    启动时 skills 服务可能还没挂上（插件比技能提供方先 apply），空快照会
  //    让第一次索引里的「来源」全部退化成路径推断；因此空结果再补几次重试。
  const REGISTRY_RETRY_MS = [1500, 4000, 10000]
  ctx.effect(() => {
    const timers = []
    const refresh = () => {
      void refreshRegistry().catch(error => warn(`registry snapshot failed: ${error?.message ?? error}`))
    }
    refresh()
    for (const delay of REGISTRY_RETRY_MS) {
      const timer = setTimeout(() => {
        // 已有非空快照就不再重试；空快照说明服务还没就绪。
        if (registry.rows.length === 0) refresh()
      }, delay)
      timer.unref?.()
      timers.push(timer)
    }
    const off = ctx.on('session/created', refresh)
    return () => {
      for (const timer of timers) clearTimeout(timer)
      off?.()
    }
  }, `${PLUGIN_ID}: skills registry snapshot`)

  // 2b) dsh 0.2.2 新增的 `skills/change`：注册表失效通知，载荷为空，消费者
  //     自己重取。0.2.1 没有这个事件，订阅不到就退回「启动 + 新会话」两处刷新。
  //     重读到不同的注册表哈希时补一次索引刷新，让「来源」当场从路径推断升级
  //     成注册表事实，而不是等 5 分钟周期。
  ctx.effect(() => {
    let timer = null
    const schedule = () => {
      if (timer !== null) return
      timer = setTimeout(() => {
        timer = null
        const before = registry.hash
        void refreshRegistry()
          .then(() => {
            if (registry.hash === before) return undefined
            return indexer.waitForIdle().then(() => indexer.refresh('incremental'))
          })
          .catch(error => warn(`skills/change refresh failed: ${error?.message ?? error}`))
      }, SKILLS_CHANGE_DEBOUNCE_MS)
      timer.unref?.()
    }
    let off = null
    try {
      off = ctx.on('skills/change', schedule)
      host.skillsChange = true
    } catch (error) {
      host.skillsChange = false
      warn(`skills/change unavailable: ${error?.message ?? error}`)
    }
    return () => {
      if (timer !== null) clearTimeout(timer)
      timer = null
      try {
        off?.()
      } catch {
        // 卸载阶段重复释放是正常的。
      }
    }
  }, `${PLUGIN_ID}: skills/change invalidation`)

  // 3) 索引：启动时后台建一次，之后按间隔增量刷新；定时器 unref 不挡进程退出。
  let timer = null
  let stopped = false
  ctx.effect(() => {
    const boot = () => {
      try {
        // 先读回上一次的清单与增量令牌：重启后第一次刷新只补变化的会话，
        // 而不是把 200 份日志重新解析一遍。
        indexer.load()
      } catch (error) {
        warn(`index load failed: ${error?.message ?? error}`)
      }
      try {
        indexer.refresh('incremental')
      } catch (error) {
        warn(`initial index failed: ${error?.message ?? error}`)
      }
    }
    boot()
    if (config.index.autoRefresh) {
      timer = setInterval(() => {
        if (stopped) return
        try {
          indexer.refresh('incremental')
        } catch (error) {
          warn(`periodic index failed: ${error?.message ?? error}`)
        }
      }, REFRESH_INTERVAL_MS)
      timer.unref?.()
    }
    return () => {
      stopped = true
      if (timer !== null) clearInterval(timer)
      timer = null
      indexer.cancel()
    }
  }, `${PLUGIN_ID}: index refresh`)

  // 4) API 路由：前缀注册，返回 disposer。
  ctx.effect(() => {
    const dispose = ctx.webServer.register(api.routes[0])
    return () => {
      try {
        dispose?.()
      } catch {
        // 宿主关闭时重复释放是正常的。
      }
    }
  }, `${PLUGIN_ID}: api route`)

  return {
    name: PLUGIN_ID,
    version: PLUGIN_VERSION,
    config,
    paths,
    capture,
    indexer,
    api,
    ai,
    registryProvider,
    refreshRegistry,
    host,
    stop() {
      stopped = true
      if (timer !== null) clearInterval(timer)
      timer = null
      capture.close()
      indexer.cancel()
    },
  }
}

export default { name, version, inject, apply }