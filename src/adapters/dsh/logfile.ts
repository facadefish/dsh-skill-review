/**
 * Read-only DSH session log reader (multi-frame zstd JSONL).
 * Uses RFC 8878 structural frame scanning from `./zstd.ts`.
 */
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import type { CanonicalLogRead, HarnessLogDescriptor } from '../../schema/telemetry.ts'
import { decodeZstdFrames, streamZstdLinesAsync } from './zstd.ts'

export const LOG_BASENAME = 'session.v4.jsonl.zstd'
const LOG_PATTERN = /^session\.v(\d+)\.jsonl(\.zstd)?$/

export function parseJsonLines(text: string): { lines: Array<Record<string, any>>; badLines: number } {
  const lines: Array<Record<string, any>> = []
  let badLines = 0
  let start = 0
  for (let i = 0; i <= text.length; i += 1) {
    if (i === text.length || text.charCodeAt(i) === 10) {
      if (i > start) {
        const slice = text.slice(start, i)
        if (slice.trim().length > 0) {
          try {
            lines.push(JSON.parse(slice))
          } catch {
            badLines += 1
          }
        }
      }
      start = i + 1
    }
  }
  return { lines, badLines }
}

function splitHeaderAndEvents(file: string, text: string, meta: { frames: number; failedFrames: number; tornRecovered: boolean }): CanonicalLogRead {
  const { lines, badLines } = parseJsonLines(text)
  let header: Record<string, unknown> | null = null
  const events: Array<Record<string, unknown>> = []
  for (const line of lines) {
    if (line && line.type === 'session' && header === null) {
      header = line
      continue
    }
    events.push(line)
  }
  if (!header) {
    header = { id: path.basename(path.dirname(file)), version: null }
  }
  return {
    header,
    events,
    badLines,
    frames: meta.frames,
    failedFrames: meta.failedFrames,
    tornRecovered: meta.tornRecovered,
    error: null,
  }
}

export function readSessionLog(file: string): CanonicalLogRead {
  const blank: CanonicalLogRead = {
    header: {},
    events: [],
    badLines: 0,
    frames: 0,
    failedFrames: 0,
    tornRecovered: false,
    error: null,
  }
  let buf: Buffer
  try {
    buf = fs.readFileSync(file)
  } catch (err: any) {
    return { ...blank, error: `read: ${err?.message ?? err}` }
  }
  if (!file.endsWith('.zstd')) {
    return splitHeaderAndEvents(file, buf.toString('utf8'), { frames: 1, failedFrames: 0, tornRecovered: false })
  }
  try {
    const decoded = decodeZstdFrames(buf)
    return splitHeaderAndEvents(file, decoded.text, decoded)
  } catch (err: any) {
    return { ...blank, error: `zstd: ${err?.message ?? err}` }
  }
}

export async function readSessionLogAsync(file: string): Promise<CanonicalLogRead> {
  const blank: CanonicalLogRead = {
    header: {},
    events: [],
    badLines: 0,
    frames: 0,
    failedFrames: 0,
    tornRecovered: false,
    error: null,
  }
  let buf: Buffer
  try {
    buf = await fsp.readFile(file)
  } catch (err: any) {
    return { ...blank, error: `read: ${err?.message ?? err}` }
  }
  if (!file.endsWith('.zstd')) {
    return splitHeaderAndEvents(file, buf.toString('utf8'), { frames: 1, failedFrames: 0, tornRecovered: false })
  }
  try {
    let header: Record<string, unknown> | null = null
    const events: Array<Record<string, unknown>> = []
    let badLines = 0
    const meta = await streamZstdLinesAsync(buf, rawLine => {
      if (rawLine.trim().length === 0) return
      try {
        const parsed = JSON.parse(rawLine)
        if (parsed && parsed.type === 'session' && header === null) {
          header = parsed
        } else {
          events.push(parsed)
        }
      } catch {
        badLines += 1
      }
    })
    if (!header) header = { id: path.basename(path.dirname(file)), version: null }
    return {
      header,
      events,
      badLines,
      frames: meta.frames,
      failedFrames: meta.failedFrames,
      tornRecovered: meta.tornRecovered,
      error: null,
    }
  } catch (err: any) {
    return { ...blank, error: `zstd: ${err?.message ?? err}` }
  }
}

/**
 * List DSH session log files sorted ascending by mtime.
 * Supports `session.v4.jsonl.zstd` as well as forward-compatible `session.v5.jsonl.zstd` / `.jsonl`.
 */
export function listSessionLogs(root: string): HarnessLogDescriptor[] {
  const out: HarnessLogDescriptor[] = []
  const stack = [root]
  while (stack.length > 0) {
    const dir = stack.pop()!
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const ent of entries) {
      const full = path.join(dir, ent.name)
      if (ent.isDirectory()) {
        stack.push(full)
        continue
      }
      const match = LOG_PATTERN.exec(ent.name)
      if (!match) continue
      const version = Number(match[1])
      if (version < 4) continue
      try {
        const st = fs.statSync(full)
        out.push({
          id: path.basename(dir),
          file: full,
          dir,
          sizeBytes: st.size,
          mtimeMs: st.mtimeMs,
          harness: 'dsh',
          formatVersion: version,
        })
      } catch {
        // File in mid-rename/delete; skip for this pass
      }
    }
  }
  out.sort((a, b) => a.mtimeMs - b.mtimeMs)
  return out
}
