import type {
  Evidence,
  InstanceCatalogRelation,
  SessionFactRecord,
  SessionSummaryRow,
  TelemetryManifest,
} from '../schema/telemetry.ts'
import { ApiError } from '../host/http-errors.ts'
import { effectiveCatalogEntries } from './catalog.ts'
import { compareSessionWindows, skillRevisionHistory } from './diff.ts'
import { association, coverageEvidence, fact, inference, missing } from './evidence.ts'
import { skillAggregates } from './metrics.ts'
import { deriveSource } from './parse.ts'
import { coverageForInstance } from './record.ts'
import {
  NOT_CAPTURED,
  UNAVAILABLE,
  UNOBSERVABLE,
  captureNotice,
  instanceSentences,
  num,
  overviewSummary,
  profileSummary,
  ratio,
  sessionSummary,
} from './summarize.ts'
import { parseTime, weekKey } from './time-bucket.ts'

export interface ViewQuery {
  from?: string | number | null
  to?: string | number | null
  project?: string | null
  source?: string | null
  excludeSubagents?: string | boolean | null
  q?: string | null
  sort?: string | null
  touchedOnly?: string | boolean | null
  limit?: string | number | null
  offset?: string | number | null
}

export interface RecordLookup {
  get(id: string): SessionFactRecord | null | undefined
  getMany?(ids: readonly string[]): SessionFactRecord[]
}

function resolveRecords(lookup: RecordLookup | Map<string, SessionFactRecord>, ids: readonly string[]): SessionFactRecord[] {
  if ('getMany' in lookup && typeof lookup.getMany === 'function') {
    return lookup.getMany(ids)
  }
  const out: SessionFactRecord[] = []
  for (const id of ids) {
    const rec = lookup.get(id)
    if (rec) out.push(rec)
  }
  return out
}

export function selectSessions(manifest: TelemetryManifest | null | undefined, query: ViewQuery = {}): SessionSummaryRow[] {
  let rows = manifest?.sessions ?? []
  const from = parseTime(query.from)
  const to = parseTime(query.to)
  const blank = (value: unknown) => value == null || String(value).trim() === ''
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
  if (query.touchedOnly === '1' || query.touchedOnly === 'true' || query.touchedOnly === true) {
    rows = rows.filter(row => (row.loads ?? 0) + (row.userLoads ?? 0) > 0)
  }
  if (query.q) {
    const needle = String(query.q).toLowerCase()
    rows = rows.filter(
      row => `${row.title} ${row.project} ${row.cwd} ${row.id} ${(row.skills ?? []).join(' ')}`.toLowerCase().includes(needle),
    )
  }
  return rows
}

function share(count: number, total: number): number | null {
  return total > 0 ? Math.round((count / total) * 1000) / 10 : null
}

function toolSummary(list: readonly string[] | null | undefined): string {
  const names = Array.isArray(list) ? list.filter(name => typeof name === 'string' && name) : []
  if (names.length === 0) return '无'
  const counts = new Map<string, number>()
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1)
  const parts = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([name, count]) => (count > 1 ? `${name} ×${count}` : name))
  const rest = counts.size > 8 ? ` 等 ${counts.size} 种` : ''
  return `${parts.join('、')}${rest}（共 ${names.length} 次）`
}

function recordsFor(
  manifest: TelemetryManifest | null | undefined,
  recordsById: RecordLookup | Map<string, SessionFactRecord>,
  query: ViewQuery,
) {
  const selected = selectSessions(manifest, query)
  const records = resolveRecords(recordsById, selected.map(row => row.id))
  return { selected, records }
}

function catalogValue(catalog: InstanceCatalogRelation | null | undefined): string {
  if (!catalog) return UNAVAILABLE
  if (catalog.status === 'in-catalog') return `目录内（第 #${num(catalog.catalogSeq)} 条目录）`
  if (catalog.status === 'outside-catalog') return '目录外（调用时目录里没有它）'
  return '不可观察（目录已被压缩遮蔽）'
}

export function catalogEvidence(catalog: InstanceCatalogRelation | null | undefined): Evidence {
  if (!catalog) return missing('unavailable')
  if (catalog.status === 'unobservable') return missing('unobservable')
  return fact('log')
}

function hasSessionFilter(query: ViewQuery): boolean {
  return Boolean(
    (query.from != null && String(query.from).trim() !== '') ||
    (query.to != null && String(query.to).trim() !== '') ||
    query.project ||
    query.excludeSubagents === '1' ||
    query.excludeSubagents === 'true' ||
    query.excludeSubagents === true ||
    query.touchedOnly === '1' ||
    query.touchedOnly === 'true' ||
    query.touchedOnly === true ||
    query.q,
  )
}

export function buildOverview(
  manifest: TelemetryManifest | null | undefined,
  recordsById: RecordLookup | Map<string, SessionFactRecord>,
  query: ViewQuery = {},
) {
  const filtered = hasSessionFilter(query)
  const selected = selectSessions(manifest, query)
  const records = filtered ? resolveRecords(recordsById, selected.map(row => row.id)) : null
  const skillsAgg = filtered
    ? skillAggregates(records ?? [], { registry: null })
    : (manifest?.skills ?? [])
  const exposedNames = skillsAgg.filter(row => row.exposures > 0)

  const sum = (pick: (row: SessionSummaryRow) => number | null | undefined) =>
    selected.reduce((total, row) => total + (pick(row) ?? 0), 0)
  const loads = sum(row => row.loads)
  const userLoads = sum(row => row.userLoads)
  const failures = sum(row => row.failures)
  const completed = sum(row => row.completed)
  const duplicates = sum(row => row.duplicates)
  const catalogMessages = sum(row => row.catalogMessages)
  const catalogChars = sum(row => row.catalogChars)
  const exposureSessions = selected.filter(row => (row.catalogMessages ?? 0) > 0)
  const triggeredSessions = selected.filter(row => (row.loads ?? 0) + (row.userLoads ?? 0) > 0)

  const trendMap = new Map<string, { week: string; sessions: number; loads: number; failures: number }>()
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
    .sort((a, b) => b.loads + b.userLoads - (a.loads + a.userLoads) || b.exposures - a.exposures)
    .slice(0, 12)

  const untriggered = skillsAgg
    .filter(row => row.exposures > 0 && row.loads + row.userLoads === 0)
    .sort((a, b) => b.exposures - a.exposures)
    .slice(0, 30)
    .map(row => ({ name: row.name, exposures: row.exposures, description: row.description, source: row.source }))

  const withActivity = selected.filter(row => (row.catalogMessages ?? 0) > 0 || (row.loads ?? 0) + (row.userLoads ?? 0) > 0)
  let inCatalogTriggered: number
  if (!filtered && selected.every(row => typeof row.hasInCatalogTrigger === 'boolean')) {
    inCatalogTriggered = selected.filter(row => row.hasInCatalogTrigger === true).length
  } else {
    const recs = records ?? resolveRecords(recordsById, selected.map(row => row.id))
    const inCatalogTriggeredIds = new Set<string>()
    for (const record of recs) {
      for (const instance of record?.instances ?? []) {
        if (instance?.catalog?.status === 'in-catalog') inCatalogTriggeredIds.add(record?.session?.id ?? 'unknown')
      }
    }
    inCatalogTriggered = inCatalogTriggeredIds.size
  }

  const projectMap = new Map<string, { project: string; sessions: number; loads: number; failures: number }>()
  for (const row of selected) {
    const p = projectMap.get(row.project) ?? { project: row.project, sessions: 0, loads: 0, failures: 0 }
    p.sessions += 1
    p.loads += row.loads ?? 0
    p.failures += row.failures ?? 0
    projectMap.set(row.project, p)
  }
  const projectBreakdown = [...projectMap.values()]
    .sort((a, b) => b.loads - a.loads || b.sessions - a.sessions)
    .slice(0, 12)

  const kpis = {
    sessions: selected.length,
    sessionsWithSkillActivity: withActivity.length,
    skills: exposedNames.length,
    catalogMessages,
    loads,
    userLoads,
    completed,
    failures,
    duplicates,
    catalogChars,
    exposureSessions: exposureSessions.length,
    inCatalogTriggeredSessions: inCatalogTriggered,
    triggeredSessions: triggeredSessions.length,
    triggerRate: ratio(inCatalogTriggered, exposureSessions.length),
    failureRate: ratio(failures, completed),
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
      sessions: '候选目录曝光或触发过技能的会话数',
    },
    trend,
    topSkills,
    untriggered,
    projectBreakdown,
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

export function buildSessions(manifest: TelemetryManifest | null | undefined, query: ViewQuery = {}) {
  const all = selectSessions(manifest, query)
    .slice()
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
  const offset = Math.max(0, Number(query.offset) || 0)
  const limit = Number(query.limit) > 0 ? Math.min(5000, Number(query.limit)) : all.length
  const rows = offset > 0 || limit < all.length ? all.slice(offset, offset + limit) : all
  return { rows, total: all.length, offset, limit, builtAt: manifest?.builtAt ?? null }
}

export function buildSkills(
  manifest: TelemetryManifest | null | undefined,
  recordsById: RecordLookup | Map<string, SessionFactRecord>,
  query: ViewQuery = {},
) {
  const sessionFilter = hasSessionFilter({ ...query, q: null })
  let rows = sessionFilter
    ? skillAggregates(recordsFor(manifest, recordsById, { ...query, q: null }).records, { registry: null })
    : (manifest?.skills ?? []).slice()
  if (query.source) {
    rows = rows.filter(row => row.source === query.source || row.sources.includes(String(query.source)))
  }
  if (query.q) {
    const needle = String(query.q).toLowerCase()
    rows = rows.filter(
      row => `${row.name} ${row.description} ${row.source ?? ''}`.toLowerCase().includes(needle),
    )
  }
  const sortKey = String(query.sort ?? 'loads')
  rows = rows.slice().sort((a, b) => {
    if (sortKey === 'exposures') return b.exposures - a.exposures || b.loads - a.loads || a.name.localeCompare(b.name)
    if (sortKey === 'sessions') return b.sessions - a.sessions || b.loads - a.loads || a.name.localeCompare(b.name)
    if (sortKey === 'failures') return b.failures - a.failures || b.loads - a.loads || a.name.localeCompare(b.name)
    if (sortKey === 'name') return a.name.localeCompare(b.name)
    return b.loads - a.loads || b.exposures - a.exposures || a.name.localeCompare(b.name)
  })
  return {
    rows,
    total: rows.length,
    builtAt: manifest?.builtAt ?? null,
    labels: { exposures: '目录里出现过这个名字的会话数', sessions: '真正加载过它的会话数' },
  }
}

export function buildSkillProfile(
  manifest: TelemetryManifest | null | undefined,
  recordsById: RecordLookup | Map<string, SessionFactRecord>,
  name: string,
  query: ViewQuery = {},
) {
  const { records } = recordsFor(manifest, recordsById, query)
  const all = skillAggregates(records, { registry: null })
  const row = all.find(item => item.name === name)
  if (!row) throw new ApiError(404, 'not_found', `未知技能：${name}`)

  const summaryById = new Map((manifest?.sessions ?? []).map(item => [item.id, item]))
  const sessions: Array<SessionSummaryRow & { inCatalog: boolean; loaded: boolean; skillLoads: number }> = []
  const instances: Array<Record<string, unknown>> = []
  const failureReasonCounts = new Map<string, number>()

  for (const record of records) {
    const summary = summaryById.get(record?.session?.id)
    if (!summary) continue
    const effective = effectiveCatalogEntries(record?.catalogs)
    const inCatalog = Boolean(effective?.map.has(name))
    const wasExposed = inCatalog || (record?.catalogs ?? []).some(catalog => (catalog.entries ?? []).some(entry => entry.name === name))
    const hits = (record?.instances ?? []).filter(instance => instance.skill === name)
    if (!wasExposed && hits.length === 0) continue
    sessions.push({ ...summary, inCatalog, loaded: hits.length > 0, skillLoads: hits.length })
    for (const instance of hits) {
      if (instance.load?.ok === false) {
        const reason = typeof instance.load.error === 'object' && instance.load.error !== null
          ? String((instance.load.error as { reason?: unknown }).reason ?? 'unknown')
          : String(instance.load.error ?? 'unknown')
        failureReasonCounts.set(reason, (failureReasonCounts.get(reason) ?? 0) + 1)
      }
      if (instances.length >= 250) continue
      instances.push({
        session: summary.id,
        sessionTitle: summary.title,
        project: summary.project,
        id: instance.id,
        trigger: instance.trigger,
        load: instance.load,
        catalog: instance.catalog,
        catalogEvidence: catalogEvidence(instance.catalog),
        activity: instance.activity,
        ordinal: instance.ordinal ?? null,
        repeat: instance.repeat === true,
        notes: instance.notes ?? [],
      })
    }
  }

  const co = new Map<string, number>()
  const recordsBySid = new Map(records.map(r => [r.session.id, r]))
  for (const summary of sessions) {
    const record = recordsBySid.get(summary.id)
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

  const trendMap = new Map<string, { week: string; loads: number; failures: number }>()
  for (const instance of instances) {
    const trigger = instance.trigger as { time?: number | null } | undefined
    const load = instance.load as { ok?: boolean | null } | undefined
    const key = weekKey(trigger?.time)
    if (!key) continue
    const bucket = trendMap.get(key) ?? { week: key, loads: 0, failures: 0 }
    bucket.loads += 1
    if (load?.ok === false) bucket.failures += 1
    trendMap.set(key, bucket)
  }

  const sources = [...new Set(instances.map(instance => (instance.load as { source?: string } | undefined)?.source).filter(Boolean))].sort()
  const revisions = skillRevisionHistory(records, name)
  const failureReasons = [...failureReasonCounts.entries()]
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count)

  return {
    row,
    sources,
    sessions,
    instances,
    coParticipants,
    revisions,
    failureReasons,
    trend: [...trendMap.values()].sort((a, b) => (a.week < b.week ? -1 : 1)),
    summary: profileSummary({
      exposures: row.exposures,
      sessions: row.sessions,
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

export function buildSessionView(
  manifest: TelemetryManifest | null | undefined,
  recordsById: RecordLookup | Map<string, SessionFactRecord>,
  id: string,
) {
  const record = recordsById.get(id)
  if (!record) throw new ApiError(404, 'not_found', `未知会话：${id}`)
  const summaryRow = (manifest?.sessions ?? []).find(row => row.id === id) ?? null
  const instances = (record.instances ?? []).map(instance => ({
    ...instance,
    catalogEvidence: catalogEvidence(instance.catalog),
  }))
  const coverage = record?.capture?.coverage ?? null
  const captured = Boolean(coverage)
  return {
    record: {
      ...record,
      instances,
      catalogs: (record.catalogs ?? []).map((catalog, index, list) => ({
        ...catalog,
        isFirst: index === 0,
        isLast: index === list.length - 1,
      })),
    },
    summary: summaryRow,
    capture: { coverage, evidence: coverageEvidence(captured ? 'captured' : 'not-captured') },
    captured,
    notice: captureNotice(captured),
    sentences: {
      session: sessionSummary({
        turns: record.counts?.turns,
        skills: new Set(instances.map(instance => instance.skill)).size,
        loads: record.counts?.loads,
        failures: record.counts?.failures,
      }),
      instances: instances.map(instance => instanceSentences(instance)),
    },
    evidence: [
      { evidence: fact('log'), text: '时间线、实例窗口、失败与耗时来自会话日志事件。' },
      { evidence: association('log'), text: '实例窗口外的后续行为只计入「关联行为」，不并入实例。' },
      { evidence: missing('unobservable'), text: '模型是否读完技能内容、是否据此改变做法，日志不可观察。' },
    ],
  }
}

export function buildInstanceView(
  manifest: TelemetryManifest | null | undefined,
  recordsById: RecordLookup | Map<string, SessionFactRecord>,
  sessionId: string,
  instanceId: string,
) {
  const record = recordsById.get(sessionId)
  if (!record) throw new ApiError(404, 'not_found', `未知会话：${sessionId}`)
  const instance = (record.instances ?? []).find(item => item.id === instanceId)
  if (!instance) throw new ApiError(404, 'not_found', `未知实例：${instanceId}`)
  const summary = (manifest?.sessions ?? []).find(row => row.id === sessionId) ?? null
  const coverage = record?.capture?.coverage ?? null
  const captured = Boolean(coverage)
  const instCov = coverageForInstance(coverage, instance)
  const cwd = record.session?.cwd ?? ''

  const isCaptureOnly = (instance as { tier?: string }).tier === 'capture'
  const logFileName = 'session.v4.jsonl.zstd'
  const triggerEvidence = isCaptureOnly ? fact('capture') : fact('log')
  const loadEvidence = instance.load?.tier === 'capture' ? fact('capture') : fact('log')

  const sourceOf = instance.load?.source ?? (instance.load?.path ? deriveSource(instance.load.path, cwd) : null)
  const providerOf = instance.load?.provider ?? null
  const sourceEvidence = instance.load?.source
    ? fact(instance.load?.tier === 'capture' ? 'capture' : 'log')
    : sourceOf ? inference('path') : missing('unavailable')

  const files = instance.impact?.files ?? []
  const winFrom = instance.impact?.window?.fromSeq ?? instance.trigger?.seq ?? 0
  const winTo = instance.impact?.window?.toSeq ?? null
  const workspaceInWindow = (record.workspace ?? []).filter(
    ws => ws.seq > winFrom && (winTo === null || ws.seq <= winTo),
  )
  const filesFromCapture = workspaceInWindow.length > 0 && workspaceInWindow.every(ws => (ws as { source?: string }).source === 'capture')
  const filesEvidence = files.length > 0
    ? association(filesFromCapture ? 'capture' : 'log')
    : coverageEvidence(instCov)
  const filesValue = files.length > 0
    ? files.join('、')
    : instCov === 'captured' ? '本次窗口内没有记录到文件改动' : instCov === 'not-captured' ? NOT_CAPTURED : UNAVAILABLE

  const planMode = instance.moment?.planMode
  const planValue = planMode == null ? (captured ? UNOBSERVABLE : NOT_CAPTURED) : planMode ? '开' : '关'
  const planEvidence = planMode == null ? (captured ? missing('unobservable') : missing('not-captured')) : triggerEvidence

  const callFile = isCaptureOnly ? `capture/${sessionId}.jsonl` : logFileName
  const resultFile = isCaptureOnly ? `capture/${sessionId}.jsonl` : logFileName

  return {
    session: { id: sessionId, title: summary?.title ?? record.session?.title ?? null, project: summary?.project ?? null },
    instance,
    catalogEvidence: catalogEvidence(instance.catalog),
    capture: { coverage, instanceCoverage: instCov, evidence: coverageEvidence(instCov) },
    captured,
    notice: captureNotice(captured),
    sentences: instanceSentences(instance),
    sections: [
      {
        key: 'trigger',
        title: '触发',
        evidence: triggerEvidence,
        rows: [
          { key: '技能', value: instance.skill, evidence: triggerEvidence },
          { key: '调用方式', value: instance.trigger?.kind === 'user' ? '用户显式调用（/name）' : '模型工具调用', evidence: triggerEvidence },
          { key: '调用事件', value: `#${num(instance.trigger?.seq)}`, evidence: triggerEvidence },
          { key: '参数', value: instance.trigger?.args ?? UNAVAILABLE, evidence: instance.trigger?.args ? triggerEvidence : missing('unavailable') },
          { key: '调用时目录', value: catalogValue(instance.catalog), evidence: catalogEvidence(instance.catalog) },
        ],
      },
      {
        key: 'load',
        title: '加载',
        evidence: loadEvidence,
        rows: [
          { key: '结果事件', value: instance.load?.resultSeq == null ? '未完成（没有结果事件）' : `#${instance.load.resultSeq}`, evidence: loadEvidence },
          { key: '状态', value: instance.load?.ok == null ? '未完成' : instance.load.ok ? '成功' : '失败', evidence: loadEvidence },
          { key: '注入字符', value: instance.load?.chars == null ? UNAVAILABLE : String(instance.load.chars), evidence: instance.load?.chars == null ? missing('unavailable') : loadEvidence },
          { key: '耗时', value: instance.load?.ms == null ? UNAVAILABLE : `${instance.load.ms} 毫秒`, evidence: instance.load?.ms == null ? missing('unavailable') : loadEvidence },
          { key: '内容哈希', value: instance.load?.contentHash ?? UNAVAILABLE, evidence: instance.load?.contentHash ? loadEvidence : missing('unavailable') },
          { key: '来源', value: sourceOf ? `${sourceOf}${providerOf ? ` / ${providerOf}` : ''}` : UNAVAILABLE, evidence: sourceEvidence },
          { key: '路径', value: instance.load?.path ?? UNAVAILABLE, evidence: instance.load?.path ? loadEvidence : missing('unavailable') },
        ],
      },
      {
        key: 'moment',
        title: '当时',
        evidence: triggerEvidence,
        rows: [
          { key: '轮次', value: instance.moment?.turn == null ? UNAVAILABLE : `第 ${instance.moment.turn} 轮`, evidence: triggerEvidence },
          { key: '计划模式', value: planValue, evidence: planEvidence },
          { key: '待办', value: (instance.moment?.todos ?? []).map(todo => `${todo.content}（${todo.status}）`).join('；') || '无', evidence: triggerEvidence },
          { key: '前一条用户消息', value: instance.moment?.userText || UNAVAILABLE, evidence: instance.moment?.userText ? triggerEvidence : missing('unavailable') },
          { key: '前一条助手文本', value: instance.moment?.assistantText || UNAVAILABLE, evidence: instance.moment?.assistantText ? triggerEvidence : missing('unavailable') },
        ],
      },
      {
        key: 'impact',
        title: '后续',
        evidence: association('log'),
        rows: [
          {
            key: '下一条助手文本',
            value:
              instance.impact?.nextAssistantSeq == null
                ? '本轮结束前没有'
                : `${instance.impact?.assistantExcerpt || '（内容为空）'}（#${instance.impact.nextAssistantSeq}）`,
            evidence: instance.impact?.nextAssistantSeq == null ? missing('unavailable') : association('log'),
          },
          { key: '后续工具', value: toolSummary(instance.impact?.toolsAfter), evidence: association('log') },
          { key: '后续文件', value: filesValue, evidence: filesEvidence },
          { key: '跨轮续用工具', value: toolSummary(instance.impact?.carryOver), evidence: association('log') },
          { key: '被压缩', value: instance.impact?.compactedAt == null ? '否' : `是（#${instance.impact.compactedAt}）`, evidence: fact('log') },
        ],
      },
      {
        key: 'evidence',
        title: '证据链',
        evidence: triggerEvidence,
        rows: [
          { key: '调用事件', value: `${callFile}#seq=${num(instance.trigger?.seq)}`, evidence: triggerEvidence },
          { key: '结果事件', value: `${resultFile}#seq=${num(instance.load?.resultSeq)}`, evidence: loadEvidence },
          { key: '窗口', value: `${num(instance.impact?.window?.fromSeq)} → ${num(instance.impact?.window?.toSeq)}`, evidence: triggerEvidence },
          { key: '备注', value: (instance.notes ?? []).join('；') || '无', evidence: triggerEvidence },
        ],
      },
    ],
    evidence: [
      { evidence: fact('log'), text: '触发/结果事件与时间来自会话日志。' },
      {
        evidence: coverageEvidence(captured ? 'captured' : 'not-captured'),
        text: captured
          ? '本会话有旁路采集文件：来源、耗时与文件清单可取自采集行。'
          : '本会话没有旁路采集文件：只有旁路采集才能拿到的字段显示为「当时未采集」。',
      },
      { evidence: association('log'), text: '窗口内助手文本与工具调用只是同窗口内的时间相邻，不构成因果。' },
      { evidence: missing('unobservable'), text: '模型是否据此改变了做法，日志不可观察。' },
    ],
  }
}

export interface CompareQuery {
  splitAt?: string | number | null
  beforeFrom?: string | number | null
  beforeTo?: string | number | null
  afterFrom?: string | number | null
  afterTo?: string | number | null
  project?: string | null
  skill?: string | null
}

/** Deterministic before/after window comparison view. */
export function buildCompareView(
  manifest: TelemetryManifest | null | undefined,
  recordsById: RecordLookup | Map<string, SessionFactRecord>,
  query: CompareQuery = {},
) {
  const baseSessions = selectSessions(manifest, { project: query.project })
  const sorted = baseSessions
    .filter(row => row.createdAt != null)
    .slice()
    .sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0))

  const splitAt = parseTime(query.splitAt)
  let beforeRows: SessionSummaryRow[]
  let afterRows: SessionSummaryRow[]
  let beforeRange: [number | null, number | null] = [null, null]
  let afterRange: [number | null, number | null] = [null, null]

  if (query.beforeFrom || query.beforeTo || query.afterFrom || query.afterTo) {
    const bf = parseTime(query.beforeFrom)
    const bt = parseTime(query.beforeTo)
    const af = parseTime(query.afterFrom)
    const at = parseTime(query.afterTo)
    beforeRows = sorted.filter(r => (bf == null || (r.createdAt ?? 0) >= bf) && (bt == null || (r.createdAt ?? 0) <= bt))
    afterRows = sorted.filter(r => (af == null || (r.createdAt ?? 0) >= af) && (at == null || (r.createdAt ?? 0) <= at))
    beforeRange = [bf, bt]
    afterRange = [af, at]
  } else if (splitAt != null) {
    beforeRows = sorted.filter(r => (r.createdAt ?? 0) < splitAt)
    afterRows = sorted.filter(r => (r.createdAt ?? 0) >= splitAt)
    beforeRange = [beforeRows[0]?.createdAt ?? null, splitAt]
    afterRange = [splitAt, afterRows[afterRows.length - 1]?.createdAt ?? null]
  } else {
    // Default: split chronologically by median session
    const mid = Math.floor(sorted.length / 2)
    beforeRows = sorted.slice(0, mid)
    afterRows = sorted.slice(mid)
    beforeRange = [beforeRows[0]?.createdAt ?? null, beforeRows[beforeRows.length - 1]?.createdAt ?? null]
    afterRange = [afterRows[0]?.createdAt ?? null, afterRows[afterRows.length - 1]?.createdAt ?? null]
  }

  const beforeRecords = resolveRecords(recordsById, beforeRows.map(r => r.id))
  const afterRecords = resolveRecords(recordsById, afterRows.map(r => r.id))

  return compareSessionWindows(beforeRecords, afterRecords, {
    beforeLabel: 'Before',
    afterLabel: 'After',
    beforeRange,
    afterRange,
    skillName: query.skill ?? null,
  })
}
