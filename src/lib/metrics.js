/**
 * 会话记录 → 清单（manifest）与技能聚合。纯函数，不碰文件系统。
 *
 * 口径（设计 §5）：
 * - 候选曝光：目录里出现过这个名字的会话数（+ 目录消息条数另记）。
 * - 触发：会话里真的调用/加载过（模型 `skill` 工具调用，或用户 `/name`）。
 * - 目录触发率 = 调用时目录里确实有它的会话 ÷ 目录曝光的会话；分母为 0 → null。
 * - 失败率 = 有 error 的结果 ÷ 有结果事件的加载；没有结果 = 未完成，不算失败。
 * - 重复 = 同会话同技能第 2 次及以后；同内容哈希再注入另记。
 *
 * 技能级数字只有这一个出口：总览、技能列表、技能画像都调
 * `skillAggregates()`，三处不可能对不上。
 *
 * @module lib/metrics
 */
import { countInstances } from './instances.js'
import { deriveSource, projectOf } from './parse.js'
import { SCHEMA_VERSION } from './config.js'
import { republishCount } from './catalog.js'

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/**
 * 平均值。空集合返回 null 而不是 0：界面上「没有可平均的数据」必须显示
 * 「不可获得」，写成 0 会被读成「平均 0 字符」——那是另一个意思。
 */
function avg(values) {
  const list = values.filter(value => typeof value === 'number' && Number.isFinite(value))
  if (list.length === 0) return null
  return Math.round(list.reduce((a, b) => a + b, 0) / list.length)
}

function ratioOf(numerator, denominator) {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return null
  return { numerator, denominator, value: numerator / denominator }
}

/** 会话在清单里的一行。 */
export function sessionRow(record, options = {}) {
  const { session = {}, counts = {}, catalogs = [], instances = [] } = record
  // 采集覆盖是会话级的事实：这个会话有哪些事件真的被旁路看到了。
  // 空覆盖（null）表示「当时未采集」，不等于「采集了但没记录到变化」。
  const coverage = record?.capture?.coverage ?? null
  const captured = Boolean(coverage)
  const counts2 = countInstances(instances)
  const names = [...new Set(instances.map(instance => instance.skill).filter(Boolean))]
  const lastCatalog = catalogs.length > 0 ? catalogs[catalogs.length - 1] : null
  const updatedAt = finite(record?.revision?.mtimeMs) ?? finite(session.updatedAt) ?? null
  const fallbackTitle = `${session.project ?? projectOf(session.cwd)} · ${session.createdAt ? new Date(session.createdAt).toISOString().slice(0, 16).replace('T', ' ') : '时间未知'}`
  // caps 是「这份会话的证据能力」：有目录消息=catalog、有模型加载=model、
  // 有用户 /name=user、有采集旁路=capture。页面据此决定哪些字段敢下钻。
  const caps = []
  if (counts.catalogs > 0) caps.push('catalog')
  if (counts2.loads > 0) caps.push('model')
  if (counts2.userLoads > 0) caps.push('user')
  if (captured) caps.push('capture')

  return {
    id: session.id ?? 'unknown',
    title: typeof session.title === 'string' && session.title.trim() ? session.title.trim() : fallbackTitle,
    cwd: session.cwd ?? '',
    project: session.project ?? projectOf(session.cwd),
    createdAt: finite(session.createdAt),
    updatedAt,
    origin: session.origin ?? null,
    parent: session.parent ?? null,
    depth: session.depth ?? 0,
    turns: counts.turns ?? 0,
    steps: counts.steps ?? 0,
    caps,
    catalog: {
      // messages 是「收到过几条目录事件」，revisions 是「内容变过几次」。
      // 这两个数在设计里是分开的（同一份目录重发多次：messages 涨、revisions 不涨），
      // 所以不能再用一个 versions 同时表示两者。
      messages: catalogs.length,
      revisions: catalogs.length > 0 ? republishCount(catalogs) + 1 : 0,
      chars: counts.catalogChars ?? 0,
      lastSeq: lastCatalog?.seq ?? null,
      lastHash: lastCatalog?.hash ?? null,
      entries: lastCatalog?.entries?.length ?? 0,
    },
    republish: republishCount(catalogs),
    loads: counts2.loads,
    userLoads: counts2.userLoads,
    completed: counts2.completed,
    pending: counts2.pending,
    failures: counts2.failures,
    duplicates: counts2.duplicates,
    outsideCatalogLoads: counts2.outsideCatalogLoads,
    unobservableCatalogLoads: counts2.unobservableCatalogLoads,
    noActivity: instances.filter(instance => instance.activity === 'no-activity').length,
    // 注意与上面的 `pending`（未完成加载）区分：这里数的是「活动尚未收尾」的实例。
    pendingActivity: instances.filter(instance => instance.activity === 'pending').length,
    skills: names,
    captured,
    capture: coverage,
  }
}

/**
 * 技能级聚合——唯一的公式来源。
 *
 * @param {Array<object>} records 已 slim 的会话记录（含 catalogs/instances/session）
 * @param {{registry?: object|null}} options 注册表快照，仅用于补齐没有实例行的技能来源
 * @returns {Array<object>} 每个技能一行，已按加载次数排序
 */
export function skillAggregates(records = [], options = {}) {
  const registry = options.registry ?? null
  const skills = new Map()
  const touch = name => {
    let row = skills.get(name)
    if (!row) {
      row = {
        name,
        description: '',
        sources: new Set(),
        provider: null,
        versions: [],
        firstSeen: null,
        lastSeen: null,
        exposureSessions: new Set(),
        catalogExposures: 0,
        triggeredSessions: new Set(),
        inCatalogTriggeredSessions: new Set(),
        outsideCatalogLoads: 0,
        unobservableCatalogLoads: 0,
        loads: 0,
        userLoads: 0,
        completed: 0,
        failures: 0,
        duplicates: 0,
        injectionDuplicates: 0,
        chars: [],
        tokens: [],
        ms: [],
        instances: 0,
        emptyContent: 0,
        noActivity: 0,
      }
      skills.set(name, row)
    }
    return row
  }

  for (const record of records) {
    const session = record?.session ?? {}
    const instances = record?.instances ?? []
    const catalogs = record?.catalogs ?? []
    for (const catalog of catalogs) {
      for (const entry of catalog.entries ?? []) {
        const row = touch(entry.name)
        row.exposureSessions.add(session.id)
        row.catalogExposures += 1
        if (!row.description && entry.description) row.description = entry.description
        const at = finite(catalog.time) ?? finite(session.createdAt)
        if (at != null) {
          row.firstSeen = row.firstSeen == null ? at : Math.min(row.firstSeen, at)
          row.lastSeen = row.lastSeen == null ? at : Math.max(row.lastSeen, at)
        }
      }
    }

    for (const instance of instances) {
      const name = instance?.skill
      if (!name) continue
      const row = touch(name)
      row.instances += 1
      row.triggeredSessions.add(session.id)
      // 目录触发只认「调用时目录里确实有它」的会话；目录外调用不进入分子，
      // 也不抹掉调用事实（它们分别计数）。
      if (instance?.catalog?.status === 'in-catalog') row.inCatalogTriggeredSessions.add(session.id)
      if (instance?.catalog?.status === 'outside-catalog') row.outsideCatalogLoads += 1
      if (instance?.catalog?.status === 'unobservable') row.unobservableCatalogLoads += 1
      if (instance?.trigger?.kind === 'user') row.userLoads += 1
      else row.loads += 1
      if (typeof instance?.load?.ok === 'boolean') row.completed += 1
      if (instance?.load?.ok === false) row.failures += 1
      if (instance?.repeat === true) row.duplicates += 1
      if (instance?.injectionDuplicate === true) row.injectionDuplicates += 1
      if (instance?.load?.emptyContent === true) row.emptyContent += 1
      if (instance?.activity === 'no-activity') row.noActivity += 1
      if (typeof instance?.load?.chars === 'number') row.chars.push(instance.load.chars)
      if (typeof instance?.load?.tokensEst === 'number') row.tokens.push(instance.load.tokensEst)
      if (typeof instance?.load?.ms === 'number') row.ms.push(instance.load.ms)
      if (!row.description) {
        const hit = catalogs.find(catalog => (catalog.entries ?? []).some(entry => entry.name === name))
        const entry = hit?.entries?.find(e => e.name === name)
        if (entry?.description) row.description = entry.description
      }
      // 来源是集合而不是单选：同一个名字在历史里可能来自不同目录/注册表，
      // 选一个覆盖全部历史就是把推定写成事实。
      if (instance?.load?.source) row.sources.add(instance.load.source)
      if (instance?.load?.provider) row.provider = instance.load.provider
      const hash = instance?.load?.contentHash
      if (typeof hash === 'string' && hash.length > 0 && !row.versions.includes(hash)) row.versions.push(hash)
      const at = finite(instance?.trigger?.time) ?? finite(session.createdAt)
      if (at != null) {
        row.firstSeen = row.firstSeen == null ? at : Math.min(row.firstSeen, at)
        row.lastSeen = row.lastSeen == null ? at : Math.max(row.lastSeen, at)
      }
    }
  }

  return [...skills.values()]
    .map(row => {
      const registryRow = registry?.rows?.find(item => item.name === row.name) ?? null
      const sources = [...row.sources]
      const source = sources[0] ?? registryRow?.source ?? null
      // 来源的「性质」要和来源本身一起给出：日志里读到的加载路径是事实，
      // 注册表里写着它住在哪只是推定——两者不能长得一样。
      const sourceKind = sources.length > 0 ? 'fact' : (registryRow?.source ? 'inference' : 'missing')
      return {
        name: row.name,
        description: row.description || registryRow?.description || '',
        source,
        sources,
        sourceKind,
        provider: row.provider ?? registryRow?.provider ?? null,
        versions: row.versions.slice(-8),
        firstSeen: row.firstSeen,
        lastSeen: row.lastSeen,
        exposures: row.exposureSessions.size,
        exposureSessions: row.exposureSessions.size,
        catalogExposures: row.catalogExposures,
        sessions: row.triggeredSessions.size,
        inCatalogTriggeredSessions: row.inCatalogTriggeredSessions.size,
        outsideCatalogLoads: row.outsideCatalogLoads,
        unobservableCatalogLoads: row.unobservableCatalogLoads,
        loads: row.loads,
        userLoads: row.userLoads,
        completed: row.completed,
        failures: row.failures,
        duplicates: row.duplicates,
        injectionDuplicates: row.injectionDuplicates,
        emptyContent: row.emptyContent,
        noActivity: row.noActivity,
        instances: row.instances,
        charsAvg: avg(row.chars),
        tokensAvg: avg(row.tokens),
        msAvg: avg(row.ms),
        triggerRate: ratioOf(row.inCatalogTriggeredSessions.size, row.exposureSessions.size),
        failureRate: ratioOf(row.failures, row.completed),
        triggered: row.triggeredSessions.size > 0,
      }
    })
    .sort((a, b) => b.loads - a.loads || b.exposures - a.exposures || (a.name < b.name ? -1 : 1))
}

/**
 * 全量聚合。
 *
 * @param {Array<object>} records 已 slim 的会话记录
 * @param {{builtAt?: number, registry?: object|null}} options
 */
export function buildManifest(records, options = {}) {
  const registry = options.registry ?? null
  const sessions = records
    .map(record => sessionRow(record))
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))

  // 全局「采集自」取各会话覆盖区间起点的最小值；没有采集行的会话不参与。
  // 不用「首次建索引时间」：那是我们开始干活的时间，不是事件发生的时间。
  const captureSince = records.reduce((min, record) => {
    const since = record?.capture?.coverage?.since
    if (typeof since !== 'number' || !Number.isFinite(since)) return min
    return min == null ? since : Math.min(min, since)
  }, null)

  const skillRows = skillAggregates(records, { registry })

  // totals 与 sessions 的求和口径要一致：loads/failures 等直接对每行求和，
  // chars 是「目录字符」、injectedChars 是「加载正文注入字符」，两者分开，
  // 因为它们的成本含义不同（一次重发 vs 一次正文注入）。
  const totals = {
    sessions: sessions.length,
    skills: skillRows.length,
    loads: sessions.reduce((sum, row) => sum + row.loads, 0),
    userLoads: sessions.reduce((sum, row) => sum + row.userLoads, 0),
    failures: sessions.reduce((sum, row) => sum + row.failures, 0),
    completed: sessions.reduce((sum, row) => sum + row.completed, 0),
    chars: sessions.reduce((sum, row) => sum + (row.catalog?.chars ?? 0), 0),
    injectedChars: records.reduce((sum, record) => (
      sum + (record?.instances ?? []).reduce((inner, instance) => inner + (instance?.load?.chars ?? 0), 0)
    ), 0),
  }

  return {
    schemaVersion: SCHEMA_VERSION,
    builtAt: options.builtAt ?? Date.now(),
    captureSince,
    registryHash: registry?.hash ?? null,
    totals,
    sessions,
    skills: skillRows,
  }
}
