import {
  INDEX_SCHEMA_VERSION,
  type CatalogSnapshot,
  type CompactionRecord,
  type SessionCounts,
  type SessionFactRecord,
  type SkillSourceKind,
  type TodoSnapshot,
  type TurnSpan,
  type WorkspaceChangeRecord,
} from '../schema/telemetry.ts'
import { catalogDigest } from './catalog.ts'
import { blankRanges, buildInstances, buildTimeline, countInstances } from './instances.ts'
import { extractContent, textOf } from './text.ts'

export const EMPTY_COUNTS: Readonly<SessionCounts> = Object.freeze({
  events: 0,
  turns: 0,
  catalogMessages: 0,
  catalogChars: 0,
  loads: 0,
  userLoads: 0,
  completed: 0,
  failures: 0,
  duplicates: 0,
  outsideCatalogLoads: 0,
})

export function projectOf(cwd: unknown): string {
  if (!cwd || typeof cwd !== 'string') return '未命名项目'
  const parts = cwd.split(/[\\/]+/).filter(Boolean)
  return parts.length > 0 ? parts[parts.length - 1] : '未命名项目'
}

export function skillNameFromArguments(arg: unknown): string {
  let value: unknown = typeof arg === 'string' ? arg : (arg as { name?: unknown } | null | undefined)?.name
  if (typeof value === 'string' && value.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(value) as { name?: unknown }
      value = parsed.name ?? value
    } catch {
      // keep raw string when not valid JSON
    }
  }
  return value == null ? '?' : String(value)
}

export function interpretSkillArguments(arg: unknown): { name: string; form: 'name' | 'path' | 'raw'; raw: string } {
  const raw = typeof arg === 'string' ? arg : JSON.stringify(arg ?? {})
  const name = skillNameFromArguments(arg)
  const looksPath = typeof name === 'string' && /[\\/].*\.md$/i.test(name)
  return { name, form: looksPath ? 'path' : 'name', raw }
}

export function deriveSource(skillPath: unknown, cwd: unknown): SkillSourceKind {
  if (!skillPath) return 'custom'
  const p = String(skillPath).replace(/\\/g, '/').toLowerCase()
  const project = String(cwd ?? '').replace(/\\/g, '/').toLowerCase()
  if (project && p.startsWith(`${project}/.dsh/skills/`)) return 'project-dsh'
  if (project && p.startsWith(`${project}/.agents/skills/`)) return 'project-agents'
  if (/\/profiles\/[^/]+\/node_modules\//.test(p)) return 'bundled'
  if (/\/\.dsh\/skills\//.test(p)) return 'user-dsh'
  if (/\/\.agents\/skills\//.test(p)) return 'user-agents'
  return 'custom'
}

function turnOf(event: Record<string, any>): number | null {
  const v = event?.data?.turn ?? event?.turn ?? null
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

function stepOf(event: Record<string, any>): number | null {
  const v = event?.data?.step ?? event?.step ?? null
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

export interface AnalyzeSessionMeta {
  mtimeMs?: number | null
  sizeBytes?: number | null
  harness?: string
}

/**
 * Pure, harness-agnostic canonical event stream analyzer.
 */
export function analyzeSession(
  header: Record<string, any> | null | undefined,
  events: readonly Record<string, any>[],
  meta: AnalyzeSessionMeta = {},
): SessionFactRecord {
  const sessionId = String(header?.id ?? 'unknown')
  const cwd = String(header?.cwd ?? '')
  const isSubagent = header?.origin === 'subagent' || (Number(header?.delegationDepth) || 0) > 0

  const catalogs: CatalogSnapshot[] = []
  const invocations: Array<Record<string, any>> = []
  const loads: Array<Record<string, any>> = []
  const results: Array<Record<string, any>> = []
  const compactions: CompactionRecord[] = []
  const workspace: WorkspaceChangeRecord[] = []
  const plans: Array<{ seq: number; time: number | null; turn: number | null; active: boolean }> = []
  const todoWrites: Array<{ seq: number; time: number | null; turn: number | null; todos: TodoSnapshot[] }> = []
  const assistant: Array<{ seq: number; time: number | null; turn: number | null; step: number | null; text: string }> = []
  const users: Array<{ seq: number; time: number | null; turn: number | null; step: number | null; text: string }> = []
  const titleEvents: Array<{ seq: number; time: number | null; title: string; source: string | null }> = []
  const toolCalls: Array<{ seq: number; time: number | null; turn: number | null; step: number | null; name: string }> = []

  let turnStarts = 0
  let lastTime: number | null = typeof header?.createdAt === 'number' ? header.createdAt : null
  const turns = new Map<number, TurnSpan & { steps: number; skills: string[] }>()
  let catalogChars = 0
  let nonSessionEvents = 0

  for (const event of events) {
    if (!event || typeof event !== 'object') continue
    const type = event.type
    if (type === 'session') continue
    nonSessionEvents += 1

    const time = typeof event.time === 'number' ? event.time : null
    if (time !== null) lastTime = time

    if (type === 'turn/start') {
      turnStarts += 1
      const turn = turnOf(event)
      if (turn !== null) {
        turns.set(turn, { turn, startSeq: event.seq, startTime: time, endSeq: null, endTime: null, steps: 0, skills: [] })
      }
    } else if (type === 'step/start') {
      const turn = turnOf(event)
      if (turn !== null) {
        const row = turns.get(turn) ?? { turn, startSeq: event.seq, startTime: time, endSeq: null, endTime: null, steps: 0, skills: [] }
        row.steps += 1
        turns.set(turn, row)
      }
    } else if (type === 'turn/end') {
      const turn = turnOf(event)
      if (turn !== null) {
        const row = turns.get(turn) ?? { turn, startSeq: event.seq, startTime: null, endSeq: null, endTime: null, steps: 0, skills: [] }
        turns.set(turn, { ...row, endSeq: event.seq, endTime: time })
      }
    } else if (type === 'user/message') {
      const source = event.data?.source
      const text = textOf(event.data)
      if (source?.kind === 'skill-catalog') {
        const entries = Array.isArray(source.entries)
          ? source.entries.map((x: any) => ({ name: String(x?.name ?? ''), description: String(x?.description ?? '') }))
          : []
        catalogChars += text.length
        catalogs.push({
          seq: event.seq,
          time,
          turn: turnOf(event),
          step: stepOf(event),
          update: source.update === true,
          entries,
          chars: text.length,
          hash: catalogDigest(entries),
          form: source.form ?? null,
          provider: source.provider ?? null,
        })
      } else if (source?.kind === 'skill-invocation') {
        invocations.push({
          seq: event.seq,
          time,
          turn: turnOf(event),
          step: stepOf(event),
          name: String(source.name ?? '?'),
          form: source.form ?? null,
          chars: text.length,
          text,
        })
      } else if (text.length > 0 && (source?.kind === undefined || source.kind === 'user')) {
        users.push({ seq: event.seq, time, turn: turnOf(event), step: stepOf(event), text })
      }
    } else if (type === 'tool/call') {
      const data = event.data ?? {}
      const turn = turnOf(event)
      const step = stepOf(event)
      if (typeof data.name === 'string' && data.name.length > 0) {
        toolCalls.push({ seq: event.seq, time, turn, step, name: data.name })
      }
      if (data.name === 'skill') {
        const ref = interpretSkillArguments(data.arguments)
        loads.push({
          seq: event.seq,
          time,
          turn,
          step,
          callId: data.callId ?? null,
          name: ref.name,
          ref,
          args: ref.raw,
        })
        const row = turn !== null ? turns.get(turn) : undefined
        if (row && !row.skills.includes(ref.name)) row.skills.push(ref.name)
      }
    } else if (type === 'tool/result') {
      const data = event.data ?? {}
      const callId = data.message?.source?.callId ?? null
      const call = callId === null ? null : loads.find(l => l.callId === callId)
      const text = textOf(data.message)
      const error = data.error === undefined ? null : {
        name: data.error?.name ?? null,
        code: data.error?.code ?? null,
        reason: String(data.error?.reason ?? data.error?.message ?? data.error ?? ''),
      }
      if (call) {
        const content = extractContent(text)
        results.push({
          seq: event.seq,
          time,
          turn: turnOf(event),
          step: stepOf(event),
          callId,
          skill: call?.name ?? '?',
          ok: !error,
          error,
          chars: text.length,
          text,
          body: content.body,
          contentHash: content.hash,
          resourceBase: content.resourceBase,
          version: content.version,
          emptyContent: content.body.length < 20,
          ms: typeof time === 'number' && typeof call.time === 'number' ? time - call.time : null,
        })
      }
    } else if (type === 'assistant/message') {
      const data = event.data ?? {}
      const text = textOf(data.message)
      assistant.push({ seq: event.seq, time, turn: turnOf(event), step: stepOf(event), text })
    } else if (type === 'plan/mode') {
      plans.push({ seq: event.seq, time, turn: turnOf(event), active: Boolean(event.data?.active) })
    } else if (type === 'todo/write') {
      const todos: TodoSnapshot[] = Array.isArray(event.data?.todos)
        ? event.data.todos.map((t: any) => ({ content: String(t?.content ?? ''), status: String(t?.status ?? '') }))
        : []
      todoWrites.push({ seq: event.seq, time, turn: turnOf(event), todos })
    } else if (type === 'compaction/summary' || type === 'compaction/prune') {
      compactions.push({
        seq: event.seq,
        time,
        turn: turnOf(event),
        kind: type === 'compaction/summary' ? 'summary' : 'prune',
        shadowed: Array.isArray(event.data?.shadowedSeqs) ? event.data.shadowedSeqs : [],
        shadowedTokens: typeof event.data?.shadowedTokenCount === 'number' ? event.data.shadowedTokenCount : null,
      })
    } else if (type === 'workspace/changes') {
      const files = Array.isArray(event.data?.files)
        ? event.data.files
            .map((file: any) => {
              if (typeof file === 'string') return { path: file, display: file }
              const value = file ?? {}
              const at = String(value.path ?? value.display ?? '')
              return { path: at, display: String(value.display ?? at) }
            })
            .filter((file: { path: string }) => file.path.length > 0)
        : []
      workspace.push({
        seq: event.seq,
        time,
        turn: turnOf(event),
        files,
        total: typeof event.data?.total === 'number' ? event.data.total : files.length,
        added: typeof event.data?.added === 'number' ? event.data.added : null,
        deleted: typeof event.data?.deleted === 'number' ? event.data.deleted : null,
      })
    } else if (type === 'session/title') {
      const title = event.data?.title
      if (typeof title === 'string' && title.trim()) {
        titleEvents.push({ seq: event.seq, time, title: title.trim(), source: event.data?.source ?? null })
      }
    }
  }

  const instances = buildInstances({
    loads, results, invocations, plans, todoWrites, assistant, users, workspace, turns, compactions, toolCalls, catalogs,
  })
  const counts = countInstances(instances)
  const title = titleEvents.length > 0 ? titleEvents[titleEvents.length - 1].title : null
  const turnList = [...turns.values()].sort((a, b) => (a.turn ?? 0) - (b.turn ?? 0))
  const blanks = blankRanges(turnList, instances)
  const timeline = buildTimeline({ catalogs, invocations, loads, results, compactions, workspace, instances })

  return {
    schemaVersion: INDEX_SCHEMA_VERSION,
    session: {
      id: sessionId,
      title,
      cwd,
      project: projectOf(cwd),
      createdAt: typeof header?.createdAt === 'number' ? header.createdAt : null,
      updatedAt: lastTime,
      origin: header?.origin ?? null,
      parent: header?.parentSession ?? null,
      depth: Number(header?.delegationDepth) || 0,
      agentPreset: header?.agentPreset ?? null,
      isSeeded: Boolean(header?.isSeeded),
      subagent: isSubagent,
      harness: meta.harness ?? 'dsh',
    },
    revision: {
      mtimeMs: meta.mtimeMs ?? null,
      sizeBytes: meta.sizeBytes ?? null,
    },
    counts: {
      events: nonSessionEvents,
      turns: turnStarts,
      catalogMessages: catalogs.length,
      catalogChars,
      loads: counts.loads,
      userLoads: counts.userLoads,
      completed: counts.completed,
      failures: counts.failures,
      duplicates: counts.duplicates,
      outsideCatalogLoads: counts.outsideCatalogLoads,
    },
    catalogs,
    invocations,
    loads,
    results,
    instances,
    timeline,
    turns: turnList,
    blanks,
    compactions,
    workspace,
  }
}
