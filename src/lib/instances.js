/**
 * 实例：一次技能触发 + 它的加载结果 + 窗口内的后续行为。
 *
 * 窗口口径（用户拍板）：`tool/call → tool/result → 同 turn 后续 tool/call 与
 * assistant/message，直到 turn/end`。跨轮续用不新开实例，但把下一轮开头的
 * 行为记在 `impact.carryOver` 里并标成「关联行为」。
 *
 * 实现要点：窗口内只看「结果之后、本轮结束之前」的事件；`stateAt(seq)`
 * 回放计划模式与待办到最后一次写入，`lastBefore` 找触发前最近的一条
 * 用户/助手文本——两者都只回答「当时是什么样」，不推断为什么。
 *
 * 计数口径也集中在这里（`countInstances` / `failureRate`），避免会话行、
 * 技能聚合、总览各写一套公式。
 *
 * @module lib/instances
 */
import { catalogAt } from './catalog.js'
import { excerpt, extractContent } from './text.js'
import { ratio } from './summarize.js'

/** 目录（或路径）→ 技能入口文件路径。 */
export function joinSkillPath(dir) {
  if (!dir) return null
  return /\.(md|markdown)$/i.test(dir) ? dir : `${dir.replace(/[\\/]+$/, '')}/SKILL.md`
}

function dedupe(list) {
  return [...new Set(list.filter(Boolean))]
}

/**
 * 实例计数：所有调用分类的唯一来源。
 *
 * `loads` 只数模型触发的 `skill` 工具调用；用户显式 `/name` 走 `userLoads`。
 * `completed` 是「有明确成败」的实例数，失败率的分母；`pending` 没有结果，
 * 既不算成功也不算失败。
 */
export function countInstances(instances = []) {
  return {
    loads: instances.filter(row => row.trigger?.kind !== 'user').length,
    userLoads: instances.filter(row => row.trigger?.kind === 'user').length,
    completed: instances.filter(row => typeof row.load?.ok === 'boolean').length,
    pending: instances.filter(row => row.load?.ok == null).length,
    failures: instances.filter(row => row.load?.ok === false).length,
    duplicates: instances.filter(row => row.repeat === true).length,
    outsideCatalogLoads: instances.filter(row => row.catalog?.status === 'outside-catalog').length,
    unobservableCatalogLoads: instances.filter(row => row.catalog?.status === 'unobservable').length,
  }
}

/** 失败率 = 失败实例 ÷ 已完成实例；分母为 0 时返回 null（界面写「不可获得」）。 */
export function failureRate(instances) {
  const counts = countInstances(instances)
  return ratio(counts.failures, counts.completed)
}

/**
 * 构建实例列表。
 *
 * @param {object} input 解析器分桶后的会话事件集合
 * @returns {object[]}
 */
export function buildInstances(input) {
  const { loads, results, invocations, plans, todoWrites, assistant, users, workspace, turns, compactions, toolCalls, catalogs = [] } = input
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
      // 调用时刻的目录关系：用当时重放出来的候选集，而不是会话并集。
      catalog: catalogAt(catalogs, compactions, trigger.seq, trigger.name),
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
