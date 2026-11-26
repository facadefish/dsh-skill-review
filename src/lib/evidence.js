/**
 * 证据契约（设计 §6）。API 只输出稳定英文代码，中英文文案与配色由客户端决定。
 *
 * 为什么要这么一层：以前接口直接把「直接记录 / 推定 / 不可观察」当字段值传给
 * 前端，前端再拿中文串做 CSS 选择器和逻辑判断。改一个字面量就会同时打断
 * 样式与判断，而且「缺失」的三种原因（没采集 / 不可观察 / 不可获得）被压成
 * 一个字符串，页面上分不清是当时没人在记，还是这台机器根本没有这类事件。
 *
 * 现在固定五个 kind 与三个 reason：
 *
 *   kind    fact         日志、采集或带观测时间的注册表直接记录
 *           association  仅时间相邻的后续行为，不表示因果
 *           inference    路径等规则推导
 *           estimate     token 等估算值
 *           missing      没有值，原因看 reason
 *   source  log | capture | registry | path | null
 *   reason  not-captured | unobservable | unavailable | null
 *   at      实际观测时间（epoch ms），未知为 null
 *
 * @module lib/evidence
 */

export const EVIDENCE_KINDS = Object.freeze(['fact', 'association', 'inference', 'estimate', 'missing'])
export const EVIDENCE_SOURCES = Object.freeze(['log', 'capture', 'registry', 'path'])
export const EVIDENCE_REASONS = Object.freeze(['not-captured', 'unobservable', 'unavailable'])

const make = (kind, source = null, reason = null, at = null) => ({ kind, source, reason, at })

/** 直接记录。`source` 说明这条事实是从哪一类记录里抄来的。 */
export const fact = (source = 'log', at = null) => make('fact', source, null, at)

/** 同窗口内的时间相邻行为。 */
export const association = (source = 'log') => make('association', source)

/** 规则推导，例如按路径前缀猜来源。 */
export const inference = (source = 'path') => make('inference', source)

/** 估算值，例如按字符密度估 token。 */
export const estimate = (source = 'log') => make('estimate', source)

/** 缺失。`reason` 必须说清是哪一种沉默。 */
export const missing = reason => {
  if (!EVIDENCE_REASONS.includes(reason)) throw new Error(`未知缺失原因：${reason}`)
  return make('missing', null, reason)
}

/**
 * 采集覆盖 → 证据。覆盖完整才算采集事实；覆盖不到或超出覆盖区间的，
 * 是「当时未安装插件」与「这一段时间不可获得」两种不同的沉默。
 */
export function coverageEvidence(coverage) {
  if (coverage === 'captured') return fact('capture')
  if (coverage === 'not-captured') return missing('not-captured')
  return missing('unavailable')
}

/** 数据属性用：`fact:log`、`missing:not-captured`，便于 CSS 只按稳定代码选择。 */
export function evidenceKey(evidence) {
  if (!evidence) return null
  if (evidence.kind === 'missing') return `missing:${evidence.reason}`
  return `${evidence.kind}:${evidence.source ?? 'none'}`
}

/** 是否是一个形状合法的证据对象。测试与接口边界共用。 */
export function isEvidence(value) {
  if (!value || typeof value !== 'object') return false
  if (!EVIDENCE_KINDS.includes(value.kind)) return false
  if (value.source !== null && !EVIDENCE_SOURCES.includes(value.source)) return false
  if (value.reason !== null && !EVIDENCE_REASONS.includes(value.reason)) return false
  if (value.kind === 'missing' && value.reason === null) return false
  if (value.kind !== 'missing' && value.reason !== null) return false
  return true
}
