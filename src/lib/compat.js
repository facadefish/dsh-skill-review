/**
 * 宿主能力探测：只上报「能观察到什么」的事实，不猜版本线。
 *
 * 宿主没有「你现在是哪个版本」的服务；唯一可靠的版本串来自
 * `clientModules.graph()?.release?.version`。注意下列能力**都不是** 0.2.2 新增，
 * 不能拿它们的存在与否推断版本（源码核对：`dsh-v0.2.0-rc.2` 起就有）：
 *
 * - `skills.snapshot()` / `skills.get()`：自 0.2.0-rc.2 起存在（分层注册表）。
 * - `clientModules.graph()` / `clientModules.rebuilt()`：`rebuilt()` 自 0.2.0-rc.2
 *   起就返回 `string | undefined`（当前 artifact rev），不是 0.2.2 才改的。
 * - `skills/change`：自 0.2.0-rc.2 起存在；监听失败不致命。
 *
 * 探测结果会出现在 `GET /api/dsh-skill-review/status` 的 `host` 字段里，界面据此
 * 说明「哪些能力在你这版宿主上不可观察」，而不是静默降级。
 *
 * @module lib/compat
 */

/** 本插件版本（与 package.json 一致，运行时由调用方传入以保持单一来源）。 */
export const COMPAT_SCHEMA = 1

/**
 * 读宿主版本字符串。
 *
 * 只有客户端模块表能给出发布版本：`graph().release?.version`。字段可选，
 * 0.2.1 及更早可能没有，任何异常都吞掉——探测失败绝不能挡住插件启动。
 *
 * @param {{graph?: Function}|null|undefined} clientModules
 * @returns {string|null} 例如 `'0.2.2-rc.3'`；不可得返回 `null`
 */
export function readHostRelease(clientModules) {
  try {
    const graph = clientModules?.graph?.()
    const version = graph?.release?.version
    if (typeof version === 'string' && version.trim().length > 0) return version.trim()
  } catch {
    // 宿主在 listen 之前调用 graph() 可能抛错；这里只负责探测。
  }
  return null
}

/**
 * 由版本字符串归纳「线」：`'0.2.2-rc.3'` → `'0.2.2'`。
 *
 * @param {string|null} release
 * @returns {'0.2.0'|'0.2.1'|'0.2.2'|'other'|null}
 */
export function lineOf(release) {
  if (typeof release !== 'string') return null
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(release.trim())
  if (!match) return null
  const line = `${match[1]}.${match[2]}.${match[3]}`
  return ['0.2.0', '0.2.1', '0.2.2'].includes(line) ? line : 'other'
}

/**
 * 探测宿主能力。
 *
 * @param {object} services
 * @param {object} [services.skillsService]
 * @param {object} [services.clientModules]
 * @param {object} [services.webServer]
 * @param {object} [services.workspaceChanges]
 * @param {object} [services.tokenMeter]
 * @param {boolean|null} [services.skillsChange] `skills/change` 是否真的订阅成功（由 index.js 回填）
 * @returns {{
 *   release: string|null,
 *   line: string|null,
 *   lineSource: 'release'|'unknown',
 *   capabilities: Record<string, boolean>,
 *   unavailable: string[],
 *   skillsChange: boolean|null,
 *   compatSchema: number,
 * }}
 */
export function describeHost(services = {}) {
  const {
    skillsService = null,
    clientModules = null,
    webServer = null,
    workspaceChanges = null,
    tokenMeter = null,
    skillsChange = null,
  } = services

  const capabilities = {
    'skills.list': typeof skillsService?.list === 'function',
    'skills.snapshot': typeof skillsService?.snapshot === 'function',
    'skills.get': typeof skillsService?.get === 'function',
    'clientModules.graph': typeof clientModules?.graph === 'function',
    'clientModules.rebuilt': typeof clientModules?.rebuilt === 'function',
    'webServer.getOrigin': typeof webServer?.getOrigin === 'function',
    'workspaceChanges.summary': typeof workspaceChanges?.summary === 'function',
    'tokenMeter.estimateMessage': typeof tokenMeter?.estimateMessage === 'function',
  }

  const release = readHostRelease(clientModules)
  const line = lineOf(release)

  return {
    release,
    line,
    lineSource: line === null ? 'unknown' : 'release',
    capabilities,
    unavailable: Object.entries(capabilities).filter(([, ok]) => !ok).map(([key]) => key),
    skillsChange,
    compatSchema: COMPAT_SCHEMA,
  }
}
