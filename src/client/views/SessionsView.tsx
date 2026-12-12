import React, { useMemo, useState } from 'react'
import type { RouteState } from '../api-client.ts'
import { EvidenceBadge, formatTimeShort } from '../components/Evidence.tsx'
import { VirtualTableBody } from '../components/VirtualList.tsx'
import { NativeInput, NativeTag } from '../primitives.ts'

export function SessionsView(props: {
  data: any
  onNavigate: (route: RouteState) => void
  t: (k: string) => string
}) {
  const { data, onNavigate, t } = props
  const [query, setQuery] = useState('')
  const [project, setProject] = useState('')
  const [touchedOnly, setTouchedOnly] = useState(false)
  const [excludeSubagents, setExcludeSubagents] = useState(false)
  const unavail = t('state.unavailable')

  const allRows: any[] = data?.rows ?? []
  const projects = useMemo(
    () => [...new Set(allRows.map(r => r.project).filter(Boolean))].sort(),
    [allRows],
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return allRows.filter(row => {
      if (project && row.project !== project) return false
      if (touchedOnly && (row.loads ?? 0) + (row.userLoads ?? 0) === 0) return false
      if (excludeSubagents && (row.origin === 'subagent' || (row.depth ?? 0) > 0)) return false
      if (q && !`${row.title} ${row.project} ${row.id} ${(row.skills ?? []).join(' ')}`.toLowerCase().includes(q)) return false
      return true
    })
  }, [allRows, query, project, touchedOnly, excludeSubagents])

  return (
    <section className="dsr-view dsr-view-sessions" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="dsr-toolbar">
        <NativeInput
          value={query}
          onChange={setQuery}
          placeholder={t('state.searchPlaceholder')}
          className="dsr-search"
        />
        <select
          className="dsr-select"
          aria-label={t('label.project')}
          value={project}
          onChange={e => setProject(e.target.value)}
        >
          <option value="">{t('label.allProjects')}</option>
          {projects.map(p => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <label className="dsr-check-pill">
          <input type="checkbox" checked={touchedOnly} onChange={e => setTouchedOnly(e.target.checked)} />
          <span>{t('label.touchedSkillsOnly')}</span>
        </label>
        <label className="dsr-check-pill">
          <input type="checkbox" checked={excludeSubagents} onChange={e => setExcludeSubagents(e.target.checked)} />
          <span>{t('label.excludeSubagents')}</span>
        </label>
        <NativeTag tone="neutral">{filtered.length} / {allRows.length}</NativeTag>
      </div>

      <div className="dsr-card" style={{ padding: 0, overflow: 'hidden' }}>
        {filtered.length === 0 ? (
          <div style={{ padding: 20 }}>
            <p className="dsr-muted">{t('state.emptyFilter')}</p>
          </div>
        ) : (
          <VirtualTableBody
            rows={filtered}
            renderHeader={() => (
              <tr>
                <th>{t('label.session')}</th>
                <th>{t('label.project')}</th>
                <th className="dsr-num">{t('label.turns')}</th>
                <th className="dsr-num">{t('label.catalogRevisions')}</th>
                <th className="dsr-num">{t('label.loads')}</th>
                <th className="dsr-num">{t('label.failures')}</th>
                <th>{t('label.capture')}</th>
              </tr>
            )}
            renderRow={row => (
              <tr key={row.id}>
                <td>
                  <button type="button" className="dsr-link" onClick={() => onNavigate({ view: 'session', id: row.id })}>
                    {row.title}
                  </button>
                  <div className="dsr-muted dsr-mono">
                    {formatTimeShort(row.updatedAt, unavail)}
                    {(row.origin === 'subagent' || (row.depth ?? 0) > 0) && (
                      <> · <NativeTag tone="info">{t('badge.subagent')}</NativeTag></>
                    )}
                    {(row.skills ?? []).length > 0 && ` · ${(row.skills as string[]).slice(0, 4).join(', ')}`}
                  </div>
                </td>
                <td><NativeTag tone="neutral">{row.project}</NativeTag></td>
                <td className="dsr-num">{row.turns}</td>
                <td className="dsr-num">{row.catalogRevisions}</td>
                <td className="dsr-num">
                  {row.loads}
                  {row.userLoads > 0 && <span className="dsr-muted"> (+{row.userLoads})</span>}
                </td>
                <td className="dsr-num">
                  {row.failures > 0 ? <NativeTag tone="danger">{row.failures}</NativeTag> : '0'}
                </td>
                <td>
                  <EvidenceBadge evidence={row.captureEvidence} t={t} />
                </td>
              </tr>
            )}
          />
        )}
      </div>
    </section>
  )
}
