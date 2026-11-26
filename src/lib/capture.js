/**
 * 采集器（Host 侧，任务 1）。
 *
 * 旁路监听 `session/event`，把「和 skill 有关的那一小片事实」逐行追加到
 * `<dataDir>/capture/<sessionId>.jsonl`。三条硬规矩：
 *
 * 1. **绝不阻塞会话**：监听器只把行推入本会话队列，`void` 掉写入 Promise；
 *    落盘失败只记日志，不抛回事件总线。
 * 2. **绝不写会话日志、不造事件类型**：只读 `(session, event)`，只写自己的
 *    文件；行里的 `type` 照抄事件类型，方便对照。
 * 3. **可去重**：每个会话维护单调 `seq` 水位，重复投递/重放直接丢弃。
 *
 * 行结构：`{v:1, t, time, seq, type, ...}`，`t` 是细节种类
 * （catalog/invoke/load/result/compact/files/event/oversize）。`摘要` 级信息
 * （hash/chars/ok/ms/名字/路径）就是全部——**正文不落盘**。
 *
 * 有一类信息**只存在于宿主内存、会话日志里没有**：`workspace/changes`
 * 事件体只写 `{turn}`，文件清单在 recorder 的 records 里，要通过
 * `ctx.workspaceChanges.summary(sessionId, seq)` 才能取到。所以采集器多接
 * 一个 `workspaceProvider`，在事件到达的那一刻把清单抄进 `t:'files'` 行。
 * 这是「装了插件以后才有、历史会话补不回来」的典型字段——展示层必须
 * 对历史会话明说，而不是假装它不可获得。
 *
 * @module lib/capture
 */
import path from 'node:path'
import { appendLine, readLines, readdirSafe } from './fsx.js'
import { extractContent, textOf } from './parse.js'
import { sha256 } from './registry.js'

const CAPTURE_VERSION = 1

export function captureFile(captureDir, sessionId) {
  const safe = String(sessionId ?? 'unknown').replace(/[^A-Za-z0-9._-]/g, '_')
  return path.join(captureDir, `${safe}.jsonl`)
}

/**
 * 把一条事件压成一行；返回 null 表示这条不值得记。
 *
 * 注意：`t:'event'` 是「非 skill 事件的原始轨迹行」，它不参与索引合并，
 * 但保留它有两个用处：日志被截断/换机时能看出会话当时在做什么；排查
 * 「为什么这次加载没有后续行为」时能对齐工具序列。它只含工具名与序号，
 * 不含任何正文，体积约 1MB/千步会话。
 */
function toLine(state, event, registryRow, workspaceProvider) {
  const type = event?.type
  const time = typeof event?.time === 'number' ? event.time : null
  const seq = typeof event?.seq === 'number' ? event.seq : null
  const turn = event?.data?.turn ?? null
  const step = event?.data?.step ?? null
  const base = { v: CAPTURE_VERSION, time, seq, type, turn, step }

  if (type === 'user/message') {
    const source = event.data?.source
    if (source?.kind === 'skill-catalog') {
      const entries = Array.isArray(source.entries)
        ? source.entries.map(entry => [String(entry?.name ?? ''), String(entry?.description ?? '')])
        : []
      return {
        ...base,
        t: 'catalog',
        update: source.update === true,
        form: source.form ?? null,
        provider: source.provider ?? null,
        chars: textOf(event.data).length,
        hash: sha256(entries.map(([name, description]) => `${name}\u0000${description}`).sort().join('\n')),
        entries,
      }
    }
    if (source?.kind === 'skill-invocation') {
      const content = extractContent(textOf(event.data))
      return {
        ...base,
        t: 'invoke',
        name: String(source.name ?? '?'),
        form: source.form ?? null,
        chars: content.chars,
        contentHash: content.hash,
        resourceBase: content.resourceBase,
        version: content.version,
      }
    }
    return { ...base, t: 'event' }
  }

  if (type === 'tool/call') {
    const data = event.data ?? {}
    if (data.name !== 'skill') {
      state.lastToolName = typeof data.name === 'string' ? data.name : state.lastToolName
      return { ...base, t: 'event', tool: typeof data.name === 'string' ? data.name : null }
    }
    const raw = typeof data.arguments === 'string' ? data.arguments : JSON.stringify(data.arguments ?? {})
    let name = '?'
    try {
      const parsed = typeof data.arguments === 'string' ? JSON.parse(data.arguments) : data.arguments
      if (parsed && typeof parsed.name === 'string') name = parsed.name
      else if (typeof parsed === 'string') name = parsed
    } catch {
      name = raw
    }
    state.calls.set(String(data.callId ?? ''), { time, turn, step })
    return {
      ...base,
      t: 'load',
      callId: data.callId ?? null,
      name,
      args: raw.length > 4000 ? `${raw.slice(0, 4000)}…` : raw,
      registryHash: state.registryHash ?? null,
      provider: registryRow?.provider ?? null,
      source: registryRow?.source ?? null,
      path: registryRow?.path ?? null,
      resourceBase: registryRow?.resourceBase ?? null,
      planMode: state.planMode,
      todos: state.todos.slice(0, 24),
      precedingAssistantSeq: state.lastAssistantSeq,
    }
  }

  if (type === 'tool/result') {
    const data = event.data ?? {}
    const callId = data.message?.source?.callId ?? null
    const call = callId === null ? null : state.calls.get(String(callId))
    if (!call) return { ...base, t: 'event', tool: state.lastToolName ?? null }
    const text = textOf(data.message)
    const content = extractContent(text)
    const error = data.error === undefined ? null : {
      name: data.error?.name ?? null,
      code: data.error?.code ?? null,
      reason: String(data.error?.reason ?? data.error?.message ?? data.error ?? ''),
    }
    return {
      ...base,
      t: 'result',
      callId,
      ok: !error,
      error,
      ms: time != null && call.time != null ? time - call.time : null,
      chars: text.length,
      contentHash: content.hash,
      emptyContent: content.body.length < 20,
      resourceBase: content.resourceBase,
      version: content.version,
      path: content.resourceBase?.kind === 'directory'
        ? (/\.(md|markdown)$/i.test(content.resourceBase.path)
            ? content.resourceBase.path
            : `${content.resourceBase.path.replace(/[\\/]+$/, '')}/SKILL.md`)
        : null,
    }
  }

  if (type === 'assistant/message') {
    // 真日志把渲染文本放在 `data.message.content[]`；`data` 直挂文本是旧形态兜底。
    const text = textOf(event.data?.message ?? event.data)
    if (text.trim().length > 0) state.lastAssistantSeq = seq
    return { ...base, t: 'event', chars: text.length }
  }

  if (type === 'plan/mode') {
    state.planMode = Boolean(event.data?.active)
    return { ...base, t: 'event', active: state.planMode }
  }

  if (type === 'todo/write') {
    state.todos = Array.isArray(event.data?.todos)
      ? event.data.todos.map(todo => [String(todo?.content ?? ''), String(todo?.status ?? '')])
      : []
    return { ...base, t: 'event', count: state.todos.length }
  }

  if (type === 'compaction/summary' || type === 'compaction/prune') {
    return {
      ...base,
      t: 'compact',
      kind: type === 'compaction/summary' ? 'summary' : 'prune',
      shadowed: Array.isArray(event.data?.shadowedSeqs) ? event.data.shadowedSeqs : [],
      shadowedTokens: event.data?.shadowedTokenCount ?? null,
    }
  }

  if (type === 'workspace/changes') {
    // 事件体只有 `{turn}`，文件清单在宿主内存里。取到就抄下来（这是装插件
    // 之后才有的信息）；取不到（宿主服务缺席/记录已被回收）就返回 null，
    // 不写空行——空行会让「没有变化」和「取不到」混为一谈。
    const summary = typeof workspaceProvider === 'function'
      ? workspaceProvider(state.sessionId, seq)
      : null
    const files = Array.isArray(summary?.files) ? summary.files : []
    if (files.length === 0) return null
    return {
      ...base,
      t: 'files',
      total: typeof summary.total === 'number' ? summary.total : files.length,
      added: typeof summary.added === 'number' ? summary.added : null,
      deleted: typeof summary.deleted === 'number' ? summary.deleted : null,
      files: files.slice(0, 200).map(file => ({
        path: String(file?.path ?? ''),
        display: String(file?.display ?? file?.path ?? ''),
        added: typeof file?.added === 'number' ? file.added : null,
        deleted: typeof file?.deleted === 'number' ? file.deleted : null,
      })),
    }
  }

  return { ...base, t: 'event' }
}

/**
 * @param {object} options
 * @param {string} options.captureDir `<dataDir>/capture`
 * @param {boolean} [options.enabled]
 * @param {object} [options.logger]
 * @param {number} [options.maxLineBytes]
 * @param {() => (object|null)} [options.registryProvider]
 * @param {() => number} [options.now]
 */
export function createCapture(options) {
  const {
    captureDir,
    enabled = true,
    logger = null,
    maxLineBytes = 512 * 1024,
    registryProvider = () => null,
    // 只有宿主有 ctx.workspaceChanges 时才有值；缺席时文件清单不采集。
    workspaceProvider = null,
    now = () => Date.now(),
  } = options ?? {}

  const sessions = new Map()
  const stats = {
    enabled,
    lines: 0,
    errors: 0,
    skipped: 0,
    oversize: 0,
    since: null,
    lastWriteAt: null,
    lastError: null,
  }
  let closed = false

  function stateOf(sessionId) {
    let state = sessions.get(sessionId)
    if (!state) {
      state = {
        sessionId,
        chain: Promise.resolve(),
        maxSeq: -1,
        lastAssistantSeq: null,
        lastToolName: null,
        planMode: null,
        todos: [],
        calls: new Map(),
        registryHash: null,
      }
      sessions.set(sessionId, state)
    }
    return state
  }

  /**
   * 事件入口。同步返回，写入在内部排队。
   * @param {{id?: string, header?: object}} session
   * @param {object} event
   */
  function record(session, event) {
    if (!enabled || closed) return
    const sessionId = String(session?.id ?? session?.header?.id ?? 'unknown')
    if (!event || event.type === 'session') return
    const seq = typeof event.seq === 'number' ? event.seq : null
    if (seq === null) return
    const state = stateOf(sessionId)
    if (seq <= state.maxSeq) {
      stats.skipped += 1
      return
    }
    state.maxSeq = seq

    // 注册表是「按 cwd 合并」的视图（0.2.2 起有 agent preset 层）：同一个技能
    // 在不同项目里可能是不同文件，必须带 cwd 取快照，否则来源会串。
    const cwd = String(session?.cwd ?? session?.header?.cwd ?? '')
    const snapshot = registryProvider(cwd)
    state.registryHash = snapshot?.hash ?? state.registryHash
    const registryRow = event?.type === 'tool/call' && event.data?.name === 'skill'
      ? lookupRegistry(snapshot, event.data.arguments)
      : null

    let line
    try {
      line = toLine(state, event, registryRow, workspaceProvider)
    } catch (err) {
      stats.errors += 1
      stats.lastError = String(err?.message ?? err)
      logger?.warn?.(`dsh-skill-review: capture line failed: ${stats.lastError}`)
      return
    }
    if (!line) return

    let text = JSON.stringify(line)
    if (text.length > maxLineBytes) {
      stats.oversize += 1
      text = JSON.stringify({ v: CAPTURE_VERSION, t: 'oversize', time: line.time, seq: line.seq, type: line.type, bytes: text.length, chars: line.chars ?? null })
    }

    const file = captureFile(captureDir, sessionId)
    state.chain = state.chain
      .then(() => appendLine(file, text))
      .then(() => {
        stats.lines += 1
        if (stats.since == null) stats.since = typeof line.time === 'number' ? line.time : now()
        stats.lastWriteAt = now()
      })
      .catch(err => {
        stats.errors += 1
        stats.lastError = String(err?.message ?? err)
        logger?.warn?.(`dsh-skill-review: capture write failed: ${stats.lastError}`)
      })
  }

  function lookupRegistry(snapshot, rawArguments) {
    if (!snapshot || !Array.isArray(snapshot.rows)) return null
    let name = null
    try {
      const parsed = typeof rawArguments === 'string' ? JSON.parse(rawArguments) : rawArguments
      if (parsed && typeof parsed.name === 'string') name = parsed.name
    } catch {
      return null
    }
    if (!name) return null
    return snapshot.rows.find(row => row.name === name) ?? null
  }

  async function flush() {
    await Promise.all([...sessions.values()].map(state => state.chain))
  }

  async function close() {
    closed = true
    await flush()
  }

  function status() {
    return { ...stats, sessions: sessions.size, closed }
  }

  return { record, flush, close, status, captureFile: sessionId => captureFile(captureDir, sessionId) }
}

/**
 * 读回一个会话的采集行。坏行跳过并计数（§11.12），绝不让索引整体失败。
 * @param {string} captureDir
 * @param {string} sessionId
 */
export async function readCapture(captureDir, sessionId) {
  const file = captureFile(captureDir, sessionId)
  const read = await readLines(file)
  if (!read.ok) return { ok: false, rows: [], badLines: 0, error: read.error, file }
  const rows = []
  let badLines = 0
  for (const raw of read.lines) {
    if (!raw.trim()) continue
    try {
      const row = JSON.parse(raw)
      if (row && typeof row.seq === 'number') rows.push(row)
      else badLines += 1
    } catch {
      badLines += 1
    }
  }
  rows.sort((a, b) => a.seq - b.seq)
  return { ok: true, rows, badLines, error: null, file }
}

/** 采集目录里有哪些会话（文件名即会话 id 的安全形态）。 */
export async function listCaptured(dir) {
  const entries = await readdirSafe(dir)
  return entries
    .filter(entry => entry.isFile() && entry.name.endsWith('.jsonl'))
    .map(entry => entry.name.slice(0, -'.jsonl'.length))
}