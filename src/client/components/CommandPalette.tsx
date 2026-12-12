import React, { useMemo, useState } from 'react'
import { NativeInput, NativeTag } from '../primitives.ts'
import type { RouteState } from '../api-client.ts'

export interface PaletteItem {
  id: string
  group: string
  label: string
  meta?: string
  run: () => void
}

export function CommandPalette(props: {
  open: boolean
  onClose: () => void
  onNavigate: (route: RouteState) => void
  onRefresh: () => void
  skills: ReadonlyArray<{ name: string; loads: number; exposures: number }>
  sessions: ReadonlyArray<{ id: string; title: string; project: string }>
  t: (k: string) => string
}) {
  const { open, onClose, onNavigate, onRefresh, skills, sessions, t } = props
  const [query, setQuery] = useState('')

  const items = useMemo<PaletteItem[]>(() => {
    const base: PaletteItem[] = [
      { id: 'v-ov', group: t('palette.views'), label: t('nav.overview'), run: () => onNavigate({ view: 'overview' }) },
      { id: 'v-sk', group: t('palette.views'), label: t('nav.skills'), run: () => onNavigate({ view: 'skills' }) },
      { id: 'v-se', group: t('palette.views'), label: t('nav.sessions'), run: () => onNavigate({ view: 'sessions' }) },
      { id: 'v-cp', group: t('palette.views'), label: t('nav.compare'), run: () => onNavigate({ view: 'compare' }) },
      { id: 'a-rf', group: t('palette.actions'), label: t('action.refresh'), run: onRefresh },
    ]
    for (const s of skills.slice(0, 80)) {
      base.push({
        id: `sk-${s.name}`,
        group: t('palette.skills'),
        label: s.name,
        meta: `${s.loads} / ${s.exposures}`,
        run: () => onNavigate({ view: 'skill', name: s.name }),
      })
    }
    for (const sess of sessions.slice(0, 60)) {
      base.push({
        id: `se-${sess.id}`,
        group: t('palette.sessions'),
        label: sess.title,
        meta: sess.project,
        run: () => onNavigate({ view: 'session', id: sess.id }),
      })
    }
    const q = query.trim().toLowerCase()
    if (!q) return base.slice(0, 24)
    return base
      .filter(it => `${it.label} ${it.meta ?? ''} ${it.group}`.toLowerCase().includes(q))
      .slice(0, 30)
  }, [query, skills, sessions, onNavigate, onRefresh, t])

  if (!open) return null

  return (
    <div
      className="dsr-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t('action.quickJump')}
      onClick={e => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="dsr-modal" onKeyDown={e => e.key === 'Escape' && onClose()}>
        <div className="dsr-modal-head">
          <NativeInput
            value={query}
            onChange={setQuery}
            placeholder={t('palette.placeholder')}
            autoFocus
            className="dsr-palette-input"
          />
          <button type="button" className="dsr-btn dsr-btn-ghost" onClick={onClose}>
            Esc
          </button>
        </div>
        <div className="dsr-modal-body">
          {items.length === 0 ? (
            <p className="dsr-muted">{t('state.emptyFilter')}</p>
          ) : (
            items.map(item => (
              <button
                key={item.id}
                type="button"
                className="dsr-palette-item"
                onClick={() => {
                  item.run()
                  onClose()
                }}
              >
                <span>
                  <NativeTag tone="neutral">{item.group}</NativeTag>{' '}
                  <span>{item.label}</span>
                </span>
                {item.meta && <span className="dsr-mono dsr-muted">{item.meta}</span>}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
