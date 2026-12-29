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
import {
  MIN_EXPOSURE_SESSIONS_FOR_REVIEW,
  compareSkillDisposition,
} from './recommendations.ts'
import { deriveSource } from './parse.ts'
import { coverageForInstance } from './record.ts'
import {
  NOT_CAPTURED,
  UNAVAILABLE,
  UNOBSERVABLE,
  captureNotice,
  instanceSentences,
  num,
  profileSummary,
  sessionSummary,
} from './summarize.ts'
import { parseTime } from './time-bucket.ts'

export interface ViewQuery {
  from?: string | number | null
  to?: string | number | null
  project?: string | null
  source?: string | null
  disposition?: string | null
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

function registryFromManifest(manifest: TelemetryManifest | null | undefined) {
  const rows = (manifest?.skills ?? [])
    .filter(row => row.registered)
    .map(row => ({ name: row.name, description: row.description, source: row.source, provider: row.provider }))
  return rows.length > 0 ? { hash: manifest?.registryHash ?? null, rows } : null
}

export function buildOverview(
  manifest: TelemetryManifest | null | undefined,
  recordsById: RecordLookup | Map<string, SessionFactRecord>,
  query: ViewQuery = {},
) {
  const filtered = hasSessionFilter(query)
  const selected = selectSessions(manifest, query)
  const records = filtered ? resolveRecords(recordsById, selected.map(row => row.id)) : null
  const skills = filtered
    ? skillAggregates(records ?? [], { registry: registryFromManifest(manifest) })
    : (manifest?.skills ?? [])
  const counts = { keep: 0, repair: 0, review: 0, observe: 0, unexposed: 0 }
  for (const row of skills) counts[row.advice.disposition] += 1
  const queue = (disposition: keyof typeof counts, limit = 30) =>
    skills.filter(row => row.advice.disposition === disposition).sort(compareSkillDisposition).slice(0, limit)

  return {
    filters: {
      from: query.from ?? null,
      to: query.to ?? null,
      project: query.project ?? null,
      excludeSubagents: Boolean(query.excludeSubagents === '1' || query.excludeSubagents === true),
    },
    summary: {
      skills: skills.length,
      registered: skills.filter(row => row.registered).length,
      counts,
      reviewCatalogChars: skills
        .filter(row => row.advice.disposition === 'review')
        .reduce((sum, row) => sum + row.catalogChars, 0),
    },
    queues: {
      review: queue('review'),
      repair: queue('repair'),
      keep: queue('keep', 12),
      unexposed: queue('unexposed'),
    },
    rules: { minExposureSessions: MIN_EXPOSURE_SESSIONS_FOR_REVIEW },
    projects: [...new Set((manifest?.sessions ?? []).map(row => row.project))].sort(),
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
    ? skillAggregates(recordsFor(manifest, recordsById, { ...query, q: null }).records, { registry: registryFromManifest(manifest) })
    : (manifest?.skills ?? []).slice()
  if (query.disposition) {
    rows = rows.filter(row => row.advice.disposition === query.disposition)
  }
  if (query.source) {
    rows = rows.filter(row => row.source === query.source || row.sources.includes(String(query.source)))
  }
  if (query.q) {
    const needle = String(query.q).toLowerCase()
    rows = rows.filter(
      row => `${row.name} ${row.description} ${row.source ?? ''}`.toLowerCase().includes(needle),
    )
  }
  const sortKey = String(query.sort ?? 'action')
  rows = rows.slice().sort((a, b) => {
    if (sortKey === 'exposures') return b.exposures - a.exposures || compareSkillDisposition(a, b)
    if (sortKey === 'sessions') return b.sessions - a.sessions || compareSkillDisposition(a, b)
    if (sortKey === 'failures') return b.failures - a.failures || compareSkillDisposition(a, b)
    if (sortKey === 'catalogChars') return b.catalogChars - a.catalogChars || compareSkillDisposition(a, b)
    if (sortKey === 'loads') return b.loads - a.loads || compareSkillDisposition(a, b)
    if (sortKey === 'name') return a.name.localeCompare(b.name)
    return compareSkillDisposition(a, b)
  })
  return {
    rows,
    total: rows.length,
    builtAt: manifest?.builtAt ?? null,
    rules: { minExposureSessions: MIN_EXPOSURE_SESSIONS_FOR_REVIEW },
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
  const all = skillAggregates(records, { registry: registryFromManifest(manifest) })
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

  const revisions = skillRevisionHistory(records, name)
  const failureReasons = [...failureReasonCounts.entries()]
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count)

  return {
    row,
    sessions,
    instances,
    revisions,
    failureReasons,
    rules: { minExposureSessions: MIN_EXPOSURE_SESSIONS_FOR_REVIEW },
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
