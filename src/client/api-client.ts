/**
 * Typed HTTP + SSE client for `/api/dsh-skill-review/*`.
 *
 * When `http.requireToken` is enabled on the host, the user enters the Bearer token
 * from `<dshHome>/skill-review/token` in the UI unlock card. The token is kept only
 * in memory / `sessionStorage` (never URL query strings) and sent via
 * `Authorization: Bearer <token>` on REST calls, authenticated SSE, and report downloads.
 */
import { useEffect, useState } from 'react'

export const API_BASE = '/api/dsh-skill-review'
const TOKEN_STORAGE_KEY = 'dsh_skill_review_api_token'

let memoryToken: string | null = null
const tokenListeners = new Set<() => void>()

export function getStoredToken(): string | null {
  if (memoryToken) return memoryToken
  try {
    const val = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(TOKEN_STORAGE_KEY) : null
    if (val && val.trim()) {
      memoryToken = val.trim()
      return memoryToken
    }
  } catch {
    // sessionStorage unavailable in restricted environments
  }
  return null
}

export function setStoredToken(token: string | null): void {
  const clean = typeof token === 'string' && token.trim().length > 0 ? token.trim() : null
  memoryToken = clean
  try {
    if (typeof sessionStorage !== 'undefined') {
      if (clean) sessionStorage.setItem(TOKEN_STORAGE_KEY, clean)
      else sessionStorage.removeItem(TOKEN_STORAGE_KEY)
    }
  } catch {
    // ignore storage errors
  }
  for (const fn of [...tokenListeners]) {
    try {
      fn()
    } catch {
      // ignore listener errors
    }
  }
}

export function clearStoredToken(): void {
  setStoredToken(null)
}

export function onTokenChange(fn: () => void): () => void {
  tokenListeners.add(fn)
  return () => {
    tokenListeners.delete(fn)
  }
}

export function authHeaders(): Record<string, string> {
  const token = getStoredToken()
  return token ? { authorization: `Bearer ${token}` } : {}
}

export function isAuthError(err: unknown): boolean {
  const e = err as { status?: number; code?: string } | null | undefined
  return e?.status === 401 || e?.code === 'unauthorized'
}

export async function apiGet<T = any>(pathWithQuery: string): Promise<T> {
  const res = await fetch(`${API_BASE}${pathWithQuery}`, {
    method: 'GET',
    headers: { accept: 'application/json', ...authHeaders() },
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
    err.code = parsed?.error?.code ?? (res.status === 503 ? 'indexing' : res.status === 401 ? 'unauthorized' : 'http_error')
    throw err
  }
  return parsed as T
}

export async function apiPost<T = any>(routePath: string, body: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch(`${API_BASE}${routePath}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', ...authHeaders() },
    credentials: 'same-origin',
    body: JSON.stringify(body),
  })
  const text = typeof res.text === 'function' ? await res.text() : ''
  let parsed: any = {}
  if (text) {
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = {}
    }
  } else if (typeof res.json === 'function') {
    parsed = await res.json().catch(() => ({}))
  }
  if (!res.ok) {
    const err = new Error(parsed?.error?.message ?? `HTTP ${res.status}`) as Error & { status?: number; code?: string }
    err.status = res.status
    err.code = parsed?.error?.code ?? (res.status === 401 ? 'unauthorized' : 'http_error')
    throw err
  }
  return parsed as T
}

/** Download a report or export using `fetch()` so Bearer tokens are sent via Authorization header. */
export async function apiDownload(pathWithQuery: string, filename: string): Promise<void> {
  const res = await fetch(`${API_BASE}${pathWithQuery}`, {
    method: 'GET',
    headers: { ...authHeaders() },
    credentials: 'same-origin',
  })
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}`) as Error & { status?: number; code?: string }
    err.status = res.status
    err.code = res.status === 401 ? 'unauthorized' : 'http_error'
    throw err
  }
  const blob = await res.blob()
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && typeof document !== 'undefined') {
    const url = URL.createObjectURL(blob)
    try {
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      a.click()
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    }
  }
}

function dispatchSseBlock(block: string, onUpdate: (ev: { type: string; data: any }) => void): void {
  let eventType = 'message'
  const dataLines: string[] = []
  for (const rawLine of block.split(/\r?\n/)) {
    if (!rawLine || rawLine.startsWith(':')) continue
    if (rawLine.startsWith('event:')) eventType = rawLine.slice(6).trim()
    else if (rawLine.startsWith('data:')) dataLines.push(rawLine.slice(5).trim())
  }
  if (dataLines.length === 0) return
  if (eventType !== 'indexed' && eventType !== 'capture' && eventType !== 'config') return
  const payload = dataLines.join('\n')
  try {
    onUpdate({ type: eventType, data: payload ? JSON.parse(payload) : null })
  } catch {
    onUpdate({ type: eventType, data: null })
  }
}

export function useLiveStream(
  onUpdate: (ev: { type: string; data: any }) => void,
  enabled = true,
): { connected: boolean } {
  const [connected, setConnected] = useState(false)
  const [tokenRev, setTokenRev] = useState(0)

  useEffect(() => onTokenChange(() => setTokenRev(v => v + 1)), [])

  useEffect(() => {
    if (!enabled) {
      setConnected(false)
      return
    }
    const token = getStoredToken()
    let closed = false

    // Authenticated SSE path: EventSource cannot attach custom Authorization headers,
    // so when a Bearer token is set, stream via fetch() with Authorization header.
    if (token) {
      if (typeof fetch !== 'function') return
      const controller = typeof AbortController === 'function' ? new AbortController() : null
      ;(async () => {
        try {
          const res = await fetch(`${API_BASE}/stream`, {
            method: 'GET',
            headers: { accept: 'text/event-stream', authorization: `Bearer ${token}` },
            credentials: 'same-origin',
            signal: controller?.signal,
          })
          if (!res.ok || !res.body || typeof res.body.getReader !== 'function') {
            if (!closed) setConnected(false)
            return
          }
          if (!closed) setConnected(true)
          const reader = res.body.getReader()
          const decoder = new TextDecoder()
          let buffer = ''
          while (!closed) {
            const { value, done } = await reader.read()
            if (done) break
            buffer += decoder.decode(value, { stream: true })
            let sep = buffer.indexOf('\n\n')
            while (sep >= 0) {
              const block = buffer.slice(0, sep)
              buffer = buffer.slice(sep + 2)
              dispatchSseBlock(block, onUpdate)
              sep = buffer.indexOf('\n\n')
            }
          }
        } catch {
          // aborted or network drop
        } finally {
          if (!closed) setConnected(false)
        }
      })()
      return () => {
        closed = true
        controller?.abort()
      }
    }

    if (typeof EventSource !== 'function') return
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
  }, [onUpdate, enabled, tokenRev])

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
