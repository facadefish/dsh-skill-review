export function parseTime(value: unknown): number | null {
  if (value == null || value === '') return null
  if (typeof value === 'number' && Number.isFinite(value)) return value
  const text = String(value).trim()
  if (/^\d+$/.test(text)) {
    const parsed = Number(text)
    return Number.isFinite(parsed) ? parsed : null
  }
  const ms = Date.parse(text)
  return Number.isFinite(ms) ? ms : null
}

/** Local Monday 00:00 (YYYY-MM-DD) bucket key. */
export function weekKey(timestamp: unknown): string | null {
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp)) return null
  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) return null
  const day = (date.getDay() + 6) % 7
  date.setDate(date.getDate() - day)
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const dom = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${dom}`
}
