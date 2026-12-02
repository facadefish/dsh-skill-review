/**
 * 时间工具：查询参数解析与按周分桶。
 *
 * 两件事都在视图层之外：`parseTime()` 决定「这个查询参数能不能解析」，
 * `weekKey()` 决定「这个时间点属于哪一周」。它们与页面形状无关，
 * 所以单独放这里，视图只负责调用。
 *
 * @module lib/time-bucket
 */

/** 一周的毫秒数。 */
export const WEEKDAYS = 24 * 60 * 60 * 1000

/**
 * 把查询参数解析成毫秒时间戳。
 *
 * 解析不出来返回 null（调用方据此决定 400），不猜、不回落成「今天」。
 * 纯数字字符串按毫秒时间戳处理，其余交给 `Date.parse`。
 *
 * @param {unknown} value
 * @returns {number|null}
 */
export function parseTime(value) {
  if (value == null || value === '') return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  const asNumber = Number(value)
  if (Number.isFinite(asNumber) && /^\d+$/.test(String(value))) return asNumber
  const parsed = Date.parse(String(value))
  return Number.isFinite(parsed) ? parsed : null
}

/**
 * 周一 00:00 作为周键（按本地日期输出，不能用 `toISOString` —— 东八区会被 UTC 拉回前一天）。
 *
 * @param {number} epochMs
 * @returns {string|null} `YYYY-MM-DD`，输入不是有限数时返回 null
 */
export function weekKey(epochMs) {
  if (!Number.isFinite(epochMs)) return null
  const date = new Date(epochMs)
  date.setHours(0, 0, 0, 0)
  const day = (date.getDay() + 6) % 7
  date.setDate(date.getDate() - day)
  const pad = (value) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}
