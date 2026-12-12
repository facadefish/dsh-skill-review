import crypto from 'node:crypto'
import type { SkillResourceBase } from '../schema/telemetry.ts'

export function sha256(text: string): string {
  return crypto.createHash('sha256').update(String(text), 'utf8').digest('hex')
}

/** Concatenate all text blocks from `message.content[]`. */
export function textOf(message: unknown): string {
  const parts = (message as { content?: unknown } | null | undefined)?.content
  if (!Array.isArray(parts)) return ''
  let out = ''
  for (const part of parts) {
    if (part && typeof (part as { text?: unknown }).text === 'string') {
      out += (part as { text: string }).text
    }
  }
  return out
}

/** Collapse whitespace into a bounded single-line excerpt. */
export function excerpt(text: unknown, limit = 200): string {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim()
  return clean.length > limit ? `${clean.slice(0, limit)}…` : clean
}

const INSTRUCTIONS_OPEN = '<skill_instructions>'
const INSTRUCTIONS_CLOSE = '</skill_instructions>'
const RESOURCES_OPEN = '<skill_resources>'
const RESOURCES_CLOSE = '</skill_resources>'

export interface ExtractedSkillContent {
  readonly body: string
  readonly chars: number
  readonly hash: string
  readonly resourceBase: SkillResourceBase | null
  readonly version: string | null
}

/**
 * Extract skill instructions body, content hash, resource base and frontmatter version
 * from a rendered skill result or invocation message.
 */
export function extractContent(text: unknown): ExtractedSkillContent {
  const source = String(text ?? '')
  const open = source.indexOf(INSTRUCTIONS_OPEN)
  const close = source.lastIndexOf(INSTRUCTIONS_CLOSE)
  const body = open >= 0 && close > open
    ? source.slice(open + INSTRUCTIONS_OPEN.length, close).trim()
    : source.trim()

  const resOpen = source.indexOf(RESOURCES_OPEN)
  const resClose = source.indexOf(RESOURCES_CLOSE)
  const resources = resOpen >= 0 && resClose > resOpen
    ? source.slice(resOpen + RESOURCES_OPEN.length, resClose)
    : ''

  return {
    body,
    chars: source.length,
    hash: sha256(body.length > 0 ? body : source),
    resourceBase: resourceBaseOf(resources, source),
    version: versionOf(body),
  }
}

export function resourceBaseOf(resourcesText: string, fullText = ''): SkillResourceBase | null {
  const dirMatch = /Base directory for this skill:\s*(.+)/.exec(resourcesText)
  if (dirMatch) return { kind: 'directory', path: dirMatch[1].trim() }
  const providerMatch = /managed by provider\s+"([^"]+)"/.exec(resourcesText)
  if (providerMatch) return { kind: 'opaque', description: providerMatch[1] }
  const urlMatch = /https?:\/\/[^\s)>\]`]+/.exec(resourcesText || fullText)
  if (urlMatch) return { kind: 'url', url: urlMatch[0] }
  return null
}

export function versionOf(body: unknown): string | null {
  const head = String(body ?? '').slice(0, 4096)
  const match = /^\s*version:\s*([^\s#]+)\s*$/m.exec(head)
  return match ? match[1] : null
}
