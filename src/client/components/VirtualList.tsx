/**
 * Lightweight zero-dependency virtualized window for large session lists (5,000+ rows at 60fps).
 */
import React, { useState, useMemo } from 'react'

export function VirtualTableBody<T>(props: {
  rows: readonly T[]
  rowHeight?: number
  maxHeight?: number
  overscan?: number
  renderHeader: () => React.ReactNode
  renderRow: (row: T, index: number) => React.ReactNode
}) {
  const { rows, rowHeight = 42, maxHeight = 560, overscan = 10, renderHeader, renderRow } = props
  const [scrollTop, setScrollTop] = useState(0)

  const shouldVirtualize = rows.length > 80
  const { start, end, padTop, padBottom } = useMemo(() => {
    if (!shouldVirtualize) return { start: 0, end: rows.length, padTop: 0, padBottom: 0 }
    const visible = Math.ceil(maxHeight / rowHeight)
    const s = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan)
    const e = Math.min(rows.length, s + visible + overscan * 2)
    return {
      start: s,
      end: e,
      padTop: s * rowHeight,
      padBottom: Math.max(0, (rows.length - e) * rowHeight),
    }
  }, [shouldVirtualize, rows.length, scrollTop, maxHeight, rowHeight, overscan])

  const slice = rows.slice(start, end)

  return (
    <div
      className="dsr-table-wrap"
      style={shouldVirtualize ? { maxHeight, overflowY: 'auto' } : undefined}
      onScroll={shouldVirtualize ? e => setScrollTop(e.currentTarget.scrollTop) : undefined}
    >
      <table className="dsr-table">
        <thead>{renderHeader()}</thead>
        <tbody>
          {padTop > 0 && (
            <tr aria-hidden="true">
              <td colSpan={20} style={{ height: padTop, padding: 0, border: 'none' }} />
            </tr>
          )}
          {slice.map((row, idx) => renderRow(row, start + idx))}
          {padBottom > 0 && (
            <tr aria-hidden="true">
              <td colSpan={20} style={{ height: padBottom, padding: 0, border: 'none' }} />
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}
