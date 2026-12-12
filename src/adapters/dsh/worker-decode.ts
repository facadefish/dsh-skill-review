/**
 * Worker thread for parallel RFC 8878 streaming zstd decompression + session analysis.
 * Projects non-skill bulk payloads on the fly during streaming decode so huge 35MB+ logs
 * never materialize 130MB+ of discarded tool output / base64 attachments in memory.
 */
import fsp from 'node:fs/promises'
import path from 'node:path'
import { parentPort } from 'node:worker_threads'
import { streamZstdLinesAsync } from './zstd.ts'
import { analyzeSession, EMPTY_COUNTS } from '../../core/parse.ts'
import { slimRecord } from '../../core/record.ts'
import { INDEX_SCHEMA_VERSION } from '../../schema/telemetry.ts'

export interface WorkerDecodeRequest {
  readonly taskId: number
  readonly jobs: Array<{
    readonly id: string
    readonly file: string
    readonly mtimeMs: number
    readonly sizeBytes: number
  }>
}

export interface WorkerDecodeItemResult {
  readonly id: string
  readonly record: ReturnType<typeof slimRecord>
  readonly error: string | null
  readonly frames: number
  readonly failedFrames: number
  readonly badLines: number
}

function projectEventForAnalysis(
  parsed: Record<string, any>,
  skillCallIds: Set<string>,
): Record<string, any> {
  const type = parsed.type
  if (type === 'tool/call') {
    const data = parsed.data
    if (data?.name === 'skill') {
      if (data.callId != null) skillCallIds.add(String(data.callId))
      return parsed
    }
    // Non-skill tool calls only need name/seq/time/turn/step (drop multi-MB write_file args)
    return {
      type,
      seq: parsed.seq,
      time: parsed.time,
      data: { name: data?.name, turn: data?.turn, step: data?.step },
    }
  }
  if (type === 'tool/result') {
    const callId = parsed.data?.message?.source?.callId
    if (callId != null && skillCallIds.has(String(callId))) {
      return parsed
    }
    // Non-skill tool outputs are only counted in `counts.events`
    return { type, seq: parsed.seq, time: parsed.time }
  }
  if (type === 'assistant/message') {
    const content = parsed.data?.message?.content
    if (Array.isArray(content)) {
      let text = ''
      for (const part of content) {
        if (part && typeof part === 'object' && typeof part.text === 'string' && text.length < 1024) {
          text += (text ? '\n' : '') + part.text.slice(0, 1024 - text.length)
        }
      }
      return {
        type,
        seq: parsed.seq,
        time: parsed.time,
        data: { turn: parsed.data?.turn, step: parsed.data?.step, message: { content: text ? [{ type: 'text', text }] : [] } },
      }
    }
    return parsed
  }
  if (type === 'user/message') {
    const kind = parsed.data?.source?.kind
    if (kind === 'skill-catalog' || kind === 'skill-invocation') return parsed
    if (kind === undefined || kind === 'user') {
      const content = parsed.data?.content
      if (Array.isArray(content)) {
        let text = ''
        for (const part of content) {
          if (part && typeof part === 'object' && typeof part.text === 'string' && text.length < 1024) {
            text += (text ? '\n' : '') + part.text.slice(0, 1024 - text.length)
          }
        }
        return {
          type,
          seq: parsed.seq,
          time: parsed.time,
          data: { turn: parsed.data?.turn, step: parsed.data?.step, source: parsed.data?.source, content: text ? [{ type: 'text', text }] : [] },
        }
      }
    }
    return { type, seq: parsed.seq, time: parsed.time }
  }
  return parsed
}

async function readProjectedLogAsync(file: string) {
  let buf: Buffer
  try {
    buf = await fsp.readFile(file)
  } catch (err: any) {
    return { header: {}, events: [], badLines: 0, frames: 0, failedFrames: 0, error: `read: ${err?.message ?? err}` }
  }

  let header: Record<string, unknown> | null = null
  const events: Array<Record<string, any>> = []
  const skillCallIds = new Set<string>()
  let badLines = 0

  const consumeLine = (rawLine: string) => {
    if (rawLine.trim().length === 0) return
    try {
      const parsed = JSON.parse(rawLine)
      if (!parsed || typeof parsed !== 'object') return
      if (parsed.type === 'session' && header === null) {
        header = parsed
        return
      }
      events.push(projectEventForAnalysis(parsed, skillCallIds))
    } catch {
      badLines += 1
    }
  }

  if (!file.endsWith('.zstd')) {
    const text = buf.toString('utf8')
    let start = 0
    for (let i = 0; i <= text.length; i += 1) {
      if (i === text.length || text.charCodeAt(i) === 10) {
        if (i > start) consumeLine(text.slice(start, i))
        start = i + 1
      }
    }
    return { header: header ?? { id: path.basename(path.dirname(file)), version: null }, events, badLines, frames: 1, failedFrames: 0, error: null }
  }

  try {
    const meta = await streamZstdLinesAsync(buf, consumeLine)
    return {
      header: header ?? { id: path.basename(path.dirname(file)), version: null },
      events,
      badLines,
      frames: meta.frames,
      failedFrames: meta.failedFrames,
      error: null,
    }
  } catch (err: any) {
    return { header: {}, events: [], badLines, frames: 0, failedFrames: 0, error: `zstd: ${err?.message ?? err}` }
  }
}

if (parentPort) {
  parentPort.on('message', async (msg: WorkerDecodeRequest) => {
    const results: WorkerDecodeItemResult[] = []
    for (const item of msg.jobs) {
      const read = await readProjectedLogAsync(item.file)
      if (read.error) {
        results.push({
          id: item.id,
          error: read.error,
          frames: read.frames,
          failedFrames: read.failedFrames,
          badLines: read.badLines,
          record: {
            schemaVersion: INDEX_SCHEMA_VERSION,
            session: {
              id: item.id,
              title: null,
              cwd: '',
              project: '未命名项目',
              createdAt: null,
              updatedAt: item.mtimeMs,
              origin: null,
              parent: null,
              depth: 0,
              agentPreset: null,
              isSeeded: false,
              subagent: false,
              harness: 'dsh',
            },
            revision: { mtimeMs: item.mtimeMs, sizeBytes: item.sizeBytes },
            counts: { ...EMPTY_COUNTS },
            catalogs: [],
            invocations: [],
            loads: [],
            results: [],
            instances: [],
            timeline: [],
            turns: [],
            blanks: [],
            compactions: [],
            workspace: [],
            capture: { coverage: null },
            unreadable: read.error,
          },
        })
        continue
      }
      const analyzed = analyzeSession(read.header, read.events, {
        mtimeMs: item.mtimeMs,
        sizeBytes: item.sizeBytes,
        harness: 'dsh',
      })
      const slim = slimRecord(analyzed)
      results.push({
        id: item.id,
        error: null,
        frames: read.frames,
        failedFrames: read.failedFrames,
        badLines: read.badLines,
        record: slim,
      })
    }
    parentPort!.postMessage({ taskId: msg.taskId, results })
  })
}
