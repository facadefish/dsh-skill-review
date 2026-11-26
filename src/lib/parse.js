/**
 * 日志事件 → 会话事实。纯函数，零宿主依赖：喂 `{header, events}`，拿一个
 * 自包含的会话记录，可以单独在 node 里跑（`test/verify-real.mjs` 就是这么做的）。
 *
 * 数字口径**故意**与冻结的 `scan-skills.mjs` 对齐（它算 7 个总量 + 每会话
 * 的目录/重发/字符/加载/失败），但实现是独立的：扫描器逐行 `if` 累加，
 * 这里先分桶成结构化记录再聚合。两者对不上就说明有一边读错了。
 *
 * @module lib/parse
 */
import { catalogDigest, republishCount } from './catalog.js'
import {
  buildInstances,
  buildTimeline,
  blankRanges,
  countInstances,
  failureRate,
} from './instances.js'
import { excerpt, extractContent, resourceBaseOf, sha256, textOf, versionOf } from './text.js'
import { SCHEMA_VERSION } from './config.js'

// 纯文本与实例构建已拆到独立模块（断开 parse↔instances 循环依赖）；
// 这里重新导出，保持既有调用方与测试的导入路径不变。
export { blankRanges, buildInstances, buildTimeline, countInstances, excerpt, extractContent, failureRate, resourceBaseOf, sha256, textOf, versionOf }

// 目录哈希与重发口径归 `catalog.js` 统一维护；这里保留导出，
// 让既有调用方（测试、扫描器对照）继续从 parse 取到同一个函数。
export { catalogDigest }

/** `message.content[]` 里所有 `text` 块直接拼起来（渲染文本就是事实来源）。 */
/** 会话项目名：cwd 尾段；未知 cwd 归「未命名项目」（§11.15）。 */
export function projectOf(cwd) {
  if (!cwd || typeof cwd !== 'string') return '未命名项目'
  const parts = cwd.split(/[\\/]+/).filter(Boolean)
  return parts.length > 0 ? parts[parts.length - 1] : '未命名项目'
}

/**
 * 与扫描器逐字对齐的 `skill` 工具参数解析。
 *
 * 真实日志里 `data.arguments` 是 JSON **字符串**（如 `"{\"name\":\"assets\"}"`），
 * 也可能是对象、也可能直接是路径。扫描器的规则是「能解析出 .name 就用它」。
 */
export function skillNameFromArguments(arg) {
  let value = typeof arg === 'string' ? arg : arg?.name
  if (typeof value === 'string' && value.trim().startsWith('{')) {
    try {
      value = JSON.parse(value).name ?? value
    } catch {
      // 解析不了就保留原文——和扫描器一致。
    }
  }
  return value ?? '?'
}

/**
 * 更宽的参数解释，供 UI 展示触发形态；`name` 字段仍走扫描器口径。
 * @returns {{name: string, form: 'name'|'path'|'raw', raw: string}}
 */
export function interpretSkillArguments(arg) {
  const raw = typeof arg === 'string' ? arg : JSON.stringify(arg ?? {})
  const name = skillNameFromArguments(arg)
  const looksPath = typeof name === 'string' && /[\\/].*\.md$/i.test(name)
  return { name, form: looksPath ? 'path' : 'name', raw }
}

const INSTRUCTIONS_OPEN = '<skill_instructions>'
const INSTRUCTIONS_CLOSE = '</skill_instructions>'
const RESOURCES_OPEN = '<skill_resources>'
const RESOURCES_CLOSE = '</skill_resources>'

/**
 * 从一次加载的渲染文本里抽出正文、资源头与版本。
 *
 * 实测结构：`<skill_content name="x">` → 前言行 → `<skill_resources>`（含
 * `Base directory for this skill: <path>` 或 `managed by provider "<x>"`）→
 * `<skill_instructions>正文</skill_instructions>`。
 *
 * @param {string} text
 * @returns {{body: string, chars: number, hash: string, resourceBase: object|null, version: string|null}}
 */
/**
 * 路径前缀 → `source`（§4 历史反推规则，标「推定」）。
 * @param {string} path
 * @param {string} cwd
 * @returns {'project-dsh'|'project-agents'|'user-dsh'|'user-agents'|'bundled'|'custom'}
 */
export function deriveSource(path, cwd) {
  if (!path) return 'custom'
  const p = String(path).replace(/\\/g, '/').toLowerCase()
  const project = String(cwd ?? '').replace(/\\/g, '/').toLowerCase()
  if (project && p.startsWith(`${project}/.dsh/skills/`)) return 'project-dsh'
  if (project && p.startsWith(`${project}/.agents/skills/`)) return 'project-agents'
  if (/\/profiles\/[^/]+\/node_modules\//.test(p)) return 'bundled'
  if (/\/\.dsh\/skills\//.test(p)) return 'user-dsh'
  if (/\/\.agents\/skills\//.test(p)) return 'user-agents'
  return 'custom'
}

/** 事件里的 turn/step 有时只在 `data` 里（目录消息就是这种）。 */
function turnOf(event) {
  return event?.data?.turn ?? event?.turn ?? null
}
function stepOf(event) {
  return event?.data?.step ?? event?.step ?? null
}

/**
 * 分析一个会话。
 *
 * @param {object} header 日志首行
 * @param {object[]} events 事件行（已 JSON 解析）
 * @param {{mtimeMs?: number, sizeBytes?: number}} [meta]
 * @returns {object} 会话记录
 */
export function analyzeSession(header, events, meta = {}) {
  const sessionId = header?.id ?? 'unknown'
  const cwd = header?.cwd ?? ''
  const isSubagent = header?.origin === 'subagent' || (header?.delegationDepth ?? 0) > 0

  const catalogs = []
  const invocations = []
  const loads = []
  const results = []
  const compactions = []
  const workspace = []
  const plans = []
  const todoWrites = []
  const assistant = []
  const modelSelections = []
  const titleEvents = []
  const users = []
  let turnStarts = 0
  let stepStarts = 0
  let lastTime = header?.createdAt ?? null
  const turns = new Map()

  let catalogChars = 0

  for (const event of events) {
    if (!event || typeof event !== 'object') continue
    const type = event.type
    if (type === 'session') continue

    if (typeof event.time === 'number') lastTime = event.time

    if (type === 'turn/start') {
      turnStarts += 1
      const turn = turnOf(event)
      if (turn !== null) turns.set(turn, { turn, startSeq: event.seq, startTime: event.time, endSeq: null, endTime: null, steps: 0, skills: [] })
    } else if (type === 'step/start') {
      stepStarts += 1
      const turn = turnOf(event)
      if (turn !== null) {
        const row = turns.get(turn) ?? { turn, startSeq: event.seq, startTime: event.time, endSeq: null, endTime: null, steps: 0, skills: [] }
        row.steps += 1
        turns.set(turn, row)
      }
    } else if (type === 'turn/end') {
      const turn = turnOf(event)
      if (turn !== null) {
        const row = turns.get(turn) ?? { turn, startSeq: null, startTime: null, endSeq: null, endTime: null, steps: 0, skills: [] }
        row.endSeq = event.seq
        row.endTime = event.time
        turns.set(turn, row)
      }
    } else if (type === 'user/message') {
      const source = event.data?.source
      const text = textOf(event.data)
      if (source?.kind === 'skill-catalog') {
        const entries = Array.isArray(source.entries)
          ? source.entries.map(x => ({ name: String(x?.name ?? ''), description: String(x?.description ?? '') }))
          : []
        catalogChars += text.length
        catalogs.push({
          seq: event.seq,
          time: event.time,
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
          time: event.time,
          turn: turnOf(event),
          step: stepOf(event),
          name: String(source.name ?? '?'),
          form: source.form ?? null,
          chars: text.length,
          text,
        })
      } else if (text.length > 0 && (source?.kind === undefined || source.kind === 'user')) {
        // 只把真正的用户输入计入用户消息。宿主会在 `user/message` 里注入
        // 运行时上下文（`runtime-context`、`time-context` 等，v0.2.2-rc.1 起
        // 带 `<system-reminder>` 包装）以及 `system-prompt` / `plugin` /
        // `session-reference` 等来源；它们不是用户输入。缺 `source` 的旧记录
        // 仍按用户消息处理。
        users.push({ seq: event.seq, time: event.time, turn: turnOf(event), step: stepOf(event), text })
      }
    } else if (type === 'tool/call') {
      const data = event.data ?? {}
      const turn = turnOf(event)
      const step = stepOf(event)
      if (data.name === 'skill') {
        const ref = interpretSkillArguments(data.arguments)
        loads.push({
          seq: event.seq,
          time: event.time,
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
      // 失败只算「匹配到 skill 调用」的结果（别的工具报错不属于观测面）；
      // 计数统一由 countInstances() 从实例上得出，这里不再单独累加。
      if (call) {
        const content = extractContent(text)
        results.push({
          seq: event.seq,
          time: event.time,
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
          ms: call && typeof event.time === 'number' && typeof call.time === 'number' ? event.time - call.time : null,
        })
      }
    } else if (type === 'assistant/message') {
      const data = event.data ?? {}
      const text = textOf(data.message)
      const usage = data.message?.usage ?? data.usage ?? null
      assistant.push({
        seq: event.seq,
        time: event.time,
        turn: turnOf(event),
        step: stepOf(event),
        text,
        reasoningChars: Array.isArray(data.message?.content)
          ? data.message.content.filter(p => p?.type === 'reasoning').reduce((a, p) => a + (p.text?.length ?? 0), 0)
          : 0,
        usage: usage && typeof usage === 'object'
          ? { inputTokens: usage.inputTokens ?? null, outputTokens: usage.outputTokens ?? null }
          : null,
      })
    } else if (type === 'plan/mode') {
      plans.push({ seq: event.seq, time: event.time, turn: turnOf(event), active: Boolean(event.data?.active) })
    } else if (type === 'todo/write') {
      const todos = Array.isArray(event.data?.todos)
        ? event.data.todos.map(t => ({ content: String(t?.content ?? ''), status: String(t?.status ?? '') }))
        : []
      todoWrites.push({ seq: event.seq, time: event.time, turn: turnOf(event), todos })
    } else if (type === 'compaction/summary' || type === 'compaction/prune') {
      compactions.push({
        seq: event.seq,
        time: event.time,
        turn: turnOf(event),
        kind: type === 'compaction/summary' ? 'summary' : 'prune',
        shadowed: Array.isArray(event.data?.shadowedSeqs) ? event.data.shadowedSeqs : [],
        shadowedTokens: event.data?.shadowedTokenCount ?? null,
      })
    } else if (type === 'workspace/changes') {
      // 真实事件体只有 `{turn}`——文件清单存在宿主内存里，日志里没有。
      // 这里仍按「如果哪天带上了」来解析：条目是对象
      // `{path, display, added, deleted}`，老/测试形态可能是纯字符串。
      // 一律归一成 `{path, display}`，避免 `String(对象)` 变成
      // `[object Object]` 这种垃圾值。
      const files = Array.isArray(event.data?.files)
        ? event.data.files.map(file => {
            if (typeof file === 'string') return { path: file, display: file }
            const value = file ?? {}
            const at = String(value.path ?? value.display ?? '')
            return { path: at, display: String(value.display ?? at) }
          }).filter(file => file.path.length > 0)
        : []
      workspace.push({
        seq: event.seq,
        time: event.time,
        turn: turnOf(event),
        files,
        total: event.data?.total ?? files.length,
        added: event.data?.added ?? null,
        deleted: event.data?.deleted ?? null,
      })
    } else if (type === 'model/selection') {
      modelSelections.push({ seq: event.seq, time: event.time, provider: event.data?.provider ?? null, model: event.data?.model ?? null })
    } else if (type === 'session/title') {
      const title = event.data?.title
      if (typeof title === 'string' && title.trim()) titleEvents.push({ seq: event.seq, time: event.time, title: title.trim(), source: event.data?.source ?? null })
    }
  }

  const toolCalls = []
  for (const event of events) {
    if (event?.type !== 'tool/call') continue
    const name = event.data?.name
    if (typeof name === 'string' && name.length > 0) {
      toolCalls.push({ seq: event.seq, time: event.time, turn: turnOf(event), step: stepOf(event), name })
    }
  }

  const instances = buildInstances({
    loads, results, invocations, plans, todoWrites, assistant, users, workspace, turns, compactions, toolCalls, catalogs,
  })
  // 调用/失败/目录关系的计数只有一套实现，会话行、技能聚合与总览都读这里。
  const counts = countInstances(instances)

  const title = titleEvents.length > 0 ? titleEvents[titleEvents.length - 1].title : null
  const firstUserText = users.length > 0 ? users[0].text : (invocations[0]?.text ?? '')
  const lastUserText = users.length > 0 ? users[users.length - 1].text : ''

  const republish = republishCount(catalogs)
  const turnList = [...turns.values()].sort((a, b) => (a.turn ?? 0) - (b.turn ?? 0))
  const blanks = blankRanges(turnList, instances)
  const timeline = buildTimeline({ catalogs, invocations, loads, results, compactions, workspace, instances })

  return {
    // 直接调用 analyzeSession() 的人（verify-real.mjs、单测）拿到的记录也必须
    // 是当前 schema，不能只有 slimRecord() 落盘时才被覆盖成 3。
    schemaVersion: SCHEMA_VERSION,
    session: {
      id: sessionId,
      title,
      cwd,
      project: projectOf(cwd),
      createdAt: header?.createdAt ?? null,
      updatedAt: lastTime,
      origin: header?.origin ?? null,
      parent: header?.parentSession ?? null,
      depth: header?.delegationDepth ?? 0,
      agentPreset: header?.agentPreset ?? null,
      isSeeded: header?.isSeeded ?? false,
      subagent: isSubagent,
    },
    revision: {
      mtimeMs: meta.mtimeMs ?? null,
      sizeBytes: meta.sizeBytes ?? null,
    },
    counts: {
      events: events.filter(e => e && e.type !== 'session').length,
      turns: turnStarts,
      steps: stepStarts,
      catalogs: catalogs.length,
      republish,
      catalogChars,
      loads: counts.loads,
      userLoads: counts.userLoads,
      completed: counts.completed,
      pending: counts.pending,
      failures: counts.failures,
      duplicates: counts.duplicates,
      outsideCatalogLoads: counts.outsideCatalogLoads,
      unobservableCatalogLoads: counts.unobservableCatalogLoads,
      results: results.length,
      instances: instances.length,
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
    plans,
    todoWrites,
    assistant: assistant.map(a => ({ seq: a.seq, turn: a.turn, step: a.step, chars: a.text.length, usage: a.usage })),
    modelSelections,
    titles: titleEvents,
    users: users.map(u => ({ seq: u.seq, time: u.time, turn: u.turn, chars: u.text.length, excerpt: excerpt(u.text, 240) })),
    firstUserText: excerpt(firstUserText, 400),
    lastUserText: excerpt(lastUserText, 400),
    tools: toolHistogram(events),
  }
}

/** 工具名直方图（任务类型推断的输入）。 */
export function toolHistogram(events) {
  const hist = {}
  for (const event of events) {
    if (event?.type !== 'tool/call') continue
    const name = event.data?.name
    if (typeof name !== 'string' || name.length === 0) continue
    hist[name] = (hist[name] ?? 0) + 1
  }
  return hist
}
