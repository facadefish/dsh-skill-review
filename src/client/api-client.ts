/**
 * Typed HTTP + SSE client for `/api/dsh-skill-review/*`.
 */
import { useEffect, useState } from 'react'

export const API_BASE = '/api/dsh-skill-review'

export async function apiGet<T = any>(pathWithQuery: string): Promise<T> {
  const res = await fetch(`${API_BASE}${pathWithQuery}`, {
    method: 'GET',
    headers: { accept: 'application/json' },
    credentials: 'same-origin',
  })
  const text = await res.text()
  let parsed: any = null
  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    parsed = { error: { code: 'bad_json', message: text.slice(0, 160) } }
  }
  if (!res.ok) {
    const err = new Error(parsed?.error?.message ?? `HTTP ${res.status}`) as Error & { status?: number; code?: string }
    err.status = res.status
    err.code = parsed?.error?.code ?? (res.status === 503 ? 'indexing' : 'http_error')
    throw err
  }
  return parsed as T
}

export async function apiPost<T = any>(routePath: string, body: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch(`${API_BASE}${routePath}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(body),
  })
  const parsed = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error(parsed?.error?.message ?? `HTTP ${res.status}`) as Error & { status?: number; code?: string }
    err.status = res.status
    err.code = parsed?.error?.code ?? 'http_error'
    throw err
  }
  return parsed as T
}

export function useLiveStream(onUpdate: (ev: { type: string; data: any }) => void): { connected: boolean } {
  const [connected, setConnected] = useState(false)
  useEffect(() => {
    if (typeof EventSource !== 'function') return
    let closed = false
    const es = new EventSource(`${API_BASE}/stream`)
    es.onopen = () => {
      if (!closed) setConnected(true)
    }
    es.onerror = () => {
      if (!closed) setConnected(false)
    }
    const forward = (type: string) => (ev: MessageEvent) => {
      try {
        onUpdate({ type, data: ev.data ? JSON.parse(ev.data) : null })
      } catch {
        onUpdate({ type, data: null })
      }
    }
    es.addEventListener('indexed', forward('indexed'))
    es.addEventListener('capture', forward('capture'))
    es.addEventListener('config', forward('config'))
    return () => {
      closed = true
      es.close()
    }
  }, [onUpdate])
  return { connected }
}

export type RouteState =
  | { view: 'overview' }
  | { view: 'skills' }
  | { view: 'skill'; name: string }
  | { view: 'sessions' }
  | { view: 'session'; id: string }
  | { view: 'instance'; sessionId: string; instanceId: string }
  | { view: 'compare'; skill?: string }

export function parseHash(hash: string): RouteState {
  const clean = String(hash ?? '').replace(/^#\/?/, '').trim()
  if (!clean || clean === 'overview') return { view: 'overview' }
  const parts = clean.split('/').map(s => {
    try {
      return decodeURIComponent(s)
    } catch {
      return s
    }
  })
  if (parts[0] === 'skills') return { view: 'skills' }
  if (parts[0] === 'skill' && parts[1]) return { view: 'skill', name: parts.slice(1).join('/') }
  if (parts[0] === 'sessions') return { view: 'sessions' }
  if (parts[0] === 'session' && parts[1]) return { view: 'session', id: parts[1] }
  if (parts[0] === 'instance' && parts[1] && parts[2]) return { view: 'instance', sessionId: parts[1], instanceId: parts[2] }
  if (parts[0] === 'compare') return { view: 'compare', skill: parts[1] || undefined }
  return { view: 'overview' }
}

export function routeToHash(route: RouteState): string {
  if (route.view === 'overview') return '#/overview'
  if (route.view === 'skills') return '#/skills'
  if (route.view === 'skill') return `#/skill/${encodeURIComponent(route.name)}`
  if (route.view === 'sessions') return '#/sessions'
  if (route.view === 'session') return `#/session/${encodeURIComponent(route.id)}`
  if (route.view === 'instance') return `#/instance/${encodeURIComponent(route.sessionId)}/${encodeURIComponent(route.instanceId)}`
  if (route.view === 'compare') return route.skill ? `#/compare/${encodeURIComponent(route.skill)}` : '#/compare'
  return '#/overview'
}
