/**
 * 索引器（Host 侧，任务 2+3 的落盘部分）。
 *
 * 职责：读 `~/.dsh/sessions` 下的日志（只读）、合并自己的采集行、写
 * `manifest.json` 与 `sessions/<id>.json`。三个设计约束：
 *
 * 1. **不打开会话**：`sessionPersistence.open()` 会拿写所有权，索引器只
 *    `fs.stat` + 读文件字节。增量令牌就是 `mtimeMs + sizeBytes`。
 * 2. **不做大文件**：日志里的正文（一次 600KB+ 的 skill 内容）只保留长度、
 *    哈希、token 估算与摘录；正文留在原日志里，需要时按 seq 回查。
 * 3. **坏文件不拖垮全局**：单会话读失败记 `error`，清单里留空行并标
 *    `unreadable`，`/status` 计数。
 *
 * @module lib/indexer
 */
import fs from 'node:fs'
import path from 'node:path'
import { readSessionLog, listSessionLogs } from './logfile.js'
import { analyzeSession } from './parse.js'
import { buildManifest } from './metrics.js'
import { readCapture, listCaptured, captureFile } from './capture.js'
import { layout as makeLayout, SCHEMA_VERSION } from './config.js'
import { ensureDir, readJson, writeJsonAtomic, exists } from './fsx.js'

const SESSION_FILE_LIMIT = 400

/**
 * 会话 id → 文件名。会话 id 正常只含字母数字与连字符，但索引器不接受外部
 * 输入进路径：任何不认识的字符都换成 `_`，防止 `../` 之类的穿越。
 */
export function safeId(id) {
  return String(id ?? 'unknown').replace(/[^A-Za-z0-9._-]/g, '_')
}

export function sessionFile(layout, id) {
  return path.join(layout.sessions, `${safeId(id)}.json`)
}

/** 只保留可展示/可统计的字段；正文（text/body）全部丢弃。 */
export function slimRecord(record, options = {}) {
  const captured = Boolean(options.captured)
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
    captured,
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
    republish: record.catalogs.filter(row => row.update === true).length,
    catalogChars: record.catalogs.reduce((sum, row) => sum + (row.chars ?? 0), 0),
    modelLoads: record.instances.filter(instance => instance.trigger?.kind !== 'user').length,
    userLoads: record.invocations.length,
    results: record.results?.length ?? 0,
    instances: record.instances.length,
  }
  record.notes = [...(record.notes ?? []), ...notes]
  return record
}

/** 统计「目录里出现过」→「触发过」的交叉（概览的未触发列表）。 */
export function untriggeredSkills(manifest) {
  return (manifest?.skills ?? [])
    .filter(row => row.exposures > 0 && row.sessions === 0)
    .map(row => ({ name: row.name, exposures: row.exposures, description: row.description, source: row.source }))
}

/**
 * @param {object} options
 * @param {string} options.dataDir
 * @param {string} options.sessionsRoot
 * @param {object} [options.logger]
 * @param {() => (object|null)} [options.registryProvider]
 * @param {(text: string) => number|null} [options.estimateTokens]
 * @param {() => number} [options.now]
 */
export function createIndexer(options) {
  const {
    dataDir,
    sessionsRoot,
    logger = null,
    registryProvider = () => null,
    estimateTokens = null,
    now = () => Date.now(),
  } = options
  const layout = makeLayout(dataDir)

  let meta = null
  let manifest = null
  let job = null
  let running = null
  let cancelRequested = false
  let captureSince = null
  let ready = false
  let lastError = null
  const sessionCache = new Map()

  // 小 LRU：一次刷新里会「先写会话文件、下一次再读回」，没有缓存就要把
  // 同一个 JSON 读两遍；32 份足够覆盖通常一批的变化量，又不会撑住内存。
  function remember(id, value) {
    sessionCache.delete(id)
    sessionCache.set(id, value)
    while (sessionCache.size > 32) sessionCache.delete(sessionCache.keys().next().value)
  }

  function readMeta() {
    const read = readJson(layout.meta, null)
    if (read.ok && read.value && read.value.schemaVersion === SCHEMA_VERSION) {
      meta = read.value
      captureSince = meta.captureSince ?? null
      return meta
    }
    meta = { schemaVersion: SCHEMA_VERSION, builtAt: null, captureSince: null, sessions: {} }
    return meta
  }

  function readManifest() {
    const read = readJson(layout.manifest, null)
    if (read.ok && read.value && read.value.schemaVersion === SCHEMA_VERSION) {
      manifest = read.value
      ready = true
      return manifest
    }
    manifest = null
    ready = false
    return null
  }

  /** 启动时读盘：有清单就直接可用，避免每次重启全量重建。 */
  function load() {
    ensureDir(layout.root)
    ensureDir(layout.sessions)
    ensureDir(layout.capture)
    readMeta()
    readManifest()
    return { ready, manifest, meta }
  }

  /**
   * 给 /status 用。`indexed` 是清单里的会话数，`job` 是当前/上一次任务：
   * 前端据此区分「正在建立索引」（503）和「索引为空」——两者都返回 0 行，
   * 但含义完全不同，不能混成同一个空状态。
   */
  function status() {
    return {
      schemaVersion: SCHEMA_VERSION,
      state: running ? 'indexing' : ready ? 'ready' : 'empty',
      ready,
      builtAt: manifest?.builtAt ?? meta?.builtAt ?? null,
      captureSince,
      sessionsRoot,
      dataDir,
      indexed: manifest?.sessions?.length ?? 0,
      skills: manifest?.skills?.length ?? 0,
      totals: manifest?.totals ?? null,
      job,
      lastError,
    }
  }

  function startJob(mode) {
    if (running) return job
    cancelRequested = false
    job = {
      id: `job-${now().toString(36)}`,
      mode,
      state: 'running',
      done: 0,
      total: 0,
      current: null,
      startedAt: now(),
      finishedAt: null,
      error: null,
    }
    running = runJob(mode).catch(err => {
      lastError = String(err?.message ?? err)
      logger?.warn?.(`dsh-skill-insight: index failed: ${lastError}`)
      if (job) {
        job.state = 'error'
        job.error = lastError
        job.finishedAt = now()
      }
    }).finally(() => {
      running = null
    })
    return job
  }

  /**
   * 一次索引任务的完整流程。几个容易踩的点：
   * - 只取最近 `maxSessions` 份日志（按目录排序后切片）：更老的日志在
   *   `$DSH_HOME/sessions` 里仍可查，但不参与本次清单，避免无上限增长；
   * - 单份日志读失败不中止：写一条 `unreadable` 空记录，清单里照样占位，
   *   `/status` 能看到它，页面显示「日志不可读」而不是把它当不存在；
   * - 每份会话文件与最终的 manifest/meta 都原子写（临时文件 + rename），
   *   中途崩溃不会留下半截 JSON。
   */
  async function runJob(mode) {
    const full = mode === 'full'
    if (captureSince === null) captureSince = now()
    const logs = listSessionLogs(sessionsRoot)
    const budget = logs.slice(-(options.maxSessions ?? 5000))
    const prior = full ? {} : (meta?.sessions ?? {})
    const capturedIds = new Set(await listCaptured(layout.capture))
    const registry = registryProvider()
    const records = []
    const nextMeta = { schemaVersion: SCHEMA_VERSION, builtAt: now(), captureSince, sessions: {} }
    job.total = budget.length

    for (const log of budget) {
      if (cancelRequested) break
      if (job) job.current = log.dir.split(/[\\/]/).pop() ?? null
      const id = path.basename(log.dir)
      // 增量签名必须把采集文件也算进去：会话日志没变、但采集旁路又追了新行时，
      // 这次刷新仍然要重算（否则采集独有的调用永远进不了索引）。
      const signature = `${Math.round(log.mtimeMs)}:${log.sizeBytes}|${captureSignature(id)}`
      const unchanged = !full
        && prior[id]?.signature === signature
        && exists(sessionFile(layout, id))
      if (unchanged) {
        const cached = readSessionFile(id)
        if (cached.ok) {
          records.push(cached.value)
          nextMeta.sessions[id] = { signature, mtimeMs: log.mtimeMs, sizeBytes: log.sizeBytes }
          if (job) job.done += 1
          continue
        }
      }

      const read = readSessionLog(log.file)
      let record
      if (read.error) {
        record = {
          schemaVersion: SCHEMA_VERSION,
          session: { id, title: null, cwd: '', project: '未命名项目', createdAt: null, origin: null, parent: null, depth: 0 },
          revision: { mtimeMs: log.mtimeMs, sizeBytes: log.sizeBytes },
          counts: { events: 0, turns: 0, steps: 0, catalogs: 0, republish: 0, catalogChars: 0, modelLoads: 0, userLoads: 0, failures: 0, results: 0, instances: 0 },
          catalogs: [], invocations: [], loads: [], results: [], instances: [], timeline: [], turns: [], blanks: [], compactions: [], workspace: [], assistant: [], modelSelections: [], titles: [], users: [], tools: {},
          unreadable: read.error,
        }
      } else {
        record = analyzeSession(read.header, read.events, { mtimeMs: log.mtimeMs, sizeBytes: log.sizeBytes })
      }

      const capture = await readCapture(layout.capture, id)
      if (capture.ok && capture.rows.length > 0) {
        record = mergeCapture(record, capture.rows)
        if (capture.badLines > 0) logger?.warn?.(`dsh-skill-insight: ${id} 采集坏行 ${capture.badLines}`)
      }

      const slim = slimRecord(record, {
        captured: capturedIds.has(safeId(id)) || capturedIds.has(id),
        estimateTokens,
      })
      slim.session = { ...slim.session, project: slim.session.project ?? '未命名项目' }
      await writeJsonAtomic(sessionFile(layout, id), slim)
      records.push(slim)
      nextMeta.sessions[id] = { signature, mtimeMs: log.mtimeMs, sizeBytes: log.sizeBytes }
      if (job) job.done += 1
    }

    const built = buildManifest(records, {
      builtAt: nextMeta.builtAt,
      captureSince,
      registry,
      capturedIds,
    })
    await writeJsonAtomic(layout.manifest, built)
    nextMeta.captureSince = captureSince
    await writeJsonAtomic(layout.meta, nextMeta)
    meta = nextMeta
    manifest = built
    ready = true
    if (job) {
      job.state = cancelRequested ? 'cancelled' : 'done'
      job.finishedAt = now()
      job.current = null
    }
    logger?.info?.(`dsh-skill-insight: indexed ${records.length} sessions, ${built.skills.length} skills`)
    return job
  }

  /** 采集文件的大小/改动时间，拼进增量签名；没有采集文件就是 `0:0`。 */
  function captureSignature(id) {
    try {
      const stat = fs.statSync(captureFile(layout.capture, id))
      return `${Math.round(stat.mtimeMs)}:${stat.size}`
    } catch {
      return '0:0'
    }
  }

  /** 会话文件缓存：键是 id，值是 {value, mtimeMs}。 */
  function readSessionFile(id) {
    const file = sessionFile(layout, id)
    try {
      const stat = fs.statSync(file)
      const cached = sessionCache.get(id)
      if (cached && cached.mtimeMs === stat.mtimeMs) return { ok: true, value: cached.value, error: null }
      const read = readJson(file, null)
      if (!read.ok) return { ok: false, value: null, error: read.error ?? 'missing' }
      remember(id, { value: read.value, mtimeMs: stat.mtimeMs })
      return { ok: true, value: read.value, error: null }
    } catch (err) {
      return { ok: false, value: null, error: String(err?.message ?? err) }
    }
  }

  function getSession(id) {
    const read = readSessionFile(safeId(id))
    return read.ok ? read.value : null
  }

  function getInstance(sessionId, instanceId) {
    const record = getSession(sessionId)
    if (!record) return null
    return (record.instances ?? []).find(instance => instance.id === instanceId) ?? null
  }

  function refresh(mode = 'incremental') {
    const current = startJob(mode === 'full' ? 'full' : 'incremental')
    return current
  }

  async function waitForIdle() {
    await running
  }

  function cancel() {
    cancelRequested = true
  }

  function jobView(id) {
    if (!job) return null
    if (id && job.id !== id) return null
    return { ...job }
  }

  function listSessionSummaries() {
    return manifest?.sessions ?? []
  }

  return {
    layout,
    load,
    refresh,
    cancel,
    status,
    jobView,
    getManifest: () => manifest,
    getSession,
    getInstance,
    listSessionSummaries,
    readCapture: id => readCapture(layout.capture, id),
    setCaptureSince: value => { captureSince = value },
    waitForIdle,
    captureFileFor: id => captureFile(layout.capture, id),
    isReady: () => ready,
  }
}