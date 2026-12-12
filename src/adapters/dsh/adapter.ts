import type { HarnessLogAdapter } from '../../schema/telemetry.ts'
import { listSessionLogs, readSessionLog, readSessionLogAsync } from './logfile.ts'

export const dshLogAdapter: HarnessLogAdapter = {
  id: 'dsh',
  displayName: 'DeepSeek Harness (v4/v5 zstd JSONL)',
  listLogs: listSessionLogs,
  readLog: readSessionLog,
  readLogAsync: readSessionLogAsync,
}
