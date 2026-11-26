/**
 * 记录装配：日志事实与采集事实合并、记录瘦身、采集覆盖区间。
 *
 * 这里回答两个问题：
 * 1. **这次采集覆盖到了哪些事件**——用实际采集行的 seq 区间推导，不再用会话级
 *    布尔值。会话中途才开始采集时，覆盖之前的实例只能标「当时未采集」。
 * 2. **日志与采集冲突时听谁的**——日志是原始事实，采集只在日志缺字段时补；
 *    内容哈希冲突时采用日志正文并记一条 note。
 *
 * @module lib/record
 */
import { SCHEMA_VERSION } from './config.js'
import { republishCount } from './catalog.js'

/**
 * 采集覆盖区间：全部采集行的 seq 范围与最早事件时间。
 *
 * `since` 取最早的真实事件时间（不是首次索引时间）：用户看到的「采集自 X」
 * 必须是事件发生的时刻。
 *
 * @param {object[]} rows 采集行
 * @returns {{fromSeq:number,toSeq:number,since:number|null}|null}
 */
export function captureCoverage(rows = []) {
  const seqs = rows.map(row => row.seq).filter(Number.isFinite)
  if (seqs.length === 0) return null
  const times = rows.map(row => row.time).filter(Number.isFinite)
  return {
    fromSeq: Math.min(...seqs),
    toSeq: Math.max(...seqs),
    since: times.length > 0 ? Math.min(...times) : null,
  }
}

/**
 * 某个实例是否落在采集覆盖内。
 *
 * - `not-captured`：触发发生在覆盖起点之前（那时插件还没在采集）。
 * - `unavailable`：窗口结束点超出覆盖终点（采集不完整，不能说「没记录到变化」）。
 * - `captured`：整段窗口都在覆盖内。
 *
 * @param {{fromSeq:number,toSeq:number}|null} coverage
 * @param {object} instance
 * @returns {'captured'|'not-captured'|'unavailable'}
 */
export function coverageForInstance(coverage, instance) {
  if (!coverage) return 'not-captured'
  const from = instance?.trigger?.seq
  const to = instance?.impact?.window?.toSeq ?? instance?.load?.resultSeq ?? from
  if (!Number.isFinite(from) || from < coverage.fromSeq) return 'not-captured'
  if (!Number.isFinite(to) || to > coverage.toSeq) return 'unavailable'
  return 'captured'
}

/** 只保留可展示/可统计的字段；正文（text/body）全部丢弃。 */
export function slimRecord(record, options = {}) {
  const estimate = options.estimateTokens
  const instances = (record.instances ?? []).map(instance => {
    const text = options.textOfInstance?.(instance) ?? ''
    let tokensEst = null
    if (typeof estimate === 'function' && text.length > 0) {
      try {
        const value = estimate(text)
        tokensEst = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : null
      } catch {
        tokensEst = null
      }
    }
    // 正文不在 slim 里，但字符数是直接记录：按同一口径的密度兜底估一次，
    // 这样清单里的 tokensAvg 不必恒为「不可获得」。
    if (tokensEst == null && typeof instance?.load?.chars === 'number' && instance.load.chars > 0) {
      tokensEst = Math.ceil(instance.load.chars / 4)
    }
    return { ...instance, load: { ...instance.load, tokensEst } }
  })

  return {
    schemaVersion: SCHEMA_VERSION,
    session: record.session,
    revision: record.revision,
    counts: record.counts,
    catalogs: record.catalogs,
    invocations: (record.invocations ?? []).map(({ text, ...rest }) => rest),
    loads: (record.loads ?? []).map(load => ({
      ...load,
      args: typeof load.args === 'string' && load.args.length > 400 ? `${load.args.slice(0, 400)}…` : load.args,
    })),
    results: (record.results ?? []).map(({ text, body, ...rest }) => rest),
    instances,
    timeline: record.timeline,
    turns: record.turns,
    blanks: record.blanks,
    // 阶段分类要读「末尾计划模式 / 末尾待办」，slim 时必须留下这两条线；
    // 只保留最后 50 次写入，单条待办正文截断到 120 字。
    plans: record.plans ?? [],
    todoWrites: (record.todoWrites ?? []).slice(-50).map(write => ({
      seq: write.seq,
      time: write.time,
      turn: write.turn,
      todos: (write.todos ?? []).map(todo => ({
        content: String(todo?.content ?? '').slice(0, 120),
        status: String(todo?.status ?? ''),
      })),
    })),
    compactions: record.compactions,
    workspace: record.workspace,
    assistant: record.assistant,
    modelSelections: record.modelSelections,
    titles: record.titles,
    users: record.users,
    firstUserText: record.firstUserText,
    lastUserText: record.lastUserText,
    tools: record.tools,
    // 采集覆盖按实际采集行的 seq 区间落盘；没有采集行就是 null（不是 false）。
    capture: record.capture ?? { coverage: null },
    unreadable: record.unreadable ?? null,
  }
}

function inferKind(body, call) {
  if (typeof call?.name !== 'string') return '?'
  return body?.name ?? call.name
}

/**
 * 采集行合并（§5.3）：
 * - 目录：日志优先，采集补缺（按 seq 去重）。
 * - 加载：采集补 provider/source/path/ms；哈希冲突时日志正文优先并记 note。
 * - 日志里完全没有的调用（日志被截断/换机）：用采集行补一条最小实例。
 */
export function mergeCapture(record, captureRows) {
  if (!Array.isArray(captureRows) || captureRows.length === 0) return record
  const notes = []
  const catalogsBySeq = new Map((record.catalogs ?? []).map(row => [row.seq, row]))
  const invocationsBySeq = new Map((record.invocations ?? []).map(row => [row.seq, row]))

  for (const row of captureRows) {
    if (row.t === 'catalog') {
      const existing = catalogsBySeq.get(row.seq)
      if (!existing) {
        catalogsBySeq.set(row.seq, {
          seq: row.seq,
          time: row.time,
          turn: row.turn ?? null,
          step: row.step ?? null,
          update: row.update === true,
          form: row.form ?? null,
          provider: row.provider ?? null,
          chars: row.chars ?? 0,
          entries: (row.entries ?? []).map(([name, description]) => ({ name, description })),
          hash: row.hash ?? null,
          from: 'capture',
        })
        notes.push(`采集补目录 #${row.seq}`)
      }
    } else if (row.t === 'invoke') {
      if (!invocationsBySeq.has(row.seq)) {
        invocationsBySeq.set(row.seq, {
          seq: row.seq,
          time: row.time,
          turn: row.turn ?? null,
          step: row.step ?? null,
          name: row.name,
          form: row.form ?? null,
          chars: row.chars ?? 0,
          contentHash: row.contentHash ?? null,
          from: 'capture',
        })
        notes.push(`采集补用户调用 #${row.seq}`)
      }
    }
  }

  record.catalogs = [...catalogsBySeq.values()].sort((a, b) => a.seq - b.seq)
  record.invocations = [...invocationsBySeq.values()].sort((a, b) => a.seq - b.seq)

  // 文件清单（`t:'files'`）：日志里只有 `workspace/changes` 的 `{turn}`，
  // 清单是采集器在事件到达时从宿主服务抄下来的。按 seq 去重合并进
  // `record.workspace`，这样实例窗口内的「后续文件」才有值。
  const workspaceBySeq = new Map((record.workspace ?? []).map(row => [row.seq, row]))
  for (const row of captureRows) {
    if (row.t !== 'files' || workspaceBySeq.has(row.seq)) continue
    const files = Array.isArray(row.files) ? row.files : []
    if (files.length === 0) continue
    workspaceBySeq.set(row.seq, {
      seq: row.seq,
      time: row.time,
      turn: row.turn ?? null,
      files: files.map(file => ({
        path: String(file?.path ?? ''),
        display: String(file?.display ?? file?.path ?? ''),
      })).filter(file => file.path.length > 0),
      total: row.total ?? files.length,
      added: row.added ?? null,
      deleted: row.deleted ?? null,
      from: 'capture',
    })
    notes.push(`采集补文件清单 #${row.seq}`)
  }
  record.workspace = [...workspaceBySeq.values()].sort((a, b) => a.seq - b.seq)

  const loadByCall = new Map()
  const resultByCall = new Map()
  for (const row of captureRows) {
    if (row.t === 'load' && row.callId) loadByCall.set(String(row.callId), row)
    if (row.t === 'result' && row.callId) resultByCall.set(String(row.callId), row)
  }

  const instances = record.instances ?? []
  for (const instance of instances) {
    const callId = instance?.trigger?.callId
    if (!callId) continue
    const load = loadByCall.get(String(callId))
    const result = resultByCall.get(String(callId))
    if (!load && !result) continue
    if (load) {
      instance.load = instance.load ?? {}
      instance.load.tier = 'capture'
      if (load.source) instance.load.source = load.source
      if (load.provider) instance.load.provider = load.provider
      if (load.path) instance.load.path = load.path
      if (load.resourceBase && !instance.load.resourceBase) instance.load.resourceBase = load.resourceBase
      if (load.planMode !== null && load.planMode !== undefined) instance.moment = { ...instance.moment, planMode: load.planMode }
      if (Array.isArray(load.todos) && load.todos.length > 0 && (instance.moment?.todos ?? []).length === 0) {
        instance.moment = { ...instance.moment, todos: load.todos.map(([content, status]) => ({ content, status })) }
      }
    }
    if (result) {
      instance.load = instance.load ?? {}
      if (instance.load.ms == null && typeof result.ms === 'number') instance.load.ms = result.ms
      if (instance.load.chars == null && typeof result.chars === 'number') {
        instance.load.chars = result.chars
        instance.load.tier = 'capture'
      }
      const logHash = instance.load.contentHash
      const captureHash = result.contentHash
      if (logHash && captureHash && logHash !== captureHash) {
        instance.notes = [...(instance.notes ?? []), '采集哈希与日志正文不一致，采用日志正文']
      } else if (!logHash && captureHash) {
        instance.load.contentHash = captureHash
        instance.load.tier = 'capture'
      }
      if (instance.load.ok == null && typeof result.ok === 'boolean') instance.load.ok = result.ok
    }
  }

  // 日志里没有的调用：用采集行补最小实例（防日志被截断）
  const knownCalls = new Set(instances.map(instance => String(instance?.trigger?.callId ?? '')))
  for (const [callId, load] of loadByCall) {
    if (knownCalls.has(callId)) continue
    const result = resultByCall.get(callId) ?? null
    instances.push({
      id: `i-${load.seq}`,
      skill: inferKind(null, load),
      trigger: {
        kind: 'model',
        callId,
        args: load.args ?? null,
        seq: load.seq,
        time: load.time ?? null,
        turn: load.turn ?? null,
        step: load.step ?? null,
        userSeq: null,
        assistantSeq: load.precedingAssistantSeq ?? null,
      },
      load: {
        seq: load.seq,
        resultSeq: result?.seq ?? null,
        ok: result ? result.ok !== false : null,
        error: result?.error ?? null,
        ms: result?.ms ?? null,
        chars: result?.chars ?? null,
        tokensEst: null,
        contentHash: result?.contentHash ?? null,
        version: result?.version ?? null,
        resourceBase: (load.resourceBase ?? result?.resourceBase ?? null),
        source: load.source ?? null,
        provider: load.provider ?? null,
        path: load.path ?? result?.path ?? null,
        emptyContent: result?.emptyContent === true,
        tier: 'capture',
      },
      moment: {
        turn: load.turn ?? null,
        step: load.step ?? null,
        planMode: load.planMode ?? null,
        todos: Array.isArray(load.todos) ? load.todos.map(([content, status]) => ({ content, status })) : [],
        userText: '',
        assistantText: '',
      },
      impact: { window: { fromSeq: load.seq, toSeq: null }, nextAssistantSeq: null, assistantExcerpt: '', assistantChars: 0, toolsAfter: [], files: [], carryOver: [], compactedAt: null },
      activity: 'pending',
      notes: ['仅采集记录（日志里没有这次调用）'],
      tier: 'capture',
    })
    notes.push(`采集补加载 #${load.seq}`)
  }
  record.instances = instances.sort((a, b) => (a.trigger?.seq ?? 0) - (b.trigger?.seq ?? 0))

  record.counts = {
    ...(record.counts ?? {}),
    catalogs: record.catalogs.length,
    // republish 按相邻目录哈希变化算，不按消息条数：整表替换但内容没变
    // 不是一次重发。采集补进来的目录行也走同一口径，否则一旦有采集行，
    // 这里就会把 parse.js 按哈希算出的结果覆盖成「带 update 的条数」。
    republish: republishCount(record.catalogs),
    catalogChars: record.catalogs.reduce((sum, row) => sum + (row.chars ?? 0), 0),
    loads: record.instances.filter(instance => instance.trigger?.kind !== 'user').length,
    userLoads: record.invocations.length,
    results: record.results?.length ?? 0,
    instances: record.instances.length,
  }
  record.notes = [...(record.notes ?? []), ...notes]
  return record
}
