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
