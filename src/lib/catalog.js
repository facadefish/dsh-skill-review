/**
 * 目录状态重放：回答「这次调用发生时，候选目录里有什么」。
 *
 * 会话里会出现多条目录消息（`user/message` 且 `source.kind === 'skill-catalog'`）。
 * 旧实现把整个会话出现过的技能名取并集，等于用「事后视角」判断调用，会把
 * 调用时根本不在候选里的技能也算成目录内触发。这里改成按 `seq` 逐条重放：
 *
 * - 首条目录消息建立快照；
 * - `update === true` 用本条 `entries` 完整替换快照；
 * - 其余消息按技能名合并/覆盖条目（只有完整替换才能移除条目）；
 * - 快照被后续 compaction 覆盖（`shadowedSeqs` 命中该目录的 seq）时，
 *   之后的调用标为 `unobservable`，因为宿主已经把目录正文压掉了，
 *   我们无法再确认候选范围。
 *
 * 纯函数、零宿主依赖，`parse.js` / `instances.js` / 扫描器共用同一套口径。
 *
 * @module lib/catalog
 */
import { sha256 } from './registry.js'

/**
 * 目录条目哈希：排序后 `name \0 description` 拼接。
 *
 * 排序保证「条目顺序变化」不算版本变化；`\0` 分隔避免名字与描述拼接后
 * 产生歧义（`a`+`bc` 与 `ab`+`c` 必须不同）。
 */
export function catalogDigest(entries) {
  const rows = entries.map(entry => `${entry.name}\u0000${entry.description ?? ''}`).sort()
  return sha256(rows.join('\n'))
}

/**
 * republish：首个目录之后，相邻目录哈希发生变化的次数。
 *
 * 与旧实现的区别：旧口径数的是「带 `update:true` 的消息条数」，那会把
 * 「整表替换但内容没变」也算一次重发。按哈希比较才是真实版本变化。
 */
export function republishCount(catalogs = []) {
  let count = 0
  for (let index = 1; index < catalogs.length; index += 1) {
    if (catalogs[index - 1].hash !== catalogs[index].hash) count += 1
  }
  return count
}

/**
 * 调用时刻的目录关系。
 *
 * @param {object[]} catalogs 会话内的目录消息（按 seq 无序也可）
 * @param {object[]} compactions 压缩事件，含 `{seq, shadowed:number[]}`
 * @param {number} seq 调用事件序号
 * @param {string} skillName 被调用的技能名
 * @returns {{status:'in-catalog'|'outside-catalog'|'unobservable', catalogSeq:number|null, catalogHash:string|null}}
 */
export function catalogAt(catalogs, compactions, seq, skillName) {
  let entries = new Map()
  let active = null
  for (const row of [...(catalogs ?? [])].sort((a, b) => a.seq - b.seq)) {
    if (row.seq >= seq) break
    if (!active || row.update === true) entries = new Map()
    for (const entry of row.entries ?? []) entries.set(entry.name, entry)
    active = { seq: row.seq, entries }
  }
  if (!active) return { status: 'outside-catalog', catalogSeq: null, catalogHash: null }

  const catalogSeq = active.seq
  const catalogHash = catalogDigest([...active.entries.values()])
  const shadowed = (compactions ?? []).some(row =>
    row.seq < seq && Array.isArray(row.shadowed) && row.shadowed.includes(catalogSeq))
  const status = shadowed
    ? 'unobservable'
    : active.entries.has(skillName) ? 'in-catalog' : 'outside-catalog'
  return { status, catalogSeq, catalogHash }
}
