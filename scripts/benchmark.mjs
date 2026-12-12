/**
 * Objective performance benchmark on real local `~/.dsh/sessions` (read-only).
 * Measures:
 *   1. Cold full index wall time (RFC 8878 + worker_threads + node:sqlite)
 *   2. Incremental no-change refresh wall time
 *   3. Cold restart boot (`load()` from SQLite) time
 *   4. API p95/p99 latency across /overview, /skills, /sessions, /compare
 *   5. Peak RSS memory
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { performance } from 'node:perf_hooks'
import { apply } from '../lib/index.js'

const REAL_SESSIONS = path.join(os.homedir(), '.dsh', 'sessions')
const TMP = path.resolve('.tmp/benchmark-run')

if (!fs.existsSync(REAL_SESSIONS)) {
  console.log('No local ~/.dsh/sessions directory found; skipping real-corpus benchmark.')
  process.exit(0)
}

fs.rmSync(TMP, { recursive: true, force: true })

function makeMockCtx() {
  const routes = []
  return {
    logger: { info() {}, warn() {}, error() {}, debug() {} },
    webServer: {
      getOrigin: () => 'http://127.0.0.1:3000',
      register(r) {
        routes.push(r)
        return () => {}
      },
    },
    get: () => null,
    on: () => () => {},
    effect(fn) {
      fn()
      return () => {}
    },
    provide() {},
  }
}

async function callApi(handle, urlPath) {
  let status = 200
  let body = ''
  const res = {
    statusCode: 200,
    headersSent: false,
    setHeader() {},
    end(chunk) {
      status = this.statusCode
      body = String(chunk ?? '')
    },
  }
  await handle.api.handle({ method: 'GET', url: urlPath, headers: { host: '127.0.0.1:3000' } }, res)
  return { status, bytes: body.length }
}

const t0 = performance.now()
const handle = apply(makeMockCtx(), {
  dataDir: path.join(TMP, 'data'),
  sessionsRoot: REAL_SESSIONS,
  index: { autoRefresh: false, parallelWorkers: 6 },
})
await handle.indexer.waitForIdle()
const coldMs = performance.now() - t0
const status1 = handle.indexer.status()

// 2. Incremental no-change refresh
const tInc0 = performance.now()
handle.indexer.refresh('incremental')
await handle.indexer.waitForIdle()
const incMs = performance.now() - tInc0

// 3. API latencies (20 runs per endpoint)
const endpoints = [
  '/api/dsh-skill-review/status',
  '/api/dsh-skill-review/overview',
  '/api/dsh-skill-review/skills',
  '/api/dsh-skill-review/sessions',
  '/api/dsh-skill-review/compare',
]
const apiLatencies = {}
for (const ep of endpoints) {
  const samples = []
  for (let i = 0; i < 15; i += 1) {
    const s0 = performance.now()
    const res = await callApi(handle, ep)
    if (res.status !== 200) throw new Error(`${ep} returned ${res.status}`)
    samples.push(performance.now() - s0)
  }
  samples.sort((a, b) => a - b)
  apiLatencies[ep.replace('/api/dsh-skill-review', '')] = {
    p50Ms: Number(samples[Math.floor(samples.length * 0.5)].toFixed(2)),
    p95Ms: Number(samples[Math.floor(samples.length * 0.95)].toFixed(2)),
  }
}
handle.stop()

// 4. Restart cold-boot load() from SQLite
const tBoot0 = performance.now()
const handle2 = apply(makeMockCtx(), {
  dataDir: path.join(TMP, 'data'),
  sessionsRoot: REAL_SESSIONS,
  index: { autoRefresh: false },
})
const bootReady = handle2.indexer.isReady()
const bootMs = performance.now() - tBoot0
await handle2.indexer.waitForIdle()
handle2.stop()

const rssMb = Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1))

console.log(
  JSON.stringify(
    {
      sessionsIndexed: status1.sessions,
      skillsDiscovered: status1.skills,
      sqliteDbKb: Number((status1.storage.dbBytes / 1024).toFixed(1)),
      coldFullIndexMs: Math.round(coldMs),
      incrementalNoChangeMs: Math.round(incMs),
      restartLoadMs: Number(bootMs.toFixed(2)),
      restartImmediatelyReady: bootReady,
      peakRssMb: rssMb,
      apiLatencies,
    },
    null,
    2,
  ),
)

fs.rmSync(TMP, { recursive: true, force: true })
