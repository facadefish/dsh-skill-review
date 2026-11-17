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

/** 注册表指纹：排序后 `name\0description` 拼接（与目录哈希同一套规则）。 */
export function registryDigest(rows) {
  const lines = rows.map(row => `${row.name}\u0000${row.description}`).sort()
  return sha256(lines.join('\n'))
}

/**
 * 读一次注册表。服务缺失或抛错都返回 `{rows: [], error}`——采集不该因为
 * 注册表坏了就停。
 *
 * @param {object|undefined} skillsService
 * @param {{cwd?: string, at?: number, logger?: object}} [options]
 */
export async function snapshotRegistry(skillsService, options = {}) {
  const at = options.at ?? Date.now()
  if (!skillsService || typeof skillsService.list !== 'function') {
    return { at, hash: registryDigest([]), rows: [], error: 'skills service unavailable' }
  }
  let list
  try {
    list = await skillsService.list(options.cwd ? { cwd: options.cwd } : {})
  } catch (err) {
    const message = String(err?.message ?? err)
    options.logger?.warn?.(`dsh-skill-insight: skills.list failed: ${message}`)
    return { at, hash: registryDigest([]), rows: [], error: message }
  }
  const rows = Array.isArray(list) ? list.map(normalizeSkillRow) : []
  rows.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  return { at, hash: registryDigest(rows), rows, error: null }
}

/** 按名字取一行；同名不同来源时注册表就是权威（§11.11）。 */
export function findSkill(snapshot, name) {
  if (!snapshot || !Array.isArray(snapshot.rows)) return null
  return snapshot.rows.find(row => row.name === name) ?? null
}