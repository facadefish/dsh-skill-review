import type {
  BlankRange,
  CatalogSnapshot,
  CompactionRecord,
  RatioValue,
  SkillInstance,
  TimelineEvent,
  TodoSnapshot,
  TurnSpan,
  WorkspaceChangeRecord,
} from '../schema/telemetry.ts'
import { catalogAt } from './catalog.ts'
import { excerpt, extractContent } from './text.ts'
import { ratio } from './summarize.ts'

export function joinSkillPath(dir: string | null | undefined): string | null {
  if (!dir) return null
  return /\.(md|markdown)$/i.test(dir) ? dir : `${dir.replace(/[\\/]+$/, '')}/SKILL.md`
}

function dedupe(list: readonly string[]): string[] {
  return [...new Set(list.filter(Boolean))]
}

export interface InstanceCountBreakdown {
  readonly loads: number
  readonly userLoads: number
  readonly completed: number
  readonly failures: number
  readonly duplicates: number
  readonly outsideCatalogLoads: number
}

/** Single source of truth for invocation classification counts. */
export function countInstances(instances: readonly SkillInstance[] = []): InstanceCountBreakdown {
  return {
    loads: instances.filter(row => row.trigger?.kind !== 'user').length,
    userLoads: instances.filter(row => row.trigger?.kind === 'user').length,
    completed: instances.filter(row => typeof row.load?.ok === 'boolean').length,
    failures: instances.filter(row => row.load?.ok === false).length,
    duplicates: instances.filter(row => row.repeat === true).length,
    outsideCatalogLoads: instances.filter(row => row.catalog?.status === 'outside-catalog').length,
  }
}

export function failureRate(instances: readonly SkillInstance[]): RatioValue | null {
  const counts = countInstances(instances)
  return ratio(counts.failures, counts.completed)
}

export interface BuildInstancesInput {
  loads: Array<Record<string, any>>
  results: Array<Record<string, any>>
  invocations: Array<Record<string, any>>
  plans: Array<{ seq: number; time: number | null; turn: number | null; active: boolean }>
  todoWrites: Array<{ seq: number; time: number | null; turn: number | null; todos: TodoSnapshot[] }>
  assistant: Array<{ seq: number; time: number | null; turn: number | null; step: number | null; text: string }>
  users: Array<{ seq: number; time: number | null; turn: number | null; step: number | null; text: string }>
  workspace: WorkspaceChangeRecord[]
  turns: Map<number, TurnSpan & { steps?: number; skills?: string[] }>
  compactions: CompactionRecord[]
  toolCalls: Array<{ seq: number; time: number | null; turn: number | null; step: number | null; name: string }>
  catalogs?: CatalogSnapshot[]
}

export function buildInstances(input: BuildInstancesInput): SkillInstance[] {
  const {
    loads, results, invocations, plans, todoWrites, assistant, users, workspace, turns, compactions, toolCalls, catalogs = [],
  } = input
  type MutableInstance = Omit<
    { -readonly [K in keyof SkillInstance]: SkillInstance[K] },
    'notes' | 'impact'
  > & {
    notes: string[]
    impact: { -readonly [K in keyof SkillInstance['impact']]: SkillInstance['impact'][K] }
  }
  const instances: MutableInstance[] = []
  const resultByCall = new Map<string, Record<string, any>>()
  for (const result of results) {
    if (result.callId && !resultByCall.has(String(result.callId))) {
      resultByCall.set(String(result.callId), result)
    }
  }

  const stateAt = (seq: number) => {
    let planMode: boolean | null = null
    for (const plan of plans) if (plan.seq <= seq) planMode = plan.active
    let todos: TodoSnapshot[] = []
    for (const write of todoWrites) if (write.seq <= seq) todos = write.todos
    return { planMode, todos }
  }
  const lastBefore = <T extends { seq: number }>(list: readonly T[], seq: number, predicate: (item: T) => boolean = () => true): T | null => {
    let found: T | null = null
    for (const row of list) if (row.seq < seq && predicate(row)) found = row
    return found
  }
  const turnEndOf = (turn: number | null): number | null => (turn === null ? null : (turns.get(turn)?.endSeq ?? null))

  const make = (trigger: Record<string, any>, result: Record<string, any> | null): MutableInstance => {
    const startSeq = result?.seq ?? trigger.seq
    const turn: number | null = trigger.turn ?? null
    const endSeq = turnEndOf(turn)
    const inWindow = (seq: number) => seq > startSeq && (endSeq === null || seq <= endSeq)
    const assistantAfter = assistant.filter(a => inWindow(a.seq))
    const toolsAfter = toolCalls.filter(c => inWindow(c.seq)).map(c => c.name)
    const filesAfter: string[] = []
    for (const change of workspace) {
      if (inWindow(change.seq)) filesAfter.push(...change.files.map(file => file.display || file.path))
    }
    const nextAssistant = assistantAfter.find(a => a.text.trim().length > 0) ?? null
    const shadowed = compactions.find(c => Array.isArray(c.shadowed) && c.shadowed.includes(startSeq))
    const moment = stateAt(trigger.seq)
    const userMsg = lastBefore(users, trigger.seq)
    const assistMsg = lastBefore(assistant, trigger.seq, a => a.text.trim().length > 0)
    const hasText = assistantAfter.some(a => a.text.trim().length > 0)

    return {
      id: `i-${trigger.seq}`,
      skill: trigger.name,
      trigger: {
        kind: trigger.kind,
        callId: trigger.callId ?? null,
        args: trigger.args ?? null,
        seq: trigger.seq,
        time: trigger.time ?? null,
        turn,
        step: trigger.step ?? null,
        userSeq: userMsg?.seq ?? null,
        assistantSeq: assistMsg?.seq ?? null,
      },
      catalog: catalogAt(catalogs, compactions, trigger.seq, trigger.name),
      load: result
        ? {
            seq: trigger.seq,
            resultSeq: result.seq,
            ok: result.ok,
            error: result.error,
            ms: result.ms,
            chars: result.chars,
            tokensEst: null,
            contentHash: result.contentHash,
            version: result.version,
            resourceBase: result.resourceBase,
            source: null,
            provider: null,
            path: result.resourceBase?.kind === 'directory' ? joinSkillPath(result.resourceBase.path) : null,
            emptyContent: result.emptyContent,
            tier: 'direct',
          }
        : {
            seq: trigger.seq,
            resultSeq: null,
            ok: null,
            error: null,
            ms: null,
            chars: null,
            tokensEst: null,
            contentHash: null,
            version: null,
            resourceBase: null,
            source: null,
            provider: null,
            path: null,
            emptyContent: false,
            tier: 'direct',
          },
      moment: {
        turn,
        step: trigger.step ?? null,
        planMode: moment.planMode,
        todos: moment.todos,
        userText: userMsg ? excerpt(userMsg.text, 400) : (trigger.kind === 'user' ? excerpt(trigger.text, 400) : ''),
        assistantText: assistMsg ? excerpt(assistMsg.text, 400) : '',
      },
      impact: {
        window: { fromSeq: startSeq, toSeq: endSeq },
        nextAssistantSeq: nextAssistant?.seq ?? null,
        assistantExcerpt: nextAssistant ? excerpt(nextAssistant.text, 240) : '',
        toolsAfter,
        files: dedupe(filesAfter),
        carryOver: [] as string[],
        compactedAt: shadowed ? shadowed.seq : null,
      },
      activity: !result
        ? 'pending'
        : result.error
          ? 'failed'
          : (hasText || toolsAfter.length > 0)
            ? 'visible'
            : 'no-activity',
      notes: [] as string[],
    }
  }

  for (const load of loads) {
    const result = load.callId ? (resultByCall.get(String(load.callId)) ?? null) : null
    instances.push(make({ ...load, kind: 'model' }, result))
  }
  for (const invoke of invocations) {
    const content = extractContent(invoke.text)
    const pseudo = {
      seq: invoke.seq,
      time: invoke.time,
      turn: invoke.turn,
      step: invoke.step,
      callId: null,
      skill: invoke.name,
      ok: true,
      error: null,
      chars: String(invoke.text ?? '').length,
      body: content.body,
      contentHash: content.hash,
      resourceBase: content.resourceBase,
      version: content.version,
      emptyContent: content.body.length < 20,
      ms: null,
      fromUser: true,
    }
    instances.push(make({ ...invoke, kind: 'user', text: invoke.text }, pseudo))
  }
  instances.sort((a, b) => a.trigger.seq - b.trigger.seq)

  for (const instance of instances) {
    const turn = instance.trigger.turn
    if (turn === null) continue
    const next = turn + 1
    const boundaries = instances.filter(other => other.trigger.turn === next).map(other => other.trigger.seq)
    const boundary = boundaries.length > 0 ? Math.min(...boundaries) : Number.POSITIVE_INFINITY
    instance.impact.carryOver = toolCalls
      .filter(call => call.turn === next && call.seq < boundary)
      .map(call => call.name)
      .slice(0, 16)
  }

  const bySkill = new Map<string, any[]>()
  for (const instance of instances) {
    const rows = bySkill.get(instance.skill) ?? []
    rows.push(instance)
    bySkill.set(instance.skill, rows)
  }
  for (const [, rows] of bySkill) {
    rows.forEach((instance, index) => {
      instance.ordinal = index + 1
      instance.repeat = index > 0
      const prior = rows
        .slice(0, index)
        .filter(row => row.load.contentHash && row.load.contentHash === instance.load.contentHash)
      instance.sameContentAs = prior.length > 0 ? prior[prior.length - 1].id : null
      instance.injectionDuplicate = prior.length > 0
      if (instance.repeat) instance.notes.push(`同会话第 ${index + 1} 次加载`)
      if (instance.injectionDuplicate) instance.notes.push('同哈希内容再次注入')
      if (instance.load.emptyContent) instance.notes.push('正文为空')
      if (instance.impact.compactedAt) instance.notes.push('注入后被压缩')
    })
  }
  return instances as SkillInstance[]
}

export function blankRanges(turns: readonly TurnSpan[], instances: readonly SkillInstance[]): BlankRange[] {
  const active = new Set(instances.map(i => i.trigger.turn).filter((t): t is number => t !== null))
  const ranges: BlankRange[] = []
  let open: { fromTurn: number; toTurn: number; fromSeq: number; toSeq: number | null; turns: number } | null = null
  for (const turn of turns) {
    if (active.has(turn.turn)) {
      if (open) {
        ranges.push(open)
        open = null
      }
      continue
    }
    if (!open) open = { fromTurn: turn.turn, toTurn: turn.turn, fromSeq: turn.startSeq, toSeq: turn.endSeq, turns: 0 }
    open.toTurn = turn.turn
    open.toSeq = turn.endSeq ?? open.toSeq
    open.turns += 1
  }
  if (open) ranges.push(open)
  return ranges
}

export function buildTimeline(input: {
  catalogs: readonly CatalogSnapshot[]
  invocations: readonly Array<Record<string, any>>[number][]
  loads: readonly Array<Record<string, any>>[number][]
  results: readonly Array<Record<string, any>>[number][]
  compactions: readonly CompactionRecord[]
  workspace: readonly WorkspaceChangeRecord[]
  instances: readonly SkillInstance[]
}): TimelineEvent[] {
  const { catalogs, invocations, results, compactions, workspace, instances } = input
  const rows: TimelineEvent[] = []
  catalogs.forEach((catalog, index) => {
    rows.push({
      seq: catalog.seq,
      time: catalog.time,
      turn: catalog.turn,
      step: catalog.step,
      type: 'catalog',
      label: `目录 v${index + 1}（${catalog.entries.length} 项${catalog.update ? '，整表替换' : ''}）`,
      detail: { entries: catalog.entries.length, chars: catalog.chars, hash: catalog.hash },
    })
  })
  for (const instance of instances) {
    rows.push({
      seq: instance.trigger.seq,
      time: instance.trigger.time,
      turn: instance.trigger.turn,
      step: instance.trigger.step,
      type: instance.trigger.kind === 'user' ? 'invoke' : 'load',
      skill: instance.skill,
      instanceId: instance.id,
      label: `${instance.skill} · ${instance.trigger.kind === 'user' ? '用户调用' : '模型触发'}${instance.repeat ? ' · 重复' : ''}`,
      detail: { ok: instance.load.ok, chars: instance.load.chars, hash: instance.load.contentHash },
    })
    if (instance.load.resultSeq !== null) {
      rows.push({
        seq: instance.load.resultSeq,
        time: (results.find(r => r.seq === instance.load.resultSeq)?.time as number | null | undefined) ?? null,
        turn: instance.trigger.turn,
        step: instance.trigger.step,
        type: 'result',
        skill: instance.skill,
        instanceId: instance.id,
        label: `${instance.skill} · ${instance.load.ok ? '载入完成' : '载入失败'}`,
        detail: { chars: instance.load.chars },
      })
    }
  }
  for (const compact of compactions) {
    rows.push({
      seq: compact.seq,
      time: compact.time,
      turn: compact.turn,
      step: null,
      type: 'compact',
      label: `${compact.kind === 'summary' ? '压缩摘要' : '裁剪'}（${compact.shadowed.length} 条事件）`,
      detail: { shadowed: compact.shadowed.length, tokens: compact.shadowedTokens },
    })
  }
  for (const change of workspace) {
    rows.push({
      seq: change.seq,
      time: change.time,
      turn: change.turn,
      step: null,
      type: 'files',
      label: `文件变化 ${change.files.length} 个`,
      detail: { files: change.files.slice(0, 20) },
    })
  }
  for (const invoke of invocations) {
    if (!instances.some(i => i.trigger.kind === 'user' && i.trigger.seq === invoke.seq)) {
      rows.push({
        seq: invoke.seq,
        time: invoke.time ?? null,
        turn: invoke.turn ?? null,
        step: invoke.step ?? null,
        type: 'invoke',
        skill: invoke.name,
        label: `${invoke.name} · 用户调用`,
        detail: {},
      })
    }
  }
  rows.sort((a, b) => a.seq - b.seq)
  return rows
}
