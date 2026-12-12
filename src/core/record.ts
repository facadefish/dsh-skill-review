import {
  INDEX_SCHEMA_VERSION,
  type CaptureCoverage,
  type CatalogSnapshot,
  type SessionFactRecord,
  type SkillInstance,
  type WorkspaceChangeRecord,
} from '../schema/telemetry.ts'
import { catalogAt } from './catalog.ts'
import { countInstances } from './instances.ts'

export function captureCoverage(rows: readonly Record<string, any>[] = []): CaptureCoverage | null {
  const seqs = rows.map(row => row.seq).filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
  if (seqs.length === 0) return null
  const times = rows.map(row => row.time).filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
  return {
    fromSeq: Math.min(...seqs),
    toSeq: Math.max(...seqs),
    since: times.length > 0 ? Math.min(...times) : null,
  }
}

export function coverageForInstance(
  coverage: CaptureCoverage | null | undefined,
  instance: Partial<SkillInstance> | null | undefined,
): 'captured' | 'not-captured' | 'unavailable' {
  if (!coverage) return 'not-captured'
  const from = instance?.trigger?.seq
  const to = instance?.impact?.window?.toSeq ?? instance?.load?.resultSeq ?? from
  if (typeof from !== 'number' || !Number.isFinite(from) || from < coverage.fromSeq) return 'not-captured'
  if (typeof to !== 'number' || !Number.isFinite(to) || to > coverage.toSeq) return 'unavailable'
  return 'captured'
}

export interface SlimRecordOptions {
  estimateTokens?: ((text: string) => number | null) | null
  textOfInstance?: ((instance: SkillInstance) => string) | null
}

/** Drop raw instruction bodies & long args while preserving every metric & evidence field. */
export function slimRecord(record: SessionFactRecord, options: SlimRecordOptions = {}): SessionFactRecord {
  const estimate = options.estimateTokens
  const instances = (record.instances ?? []).map(instance => {
    const text = options.textOfInstance?.(instance) ?? ''
    let tokensEst: number | null = null
    if (typeof estimate === 'function' && text.length > 0) {
      try {
        const value = estimate(text)
        tokensEst = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : null
      } catch {
        tokensEst = null
      }
    }
    if (tokensEst == null && typeof instance?.load?.chars === 'number' && instance.load.chars > 0) {
      tokensEst = Math.ceil(instance.load.chars / 4)
    }
    return { ...instance, load: { ...instance.load, tokensEst } }
  })

  return {
    schemaVersion: INDEX_SCHEMA_VERSION,
    session: record.session,
    revision: record.revision,
    counts: record.counts,
    catalogs: record.catalogs,
    invocations: (record.invocations ?? []).map(({ text: _text, ...rest }) => rest),
    loads: (record.loads ?? []).map(load => ({
      ...load,
      args: typeof load.args === 'string' && load.args.length > 400 ? `${load.args.slice(0, 400)}…` : load.args,
    })),
    results: (record.results ?? []).map(({ text: _text, body: _body, ...rest }) => rest),
    instances,
    timeline: record.timeline,
    turns: record.turns,
    blanks: record.blanks,
    compactions: record.compactions,
    workspace: record.workspace,
    capture: record.capture ?? { coverage: null },
    unreadable: record.unreadable ?? null,
    notes: record.notes,
  }
}

function inferKind(body: Record<string, any> | null, call: Record<string, any>): string {
  if (typeof call?.name !== 'string') return '?'
  return body?.name ?? call.name
}

/**
 * Merge sidecar capture lines into a parsed session record.
 * Log facts always win on content hash conflict; capture fills missing memory-only fields.
 */
export function mergeCapture(record: any, captureRows: readonly Record<string, any>[]): SessionFactRecord {
  if (!Array.isArray(captureRows) || captureRows.length === 0) return record
  const notes: string[] = []
  const catalogsBySeq = new Map<number, CatalogSnapshot>((record.catalogs ?? []).map((row: CatalogSnapshot) => [row.seq, row]))
  const invocationsBySeq = new Map<number, Record<string, any>>((record.invocations ?? []).map((row: any) => [row.seq, row]))

  for (const row of captureRows) {
    if (row.t === 'catalog') {
      if (!catalogsBySeq.has(row.seq)) {
        catalogsBySeq.set(row.seq, {
          seq: row.seq,
          time: row.time ?? null,
          turn: row.turn ?? null,
          step: row.step ?? null,
          update: row.update === true,
          form: row.form ?? null,
          provider: row.provider ?? null,
          chars: row.chars ?? 0,
          entries: (row.entries ?? []).map(([name, description]: [string, string]) => ({ name, description })),
          hash: row.hash ?? '',
          source: 'capture',
        })
        notes.push(`采集补目录 #${row.seq}`)
      }
    } else if (row.t === 'invoke') {
      if (!invocationsBySeq.has(row.seq)) {
        invocationsBySeq.set(row.seq, {
          seq: row.seq,
          time: row.time ?? null,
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

  const workspaceBySeq = new Map<number, WorkspaceChangeRecord>(
    (record.workspace ?? []).map((row: WorkspaceChangeRecord) => [row.seq, row]),
  )
  for (const row of captureRows) {
    if (row.t !== 'files' || workspaceBySeq.has(row.seq)) continue
    const files = Array.isArray(row.files) ? row.files : []
    if (files.length === 0) continue
    workspaceBySeq.set(row.seq, {
      seq: row.seq,
      time: row.time ?? null,
      turn: row.turn ?? null,
      files: files
        .map((file: any) => ({
          path: String(file?.path ?? ''),
          display: String(file?.display ?? file?.path ?? ''),
        }))
        .filter((file: { path: string }) => file.path.length > 0),
      total: typeof row.total === 'number' ? row.total : files.length,
      added: typeof row.added === 'number' ? row.added : null,
      deleted: typeof row.deleted === 'number' ? row.deleted : null,
    })
    notes.push(`采集补文件清单 #${row.seq}`)
  }
  record.workspace = [...workspaceBySeq.values()].sort((a, b) => a.seq - b.seq)

  const loadByCall = new Map<string, Record<string, any>>()
  const resultByCall = new Map<string, Record<string, any>>()
  for (const row of captureRows) {
    if (row.t === 'load' && row.callId) loadByCall.set(String(row.callId), row)
    if (row.t === 'result' && row.callId) resultByCall.set(String(row.callId), row)
  }

  const instances: any[] = record.instances ?? []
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
      if (load.planMode !== null && load.planMode !== undefined) {
        instance.moment = { ...instance.moment, planMode: load.planMode }
      }
      if (Array.isArray(load.todos) && load.todos.length > 0 && (instance.moment?.todos ?? []).length === 0) {
        instance.moment = {
          ...instance.moment,
          todos: load.todos.map(([content, status]: [string, string]) => ({ content, status })),
        }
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

  const knownCalls = new Set(instances.map(instance => String(instance?.trigger?.callId ?? '')))
  for (const [callId, load] of loadByCall) {
    if (knownCalls.has(callId)) continue
    const result = resultByCall.get(callId) ?? null
    const skillName = inferKind(null, load)
    const ok = result ? result.ok !== false : null
    instances.push({
      id: `i-${load.seq}`,
      skill: skillName,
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
      catalog: catalogAt(record.catalogs, record.compactions, load.seq, skillName),
      load: {
        seq: load.seq,
        resultSeq: result?.seq ?? null,
        ok,
        error: result?.error ?? null,
        ms: result?.ms ?? null,
        chars: result?.chars ?? null,
        tokensEst: null,
        contentHash: result?.contentHash ?? null,
        version: result?.version ?? null,
        resourceBase: load.resourceBase ?? result?.resourceBase ?? null,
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
        todos: Array.isArray(load.todos)
          ? load.todos.map(([content, status]: [string, string]) => ({ content, status }))
          : [],
        userText: '',
        assistantText: '',
      },
      impact: {
        window: { fromSeq: load.seq, toSeq: null },
        nextAssistantSeq: null,
        assistantExcerpt: '',
        toolsAfter: [],
        files: [],
        carryOver: [],
        compactedAt: null,
      },
      activity: ok === null ? 'pending' : ok === false ? 'failed' : 'no-activity',
      notes: ['仅采集记录（日志里没有这次调用）'],
      tier: 'capture',
    })
    notes.push(`采集补加载 #${load.seq}`)
  }

  const knownUserSeqs = new Set(
    instances.filter(instance => instance.trigger?.kind === 'user').map(instance => instance.trigger.seq),
  )
  for (const invoke of record.invocations) {
    if (knownUserSeqs.has(invoke.seq)) continue
    const chars = Number.isFinite(invoke.chars) ? invoke.chars : 0
    instances.push({
      id: `i-${invoke.seq}`,
      skill: invoke.name,
      trigger: {
        kind: 'user',
        callId: null,
        args: null,
        seq: invoke.seq,
        time: invoke.time ?? null,
        turn: invoke.turn ?? null,
        step: invoke.step ?? null,
        userSeq: null,
        assistantSeq: null,
      },
      catalog: catalogAt(record.catalogs, record.compactions, invoke.seq, invoke.name),
      load: {
        seq: invoke.seq,
        resultSeq: null,
        ok: true,
        error: null,
        ms: null,
        chars,
        tokensEst: null,
        contentHash: invoke.contentHash ?? null,
        version: null,
        resourceBase: null,
        source: null,
        provider: null,
        path: null,
        emptyContent: chars < 20,
        tier: 'capture',
      },
      moment: {
        turn: invoke.turn ?? null,
        step: invoke.step ?? null,
        planMode: null,
        todos: [],
        userText: '',
        assistantText: '',
      },
      impact: {
        window: { fromSeq: invoke.seq, toSeq: null },
        nextAssistantSeq: null,
        assistantExcerpt: '',
        toolsAfter: [],
        files: [],
        carryOver: [],
        compactedAt: null,
      },
      activity: 'no-activity',
      notes: ['仅采集记录（日志里没有这次调用）'],
      tier: 'capture',
    })
    notes.push(`采集补用户调用实例 #${invoke.seq}`)
  }

  record.instances = instances.sort((a, b) => (a.trigger?.seq ?? 0) - (b.trigger?.seq ?? 0))
  record.counts = {
    ...(record.counts ?? {}),
    catalogMessages: record.catalogs.length,
    catalogChars: record.catalogs.reduce((sum: number, row: CatalogSnapshot) => sum + (row.chars ?? 0), 0),
    ...countInstances(record.instances),
  }
  record.notes = [...(record.notes ?? []), ...notes]
  return record as SessionFactRecord
}
