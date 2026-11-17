/**
 * 会话记录 → 清单（manifest）。纯函数，不碰文件系统。
 *
 * 口径（§6）：
 * - 候选曝光：目录里出现过这个名字的会话数（+ 目录消息条数另记）。
 * - 触发：会话里真的调用/加载过（模型 `skill` 工具调用，或用户 `/name`）。
 * - 触发率 = 目录内触发的会话 ÷ 目录曝光的会话；分母为 0 → null。
 * - 失败率 = 有 error 的结果 ÷ 全部结果；没有结果 = 未完成，不算失败。
 * - 重复 = 同会话同技能第 2 次及以后；同内容哈希再注入另记。
 * - 上下文开销：注入字符数（结果渲染文本长度）、token 估算、毫秒。
 *
 * @module lib/metrics
 */
import { classifySession } from './classify.js'
import { deriveSource, projectOf } from './parse.js'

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

/** 会话在清单里的一行。 */
export function sessionRow(record, options = {}) {
  const { session = {}, counts = {}, catalogs = [], instances = [] } = record
  const captured = Boolean(options.captured)
  const names = [...new Set(instances.map(instance => instance.skill).filter(Boolean))]
  const lastCatalog = catalogs.length > 0 ? catalogs[catalogs.length - 1] : null
  const classification = classifySession(record)
  const updatedAt = finite(record?.revision?.mtimeMs) ?? finite(session.updatedAt) ?? null
  const fallbackTitle = `${session.project ?? projectOf(session.cwd)} · ${session.createdAt ? new Date(session.createdAt).toISOString().slice(0, 16).replace('T', ' ') : '时间未知'}`
  // caps 是「这份会话的证据能力」：有目录消息=catalog、有模型加载=model、
  // 有用户 /name=user、有采集旁路=capture。页面据此决定哪些字段敢下钻。
  const caps = []
  if (counts.catalogs > 0) caps.push('catalog')
  if (counts.modelLoads > 0) caps.push('model')
  if (counts.userLoads > 0) caps.push('user')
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
      versions: catalogs.length,
      chars: counts.catalogChars ?? 0,
      lastSeq: lastCatalog?.seq ?? null,
      lastHash: lastCatalog?.hash ?? null,
      entries: lastCatalog?.entries?.length ?? 0,
    },
    loads: counts.modelLoads ?? 0,
    userLoads: counts.userLoads ?? 0,
    failures: counts.failures ?? 0,
    duplicates: instances.filter(instance => instance.repeat === true).length,
    noActivity: instances.filter(instance => instance.activity === 'no-activity').length,
    pending: instances.filter(instance => instance.activity === 'pending').length,
    skills: names,
    taskType: classification.taskType,
    phase: classification.phase,
    captured,
  }
}

/**
 * 全量聚合。
 *
 * @param {Array<object>} records 已 slim 的会话记录（含 catalogs/instances/counts/session）
 * @param {{builtAt?: number, captureSince?: number|null, registry?: object|null, capturedIds?: Set<string>}} options
 */
export function buildManifest(records, options = {}) {
  const registry = options.registry ?? null
  const capturedIds = options.capturedIds ?? new Set()
  const sessions = records
    .map(record => sessionRow(record, { captured: capturedIds.has(record?.session?.id) }))
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))

  /** name → 聚合累加器 */
  const skills = new Map()
  const touch = name => {
    let row = skills.get(name)
    if (!row) {
      row = {
        name,
        description: '',
        source: null,
        provider: null,
        versions: [],
        sourceTier: null,
        firstSeen: null,
        lastSeen: null,
        exposureSessions: new Set(),
        catalogExposures: 0,
        triggeredSessions: new Set(),
        loads: 0,
        userLoads: 0,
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
      if (instance?.trigger?.kind === 'user') row.userLoads += 1
      else row.loads += 1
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
      if (!row.source) {
        const registryRow = registry?.rows?.find(item => item.name === name)
        // 三级回退，顺序就是可信度顺序：采集行（直接抄注册表）→ 注册表快照
        // （同一进程里现查的）→ 从路径前缀推（只能算推定）。把用的是哪一级
        // 一并记下来，页面才能把「推定」标出来。
        if (instance?.load?.source) {
          row.source = instance.load.source
          row.sourceTier = '直接记录'
        } else if (registryRow?.source) {
          row.source = registryRow.source
          row.sourceTier = '直接记录'
        } else if (instance?.load?.path) {
          row.source = deriveSource(instance.load.path, session.cwd)
          row.sourceTier = '推定'
        }
        row.provider = instance?.load?.provider ?? registryRow?.provider ?? null
      }
      const hash = instance?.load?.contentHash
      if (typeof hash === 'string' && hash.length > 0 && !row.versions.includes(hash)) row.versions.push(hash)
      const at = finite(instance?.trigger?.time) ?? finite(session.createdAt)
      if (at != null) {
        row.firstSeen = row.firstSeen == null ? at : Math.min(row.firstSeen, at)
        row.lastSeen = row.lastSeen == null ? at : Math.max(row.lastSeen, at)
      }
    }
  }

  // 每个技能一行。曝光（目录里出现过）与触发（真的加载过）分开累计：
  // 前者是分母的候选，后者才是分子；混在一起会把「曝光率高但没人用」洗掉。
  const skillRows = [...skills.values()]
    .map(row => {
      const registryRow = registry?.rows?.find(item => item.name === row.name) ?? null
      return {
        name: row.name,
        description: row.description || registryRow?.description || '',
        source: row.source ?? registryRow?.source ?? null,
        // sourceTier 告诉页面这个来源是抄来的、查来的还是推出来的。
        // 只曝光没加载过的技能没有实例行，只能靠注册表或路径推。
        sourceTier: row.sourceTier ?? (registryRow?.source ? '直接记录' : null),
        provider: row.provider ?? registryRow?.provider ?? null,
        versions: row.versions.slice(-8),
        firstSeen: row.firstSeen,
        lastSeen: row.lastSeen,
        exposures: row.exposureSessions.size,
        catalogExposures: row.catalogExposures,
        sessions: row.triggeredSessions.size,
        loads: row.loads,
        userLoads: row.userLoads,
        failures: row.failures,
        duplicates: row.duplicates,
        injectionDuplicates: row.injectionDuplicates,
        emptyContent: row.emptyContent,
        noActivity: row.noActivity,
        instances: row.instances,
        charsAvg: avg(row.chars),
        tokensAvg: avg(row.tokens),
        msAvg: avg(row.ms),
        triggered: row.triggeredSessions.size > 0,
      }
    })
    .sort((a, b) => b.loads - a.loads || b.exposures - a.exposures || (a.name < b.name ? -1 : 1))

  // totals 与 sessions 的求和口径要一致：loads/failures 等直接对每行求和，
  // chars 是「目录字符」、injectedChars 是「加载正文注入字符」，两者分开，
  // 因为它们的成本含义不同（一次重发 vs 一次正文注入）。
  const totals = {
    sessions: sessions.length,
    skills: skillRows.length,
    loads: sessions.reduce((sum, row) => sum + row.loads, 0),
    userLoads: sessions.reduce((sum, row) => sum + row.userLoads, 0),
    failures: sessions.reduce((sum, row) => sum + row.failures, 0),
    chars: sessions.reduce((sum, row) => sum + (row.catalog?.chars ?? 0), 0),
    injectedChars: records.reduce((sum, record) => (
      sum + (record?.instances ?? []).reduce((inner, instance) => inner + (instance?.load?.chars ?? 0), 0)
    ), 0),
  }

  return {
    schemaVersion: 2,
    builtAt: options.builtAt ?? Date.now(),
    captureSince: options.captureSince ?? null,
    registryHash: registry?.hash ?? null,
    totals,
    sessions,
    skills: skillRows,
  }
}