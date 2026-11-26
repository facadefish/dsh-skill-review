/**
 * API 的业务视图：把「清单 + 规范记录」翻译成页面要的形状。
 *
 * 这一层是唯一的指标出口。以前总览、技能列表、技能画像各写一套公式，
 * 同一个失败率在三个地方分母不同（有的用 loads、有的用结果数、有的用
 * 实例数），页面上对不上也没人能一眼看出来。现在：
 *
 * - 会话级数字只来自 `metrics.sessionRow()`；
 * - 技能级数字只来自 `metrics.skillAggregates()`；
 * - 本文件只做筛选、分组和措辞，不再出现除法。
 *
 * 证据一律用 `lib/evidence.js` 的稳定代码（kind/source/reason），中文文案
 * 交给客户端。缺失也分三种：没采集、不可观察、不可获得——它们不是同一件事。
 *
 * @module lib/views
 */
import {
  overviewSummary, profileSummary, sessionSummary, instanceSentences, num, captureNotice,
  UNAVAILABLE, NOT_CAPTURED, UNOBSERVABLE,
} from './summarize.js'
import { association, coverageEvidence, fact, inference, missing } from './evidence.js'
import { sessionRow, skillAggregates } from './metrics.js'
import { deriveSource } from './parse.js'

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

const WEEKDAYS = 24 * 60 * 60 * 1000

function parseTime(value) {
  if (value == null || value === '') return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  const asNumber = Number(value)
  if (Number.isFinite(asNumber) && /^\d+$/.test(String(value))) return asNumber
  const parsed = Date.parse(String(value))
  return Number.isFinite(parsed) ? parsed : null
}

/** 周一 00:00 作为周键（按本地日期输出，不能用 toISOString —— 东八区会被 UTC 拉回前一天）。 */
export function weekKey(epochMs) {
  if (!Number.isFinite(epochMs)) return null
  const date = new Date(epochMs)
  date.setHours(0, 0, 0, 0)
  const day = (date.getDay() + 6) % 7
  date.setDate(date.getDate() - day)
  const pad = (value) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function selectSessions(manifest, query = {}) {
  let rows = manifest?.sessions ?? []
  const from = parseTime(query.from)
  const to = parseTime(query.to)
  // 给了过滤值却解析不出来 → 明确 400；纯空白与空串一样，视作「没有过滤」。
  const blank = (value) => value == null || String(value).trim() === ''
  if (!blank(query.from) && from == null) {
    throw new ApiError(400, 'bad_request', `时间参数无法解析：from=${query.from}`)
  }
  if (!blank(query.to) && to == null) {
    throw new ApiError(400, 'bad_request', `时间参数无法解析：to=${query.to}`)
  }
  if (from != null) rows = rows.filter(row => (row.createdAt ?? 0) >= from)
  if (to != null) rows = rows.filter(row => (row.createdAt ?? 0) <= to)
  if (query.project) rows = rows.filter(row => row.project === query.project)
  if (query.excludeSubagents === '1' || query.excludeSubagents === 'true' || query.excludeSubagents === true) {
    rows = rows.filter(row => !(row.origin === 'subagent' || (row.depth ?? 0) > 0))
  }
  if (query.q) {
    const needle = String(query.q).toLowerCase()
    rows = rows.filter(row => `${row.title} ${row.project} ${row.cwd}`.toLowerCase().includes(needle))
  }
  return rows
}

function share(count, total) {
  return total > 0 ? Math.round((count / total) * 1000) / 10 : null
}

/**
 * 把一串工具名压成「名字 ×次数」的可读句子。
 *
 * 实例窗口里的后续工具动辄几十条，其中大半是同一个工具连打
 * （例如 20 次 ops_bash）。原样 join 会把整行撑成几百字，反而看不见
 * 「这次加载之后到底换了哪些工具」。按出现次数降序，最多列 8 个。
 */
function toolSummary(list) {
  const names = Array.isArray(list) ? list.filter(name => typeof name === 'string' && name) : []
  if (names.length === 0) return '无'
  const counts = new Map()
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1)
  const parts = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([name, count]) => (count > 1 ? `${name} ×${count}` : name))
  const rest = counts.size > 8 ? ` 等 ${counts.size} 种` : ''
  return `${parts.join('、')}${rest}（共 ${names.length} 次）`
}

/** 选中的会话 id → 规范记录。清单里有、记录集里没有的跳过（不同源不该混算）。 */
function recordsFor(manifest, recordsById, query) {
  const selected = selectSessions(manifest, query)
  const records = []
  for (const row of selected) {
    const record = recordsById.get(row.id)
    if (record) records.push(record)
  }
  return { selected, records }
}

/**
 * 总览页的全部数字。
 *
 * 口径（与技能列表、技能画像共用同一套，见 metrics.js）：
 * - `skills` 只数「在目录里出现过」的名字，不是注册表总数；
 * - `triggerRate` 分子是「调用时目录里确实有它」的会话，分母是目录曝光会话；
 * - `failureRate` 分子是带 error 的结果，分母是「有明确成败的加载结果」。
 * 每个比率的分子分母都放进 `labels`，前端跟着数字一起显示。
 */
export function buildOverview(manifest, recordsById, query = {}) {
  const { selected, records } = recordsFor(manifest, recordsById, query)
  const skillsAgg = skillAggregates(records, { registry: null })
  const exposedNames = skillsAgg.filter(row => row.exposures > 0)

  const sum = (pick) => selected.reduce((total, row) => total + (pick(row) ?? 0), 0)
  const loads = sum(row => row.loads)
  const userLoads = sum(row => row.userLoads)
  const failures = sum(row => row.failures)
  const completed = sum(row => row.completed)
  const duplicates = sum(row => row.duplicates)
  const catalogMessages = sum(row => row.catalog?.messages)
  const catalogRevisions = sum(row => row.catalog?.revisions)
  const catalogChars = sum(row => row.catalog?.chars)
  const exposureSessions = selected.filter(row => (row.catalog?.messages ?? 0) > 0)
  const triggeredSessions = selected.filter(row => (row.loads ?? 0) + (row.userLoads ?? 0) > 0)

  const trendMap = new Map()
  for (const row of selected) {
    const key = weekKey(row.createdAt)
    if (!key) continue
    const bucket = trendMap.get(key) ?? { week: key, sessions: 0, loads: 0, failures: 0 }
    bucket.sessions += 1
    bucket.loads += row.loads ?? 0
    bucket.failures += row.failures ?? 0
    trendMap.set(key, bucket)
  }
  const trend = [...trendMap.values()].sort((a, b) => (a.week < b.week ? -1 : 1))

  const topSkills = skillsAgg
    .filter(row => row.loads + row.userLoads > 0 || row.exposures > 0)
    .sort((a, b) => (b.loads + b.userLoads) - (a.loads + a.userLoads) || b.exposures - a.exposures)
    .slice(0, 10)

  const untriggered = skillsAgg
    .filter(row => row.exposures > 0 && row.loads + row.userLoads === 0)
    .sort((a, b) => b.exposures - a.exposures)
    .slice(0, 20)
    .map(row => ({ name: row.name, exposures: row.exposures, description: row.description, source: row.source }))

  const withActivity = selected.filter(row => (row.catalog?.messages ?? 0) > 0 || (row.loads ?? 0) + (row.userLoads ?? 0) > 0)
  // republish 是「相邻目录哈希变化」的和，不是「目录消息数 − 会话数」。
  // 后者的语义是「同会话重复发布」，把「整表重发但内容没变」也算进去；
  // 设计文档（observer-facts-design.md:74）要求同哈希不计，所以直接对
  // 每会话按哈希算出的 republish 求和，与 scan-skills.mjs 同一口径。
  const republish = sum(row => row.republish)
  const inCatalogTriggered = skillsAgg.reduce((total, row) => total + row.inCatalogTriggeredSessions, 0)

  const kpis = {
    sessions: selected.length,
    sessionsWithSkillActivity: withActivity.length,
    skills: exposedNames.length,
    catalogMessages,
    catalogRevisions,
    republish,
    loads,
    userLoads,
    completed,
    failures,
    duplicates,
    catalogChars,
    exposureSessions: exposureSessions.length,
    inCatalogTriggeredSessions: inCatalogTriggered,
    triggeredSessions: triggeredSessions.length,
    triggerRate: ratioOf(inCatalogTriggered, exposureSessions.length),
    failureRate: ratioOf(failures, completed),
  }

  return {
    filters: {
      from: query.from ?? null,
      to: query.to ?? null,
      project: query.project ?? null,
      excludeSubagents: Boolean(query.excludeSubagents === '1' || query.excludeSubagents === true),
    },
    kpis,
    labels: {
      triggerRate: `目录内触发会话 ${inCatalogTriggered} ÷ 目录曝光会话 ${exposureSessions.length}`,
      failureRate: `失败结果 ${failures} ÷ 有结果事件 ${completed}`,
      skills: '目录里出现过的技能名数（按筛选后的会话统计）',
      duplicate: '同会话同技能第 2 次及以后加载',
      sessions: '与 scan-skills.mjs 同口径：候选目录曝光或触发过技能的会话数',
      republish: '相邻目录哈希变化次数（首个目录之后；同一份目录重发不计）',
    },
    trend,
    topSkills,
    untriggered,
    projects: [...new Set((manifest?.sessions ?? []).map(row => row.project))].sort(),
    summary: overviewSummary({
      sessions: withActivity.length,
      skills: exposedNames.length,
      triggers: inCatalogTriggered,
      loads,
      failures,
    }),
    totals: manifest?.totals ?? null,
    builtAt: manifest?.builtAt ?? null,
  }
}

/** 与 summarize.ratio 同形状，但只在 views 内部用，避免调用方各写一套。 */
function ratioOf(numerator, denominator) {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return null
  return { numerator, denominator, value: numerator / denominator }
}

/**
 * 会话列表。行直接取自清单（`metrics.sessionRow()` 的输出），
 * 所以列表里的 loads/failures 与总览求和天然一致，不需要再算一遍。
 */
export function buildSessions(manifest, query = {}) {
  const rows = selectSessions(manifest, query)
    .slice()
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
  return { rows, total: rows.length, builtAt: manifest?.builtAt ?? null }
}

/**
 * 技能列表。数字全部来自 `skillAggregates()`——和总览、画像同一个函数，
 * 所以三处的失败率与目录触发率不可能对不上。
 */
export function buildSkills(manifest, recordsById, query = {}) {
  const { records } = recordsFor(manifest, recordsById, query)
  const all = skillAggregates(records, { registry: null })
  let rows = all
  if (query.q) {
    const needle = String(query.q).toLowerCase()
    rows = rows.filter(row => `${row.name} ${row.description}`.toLowerCase().includes(needle))
  }
  if (query.source) rows = rows.filter(row => row.source === query.source)
  if (query.touched === '1' || query.touched === true) rows = rows.filter(row => row.sessions > 0)
  if (query.untouched === '1' || query.untouched === true) rows = rows.filter(row => row.exposures > 0 && row.sessions === 0)
  const sort = String(query.sort ?? 'loads')
  const compare = {
    loads: (a, b) => b.loads - a.loads,
    sessions: (a, b) => b.sessions - a.sessions,
    exposures: (a, b) => b.exposures - a.exposures,
    failures: (a, b) => b.failures - a.failures,
    chars: (a, b) => (b.charsAvg ?? 0) - (a.charsAvg ?? 0),
    name: (a, b) => (a.name < b.name ? -1 : 1),
  }[sort] ?? ((a, b) => b.loads - a.loads)
  return { rows: rows.sort(compare), sort }
}

/**
 * 单技能画像。数据来自两处：
 * - 聚合行（与列表同一函数算出来的那一行）；
 * - 逐会话记录（为了算「哪些会话曝光过」和「同会话一起加载过谁」）。
 *
 * `coParticipants` 只说明「同会话一起出现过」，不是因果。
 */
export function buildSkillProfile(manifest, recordsById, name) {
  const { records } = recordsFor(manifest, recordsById, {})
  const all = skillAggregates(records, { registry: null })
  const row = all.find(item => item.name === name)
  if (!row) throw new ApiError(404, 'not_found', `未知技能：${name}`)

  const sessions = []
  const instances = []
  for (const record of records) {
    const summary = (manifest?.sessions ?? []).find(item => item.id === record?.session?.id)
    if (!summary) continue
    const inCatalog = (record?.catalogs ?? []).some(catalog => (catalog.entries ?? []).some(entry => entry.name === name))
    const hits = (record?.instances ?? []).filter(instance => instance.skill === name)
    if (!inCatalog && hits.length === 0) continue
    sessions.push({ ...summary, inCatalog, loaded: hits.length > 0, loads: hits.length })
    for (const instance of hits) {
      if (instances.length >= 200) break
      instances.push({
        session: summary.id,
        sessionTitle: summary.title,
        project: summary.project,
        id: instance.id,
        trigger: instance.trigger,
        load: instance.load,
        catalog: instance.catalog,
        activity: instance.activity,
        ordinal: instance.ordinal ?? null,
        repeat: instance.repeat === true,
        notes: instance.notes ?? [],
      })
    }
  }

  const co = new Map()
  for (const summary of sessions) {
    const record = records.find(item => item?.session?.id === summary.id)
    const others = new Set(
      (record?.instances ?? [])
        .map(instance => instance.skill)
        .filter(skill => skill && skill !== name),
    )
    for (const other of others) co.set(other, (co.get(other) ?? 0) + 1)
  }
  const coParticipants = [...co.entries()]
    .map(([other, count]) => ({ name: other, sessions: count, share: share(count, sessions.length) }))
    .sort((a, b) => b.sessions - a.sessions)
    .slice(0, 12)

  const trendMap = new Map()
  for (const instance of instances) {
    const key = weekKey(instance.trigger?.time)
    if (!key) continue
    const bucket = trendMap.get(key) ?? { week: key, loads: 0, failures: 0 }
    bucket.loads += 1
    if (instance.load?.ok === false) bucket.failures += 1
    trendMap.set(key, bucket)
  }

  // 来源集合：历史实例可能来自不同目录，选一个来源覆盖全部历史是错的。
  const sources = [...new Set(instances.map(instance => instance.load?.source).filter(Boolean))].sort()

  return {
    row,
    sources,
    sessions,
    instances,
    coParticipants,
    trend: [...trendMap.values()].sort((a, b) => (a.week < b.week ? -1 : 1)),
    summary: profileSummary({
      exposureSessions: row.exposureSessions,
      triggeredSessions: row.sessions,
      loads: row.loads,
      failures: row.failures,
    }),
    evidence: [
      { evidence: fact('log'), text: '加载次数、失败次数、注入字符数来自 tool/call 与 tool/result 事件。' },
      { evidence: fact('registry'), text: '来源以调用行里的采集快照为准；采集行缺失时按路径前缀推导，属于推定。' },
      { evidence: missing('unobservable'), text: '技能是否真的被模型读完：日志只记录注入，不记录阅读。' },
    ],
  }
}

/** 会话页的采集覆盖证据。 */
function coverageOf(record) {
  return record?.capture?.coverage ?? null
}

/**
 * 单会话。返回整个落盘记录（已瘦身，不含正文），外加：
 * - `catalogs[].isFirst/isLast` 让页面标出「首次目录」和「最后一次」；
 * - `sentences.instances` 每个实例五段句，前端不再自己拼文案；
 * - 每条 evidence 说明这一页的数字属于哪一档证据。
 */
export function buildSessionView(manifest, recordsById, id) {
  const record = recordsById.get(id)
  if (!record) throw new ApiError(404, 'not_found', `未知会话：${id}`)
  const summaryRow = (manifest?.sessions ?? []).find(row => row.id === id) ?? null
  const instances = (record.instances ?? []).map(instance => ({
    ...instance,
    sentences: instanceSentences(instance),
  }))
  const coverage = coverageOf(record)
  const captured = Boolean(coverage)
  return {
    record: {
      ...record,
      catalogs: (record.catalogs ?? []).map((catalog, index, list) => ({
        ...catalog,
        isFirst: index === 0,
        isLast: index === list.length - 1,
      })),
    },
    summary: summaryRow,
    capture: { coverage, evidence: coverageEvidence(captured ? 'captured' : 'not-captured') },
    // 历史会话要当面说清楚：这一页有些格子不是「没有」，是「当时没人记」。
    captured,
    notice: captureNotice(captured),
    sentences: {
      session: sessionSummary({
        turns: record.counts?.turns,
        skills: new Set(instances.map(instance => instance.skill)).size,
        loads: record.counts?.loads,
        failures: record.counts?.failures,
      }),
      instances: instances.map(instance => instance.sentences),
    },
    evidence: [
      { evidence: fact('log'), text: '时间线、实例窗口、失败与耗时来自会话日志事件。' },
      { evidence: association('log'), text: '实例窗口外的后续行为只计入「关联行为」，不并入实例。' },
      { evidence: missing('unobservable'), text: '模型是否读完技能内容、是否据此改变做法，日志不可观察。' },
    ],
  }
}

/**
 * 单次使用实例——「下钻到底」的那一页。固定五段：
 *
 *   trigger  触发：谁、用哪条事件、参数是什么
 *   load     加载：结果事件、成功/失败、字符数、耗时、内容哈希
 *   moment   当时：第几轮、计划模式、待办、触发前最近两条文本
 *   impact   后续：同窗口内下一条助手文本、后续工具、文件、跨轮续用、压缩
 *   evidence 证据链：能给到的最细粒度定位
 *
 * 「后续」刻意只算「同一实例窗口内」的行为，窗口外的东西一律不并入：
 * 同一窗口里先后发生，不等于技能造成了它。
 */
export function buildInstanceView(manifest, recordsById, sessionId, instanceId) {
  const record = recordsById.get(sessionId)
  if (!record) throw new ApiError(404, 'not_found', `未知会话：${sessionId}`)
  const instance = (record.instances ?? []).find(item => item.id === instanceId)
  if (!instance) throw new ApiError(404, 'not_found', `未知实例：${instanceId}`)
  const summary = (manifest?.sessions ?? []).find(row => row.id === sessionId) ?? null
  const coverage = coverageOf(record)
  const captured = Boolean(coverage)
  const cwd = record.session?.cwd ?? ''

  // 来源两级：采集行是抄注册表的直接事实；路径前缀推出来的只能算推定。
  // 当前注册表不回填历史实例——那是「现在有什么」，不是「当时加载了什么」。
  const sourceOf = instance.load?.source
    ?? (instance.load?.path ? deriveSource(instance.load.path, cwd) : null)
  const providerOf = instance.load?.provider ?? null
  const sourceEvidence = instance.load?.source
    ? fact('capture')
    : sourceOf ? inference('path') : missing('unavailable')

  // 「后续文件」是采集专属：workspace/changes 事件体只有 {turn}，清单在
  // 宿主内存。历史会话里这个格子不是「没有改动」，而是当时没人记录。
  const files = instance.impact?.files ?? []
  const filesEvidence = files.length > 0
    ? association('capture')
    : coverageEvidence(coverage === 'captured' ? 'captured' : 'not-captured')
  const filesValue = files.length > 0
    ? files.join('、')
    : captured ? '本次窗口内没有记录到文件改动' : NOT_CAPTURED

  const planMode = instance.moment?.planMode
  const planValue = planMode == null
    ? (captured ? UNOBSERVABLE : NOT_CAPTURED)
    : planMode ? '开' : '关'
  const planEvidence = planMode == null
    ? (captured ? missing('unobservable') : missing('not-captured'))
    : fact('log')

  const loadEvidence = instance.load?.tier === 'capture' ? fact('capture') : fact('log')
  const callFile = captured ? `capture/${sessionId}.jsonl` : 'session.v4.jsonl.zstd'

  return {
    session: { id: sessionId, title: summary?.title ?? record.session?.title ?? null, project: summary?.project ?? null },
    instance,
    capture: { coverage, evidence: coverageEvidence(captured ? 'captured' : 'not-captured') },
    captured,
    notice: captureNotice(captured),
    sentences: instanceSentences(instance),
    sections: [
      {
        key: 'trigger', title: '触发', evidence: fact('log'),
        rows: [
          { key: '技能', value: instance.skill, evidence: fact('log') },
          { key: '调用方式', value: instance.trigger?.kind === 'user' ? '用户显式调用（/name）' : '模型工具调用', evidence: fact('log') },
          { key: '调用事件', value: `#${num(instance.trigger?.seq)}`, evidence: fact('log') },
          { key: '参数', value: instance.trigger?.args ?? UNAVAILABLE, evidence: instance.trigger?.args ? fact('log') : missing('unavailable') },
          {
            key: '调用时目录',
            value: catalogValue(instance.catalog),
            evidence: catalogEvidence(instance.catalog),
          },
        ],
      },
      {
        key: 'load', title: '加载', evidence: loadEvidence,
        rows: [
          { key: '结果事件', value: instance.load?.resultSeq == null ? '未完成（没有结果事件）' : `#${instance.load.resultSeq}`, evidence: fact('log') },
          { key: '状态', value: instance.load?.ok == null ? '未完成' : instance.load.ok ? '成功' : '失败', evidence: fact('log') },
          { key: '注入字符', value: instance.load?.chars == null ? UNAVAILABLE : String(instance.load.chars), evidence: instance.load?.chars == null ? missing('unavailable') : fact('log') },
          { key: '耗时', value: instance.load?.ms == null ? UNAVAILABLE : `${instance.load.ms} 毫秒`, evidence: instance.load?.ms == null ? missing('unavailable') : fact('capture') },
          { key: '内容哈希', value: instance.load?.contentHash ?? UNAVAILABLE, evidence: instance.load?.contentHash ? fact('log') : missing('unavailable') },
          {
            key: '来源',
            value: sourceOf ? `${sourceOf}${providerOf ? ` / ${providerOf}` : ''}` : UNAVAILABLE,
            evidence: sourceEvidence,
          },
          { key: '路径', value: instance.load?.path ?? UNAVAILABLE, evidence: instance.load?.path ? fact('log') : missing('unavailable') },
        ],
      },
      {
        key: 'moment', title: '当时', evidence: fact('log'),
        rows: [
          { key: '轮次', value: instance.moment?.turn == null ? UNAVAILABLE : `第 ${instance.moment.turn} 轮`, evidence: fact('log') },
          { key: '计划模式', value: planValue, evidence: planEvidence },
          { key: '待办', value: (instance.moment?.todos ?? []).map(todo => `${todo.content}（${todo.status}）`).join('；') || '无', evidence: fact('log') },
          { key: '前一条用户消息', value: instance.moment?.userText || UNAVAILABLE, evidence: instance.moment?.userText ? fact('log') : missing('unavailable') },
          { key: '前一条助手文本', value: instance.moment?.assistantText || UNAVAILABLE, evidence: instance.moment?.assistantText ? fact('log') : missing('unavailable') },
        ],
      },
      {
        key: 'impact', title: '后续', evidence: association('log'),
        rows: [
          // 下一条助手文本给摘录而不是光给序号：读者要判断「技能有没有被用上」，
          // 得看见那一段话，光看 #104 没法判断。
          {
            key: '下一条助手文本',
            value: instance.impact?.nextAssistantSeq == null
              ? '本轮结束前没有'
              : `${instance.impact?.assistantExcerpt || '（内容为空）'}（#${instance.impact.nextAssistantSeq}）`,
            evidence: instance.impact?.nextAssistantSeq == null ? missing('unavailable') : association('log'),
          },
          // 后续工具去重后计数：原始列表动辄几十个同名 ops_bash，
          // 铺开只会淹没信息。
          { key: '后续工具', value: toolSummary(instance.impact?.toolsAfter), evidence: association('log') },
          { key: '后续文件', value: filesValue, evidence: filesEvidence },
          { key: '跨轮续用工具', value: toolSummary(instance.impact?.carryOver), evidence: association('log') },
          { key: '被压缩', value: instance.impact?.compactedAt == null ? '否' : `是（#${instance.impact.compactedAt}）`, evidence: fact('log') },
        ],
      },
      {
        key: 'evidence', title: '证据链', evidence: fact('log'),
        rows: [
          { key: '调用事件', value: `${callFile}#seq=${num(instance.trigger?.seq)}`, evidence: fact('log') },
          { key: '结果事件', value: `session.v4.jsonl.zstd#seq=${num(instance.load?.resultSeq)}`, evidence: fact('log') },
          { key: '窗口', value: `${num(instance.impact?.window?.fromSeq)} → ${num(instance.impact?.window?.toSeq)}`, evidence: fact('log') },
          { key: '备注', value: (instance.notes ?? []).join('；') || '无', evidence: fact('log') },
        ],
      },
    ],
    evidence: [
      { evidence: fact('log'), text: '触发/结果事件与时间来自会话日志。' },
      {
        evidence: coverageEvidence(captured ? 'captured' : 'not-captured'),
        text: captured
          ? '本会话有旁路采集文件：来源、耗时与文件清单可取自采集行。'
          : '本会话发生在插件安装之前：只有旁路采集才能拿到的字段显示为「当时未安装插件」。',
      },
      { evidence: association('log'), text: '窗口内助手文本与工具调用只是同窗口内的时间相邻，不构成因果。' },
      { evidence: missing('unobservable'), text: '模型是否据此改变了做法，日志不可观察。' },
    ],
  }
}

/** 调用时刻的目录关系，用人话描述。 */
function catalogValue(catalog) {
  if (!catalog) return UNAVAILABLE
  if (catalog.status === 'in-catalog') return `目录内（第 #${num(catalog.catalogSeq)} 条目录）`
  if (catalog.status === 'outside-catalog') return '目录外（调用时目录里没有它）'
  return '不可观察（目录已被压缩遮蔽）'
}

function catalogEvidence(catalog) {
  if (!catalog) return missing('unavailable')
  if (catalog.status === 'unobservable') return missing('unobservable')
  return fact('log')
}

// captureNotice 的文案由 summarize.js 统一维护：客户端与接口必须说同一句话，
// 两处各写一份就会出现「同一个事实两种说法」。
