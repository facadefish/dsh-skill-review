import type { RatioValue, SkillInstance } from '../schema/telemetry.ts'

export function ratio(numerator: number, denominator: number): RatioValue | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return null
  return { numerator, denominator, value: numerator / denominator }
}

export function num(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : '不可获得'
}

export const UNAVAILABLE = '不可获得'
export const UNOBSERVABLE = '不可观察'
export const NOT_CAPTURED = '当时未采集'

export function captureNotice(captured: boolean): string | null {
  if (captured) return null
  return '本会话没有旁路采集文件：只有旁路采集才能拿到的字段（例如改动文件清单）显示为「当时未采集」。'
}

export function overviewSummary(m: {
  sessions?: number
  skills?: number
  triggers?: number
  loads?: number
  failures?: number
}): string {
  return `${num(m?.sessions)} 个会话、${num(m?.skills)} 个技能出现候选目录；触发 ${num(m?.triggers)} 次、加载 ${num(m?.loads)} 次（失败 ${num(m?.failures)} 次）。`
}

export function profileSummary(p: {
  exposures?: number
  sessions?: number
  loads?: number
  failures?: number
}): string {
  return `在 ${num(p?.exposures)} 个会话曝光，${num(p?.sessions)} 个会话触发；加载 ${num(p?.loads)} 次，失败 ${num(p?.failures)} 次。`
}

export function sessionSummary(s: {
  turns?: number
  skills?: number
  loads?: number
  failures?: number
}): string {
  return `本会话共 ${num(s?.turns)} 轮，${num(s?.skills)} 个技能被加载 ${num(s?.loads)} 次（失败 ${num(s?.failures)} 次）。`
}

export function instanceSentences(instance: Partial<SkillInstance> | null | undefined): string[] {
  const seq = instance?.trigger?.seq
  const skill = instance?.skill ?? '?'
  const ok = instance?.load?.ok
  const chars = instance?.load?.chars
  const ms = instance?.load?.ms
  const activity = instance?.activity ?? 'pending'
  const next = instance?.impact?.nextAssistantSeq
  return [
    `触发：第 ${num(seq)} 条事件调用 ${skill}（${instance?.trigger?.kind === 'user' ? '用户显式调用' : '模型调用'}）。`,
    ok === null || ok === undefined
      ? `加载：没有匹配到结果事件，状态记为未完成（第 ${num(seq)} 条事件之后）。`
      : `加载：${ok ? '成功' : '失败'}，注入 ${num(chars)} 字符，耗时 ${ms == null ? UNAVAILABLE : `${num(ms)} 毫秒`}。`,
    `当时：第 ${num(instance?.moment?.turn)} 轮，计划模式 ${instance?.moment?.planMode === true ? '开' : instance?.moment?.planMode === false ? '关' : UNOBSERVABLE}，待办 ${(instance?.moment?.todos ?? []).length} 条。`,
    next == null
      ? `后续：本轮到结束时没有新的助手文本（${activity === 'no-activity' ? '无可见活动' : activity}）。`
      : `后续：第 ${num(next)} 条事件出现助手文本，活动记为 ${activity}。`,
    `证据：调用事件 ${num(instance?.trigger?.seq)}、结果事件 ${num(instance?.load?.resultSeq)}${instance?.impact?.compactedAt ? `、压缩事件 ${num(instance.impact.compactedAt)}` : ''}。`,
  ]
}
