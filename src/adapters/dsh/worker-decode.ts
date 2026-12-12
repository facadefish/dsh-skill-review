/**
 * Worker thread for parallel RFC 8878 streaming zstd decompression + session analysis.
 */
import { parentPort } from 'node:worker_threads'
import { readSessionLogAsync } from './logfile.ts'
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

if (parentPort) {
  parentPort.on('message', async (msg: WorkerDecodeRequest) => {
    const results: WorkerDecodeItemResult[] = []
    for (const item of msg.jobs) {
      const read = await readSessionLogAsync(item.file)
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
