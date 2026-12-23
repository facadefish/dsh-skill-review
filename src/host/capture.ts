/**
 * Non-blocking sidecar event capture (`ctx.on('session/event')`).
 * Appends compact summary lines to `<dataDir>/capture/<sessionId>.jsonl`
 * and notifies live SSE subscribers on skill-relevant events.
 */
import path from 'node:path'
import { extractContent, sha256, textOf } from '../core/text.ts'
import { joinSkillPath } from '../core/instances.ts'
import type { RegistrySnapshot } from './registry.ts'
import { appendLine, readdirSafe, readLines } from './fsx.ts'

const CAPTURE_VERSION = 1

export function captureFile(captureDir: string, sessionId: unknown): string {
  const safe = String(sessionId ?? 'unknown').replace(/[^A-Za-z0-9._-]/g, '_')
  return path.join(captureDir, `${safe}.jsonl`)
}

export interface LiveCaptureNotification {
  readonly sessionId: string
  readonly kind: string
  readonly seq: number
  readonly time: number | null
  readonly skill?: string
  readonly ok?: boolean
}

export interface CaptureOptions {
  captureDir: string
  enabled?: boolean
  maxLineBytes?: number
  registryProvider?: (cwd: string) => RegistrySnapshot | null
  workspaceProvider?: (sessionId: string, seq: number) => any
  onLiveEvent?: (event: LiveCaptureNotification) => void
  logger?: { warn?: (m: string) => void } | null
  now?: () => number
}

interface SessionCaptureState {
  sessionId: string
  chain: Promise<void>
  maxSeq: number
  lastAssistantSeq: number | null
  lastToolName: string | null
  planMode: boolean | null
  todos: Array<[string, string]>
  calls: Map<string, { time: number | null; turn: number | null; step: number | null }>
  registryHash: string | null
}

function toLine(
  state: SessionCaptureState,
  event: Record<string, any>,
  registryRow: { source?: string | null; provider?: string | null; path?: string | null; resourceBase?: unknown } | null,
  workspaceProvider?: (sessionId: string, seq: number) => any,
): Record<string, any> | null {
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
        ? source.entries.map((entry: any) => [String(entry?.name ?? ''), String(entry?.description ?? '')])
        : []
      return {
        ...base,
        t: 'catalog',
        update: source.update === true,
        form: source.form ?? null,
        provider: source.provider ?? null,
        chars: textOf(event.data).length,
        hash: sha256(entries.map(([name, description]: [string, string]) => `${name}\u0000${description}`).sort().join('\n')),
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
      registryHash: state.registryHash,
      source: registryRow?.source ?? null,
      provider: registryRow?.provider ?? null,
      path: registryRow?.path ?? null,
      resourceBase: registryRow?.resourceBase ?? null,
      planMode: state.planMode,
      todos: state.todos.slice(0, 20),
      precedingAssistantSeq: state.lastAssistantSeq,
      precedingTool: state.lastToolName,
    }
  }

  if (type === 'tool/result') {
    const data = event.data ?? {}
    const callId = data.message?.source?.callId ?? null
    const call = callId !== null ? state.calls.get(String(callId)) : undefined
    if (!call) return { ...base, t: 'event' }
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
      ms: typeof time === 'number' && typeof call.time === 'number' ? time - call.time : null,
      chars: text.length,
      contentHash: content.hash,
      version: content.version,
      resourceBase: content.resourceBase,
      path: content.resourceBase?.kind === 'directory' ? joinSkillPath(content.resourceBase.path) : null,
      emptyContent: content.body.length < 20,
    }
  }

  if (type === 'assistant/message') {
    state.lastAssistantSeq = seq
    return { ...base, t: 'event' }
  }
  if (type === 'plan/mode') {
    state.planMode = Boolean(event.data?.active)
    return { ...base, t: 'event' }
  }
  if (type === 'todo/write') {
    const todos = Array.isArray(event.data?.todos)
      ? event.data.todos.map((t: any): [string, string] => [String(t?.content ?? ''), String(t?.status ?? '')])
      : []
    state.todos = todos
    return { ...base, t: 'event' }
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
    let summary: any = null
    if (typeof workspaceProvider === 'function' && seq !== null) {
      try {
        summary = workspaceProvider(state.sessionId, seq)
      } catch {
        summary = null
      }
    }
    const rawFiles = Array.isArray(summary?.files)
      ? summary.files
      : Array.isArray(event.data?.files)
        ? event.data.files
        : []
    const files = rawFiles
      .map((file: any) =>
        typeof file === 'string'
          ? { path: file, display: file }
          : { path: String(file?.path ?? file?.display ?? ''), display: String(file?.display ?? file?.path ?? '') },
      )
      .filter((f: { path: string }) => f.path.length > 0)
    if (files.length === 0) return null
    return {
      ...base,
      t: 'files',
      files,
      total: typeof summary?.total === 'number' ? summary.total : files.length,
      added: summary?.added ?? null,
      deleted: summary?.deleted ?? null,
    }
  }
  return { ...base, t: 'event' }
}

export function createCapture(options: CaptureOptions) {
  const {
    captureDir,
    maxLineBytes = 64 * 1024,
    registryProvider = () => null,
    workspaceProvider,
    onLiveEvent,
    logger = null,
    now = () => Date.now(),
  } = options

  let enabled = options.enabled !== false
  let closed = false
  const sessions = new Map<string, SessionCaptureState>()
  const stats = {
    lines: 0,
    skipped: 0,
    oversize: 0,
    errors: 0,
    lastError: null as string | null,
    since: null as number | null,
    lastWriteAt: null as number | null,
  }

  function stateOf(sessionId: string): SessionCaptureState {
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

  function lookupRegistry(snapshot: RegistrySnapshot | null, rawArguments: unknown) {
    if (!snapshot || !Array.isArray(snapshot.rows)) return null
    let name: string | null = null
    try {
      const parsed = typeof rawArguments === 'string' ? JSON.parse(rawArguments) : rawArguments
      if (parsed && typeof (parsed as { name?: unknown }).name === 'string') name = (parsed as { name: string }).name
    } catch {
      return null
    }
    if (!name) return null
    return snapshot.byName?.get(name) ?? snapshot.rows.find(row => row.name === name) ?? null
  }

  function record(session: any, event: any): void {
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

    const cwd = String(session?.cwd ?? session?.header?.cwd ?? '')
    const snapshot = registryProvider(cwd)
    state.registryHash = snapshot?.hash ?? state.registryHash
    const registryRow =
      event?.type === 'tool/call' && event.data?.name === 'skill'
        ? lookupRegistry(snapshot, event.data.arguments)
        : null

    let line: Record<string, any> | null
    try {
      line = toLine(state, event, registryRow, workspaceProvider)
    } catch (err: any) {
      stats.errors += 1
      stats.lastError = String(err?.message ?? err)
      logger?.warn?.(`dsh-skill-review: capture line failed: ${stats.lastError}`)
      return
    }
    if (!line) return

    let text = JSON.stringify(line)
    const bytes = Buffer.byteLength(text, 'utf8')
    if (bytes > maxLineBytes) {
      stats.oversize += 1
      text = JSON.stringify({
        v: CAPTURE_VERSION,
        t: 'oversize',
        time: line.time,
        seq: line.seq,
        type: line.type,
        bytes,
        chars: line.chars ?? null,
      })
    }

    const file = captureFile(captureDir, sessionId)
    const capturedLine = line
    state.chain = state.chain
      .then(() => appendLine(file, text))
      .then(() => {
        stats.lines += 1
        if (stats.since == null) stats.since = typeof capturedLine.time === 'number' ? capturedLine.time : now()
        stats.lastWriteAt = now()
        if (onLiveEvent && capturedLine.t !== 'event') {
          try {
            onLiveEvent({
              sessionId,
              kind: String(capturedLine.t),
              seq,
              time: capturedLine.time ?? null,
              skill: typeof capturedLine.name === 'string' ? capturedLine.name : undefined,
              ok: typeof capturedLine.ok === 'boolean' ? capturedLine.ok : undefined,
            })
          } catch {
            // ignore live callback errors
          }
        }
      })
      .catch(err => {
        stats.errors += 1
        stats.lastError = String(err?.message ?? err)
        logger?.warn?.(`dsh-skill-review: capture write failed: ${stats.lastError}`)
      })
  }

  async function flush(): Promise<void> {
    await Promise.all([...sessions.values()].map(state => state.chain))
  }

  async function close(): Promise<void> {
    closed = true
    await flush()
  }

  function setEnabled(next: boolean): void {
    enabled = Boolean(next)
  }

  function status() {
    return { ...stats, enabled, sessions: sessions.size, closed }
  }

  return {
    record,
    flush,
    close,
    setEnabled,
    status,
    captureFile: (sessionId: string) => captureFile(captureDir, sessionId),
  }
}

export async function readCapture(captureDir: string, sessionId: string) {
  const file = captureFile(captureDir, sessionId)
  const read = await readLines(file)
  if (!read.ok) return { ok: false, rows: [] as Array<Record<string, any>>, badLines: 0, error: read.error, file }
  const rows: Array<Record<string, any>> = []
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

export async function listCaptured(dir: string): Promise<string[]> {
  const entries = await readdirSafe(dir)
  return entries
    .filter(entry => entry.isFile() && entry.name.endsWith('.jsonl'))
    .map(entry => entry.name.slice(0, -'.jsonl'.length))
}
