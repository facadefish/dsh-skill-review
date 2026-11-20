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
import crypto from 'node:crypto'

/** 目录条目哈希：排序后 `name + description` 拼接（决策 #4）。 */
export function catalogDigest(entries) {
  const rows = entries.map(e => `${e.name}\u0000${e.description ?? ''}`).sort()
  return sha256(rows.join('\n'))
}

export function sha256(text) {
  return crypto.createHash('sha256').update(String(text), 'utf8').digest('hex')
}

/** `message.content[]` 里所有 `text` 块直接拼起来（渲染文本就是事实来源）。 */
export function textOf(message) {
  const parts = message?.content
  if (!Array.isArray(parts)) return ''
  let out = ''
  for (const part of parts) {
    if (part && typeof part.text === 'string') out += part.text
  }
  return out
}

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
 * 从 `tool/result` 的渲染文本里拆出正文、资源头、版本。
 *
 * 关闭标签用 lastIndexOf 而不是 indexOf：正文里完全可能出现
 * `<skill_instructions>` 字样（比如讲解 skill 格式的文档），从后往前找
 * 才能把最后一个真正的闭合标签当边界。找不到标签时退化为整段文本，
 * 这样异常渲染也不会丢掉内容——大不了多算几个字符。
 */
export function extractContent(text) {
  const source = String(text ?? '')
  const open = source.indexOf(INSTRUCTIONS_OPEN)
  const close = source.lastIndexOf(INSTRUCTIONS_CLOSE)
  const body = open >= 0 && close > open
    ? source.slice(open + INSTRUCTIONS_OPEN.length, close).trim()
    : source.trim()

  const resOpen = source.indexOf(RESOURCES_OPEN)
  const resClose = source.indexOf(RESOURCES_CLOSE)
  const resources = resOpen >= 0 && resClose > resOpen
    ? source.slice(resOpen + RESOURCES_OPEN.length, resClose)
    : ''

  return {
    body,
    chars: source.length,
    hash: sha256(body.length > 0 ? body : source),
    resourceBase: resourceBaseOf(resources, source),
    version: versionOf(body),
  }
}

/**
 * 资源头 → `SkillResourceBase`（§4 形态）。识别顺序就是确定性顺序：
 * 目录（最强，能直接定位文件）→ provider（不透明，只能说「由谁托管」）→
 * URL（网络资源）。都没有就是 null，界面显示「不可获得」，不猜。
 */
export function resourceBaseOf(resourcesText, fullText = '') {
  const dirMatch = /Base directory for this skill:\s*(.+)/.exec(resourcesText)
  if (dirMatch) return { kind: 'directory', path: dirMatch[1].trim() }
  const providerMatch = /managed by provider\s+"([^"]+)"/.exec(resourcesText)
  if (providerMatch) return { kind: 'opaque', description: providerMatch[1] }
  const urlMatch = /https?:\/\/[^\s)>\]]+/.exec(resourcesText || fullText)
  if (urlMatch) return { kind: 'url', url: urlMatch[0] }
  return null
}

/** frontmatter 式 `version: x`（只在前 4KB 里找，避免正文误命中）。 */
export function versionOf(body) {
  const head = String(body ?? '').slice(0, 4096)
  const match = /^\s*version:\s*([^\s#]+)\s*$/m.exec(head)
  return match ? match[1] : null
}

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

  /** 与扫描器同口径的失败计数：`result.error` 非空。 */
  let failures = 0
  let catalogChars = 0
  let republish = 0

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
        if (source.update === true) republish += 1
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
      // 与扫描器同口径：失败只算「匹配到 skill 调用」的结果，别的工具报错
      // 不属于本产品的观测面。
      if (error && call) failures += 1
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
    loads, results, invocations, plans, todoWrites, assistant, users, workspace, turns, compactions, toolCalls,
  })

  const title = titleEvents.length > 0 ? titleEvents[titleEvents.length - 1].title : null
  const firstUserText = users.length > 0 ? users[0].text : (invocations[0]?.text ?? '')
  const lastUserText = users.length > 0 ? users[users.length - 1].text : ''

  const turnList = [...turns.values()].sort((a, b) => (a.turn ?? 0) - (b.turn ?? 0))
  const blanks = blankRanges(turnList, instances)
  const timeline = buildTimeline({ catalogs, invocations, loads, results, compactions, workspace, instances })

  return {
    schemaVersion: 1,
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
      modelLoads: loads.length,
      userLoads: invocations.length,
      failures,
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

export function excerpt(text, limit = 200) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim()
  return clean.length > limit ? `${clean.slice(0, limit)}…` : clean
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

/**
 * 实例：一次触发 + 加载 + 窗口内的后续行为。
 *
 * 窗口口径（用户拍板）：`tool/call → tool/result → 同 turn 后续 tool/call 与
 * assistant/message，直到 turn/end`。跨轮续用不新开实例，但把下一轮开头
 * 的行为记在 `impact.carryOver` 里并标成「关联行为」。
 */
/**
 * 实例：一次触发 + 加载 + 窗口内的后续行为。
 *
 * 窗口口径（用户拍板）：`tool/call → tool/result → 同 turn 后续 tool/call 与
 * assistant/message，直到 turn/end`。跨轮续用不新开实例，但把下一轮开头
 * 的行为记在 `impact.carryOver` 里并标成「关联行为」。
 *
 * 实现要点：窗口内只看「结果之后、本轮结束之前」的事件；`stateAt(seq)`
 * 回放计划模式与待办到最后一次写入，`lastBefore` 找触发前最近的一条
 * 用户/助手文本——两者都只回答「当时是什么样」，不推断为什么。
 */
export function buildInstances(input) {
  const { loads, results, invocations, plans, todoWrites, assistant, users, workspace, turns, compactions, toolCalls } = input
  const instances = []
  const resultByCall = new Map()
  for (const result of results) {
    if (result.callId && !resultByCall.has(result.callId)) resultByCall.set(result.callId, result)
  }

  const stateAt = (seq) => {
    let planMode = null
    for (const plan of plans) if (plan.seq <= seq) planMode = plan.active
    let todos = []
    for (const write of todoWrites) if (write.seq <= seq) todos = write.todos
    return { planMode, todos }
  }
  const lastBefore = (list, seq, predicate = () => true) => {
    let found = null
    for (const row of list) if (row.seq < seq && predicate(row)) found = row
    return found
  }
  const turnEndOf = (turn) => (turn === null ? null : (turns.get(turn)?.endSeq ?? null))

  const make = (trigger, result) => {
    const startSeq = result?.seq ?? trigger.seq
    const turn = trigger.turn ?? null
    const endSeq = turnEndOf(turn)
    const inWindow = (seq) => seq > startSeq && (endSeq === null || seq <= endSeq)
    const assistantAfter = assistant.filter(a => inWindow(a.seq))
    const toolsAfter = toolCalls.filter(c => inWindow(c.seq)).map(c => c.name)
    const filesAfter = []
    for (const change of workspace) if (inWindow(change.seq)) filesAfter.push(...change.files.map(file => file.display || file.path))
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
      load: result
        ? {
            seq: trigger.seq,
            resultSeq: result.seq,
            ok: result.ok,
            error: result.error,
            ms: result.ms,
            chars: result.chars,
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
        assistantChars: assistantAfter.reduce((a, x) => a + x.text.length, 0),
        toolsAfter,
        files: dedupe(filesAfter),
        carryOver: [],
        compactedAt: shadowed ? shadowed.seq : null,
      },
      activity: !result ? 'pending'
        : result.error ? 'failed'
          : (hasText || toolsAfter.length > 0) ? 'visible'
            : 'no-activity',
      notes: [],
    }
  }

  // 模型加载
  for (const load of loads) {
    const result = resultByCall.get(load.callId) ?? null
    instances.push(make({ ...load, kind: 'model' }, result))
  }
  // 用户显式调用：内容来自 user/message 本身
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
      chars: invoke.text.length,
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

  // 跨轮续用：下一轮开头、下一次加载之前的行为，只算「关联行为」。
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

  // 同会话同 skill：序号、内容哈希重复（同哈希 = 重复注入）
  const bySkill = new Map()
  for (const instance of instances) {
    const rows = bySkill.get(instance.skill) ?? []
    rows.push(instance)
    bySkill.set(instance.skill, rows)
  }
  for (const [skill, rows] of bySkill) {
    rows.forEach((instance, index) => {
      instance.ordinal = index + 1
      instance.repeat = index > 0
      const prior = rows.slice(0, index).filter(row => row.load.contentHash && row.load.contentHash === instance.load.contentHash)
      instance.sameContentAs = prior.length > 0 ? prior[prior.length - 1].id : null
      instance.injectionDuplicate = prior.length > 0
      if (instance.repeat) instance.notes.push(`同会话第 ${index + 1} 次加载`)
      if (instance.injectionDuplicate) instance.notes.push('同哈希内容再次注入')
      if (instance.load.emptyContent) instance.notes.push('正文为空')
      if (instance.impact.compactedAt) instance.notes.push('注入后被压缩')
    })
  }
  return instances
}
function joinSkillPath(dir) {
  if (!dir) return null
  return /\.(md|markdown)$/i.test(dir) ? dir : `${dir.replace(/[\\/]+$/, '')}/SKILL.md`
}

function dedupe(list) {
  return [...new Set(list.filter(Boolean))]
}

/**
 * 没有 skill 活动的 turn 区段（会话页的灰色区间）。以 turn 为单位而不是
 * 以时间为单位：日志里 turn 边界是确定的，秒数要跨事件相减、还会被等待
 * 用户输入拉长，容易被误读成「空转了 8 小时」。相邻的空白 turn 合并成一段。
 */
export function blankRanges(turns, instances) {
  const active = new Set(instances.map(i => i.trigger.turn).filter(t => t !== null))
  const ranges = []
  let open = null
  for (const turn of turns) {
    if (active.has(turn.turn)) {
      if (open) { ranges.push(open); open = null }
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

/** 共同时间轴：目录版本、触发、加载、压缩、文件。 */
export function buildTimeline({ catalogs, invocations, loads, results, compactions, workspace, instances }) {
  const rows = []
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
        time: results.find(r => r.seq === instance.load.resultSeq)?.time ?? null,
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
      type: 'files',
      label: `文件变化 ${change.files.length} 个`,
      detail: { files: change.files.slice(0, 20) },
    })
  }
  for (const invoke of invocations) {
    if (!instances.some(i => i.trigger.kind === 'user' && i.trigger.seq === invoke.seq)) {
      rows.push({ seq: invoke.seq, time: invoke.time, turn: invoke.turn, step: invoke.step, type: 'invoke', skill: invoke.name, label: `${invoke.name} · 用户调用`, detail: {} })
    }
  }
  rows.sort((a, b) => a.seq - b.seq)
  return rows
}