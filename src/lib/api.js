/**
 * HTTP 接口层（§9.3）。前缀 `/api/dsh-skill-review`。
 *
 * 刻意不依赖任何框架：一个 `handler(req, res)` 只碰 Node 的
 * `IncomingMessage`/`ServerResponse` 公共面（`url`/`method`/`statusCode`/
 * `setHeader`/`end`），所以宿主里能用，进程内假 req/res 也能测。
 *
 * 错误体固定 `{error:{code,message}}`；索引没建好时数据接口回 503
 * `{state:'indexing'}`。
 *
 * @module lib/api
 */
import {
  overviewSummary, profileSummary, sessionSummary, instanceSentences, pct, ratio, num, UNAVAILABLE,
  NOT_CAPTURED, captureOnly, captureNotice, UNOBSERVABLE,
} from './summarize.js'
import { deriveSource } from './parse.js'
import { untriggeredSkills } from './indexer.js'
import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

export const API_PREFIX = '/api/dsh-skill-review'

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

/**
 * 把会话按某个分类字段分组计数。
 *
 * `confidence` 是分类器给的自评（高/中/低）。分组时一并累计置信度，
 * 因为「143 个会话都算不确定」和「143 个会话都是信息收集」在页面上
 * 是完全不同的两件事——前者是分类器没话说，后者是它真的有判断。
 */
function groupCount(rows, pick, confidenceOf = null) {
  const map = new Map()
  for (const row of rows) {
    const key = pick(row) ?? '不确定'
    const bucket = map.get(key) ?? { label: key, count: 0, high: 0, medium: 0, low: 0 }
    bucket.count += 1
    const level = confidenceOf?.(row)
    if (level === '高') bucket.high += 1
    else if (level === '中') bucket.medium += 1
    else bucket.low += 1
    map.set(key, bucket)
  }
  return [...map.values()]
    .map(row => ({ ...row, share: share(row.count, rows.length) }))
    .sort((a, b) => b.count - a.count)
}

function aggregateSkills(indexer, sessions, manifest) {
  const map = new Map()
  const touch = name => {
    let row = map.get(name)
    if (!row) {
      row = { name, description: '', source: null, exposures: 0, loads: 0, userLoads: 0, failures: 0, chars: [], tokens: [], ms: [], triggered: new Set() }
      map.set(name, row)
    }
    return row
  }

  if (!indexer || typeof indexer.getSession !== 'function') {
    for (const row of manifest?.skills ?? []) {
      const hit = touch(row.name)
      hit.description = row.description
      hit.source = row.source
      hit.exposures = row.exposures ?? 0
      hit.loads = row.loads ?? 0
      hit.userLoads = row.userLoads ?? 0
      hit.failures = row.failures ?? 0
      if (typeof row.charsAvg === 'number') hit.chars.push(row.charsAvg)
      if (typeof row.tokensAvg === 'number') hit.tokens.push(row.tokensAvg)
      if (typeof row.msAvg === 'number') hit.ms.push(row.msAvg)
    }
  } else {
    for (const summary of sessions) {
      const record = indexer.getSession(summary.id)
      const exposed = new Set()
      for (const catalog of record?.catalogs ?? []) {
        for (const entry of catalog.entries ?? []) exposed.add(entry.name)
      }
      for (const name of exposed) touch(name).exposures += 1
      for (const instance of record?.instances ?? []) {
        const row = touch(instance.skill)
        if (instance.trigger?.kind === 'user') row.userLoads += 1
        else row.loads += 1
        if (instance.load?.ok === false) row.failures += 1
        if (typeof instance.load?.chars === 'number') row.chars.push(instance.load.chars)
        // token 口径：tokenMeter 估过就用它；没估过（历史 slim 记录）按
        // 同口径的字符密度 ⌈chars/4⌉ 兜底，并在 UI 上标明「估算」。
        if (typeof instance.load?.tokensEst === 'number') row.tokens.push(instance.load.tokensEst)
        else if (typeof instance.load?.chars === 'number') row.tokens.push(Math.ceil(instance.load.chars / 4))
        if (typeof instance.load?.ms === 'number') row.ms.push(instance.load.ms)
        row.triggered.add(summary.id)
      }
    }
  }

  return [...map.values()].map(row => ({
    name: row.name,
    description: row.description,
    source: row.source,
    exposures: row.exposures,
    sessions: row.triggered.size,
    loads: row.loads,
    userLoads: row.userLoads,
    failures: row.failures,
    charsAvg: row.chars.length > 0 ? Math.round(row.chars.reduce((a, b) => a + b, 0) / row.chars.length) : null,
    tokensAvg: row.tokens.length > 0 ? Math.round(row.tokens.reduce((a, b) => a + b, 0) / row.tokens.length) : null,
    msAvg: row.ms.length > 0 ? Math.round(row.ms.reduce((a, b) => a + b, 0) / row.ms.length) : null,
    triggerRate: ratio(row.triggered.size, row.exposures),
  }))
}

/**
 * 总览页的全部数字。这里有一个刻意的口径选择：
 * - `skills` 只数「在目录里出现过」的名字，不是注册表总数（日志里看不到没被
 *   发布的技能）；
 * - `triggerRate` 的分母是「目录曝光会话」，分子是「其中触发过的会话」；
 *   直接从日志算 `loads ÷ sessions` 会把分母算错；
 * - `failureRate` 的分母是「全部加载结果」（模型调用 + 用户显式调用），
 *   不是「触发次数」——挂起的调用没有结果，不该进失败率的分母。
 * 每个比率的分子分母都放进 `labels`，前端跟着数字一起显示。
 */
export function buildOverview(manifest, query = {}, indexer = null) {
  const sessions = selectSessions(manifest, query)
  const skillsAgg = aggregateSkills(indexer, sessions, manifest)
  const exposedNames = skillsAgg.filter(row => row.exposures > 0)
  const loads = sessions.reduce((sum, row) => sum + (row.loads ?? 0), 0)
  const userLoads = sessions.reduce((sum, row) => sum + (row.userLoads ?? 0), 0)
  const failures = sessions.reduce((sum, row) => sum + (row.failures ?? 0), 0)
  const duplicates = sessions.reduce((sum, row) => sum + (row.duplicates ?? 0), 0)
  const catalogMessages = sessions.reduce((sum, row) => sum + (row.catalog?.versions ?? 0), 0)
  const catalogChars = sessions.reduce((sum, row) => sum + (row.catalog?.chars ?? 0), 0)
  const exposureSessions = sessions.filter(row => (row.catalog?.versions ?? 0) > 0)
  const triggeredSessions = sessions.filter(row => (row.loads ?? 0) + (row.userLoads ?? 0) > 0)
  const results = loads + userLoads

  const trendMap = new Map()
  for (const row of sessions) {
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

  const withActivity = sessions.filter(row => (row.catalog?.versions ?? 0) > 0 || (row.loads ?? 0) + (row.userLoads ?? 0) > 0)
  const republish = catalogMessages - sessions.filter(row => (row.catalog?.versions ?? 0) > 0).length

  const kpis = {
    sessions: sessions.length,
    sessionsWithSkillActivity: withActivity.length,
    skills: exposedNames.length,
    catalogMessages,
    republish,
    loads,
    userLoads,
    failures,
    duplicates,
    catalogChars,
    exposureSessions: exposureSessions.length,
    triggeredSessions: triggeredSessions.length,
    triggerRate: ratio(triggeredSessions.length, exposureSessions.length),
    failureRate: ratio(failures, results),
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
      triggerRate: `目录内触发会话 ${triggeredSessions.length} ÷ 目录曝光会话 ${exposureSessions.length}`,
      failureRate: `失败结果 ${failures} ÷ 全部加载结果 ${results}`,
      skills: '目录里出现过的技能名数（按筛选后的会话统计）',
      duplicate: '同会话同技能第 2 次及以后加载',
      sessions: '与 scan-skills.mjs 同口径：候选目录曝光或触发过技能的会话数',
      republish: '目录消息总数 − 有目录的会话数（同一会话的重复发布）',
    },
    trend,
    // 阶段与任务类型都是分类器推的，不是日志里记的。所以这里把「有多少是
    // 分类器真敢下判断的」一并送出去，让页面能标成「推定」并显示置信度，
    // 而不是把 143 个「不确定」混进分布里冒充结论。
    phases: groupCount(sessions, row => row.phase?.label, row => row.phase?.confidence),
    taskTypes: groupCount(sessions, row => row.taskType?.label, row => row.taskType?.confidence),
    classification: {
      tier: '推定',
      // 有多少会话的分类结果置信度低——低于一半时页面应该折叠这张卡。
      lowConfidenceSessions: sessions.filter(row => row.phase?.confidence === '低' || row.taskType?.confidence === '低').length,
      totalSessions: sessions.length,
      note: '任务阶段与任务类型由启发式规则推断（技能名/工具名/原话关键词），不是会话日志里的字段。',
    },
    topSkills,
    untriggered,
    projects: [...new Set((manifest?.sessions ?? []).map(row => row.project))].sort(),
    summary: overviewSummary({
      sessions: withActivity.length,
      skills: exposedNames.length,
      triggers: triggeredSessions.length,
      loads,
      failures,
    }),
    totals: manifest?.totals ?? null,
    builtAt: manifest?.builtAt ?? null,
  }
}

/**
 * 技能列表行。`tier` 固定标「直接记录」：这里的每个数字都能回到事件
 * （加载来自 tool/result，曝光来自目录消息），没有推断成分。
 * 默认按「模型加载 + 用户显式调用」排序；`sort=failures` 之类的键都走这里。
 */
function skillRows(manifest, query) {
  let rows = (manifest?.skills ?? []).map(row => ({
    ...row,
    triggerRate: ratio(row.sessions, row.exposures),
    failureRate: ratio(row.failures, row.loads),
    tier: '直接记录',
  }))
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
 * - manifest.skills 里那一行（全局聚合，已落盘）；
 * - 逐会话的 `sessions/<id>.json`（为了算「哪些会话曝光过」和「同会话一起
 *   加载过谁」，必须回到每个会话的实例列表；最多取 200 条实例避免页面过大）。
 *
 * 三个派生值要看清：
 * - `exposures` 重新按会话算（不是 manifest 里的计数），这样筛选后的数字
 *   和列表页一致；
 * - `triggerRate = 触发会话 ÷ 曝光会话`，与总览同一口径；
 * - `coParticipants` 只说明「同会话一起出现过」，不是因果。
 */
export function buildSkillProfile(manifest, indexer, name) {
  const row = (manifest?.skills ?? []).find(item => item.name === name)
  if (!row) throw new ApiError(404, 'not_found', `未知技能：${name}`)

  const records = new Map()
  const sessions = []
  const instances = []
  for (const summary of manifest?.sessions ?? []) {
    const record = indexer.getSession(summary.id)
    records.set(summary.id, record)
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
        activity: instance.activity,
        ordinal: instance.ordinal ?? null,
        repeat: instance.repeat === true,
        notes: instance.notes ?? [],
      })
    }
  }

  // 共同参与：同会话里同时加载过的其它技能
  const co = new Map()
  for (const summary of sessions) {
    const record = records.get(summary.id)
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

  const exposureSessions = sessions.filter(summary => summary.inCatalog).length
  const triggeredSessions = sessions.filter(summary => summary.loaded).length

  return {
    row: {
      ...row,
      exposures: exposureSessions,
      sessions: triggeredSessions,
      triggerRate: ratio(triggeredSessions, exposureSessions),
      failureRate: ratio(row.failures, row.loads),
      tier: '直接记录',
    },
    sessions,
    instances,
    coParticipants,
    trend: [...trendMap.values()].sort((a, b) => (a.week < b.week ? -1 : 1)),
    summary: profileSummary({
      exposureSessions,
      triggeredSessions,
      loads: row.loads,
      failures: row.failures,
    }),
    evidence: [
      { tier: '直接记录', text: '加载次数、失败次数、注入字符数来自 tool/call 与 tool/result 事件。' },
      { tier: '推定', text: '来源（source）按路径前缀推断；注册表存在时以注册表为准。' },
      { tier: '不可观察', text: '技能是否真的被模型读完：日志只记录注入，不记录阅读。' },
    ],
  }
}

/**
 * 单会话。返回整个落盘记录（已瘦身，不含正文），外加：
 * - `catalogs[].isFirst/isLast` 让页面标出「首次目录」和「最后一次」；
 * - `sentences.instances` 每个实例五段句，前端不再自己拼文案；
 * - 三条 evidence 说明这一页的数字分别属于哪一档证据。
 */
function buildSessionView(indexer, manifest, id, query = {}) {
  const record = indexer.getSession(id)
  if (!record) throw new ApiError(404, 'not_found', `未知会话：${id}`)
  const summaryRow = (manifest?.sessions ?? []).find(row => row.id === id) ?? null
  const instances = (record.instances ?? []).map(instance => ({
    ...instance,
    sentences: instanceSentences(instance),
  }))
  const captured = record.captured === true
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
    // 历史会话要当面说清楚：这一页有些格子不是「没有」，是「当时没人记」。
    captured,
    notice: captureNotice(captured),
    sentences: {
      session: sessionSummary({
        turns: record.counts?.turns,
        skills: new Set(instances.map(instance => instance.skill)).size,
        loads: record.counts?.modelLoads,
        failures: record.counts?.failures,
      }),
      instances: instances.map(instance => instance.sentences),
    },
    evidence: [
      { tier: '直接记录', text: '时间线、实例窗口、失败与耗时来自会话日志事件。' },
      { tier: '关联行为', text: '实例窗口外的后续行为只计入「关联行为」，不并入实例。' },
      { tier: '推定', text: '任务阶段与任务类型为启发式推断，附命中依据。' },
      { tier: '不可观察', text: '模型是否读完技能内容、是否据此改变做法，日志不可观察。' },
    ],
  }
}

/**
 * 单次使用实例——产品验收里「下钻到底」的那一页。固定五段：
 *
 *   trigger  触发：谁、用哪条事件、参数是什么（直接记录）
 *   load     加载：结果事件、成功/失败、字符数、耗时、内容哈希（直接记录；
 *            只有采集补齐的字段才标「采集」）
 *   moment   当时：第几轮、计划模式、待办、触发前最近两条文本（直接记录/不可观察）
 *   impact   后续：同窗口内下一条助手文本、后续工具、文件、跨轮续用、压缩（关联行为）
 *   evidence 证据链：能给到的最细粒度定位（会话名 + seq；有采集文件时给采集文件）
 *
 * 「后续」刻意只算「同一实例窗口内」的行为，窗口外的东西一律不并入：
 * 同一窗口里先后发生，不等于技能造成了它。
 */
function buildInstanceView(indexer, manifest, sessionId, instanceId) {
  const record = indexer.getSession(sessionId)
  if (!record) throw new ApiError(404, 'not_found', `未知会话：${sessionId}`)
  const instance = (record.instances ?? []).find(item => item.id === instanceId)
  if (!instance) throw new ApiError(404, 'not_found', `未知实例：${instanceId}`)
  const summary = (manifest?.sessions ?? []).find(row => row.id === sessionId) ?? null
  const loadTier = instance.load?.tier === 'capture' ? '采集' : '直接记录'
  const captured = record.captured === true
  const cwd = record.session?.cwd ?? ''

  // 来源要三级回退，和技能列表（metrics.js 的 skillRows）保持同一口径：
  // 采集行 → 注册表 → 从路径前缀推。实例页原先只看采集行，于是历史会话
  // 明明有 path 可推，却显示「不可获得」——这是口径不一致，不是数据缺口。
  const sourceOf = instance.load?.source
    ?? (instance.load?.path ? deriveSource(instance.load.path, cwd) : null)
  const providerOf = instance.load?.provider ?? null

  // 「后续文件」是采集专属：workspace/changes 事件体只有 {turn}，清单在
  // 宿主内存。历史会话里这个格子不是「没有改动」，而是当时没人记录。
  const files = instance.impact?.files ?? []
  const filesValue = files.length > 0
    ? files.join('、')
    : captured ? '本次窗口内没有记录到文件改动' : NOT_CAPTURED
  const filesTier = files.length > 0 ? '关联行为' : captured ? '直接记录' : '不可观察'

  // 计划模式：plan/mode 事件只在用户真的切换计划模式时才写。全机 259 个
  // 会话里一条都没有，所以「没值」既可能是当时没开、也可能是这台机器上
  // 从没切过。分开说，别把两种沉默说成一句「不可观察」。
  const planMode = instance.moment?.planMode
  const planValue = planMode == null
    ? (captured ? UNOBSERVABLE : '会话里没有计划模式事件（当时未安装插件，也无从判断）')
    : planMode ? '开' : '关'

  return {
    session: { id: sessionId, title: summary?.title ?? record.session?.title ?? null, project: summary?.project ?? null },
    instance,
    captured,
    notice: captureNotice(captured),
    sentences: instanceSentences(instance),
    sections: [
      {
        key: 'trigger', title: '触发', tier: '直接记录',
        rows: [
          { key: '技能', value: instance.skill, tier: '直接记录' },
          { key: '调用方式', value: instance.trigger?.kind === 'user' ? '用户显式调用（/name）' : '模型工具调用', tier: '直接记录' },
          { key: '调用事件', value: `#${num(instance.trigger?.seq)}`, tier: '直接记录' },
          { key: '参数', value: instance.trigger?.args ?? UNAVAILABLE, tier: '直接记录' },
        ],
      },
      {
        key: 'load', title: '加载', tier: loadTier,
        rows: [
          { key: '结果事件', value: instance.load?.resultSeq == null ? '未完成（没有结果事件）' : `#${instance.load.resultSeq}`, tier: '直接记录' },
          { key: '状态', value: instance.load?.ok == null ? '未完成' : instance.load.ok ? '成功' : '失败', tier: '直接记录' },
          { key: '注入字符', value: instance.load?.chars == null ? UNAVAILABLE : String(instance.load.chars), tier: '直接记录' },
          { key: '耗时', value: instance.load?.ms == null ? UNAVAILABLE : `${instance.load.ms} 毫秒`, tier: instance.load?.ms == null ? UNAVAILABLE : '直接记录' },
          { key: '内容哈希', value: instance.load?.contentHash ?? UNAVAILABLE, tier: instance.load?.contentHash ? '直接记录' : UNAVAILABLE },
          {
            key: '来源',
            value: sourceOf ? `${sourceOf}${providerOf ? ` / ${providerOf}` : ''}` : UNAVAILABLE,
            // 采集行是直接抄注册表的（直接记录）；从路径推出来的只能算推定。
            tier: instance.load?.source ? '直接记录' : sourceOf ? '推定' : UNAVAILABLE,
          },
          { key: '路径', value: instance.load?.path ?? UNAVAILABLE, tier: instance.load?.path ? '直接记录' : UNAVAILABLE },
        ],
      },
      {
        key: 'moment', title: '当时', tier: '直接记录',
        rows: [
          { key: '轮次', value: instance.moment?.turn == null ? UNAVAILABLE : `第 ${instance.moment.turn} 轮`, tier: '直接记录' },
          { key: '计划模式', value: planValue, tier: planMode == null ? UNAVAILABLE : '直接记录' },
          { key: '待办', value: (instance.moment?.todos ?? []).map(todo => `${todo.content}（${todo.status}）`).join('；') || '无', tier: '直接记录' },
          { key: '前一条用户消息', value: instance.moment?.userText || UNAVAILABLE, tier: instance.moment?.userText ? '直接记录' : UNAVAILABLE },
          { key: '前一条助手文本', value: instance.moment?.assistantText || UNAVAILABLE, tier: instance.moment?.assistantText ? '直接记录' : UNAVAILABLE },
        ],
      },
      {
        key: 'impact', title: '后续', tier: '关联行为',
        rows: [
          // 下一条助手文本给摘录而不是光给序号：读者要判断「技能有没有被用上」，
          // 得看见那一段话，光看 #104 没法判断。
          {
            key: '下一条助手文本',
            value: instance.impact?.nextAssistantSeq == null
              ? '本轮结束前没有'
              : `${instance.impact?.assistantExcerpt || '（内容为空）'}（#${instance.impact.nextAssistantSeq}）`,
            tier: '关联行为',
          },
          // 后续工具去重后计数：原始列表动辄几十个同名 ops_bash，
          // 铺开只会淹没信息。
          { key: '后续工具', value: toolSummary(instance.impact?.toolsAfter), tier: '关联行为' },
          { key: '后续文件', value: filesValue, tier: filesTier },
          { key: '跨轮续用工具', value: toolSummary(instance.impact?.carryOver), tier: '关联行为' },
          { key: '被压缩', value: instance.impact?.compactedAt == null ? '否' : `是（#${instance.impact.compactedAt}）`, tier: '直接记录' },
        ],
      },
      {
        key: 'evidence', title: '证据链', tier: '直接记录',
        rows: [
          { key: '调用事件', value: `${record.captured ? indexer.captureFileFor(sessionId) : 'session.v4.jsonl.zstd'}#seq=${num(instance.trigger?.seq)}`, tier: '直接记录' },
          { key: '结果事件', value: `session.v4.jsonl.zstd#seq=${num(instance.load?.resultSeq)}`, tier: '直接记录' },
          { key: '窗口', value: `${num(instance.impact?.window?.fromSeq)} → ${num(instance.impact?.window?.toSeq)}`, tier: '直接记录' },
          { key: '备注', value: (instance.notes ?? []).join('；') || '无', tier: '直接记录' },
        ],
      },
    ],
    evidence: [
      { tier: '直接记录', text: '触发/结果事件与时间来自会话日志。' },
      { tier: '采集', text: captured ? '本会话有旁路采集文件：来源、耗时与文件清单可取自采集行。' : '本会话发生在插件安装之前：只有旁路采集才能拿到的字段显示为「当时未安装插件」。' },
      { tier: '关联行为', text: '窗口内助手文本与工具调用只是同窗口内的时间相邻，不构成因果。' },
      { tier: '不可观察', text: '模型是否据此改变了做法，日志不可观察。' },
    ],
  }
}

/**
 * 读请求体。三种情况都要兼容：
 * 1. 单测/假宿主直接给了 `req.body`（对象或字符串）；
 * 2. 真实 http.IncomingMessage：没有 body 字段，只能挂 data/end 收流；
 * 3. 空请求体（GET 之外的 POST 也可能是空对象）。
 * 上限 64KB：本插件所有写接口的请求体都只有一个模式字符串，64KB 是富余的。
 */
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    if (req?.body !== undefined && req?.body !== null) {
      if (typeof req.body === 'string') {
        if (!req.body.trim()) return resolve({})
        try {
          return resolve(JSON.parse(req.body))
        } catch (err) {
          return reject(new ApiError(400, 'bad_request', `请求体不是合法 JSON：${err.message}`))
        }
      }
      return resolve(req.body)
    }
    const chunks = []
    let size = 0
    const done = () => {
      const text = Buffer.concat(chunks).toString('utf8')
      if (!text.trim()) return resolve({})
      try {
        resolve(JSON.parse(text))
      } catch (err) {
        reject(new ApiError(400, 'bad_request', `请求体不是合法 JSON：${err.message}`))
      }
    }
    req.on?.('data', chunk => {
      size += chunk.length
      if (size > 64 * 1024) {
        reject(new ApiError(413, 'too_large', '请求体超过 64KB'))
        req.destroy?.()
        return
      }
      chunks.push(Buffer.from(chunk))
    })
    req.on?.('end', done)
    req.on?.('error', err => reject(new ApiError(400, 'bad_request', String(err?.message ?? err))))
    if (typeof req.on !== 'function') return resolve({})
  })
}

/**
 * 统一的响应出口。要点：
 * - 永远 `application/json; charset=utf-8`；
 * - `no-store`：这些页面读的是本地索引，不该被浏览器缓存成旧数字；
 * - 错误体固定 `{error:{code,message}}`，前端按 code 分支，不解析文案。
 */
export function sendJson(res, status, value) {
  const body = JSON.stringify(value)
  if (res && typeof res.setHeader === 'function' && !res.headersSent) {
    res.setHeader('content-type', 'application/json; charset=utf-8')
    res.setHeader('cache-control', 'no-store')
  }
  if (res) {
    res.statusCode = status
    if (typeof res.end === 'function') res.end(body)
  }
  return body
}

/**
 * 取请求头（大小写不敏感）。真实 `IncomingMessage.headers` 已经小写化，
 * 但假 req / 单测可能直接给 `{'Sec-Fetch-Site': ...}`，这里统一兜住。
 */
function headerOf(req, name) {
  const headers = req?.headers
  if (!headers) return null
  if (typeof headers.get === 'function') {
    const value = headers.get(name)
    return value == null ? null : String(value)
  }
  const wanted = name.toLowerCase()
  for (const [key, value] of Object.entries(headers)) {
    if (String(key).toLowerCase() !== wanted) continue
    if (Array.isArray(value)) return value.length > 0 ? String(value[0]) : null
    return value == null ? null : String(value)
  }
  return null
}

/** 定长比较：先各自 sha256，避免长度差异泄漏 token 长度。 */
function sameSecret(left, right) {
  const a = createHash('sha256').update(String(left)).digest()
  const b = createHash('sha256').update(String(right)).digest()
  return timingSafeEqual(a, b)
}

/**
 * 鉴权闸门（§9.3 之外的补充，见 README「隐私与安全边界」）。
 *
 * 三层，按顺序：
 * 1. `Origin` 与宿主自身 origin 不一致 → 403。浏览器跨站请求一定带 Origin，
 *    这是最便宜也最有效的一层。
 * 2. `Sec-Fetch-Site: cross-site` → 403。老浏览器/特殊场景可能只带这个。
 * 3. 可选 Bearer token（默认关）。开启后没有/错 token → 401；token 默认
 *    从 `~/.dsh/skill-review/token` 读，读不到就生成一个（0600）。
 *
 * 明确不做什么：不挡同用户的本地进程。它本来就能直接读 `~/.dsh`，token
 * 只是提高门槛，不是沙箱。
 */
function createAuthGate({ config, http, getOrigin, logger }) {
  const requireToken = http?.requireToken === true
  const configuredToken = typeof http?.token === 'string' && http.token.trim() ? http.token.trim() : null
  const tokenFile = typeof http?.tokenFile === 'string' && http.tokenFile.trim()
    ? path.resolve(http.tokenFile)
    : path.join(config?.dshHome ?? config?.dataDir ?? '.', 'skill-review', 'token')
  let cached = configuredToken

  function readToken() {
    if (cached) return cached
    try {
      const text = fs.readFileSync(tokenFile, 'utf8').trim()
      if (text) {
        cached = text
        return cached
      }
    } catch {
      // 没有文件是正常路径：下面生成。
    }
    const generated = randomBytes(32).toString('hex')
    try {
      fs.mkdirSync(path.dirname(tokenFile), { recursive: true })
      fs.writeFileSync(tokenFile, `${generated}\n`, { mode: 0o600 })
      cached = generated
      return cached
    } catch (err) {
      logger?.warn?.(`dsh-skill-review: 无法写入 token 文件 ${tokenFile}: ${err?.message ?? err}`)
      return null
    }
  }

  return function authorize(req, method) {
    const origin = headerOf(req, 'origin')
    if (origin !== null) {
      const expected = typeof getOrigin === 'function' ? getOrigin() : null
      if (!expected || origin !== String(expected)) {
        throw new ApiError(403, 'forbidden', 'Origin 不被允许')
      }
    }
    const site = headerOf(req, 'sec-fetch-site')
    if (site && site.toLowerCase() === 'cross-site') {
      throw new ApiError(403, 'forbidden', '拒绝跨站请求')
    }
    if (!requireToken || method === 'OPTIONS') return
    const header = headerOf(req, 'authorization') ?? ''
    const match = /^Bearer\s+(.+)$/i.exec(header.trim())
    if (!match) throw new ApiError(401, 'unauthorized', '缺少 Bearer token')
    const token = readToken()
    if (!token) throw new ApiError(503, 'auth_unavailable', 'token 未配置且无法生成')
    if (!sameSecret(match[1].trim(), token)) throw new ApiError(401, 'unauthorized', 'token 不正确')
  }
}

/**
 * 12 条接口的装配。前缀 `/api/dsh-skill-review` 由 webServer 的 prefix 路由
 * 兜住，本函数只认「去掉前缀之后的路径」。
 *
 * 读接口统一先 `requireReady()`：索引还没建好时返回 503 `indexing`，
 * 前端据此显示「正在建立索引」，而不是把「还没有数据」当成空结果。
 *
 * 写接口只有三个，且都不碰会话日志：
 *   POST /refresh       触发一次索引（incremental 默认 / full）
 *   POST /ai/summarize  AI 闸门（默认关；开而没接线会明确返回 unavailable）
 *   POST /dev/rebuild   让宿主重新加载客户端 bundle（开发用）
 *
 * @param {object} deps
 * @param {object} deps.indexer
 * @param {object} deps.capture
 * @param {object} deps.config
 * @param {object|null} deps.ai
 * @param {object|null} deps.clientModules
 * @param {() => object|null} deps.registryProvider
 * @param {string} [deps.version]
 * @param {object|null} [deps.http] 原始 http 配置（`requireToken`/`token`/`tokenFile`）
 * @param {(() => string|null)|null} [deps.getOrigin] 宿主自身 origin
 */
export function createApi(deps) {
  const { indexer, capture, config, ai = null, clientModules = null, registryProvider = () => null, host = null, version = '0.2.0', logger = null, http = null, getOrigin = null } = deps
  const authorize = createAuthGate({ config, http, getOrigin, logger })

  function requireReady() {
    if (!indexer.isReady()) throw new ApiError(503, 'indexing', '索引尚未就绪')
    return indexer.getManifest()
  }

  function buildTemplateFor(scope, body) {
    const manifest = requireReady()
    if (scope === 'overview') {
      const view = buildOverview(manifest, {}, indexer)
      return { id: null, text: view.summary, fingerprint: manifest.builtAt }
    }
    if (scope === 'skill') {
      const name = String(body?.id ?? body?.name ?? '')
      if (!name) throw new ApiError(400, 'bad_request', '缺少 id（技能名）')
      const view = buildSkillProfile(manifest, indexer, name)
      return { id: name, text: view.summary, fingerprint: view.row?.lastSeen ?? manifest.builtAt }
    }
    if (scope === 'session') {
      const sessionId = String(body?.id ?? '')
      if (!sessionId) throw new ApiError(400, 'bad_request', '缺少 id（会话 id）')
      const record = indexer.getSession(sessionId)
      if (!record) throw new ApiError(404, 'not_found', '没有这个会话')
      const skills = new Set((record.instances ?? []).map(instance => instance.skill)).size
      return {
        id: sessionId,
        text: sessionSummary({
          turns: record.counts?.turns,
          skills,
          loads: record.counts?.modelLoads,
          failures: record.counts?.failures,
        }),
        fingerprint: record.revision?.mtimeMs ?? manifest.builtAt,
      }
    }
    const sessionId = String(body?.session ?? '')
    const instanceId = String(body?.id ?? '')
    if (!sessionId || !instanceId) throw new ApiError(400, 'bad_request', 'instance 作用域需要 session 与 id')
    const view = buildInstanceView(indexer, manifest, sessionId, instanceId)
    return {
      id: `${sessionId}/${instanceId}`,
      text: view.sentences.join(' '),
      fingerprint: view.instance?.load?.resultSeq ?? manifest.builtAt,
    }
  }

  const table = [
    ['GET', '/status', async () => {
      const registry = registryProvider()
      const index = indexer.status()
      return {
        plugin: 'dsh-skill-review',
        version,
        schemaVersion: index.schemaVersion,
        dataDir: config.dataDir,
        sessionsRoot: config.sessionsRoot,
        capture: { enabled: config.capture.enabled, ...capture.status() },
        index,
        // 采集起点要透出来：界面靠它告诉用户「这个时间点之前的会话，只有
        // 旁路采集才能拿到的字段是空的」。
        captureSince: index.captureSince ?? null,
        ai: { enabled: config.ai.enabled, model: config.ai.model || null, modelWired: Boolean(ai?.wired), cache: true },
        registry: registry
          ? { hash: registry.hash, skills: registry.rows.length, at: registry.at, error: registry.error, complete: registry.complete ?? null }
          : { hash: null, skills: 0, at: null, error: 'not snapshotted', complete: null },
        // 宿主能力：release 是唯一能拿到的 dsh 版本串（来自 clientModules.graph()），
        // 拿不到时 line 是能力推定值，lineSource 标明来源，避免把推定当事实。
        host,
      }
    }],
    ['POST', '/refresh', async ({ body }) => {
      const mode = body?.mode === 'full' ? 'full' : 'incremental'
      const job = indexer.refresh(mode)
      return { jobId: job?.id ?? null, state: job?.state ?? 'running', mode }
    }],
    ['GET', '/job', async ({ query }) => {
      const job = indexer.jobView(query.id)
      if (!job) throw new ApiError(404, 'not_found', '没有这个任务')
      return job
    }],
    ['GET', '/overview', async ({ query }) => buildOverview(requireReady(), query, indexer)],
    ['GET', '/skills', async ({ query }) => {
      const manifest = requireReady()
      const { rows, sort } = skillRows(manifest, query)
      return { rows, total: rows.length, sort, builtAt: manifest.builtAt, labels: { exposures: '目录里出现过这个名字的会话数', sessions: '真正加载过它的会话数' } }
    }],
    ['GET', '/skill', async ({ query }) => {
      const manifest = requireReady()
      if (!query.name) throw new ApiError(400, 'bad_request', '缺少 name')
      return buildSkillProfile(manifest, indexer, String(query.name))
    }],
    ['GET', '/sessions', async ({ query }) => {
      const manifest = requireReady()
      const rows = selectSessions(manifest, query).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
      return { rows, total: rows.length, builtAt: manifest.builtAt }
    }],
    ['GET', '/session', async ({ query }) => {
      if (!query.id) throw new ApiError(400, 'bad_request', '缺少 id')
      return buildSessionView(indexer, requireReady(), String(query.id), query)
    }],
    ['GET', '/instance', async ({ query }) => {
      if (!query.session || !query.id) throw new ApiError(400, 'bad_request', '缺少 session 或 id')
      return buildInstanceView(indexer, requireReady(), String(query.session), String(query.id))
    }],
    ['POST', '/ai/summarize', async ({ body }) => {
      const scope = String(body?.scope ?? '')
      if (!['overview', 'skill', 'session', 'instance'].includes(scope)) {
        throw new ApiError(400, 'bad_request', 'scope 只接受 overview/skill/session/instance')
      }
      if (!ai) throw new ApiError(503, 'ai_unavailable', 'AI 归纳未挂载')
      const template = buildTemplateFor(scope, body)
      return ai.summarize({
        scope,
        id: template.id,
        template: template.text,
        fingerprint: template.fingerprint,
        force: body?.force === true,
      })
    }],
    ['POST', '/dev/rebuild', async () => {
      // dsh 0.2.1 的 `rebuilt()` 返回布尔；0.2.2 改成返回当前 artifact rev
      // 字符串（`string|undefined`）。两者都按「非 undefined 即成功」处理，
      // rev 原样透出给界面，不再把字符串强转成 true 丢掉版本信息。
      let rebuilt = false
      let rev = null
      if (typeof clientModules?.rebuilt === 'function') {
        const value = clientModules.rebuilt('dsh-skill-review')
        rebuilt = value !== undefined && value !== null && value !== false
        if (typeof value === 'string') rev = value
      }
      return { ok: true, rebuilt, rev }
    }],
    ['GET', '/export', async ({ query, res }) => {
      const manifest = requireReady()
      const payload = query.session
        ? { kind: 'session', exportedAt: Date.now(), session: indexer.getSession(String(query.session)) }
        : { kind: 'manifest', exportedAt: Date.now(), manifest }
      if (res && typeof res.setHeader === 'function') {
        res.setHeader('content-disposition', `attachment; filename="dsh-skill-review-${query.session ? 'session' : 'manifest'}.json"`)
      }
      return payload
    }],
  ]

  const handlers = new Map(table.map(([method, path, handler]) => [`${method} ${path}`, handler]))

  function routeFor(req) {
    const url = new URL(req?.url ?? req?.path ?? '/', 'http://local')
    let pathname = url.pathname
    if (!pathname.startsWith(API_PREFIX)) throw new ApiError(404, 'not_found', `未知路径：${pathname}`)
    pathname = pathname.slice(API_PREFIX.length) || '/'
    const query = { ...Object.fromEntries(url.searchParams.entries()), ...(req?.query ?? {}) }
    const method = String(req?.method ?? 'GET').toUpperCase()
    const handler = handlers.get(`${method} ${pathname}`)
    if (!handler) throw new ApiError(404, 'not_found', `未知接口：${method} ${pathname}`)
    return { handler, query, pathname, method }
  }

  async function handle(req, res) {
    try {
      // 鉴权先于路由：跨站请求连 404/400 的形状都不该拿到。
      authorize(req, String(req?.method ?? 'GET').toUpperCase())
      const { handler, query, method } = routeFor(req)
      const body = method === 'POST' || method === 'PUT' ? await readJsonBody(req) : {}
      const value = await handler({ req, res, query, body })
      return sendJson(res, 200, value)
    } catch (err) {
      // 业务错误（ApiError）按自带状态码返回；其它异常一律 500，但不把堆栈
      // 写给客户端——这里只把 message 记进宿主日志。
      if (err instanceof ApiError) return sendJson(res, err.status, { error: { code: err.code, message: err.message } })
      const message = String(err?.message ?? err)
      logger?.warn?.(`dsh-skill-review: api failed: ${message}`)
      return sendJson(res, 500, { error: { code: 'internal', message } })
    }
  }

  return {
    handle,
    handlers,
    routes: [{ kind: 'prefix', path: API_PREFIX, handler: handle }],
    paths: [...handlers.keys()],
  }
}