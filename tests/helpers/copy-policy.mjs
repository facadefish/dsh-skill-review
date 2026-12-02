/**
 * 文案判卷装置：禁词表、证据档位表，以及只被测试用到的措辞规则。
 *
 * 这些以前住在 src/lib/summarize.js 里，随运行时一起发布，但生产代码一次
 * 也没调用过（接口不再跑禁词闸门，只有测试在跑）。文案规则属于测试，
 * 不属于运行时：放在这里，包体里就不会出现一张没人读的禁词表。
 *
 * 依赖的常量仍从 summarize.js 取，避免同一个字面量写两份。
 */
import { NOT_CAPTURED, UNAVAILABLE, ratio } from '../../src/lib/summarize.js'

export const TIERS = Object.freeze(['直接记录', '关联行为', '推定', '不可观察', '估算'])

/** 禁词来自产品原稿 §6：因果动词与解释性语气。 */
export const BANNED = /导致|带来|促成|因为|所以|证明|说明|显著提升/g

/** 找出文本里的禁词；空数组=通过。 */
export function scanBanned(text) {
  const hits = []
  const source = String(text ?? '')
  BANNED.lastIndex = 0
  let match
  while ((match = BANNED.exec(source)) !== null) hits.push(match[0])
  return [...new Set(hits)]
}

export function assertNoBanned(text, where = 'text') {
  const hits = scanBanned(text)
  if (hits.length > 0) throw new Error(`${where} 含禁词：${hits.join('、')}`)
  return text
}

/** 比率的文字写法：带分子分母，缺分母时直说。 */
export function pct(numerator, denominator) {
  const r = ratio(numerator, denominator)
  if (!r) return '分母为 0'
  return `${r.numerator}/${r.denominator}（${Math.round(r.value * 100)}%）`
}

/**
 * 采集专属字段的取值规则。
 * @param {boolean} captured 该会话是否落在采集覆盖范围内
 * @param {unknown} value    实际取到的值
 * @returns {string} 有值给值；采集没覆盖给「当时未安装插件」；覆盖了但没取到给「不可获得」
 */
export function captureOnly(captured, value) {
  if (value != null && value !== '') return String(value)
  return captured ? UNAVAILABLE : NOT_CAPTURED
}
