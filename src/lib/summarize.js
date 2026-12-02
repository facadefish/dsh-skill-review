/**
 * 模板句（§8）：只用名词和计数，不给因果。
 *
 * 禁词闸门（BANNED / scanBanned / assertNoBanned）只在测试里跑，已移到
 * tests/helpers/copy-policy.mjs：文案规则属于判卷，不随运行时发布。
 *
 * @module lib/summarize
 */
/** 比率一律带分子分母，缺分母时返回 null 而不是 0。 */
export function ratio(numerator, denominator) {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return null
  return { numerator, denominator, value: numerator / denominator }
}

export function num(value) {
  return Number.isFinite(value) ? String(value) : '不可获得'
}

export const UNAVAILABLE = '不可获得'
export const UNOBSERVABLE = '不可观察'

/**
 * 「当时还没安装插件」。
 *
 * 有一类字段只有旁路采集器（`ctx.on('session/event')` 那一侧）能拿到，
 * 会话日志里根本没有：例如 `workspace/changes` 的文件清单——事件体只写
 * 了 `{turn}`，清单留在宿主内存里。对这种字段，历史会话**不是**「数据缺了」
 * 或「不可观察」，而是**当时根本没有人在记**。
 *
 * 所以措辞必须区分：
 *   - 日志里就没有这种事件 → 不可观察（例如模型读完技能后怎么想的）
 *   - 日志里有事件、但细节只在内存里 → 当时未安装插件
 *   - 采集开着、这一次却没记到 → 不可获得
 * 混成一句「不可获得」会让用户以为是 bug。
 */
export const NOT_CAPTURED = '当时未安装插件'

/**
 * 页面顶部的一句说明。历史会话要明说，而不是让用户自己猜。
 * @param {boolean} captured
 * @returns {string|null} 需要提示时给文案，不需要时给 null
 */
export function captureNotice(captured) {
  if (captured) return null
  return '本会话发生在插件安装之前：只有旁路采集才能拿到的字段（例如改动文件清单）显示为「当时未安装插件」。'
}

/** 概览一句话：会话/技能/触发/加载/失败。 */
export function overviewSummary(m) {
  const sessions = num(m?.sessions)
  const skills = num(m?.skills)
  const triggers = num(m?.triggers)
  const loads = num(m?.loads)
  const failures = num(m?.failures)
  return `${sessions} 个会话、${skills} 个技能出现候选目录；触发 ${triggers} 次、加载 ${loads} 次（失败 ${failures} 次）。`
}

/** 单 skill 画像一句话。 */
export function profileSummary(p) {
  return `在 ${num(p?.exposureSessions)} 个会话曝光，${num(p?.triggeredSessions)} 个会话触发；加载 ${num(p?.loads)} 次，失败 ${num(p?.failures)} 次。`
}

/** 单会话一句话。 */
export function sessionSummary(s) {
  return `本会话共 ${num(s?.turns)} 轮，${num(s?.skills)} 个技能被加载 ${num(s?.loads)} 次（失败 ${num(s?.failures)} 次）。`
}

/** 单实例五段句：触发 / 加载 / 当时 / 后续 / 证据。 */
export function instanceSentences(instance) {
  const seq = instance?.trigger?.seq
  const skill = instance?.skill ?? '?'
  const ok = instance?.load?.ok
  const chars = instance?.load?.chars
  const ms = instance?.load?.ms
  const activity = instance?.activity ?? 'pending'
  const next = instance?.impact?.nextAssistantSeq
  return [
    `触发：第 ${num(seq)} 条事件调用 ${skill}（${instance?.trigger?.kind === 'user' ? '用户显式调用' : '模型调用'}）。`,
    ok === null
      ? `加载：没有匹配到结果事件，状态记为未完成（第 ${num(seq)} 条事件之后）。`
      : `加载：${ok ? '成功' : '失败'}，注入 ${num(chars)} 字符，耗时 ${ms == null ? UNAVAILABLE : `${num(ms)} 毫秒`}。`,
    `当时：第 ${num(instance?.moment?.turn)} 轮，计划模式 ${instance?.moment?.planMode === true ? '开' : instance?.moment?.planMode === false ? '关' : UNOBSERVABLE}，待办 ${(instance?.moment?.todos ?? []).length} 条。`,
    next == null
      ? `后续：本轮到结束时没有新的助手文本（${activity === 'no-activity' ? '无可见活动' : activity}）。`
      : `后续：第 ${num(next)} 条事件出现助手文本，活动记为 ${activity}。`,
    `证据：调用事件 ${num(instance?.trigger?.seq)}、结果事件 ${num(instance?.load?.resultSeq)}${instance?.impact?.compactedAt ? `、压缩事件 ${num(instance.impact.compactedAt)}` : ''}。`,
  ]
}