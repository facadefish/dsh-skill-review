/**
 * 索引器（Host 侧，任务 2+3 的落盘部分）。
 *
 * 职责：读 `~/.dsh/sessions` 下的日志（只读）、合并自己的采集行、写
 * `manifest.json` 与 `sessions/<id>.json`。三个设计约束：
 *
 * 1. **不打开会话**：`sessionPersistence.open()` 会拿写所有权，索引器只
 *    `fs.stat` + 读文件字节。增量令牌就是 `mtimeMs + sizeBytes`。
 * 2. **不做大文件**：日志里的正文（一次 600KB+ 的 skill 内容）只保留长度、
 *    哈希、token 估算与摘录；正文留在原日志里，需要时按 seq 回查。
 * 3. **坏文件不拖垮全局**：单会话读失败记 `error`，清单里留空行并标
 *    `unreadable`，`/status` 计数。
 *
 * @module lib/indexer
 */
import fs from 'node:fs'
import path from 'node:path'
import { readSessionLog, listSessionLogs } from './logfile.js'
import { analyzeSession } from './parse.js'
import { buildManifest } from './metrics.js'
import { readCapture, captureFile } from './capture.js'
import { layout as makeLayout, SCHEMA_VERSION } from './config.js'
import { captureCoverage, coverageForInstance, mergeCapture, slimRecord } from './record.js'
import { ensureDir, readJson, writeJsonAtomic, exists } from './fsx.js'

const SESSION_FILE_LIMIT = 400

/**
 * 会话 id → 文件名。会话 id 正常只含字母数字与连字符，但索引器不接受外部
 * 输入进路径：任何不认识的字符都换成 `_`，防止 `../` 之类的穿越。
 */
export function safeId(id) {
  return String(id ?? 'unknown').replace(/[^A-Za-z0-9._-]/g, '_')
}

export function sessionFile(layout, id) {
  return path.join(layout.sessions, `${safeId(id)}.json`)
}

/** 统计「目录里出现过」→「触发过」的交叉（概览的未触发列表）。 */
export function untriggeredSkills(manifest) {
  return (manifest?.skills ?? [])
    .filter(row => row.exposures > 0 && row.sessions === 0)
    .map(row => ({ name: row.name, exposures: row.exposures, description: row.description, source: row.source }))
}

/**
 * @param {object} options
 * @param {string} options.dataDir
 * @param {string} options.sessionsRoot
 * @param {object} [options.logger]
 * @param {() => (object|null)} [options.registryProvider]
 * @param {(text: string) => number|null} [options.estimateTokens]
 * @param {() => number} [options.now]
 */
export function createIndexer(options) {
  const {
    dataDir,
    sessionsRoot,
    logger = null,
    registryProvider = () => null,
    estimateTokens = null,
    now = () => Date.now(),
  } = options
  const layout = makeLayout(dataDir)

  let meta = null
  let manifest = null
  let job = null
  let running = null
  let cancelRequested = false
  let captureSince = null
  let ready = false
  let lastError = null
  // 内存里的规范记录集：getSession() 只从这里取，不读盘。
  //
  // 这样做的关键收益是「清单与记录集同源」：manifest 是这份 Map 的汇总，
  // 两者在同一次提交里一起换掉，读到的永远是同一代数据。旧的 32 项 LRU
  // 会让「清单里有、缓存里没有」的会话走磁盘重读，还会把超过 32 份的
  // 历史记录丢掉——页面上就出现「汇总算到了、点进去是空的」。
  let recordsById = new Map()

  function readMeta() {
    const read = readJson(layout.meta, null)
    if (read.ok && read.value && read.value.schemaVersion === SCHEMA_VERSION) {
      meta = read.value
      captureSince = meta.captureSince ?? null
      return meta
    }
    meta = { schemaVersion: SCHEMA_VERSION, builtAt: null, captureSince: null, sessions: {} }
    return meta
  }

  function readManifest() {
    const read = readJson(layout.manifest, null)
    if (read.ok && read.value && read.value.schemaVersion === SCHEMA_VERSION) {
      manifest = read.value
      ready = true
      return manifest
    }
    manifest = null
    ready = false
    return null
  }

  /**
   * 启动时读盘：有清单就直接可用，避免每次重启全量重建。
   *
   * 清单可用时顺手把各会话文件读进内存：getSession() 是同步接口，不能
   * 在请求里读盘，所以记录集必须在启动阶段就装好。
   */
  function load() {
    ensureDir(layout.root)
    ensureDir(layout.sessions)
    ensureDir(layout.capture)
    readMeta()
    readManifest()
    recordsById = new Map()
    if (manifest) {
      for (const summary of manifest.sessions ?? []) {
        const id = summary?.id
        if (!id) continue
        const read = readSessionFile(id)
        if (read.ok && read.value) recordsById.set(id, read.value)
      }
    }
    return { ready, manifest, meta }
  }

  /**
   * 给 /status 用。`indexed` 是清单里的会话数，`job` 是当前/上一次任务：
   * 前端据此区分「正在建立索引」（503）和「索引为空」——两者都返回 0 行，
   * 但含义完全不同，不能混成同一个空状态。
   */
  function status() {
    return {
      schemaVersion: SCHEMA_VERSION,
      state: running ? 'indexing' : ready ? 'ready' : 'empty',
      ready,
      builtAt: manifest?.builtAt ?? meta?.builtAt ?? null,
      captureSince,
      sessionsRoot,
      dataDir,
      indexed: manifest?.sessions?.length ?? 0,
      skills: manifest?.skills?.length ?? 0,
      totals: manifest?.totals ?? null,
      job,
      lastError,
    }
  }

  function startJob(mode) {
    if (running) return job
    cancelRequested = false
    job = {
      id: `job-${now().toString(36)}`,
      mode,
      state: 'running',
      done: 0,
      total: 0,
      current: null,
      startedAt: now(),
      finishedAt: null,
      error: null,
    }
    running = runJob(mode).catch(err => {
      lastError = String(err?.message ?? err)
      logger?.warn?.(`dsh-skill-review: index failed: ${lastError}`)
      if (job) {
        job.state = 'error'
        job.error = lastError
        job.finishedAt = now()
      }
    }).finally(() => {
      running = null
    })
    return job
  }

  /**
   * 一次索引任务的完整流程。几个容易踩的点：
   * - 只取最近 `maxSessions` 份日志（按目录排序后切片）：更老的日志在
   *   `$DSH_HOME/sessions` 里仍可查，但不参与本次清单，避免无上限增长；
   * - 单份日志读失败不中止：写一条 `unreadable` 空记录，清单里照样占位，
   *   `/status` 能看到它，页面显示「日志不可读」而不是把它当不存在；
   * - 每份会话文件与最终的 manifest/meta 都原子写（临时文件 + rename），
   *   中途崩溃不会留下半截 JSON。
   */
  async function runJob(mode) {
    const full = mode === 'full'
    if (captureSince === null) captureSince = now()
    const logs = listSessionLogs(sessionsRoot)
    const budget = logs.slice(-(options.maxSessions ?? 5000))
    const prior = full ? {} : (meta?.sessions ?? {})
    const registry = registryProvider()
    const records = []
    const nextMeta = { schemaVersion: SCHEMA_VERSION, builtAt: now(), captureSince, sessions: {} }
    job.total = budget.length

    for (const log of budget) {
      if (cancelRequested) break
      if (job) job.current = log.dir.split(/[\\/]/).pop() ?? null
      const id = path.basename(log.dir)
      // 增量签名必须把采集文件也算进去：会话日志没变、但采集旁路又追了新行时，
      // 这次刷新仍然要重算（否则采集独有的调用永远进不了索引）。
      const signature = `${Math.round(log.mtimeMs)}:${log.sizeBytes}|${captureSignature(id)}`
      const unchanged = !full
        && prior[id]?.signature === signature
        && exists(sessionFile(layout, id))
      if (unchanged) {
        const cached = recordsById.get(id)
        if (cached) {
          records.push(cached)
          nextMeta.sessions[id] = { signature, mtimeMs: log.mtimeMs, sizeBytes: log.sizeBytes }
          if (job) job.done += 1
          continue
        }
        // 清单说它没变、内存里却没有：说明上一份清单和记录集不同源（例如
        // 升级前的旧缓存）。这里退回重算，宁可多算一次也不返回半份数据。
      }

      const read = readSessionLog(log.file)
      let record
      if (read.error) {
        record = {
          schemaVersion: SCHEMA_VERSION,
          session: { id, title: null, cwd: '', project: '未命名项目', createdAt: null, origin: null, parent: null, depth: 0 },
          revision: { mtimeMs: log.mtimeMs, sizeBytes: log.sizeBytes },
          counts: { events: 0, turns: 0, steps: 0, catalogMessages: 0, republish: 0, catalogChars: 0, loads: 0, userLoads: 0, completed: 0, pending: 0, failures: 0, duplicates: 0, outsideCatalogLoads: 0, unobservableCatalogLoads: 0, results: 0, instances: 0 },
          catalogs: [], invocations: [], loads: [], results: [], instances: [], timeline: [], turns: [], blanks: [], compactions: [], workspace: [], assistant: [], modelSelections: [], titles: [], users: [], tools: {},
          unreadable: read.error,
        }
      } else {
        record = analyzeSession(read.header, read.events, { mtimeMs: log.mtimeMs, sizeBytes: log.sizeBytes })
      }

      const capture = await readCapture(layout.capture, id)
      if (capture.ok && capture.rows.length > 0) {
        record = mergeCapture(record, capture.rows)
        if (capture.badLines > 0) logger?.warn?.(`dsh-skill-review: ${id} 采集坏行 ${capture.badLines}`)
      }
      // 覆盖区间是采集事实：哪些事件真的被旁路看到了。空行时 coverage 为 null，
      // 实例只能标「当时未采集」，不能说「没记录到变化」。
      record.capture = { coverage: capture.ok ? captureCoverage(capture.rows) : null }

      const slim = slimRecord(record, { estimateTokens })
      slim.session = { ...slim.session, project: slim.session.project ?? '未命名项目' }
      await writeJsonAtomic(sessionFile(layout, id), slim)
      records.push(slim)
      nextMeta.sessions[id] = { signature, mtimeMs: log.mtimeMs, sizeBytes: log.sizeBytes }
      if (job) job.done += 1
    }

    const built = buildManifest(records, {
      builtAt: nextMeta.builtAt,
      registry,
    })
    nextMeta.captureSince = captureSince

    // 取消 = 这一轮什么都没发生：会话文件可以留在盘上（下一轮按签名重算），
    // 但 manifest/meta 与内存记录集都不许动。旧实现把半份清单写出去，
    // 页面会显示「索引完成」却少了一半会话，比直接失败更难查。
    if (cancelRequested) {
      if (job) {
        job.state = 'cancelled'
        job.finishedAt = now()
        job.current = null
      }
      return job
    }

    // 唯一提交点：先落盘、再换内存。盘上成功而内存失败的概率极低，但顺序
    // 反过来就会出现「内存说新、盘上还是旧」的窗口，重启后数据回退。
    await writeJsonAtomic(layout.manifest, built)
    await writeJsonAtomic(layout.meta, nextMeta)
    meta = nextMeta
    manifest = built
    recordsById = new Map(records.map(record => [record.session.id, record]))
    ready = true
    if (job) {
      job.state = 'done'
      job.finishedAt = now()
      job.current = null
    }
    logger?.info?.(`dsh-skill-review: indexed ${records.length} sessions, ${built.skills.length} skills`)
    return job
  }

  /** 采集文件的大小/改动时间，拼进增量签名；没有采集文件就是 `0:0`。 */
  function captureSignature(id) {
    try {
      const stat = fs.statSync(captureFile(layout.capture, id))
      return `${Math.round(stat.mtimeMs)}:${stat.size}`
    } catch {
      return '0:0'
    }
  }

  /** 读一份会话文件。只在启动装载与增量兜底时用，正常请求不读盘。 */
  function readSessionFile(id) {
    const file = sessionFile(layout, id)
    try {
      const read = readJson(file, null)
      if (!read.ok) return { ok: false, value: null, error: read.error ?? 'missing' }
      return { ok: true, value: read.value, error: null }
    } catch (err) {
      return { ok: false, value: null, error: String(err?.message ?? err) }
    }
  }

  /**
   * 只读内存。返回 null 表示「这次提交里没有它」，而不是「文件不存在」——
   * 两者在页面上都是空，但原因不同，调用方不该靠它判断磁盘状态。
   */
  function getSession(id) {
    return recordsById.get(safeId(id)) ?? null
  }

  function getInstance(sessionId, instanceId) {
    const record = getSession(sessionId)
    if (!record) return null
    return (record.instances ?? []).find(instance => instance.id === instanceId) ?? null
  }

  function refresh(mode = 'incremental') {
    const current = startJob(mode === 'full' ? 'full' : 'incremental')
    return current
  }

  async function waitForIdle() {
    await running
  }

  function cancel() {
    cancelRequested = true
  }

  function jobView(id) {
    if (!job) return null
    if (id && job.id !== id) return null
    return { ...job }
  }

  function listSessionSummaries() {
    return manifest?.sessions ?? []
  }

  return {
    layout,
    load,
    refresh,
    cancel,
    status,
    jobView,
    getManifest: () => manifest,
    getSession,
    getInstance,
    listSessionSummaries,
    readCapture: id => readCapture(layout.capture, id),
    setCaptureSince: value => { captureSince = value },
    waitForIdle,
    captureFileFor: id => captureFile(layout.capture, id),
    isReady: () => ready,
  }
}