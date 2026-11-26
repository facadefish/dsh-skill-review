/**
 * 注册表快照：`ctx.skills.list()` → 可落盘、可比对的纯数据。
 *
 * 注册表是**活的**：同一个 skill 可以被改写、被删、被同名覆盖。快照里带
 * 一份 `hash`，落盘到 `capture/registry/<hash>.json`，采集行只需要引用它，
 * 就能回答「这次加载时，注册表里这个名字是什么样」。
 *
 * @module lib/registry
 */
import crypto from 'node:crypto'

export function sha256(text) {
  return crypto.createHash('sha256').update(String(text), 'utf8').digest('hex')
}

/** 只保留能代表「注册表里这个技能是谁」的字段；不搬整份 content。 */
export function normalizeSkillRow(skill) {
  const resourceBase = skill?.resourceBase
  return {
    name: String(skill?.name ?? '?'),
    description: String(skill?.description ?? ''),
    whenToUse: typeof skill?.whenToUse === 'string' ? skill.whenToUse : null,
    invocation: {
      modelInvocable: skill?.invocation?.modelInvocable !== false,
      userInvocable: skill?.invocation?.userInvocable !== false,
    },
    source: typeof skill?.source === 'string' ? skill.source : null,
    provider: typeof skill?.provider === 'string' ? skill.provider : null,
    resourceBase: resourceBase && typeof resourceBase === 'object'
      ? {
          kind: resourceBase.kind ?? 'opaque',
          path: resourceBase.path ?? null,
          url: resourceBase.url ?? null,
          description: resourceBase.description ?? null,
        }
      : null,
    path: typeof skill?.path === 'string' ? skill.path : null,
    metadata: skill?.metadata && typeof skill.metadata === 'object' ? skill.metadata : null,
  }
}

/**
 * 递归排序对象键的稳定序列化。
 *
 * 注册表行的字段顺序由宿主决定，不能因为宿主换了字段顺序就换指纹——指纹
 * 用来回答「这个技能还是不是同一个」，顺序不是身份。
 */
export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return `[${value.map(item => stableStringify(item)).join(',')}]`
  const keys = Object.keys(value).sort()
  return `{${keys.map(key => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`
}

/**
 * 注册表指纹：排序后按 `name\0description` 主键 + 稳定序列化的整行内容。
 *
 * 只看名字和描述会把「同名同描述、但换了来源/路径」当成同一个技能；
 * 来源和路径正是判断「这次加载的是哪份文件」的依据，必须进指纹。
 */
export function registryDigest(rows) {
  const lines = rows
    .map(row => `${row.name}\u0000${row.description}\u0000${stableStringify(row)}`)
    .sort()
  return sha256(lines.join('\n'))
}

/**
 * 按 cwd 保存注册表快照。
 *
 * 一个宿主进程里可能有多个工作区：全局层相同、preset 层不同。拿 A 项目的
 * 快照去解释 B 项目的调用是错的事实，所以按 cwd 分开存。
 *
 * 空结果不覆盖已有快照：启动早期 `skills.snapshot()` 可能还没就绪，把空表
 * 当事实会把已经采到的来源冲掉。只有拿到非空行、或明确 `complete === true`
 * 时才替换。
 */
export function createRegistryTracker({ skillsService, logger = null } = {}) {
  const snapshots = new Map()
  return {
    async refresh(cwd = '') {
      const key = String(cwd ?? '')
      const value = await snapshotRegistry(skillsService, { cwd: key, logger })
      if (value.rows.length > 0 || value.complete === true || !snapshots.has(key)) snapshots.set(key, value)
      return snapshots.get(key)
    },
    get(cwd = '') {
      return snapshots.get(String(cwd ?? '')) ?? null
    },
    size() {
      return snapshots.size
    },
  }
}

/**
 * 读一次注册表。服务缺失或抛错都返回 `{rows: [], error}`——采集不该因为
 * 注册表坏了就停。
 *
 * 读取顺序（dsh 0.2.2 起有两层注册表：全局层 + agent preset 层，读时合并、
 * 就近层胜出）：
 *
 * 1. 有 `skills.snapshot()` 就先走它。它一次返回 `{skills, complete}`，既拿到
 *    合并视图，也拿到「这次合并是否完整」——不完整时界面要说「不可观察」，
 *    而不是把缺的行当成「这个技能不存在」。
 * 2. 没有（0.2.1 线）或调用失败，退回 `skills.list()`。这条路径 0.2.1/0.2.2
 *    都成立，但 0.2.2 下可能漏掉 preset 层，故 `complete` 记为 `null`（未知，
 *    不等于完整）。
 *
 * @param {object|undefined} skillsService
 * @param {{cwd?: string, at?: number, logger?: object}} [options]
 */
export async function snapshotRegistry(skillsService, options = {}) {
  const at = options.at ?? Date.now()
  const canSnapshot = typeof skillsService?.snapshot === 'function'
  const canList = typeof skillsService?.list === 'function'
  if (!canSnapshot && !canList) {
    return { at, hash: registryDigest([]), rows: [], error: 'skills service unavailable', complete: null }
  }
  const where = options.cwd ? { cwd: options.cwd } : {}
  let list = null
  let complete = null
  let error = null

  if (canSnapshot) {
    try {
      const snapshot = await skillsService.snapshot(where)
      if (Array.isArray(snapshot?.skills)) {
        list = snapshot.skills
        // 只有明确 true 才算完整；字段缺失（或被裁剪）一律按未知处理。
        complete = snapshot.complete === true
      }
    } catch (err) {
      error = String(err?.message ?? err)
      options.logger?.warn?.(`dsh-skill-review: skills.snapshot failed: ${error}`)
    }
  }

  if (list === null && canList) {
    try {
      list = await skillsService.list(where)
      error = null
    } catch (err) {
      const message = String(err?.message ?? err)
      options.logger?.warn?.(`dsh-skill-review: skills.list failed: ${message}`)
      return { at, hash: registryDigest([]), rows: [], error: message, complete: null }
    }
  }

  const rows = Array.isArray(list) ? list.map(normalizeSkillRow) : []
  rows.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  return { at, hash: registryDigest(rows), rows, error, complete }
}

/** 按名字取一行；同名不同来源时注册表就是权威（§11.11）。 */
export function findSkill(snapshot, name) {
  if (!snapshot || !Array.isArray(snapshot.rows)) return null
  return snapshot.rows.find(row => row.name === name) ?? null
}