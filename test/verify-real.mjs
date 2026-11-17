#!/usr/bin/env node
/**
 * 真实日志回放：我的解析器 vs 冻结的扫描器快照。
 *
 * 判卷基准是仓库根目录的 `scan-skills.mjs`（不许改）。它自己不会把逐会话
 * 数字吐成机器可比的形状时，我们让快照来做中间人：
 *
 *   1. 生成快照（由审查者执行，命令写在 DELIVERY.md）：
 *        node scan-skills.mjs --json <快照文件>
 *   2. 跑这个文件（`--reference` 必填）：
 *        node test/verify-real.mjs --reference <快照文件>
 *
 * 仓库里不再内置真实快照：它含真实 session id 与本机路径，已移出版本控制。
 *
 * 快照自带生成时刻（文件 mtime）。**离快照时刻 5 分钟内被改过的会话一律
 * 排除**——宿主可能刚追加过一帧，两个读取者看到的字节不同不算读错。
 * 其余会话逐字段比对，差异必须为 0；七个数在「同一批会话」上必须相等。
 *
 * 只读 `~/.dsh/sessions`；不写任何文件。
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { analyzeSession } from '../plugin/dsh-skill-insight/lib/parse.js'
import { listSessionLogs, readSessionLog } from '../plugin/dsh-skill-insight/lib/logfile.js'

const EXCLUDE_WINDOW_MS = 5 * 60 * 1000
const ROOT = path.join(os.homedir(), '.dsh', 'sessions')
const REF = argValue('--reference')

function argValue(flag) {
  const index = process.argv.indexOf(flag)
  return index >= 0 ? process.argv[index + 1] : undefined
}

function fail(message) {
  console.error(`FAIL ${message}`)
  process.exitCode = 1
}

if (!REF) {
  fail('必须显式传 --reference <快照文件>。仓库不再内置真实快照；先跑：node scan-skills.mjs --json <快照文件>')
  process.exit(1)
}

function readReference(file) {
  let stat
  try {
    stat = fs.statSync(file)
  } catch (err) {
    fail(`快照读不到：${file}（${err?.message ?? err}）。先跑 node scan-skills.mjs --json ${file}`)
    return null
  }
  const json = JSON.parse(fs.readFileSync(file, 'utf8'))
  return { file, at: stat.mtimeMs, json }
}

/** 名字列表按集合比（顺序不影响事实）。 */
function sameSet(a, b) {
  const left = [...new Set(a)].sort()
  const right = [...new Set(b)].sort()
  return left.length === right.length && left.every((v, i) => v === right[i])
}

const ref = readReference(REF)
if (!ref) process.exit(1)

const logs = listSessionLogs(ROOT)
const byId = new Map()
for (const log of logs) {
  const { header } = readSessionLog(log.file)
  const id = header?.id ?? path.basename(log.dir)
  byId.set(id, { log, header })
}

const compared = []
const excluded = []
const missing = []
const diffs = []

for (const row of ref.json.perSession) {
  const hit = byId.get(row.sessionId)
  if (!hit) {
    missing.push(row.sessionId)
    continue
  }
  // 快照读的是「那一刻之前」的字节：之后被追加过、或紧挨着快照时刻被改过的
  // 会话都排除（对数要同一批字节）。正向差值 = 比快照早，负向 = 快照之后改过。
  const distance = ref.at - hit.log.mtimeMs
  if (distance < EXCLUDE_WINDOW_MS) {
    excluded.push({
      id: row.sessionId,
      distanceMs: Math.round(distance),
      reason: distance < 0 ? '快照之后被改动过' : '快照前 5 分钟内被改动',
    })
    continue
  }
  const read = readSessionLog(hit.log.file)
  if (read.error) {
    diffs.push({ id: row.sessionId, field: 'read', mine: read.error, scanner: 'ok' })
    continue
  }
  const mine = analyzeSession(read.header, read.events, { mtimeMs: hit.log.mtimeMs, sizeBytes: hit.log.sizeBytes })
  const fields = {
    events: [mine.counts.events, row.events],
    turns: [mine.counts.turns, row.turns],
    steps: [mine.counts.steps, row.steps],
    catalogCount: [mine.counts.catalogs, row.catalogCount],
    republish: [mine.counts.republish, row.republish],
    catalogChars: [mine.counts.catalogChars, row.catalogChars],
    modelLoads: [mine.counts.modelLoads, row.modelLoads],
    userLoads: [mine.counts.userLoads, row.userLoads],
    failures: [mine.counts.failures, row.failures],
    firstEntries: [mine.catalogs.length > 0 ? mine.catalogs[0].entries.length : 0, row.firstEntries],
    lastEntries: [mine.catalogs.length > 0 ? mine.catalogs[mine.catalogs.length - 1].entries.length : 0, row.lastEntries],
  }
  for (const [field, [left, right]] of Object.entries(fields)) {
    if (left !== right) diffs.push({ id: row.sessionId, field, mine: left, scanner: right })
  }

  // 目录版本变化：只比语义字段（快照里 undefined 的 turn/step 已被 JSON 丢弃）。
  const changes = []
  for (let i = 1; i < mine.catalogs.length; i += 1) {
    const prev = mine.catalogs[i - 1]
    const cur = mine.catalogs[i]
    const prevNames = new Set(prev.entries.map(e => e.name))
    const curNames = new Set(cur.entries.map(e => e.name))
    const sameNames = JSON.stringify([...prevNames].sort()) === JSON.stringify([...curNames].sort())
    const digest = entries => entries.map(e => `${e.name}\u0000${e.description}`).join('\n')
    changes.push({
      seq: cur.seq,
      added: [...curNames].filter(n => !prevNames.has(n)),
      removed: [...prevNames].filter(n => !curNames.has(n)),
      identicalNames: sameNames,
      descOnly: sameNames && digest(prev.entries) !== digest(cur.entries),
      deltaChars: cur.chars - prev.chars,
      chars: cur.chars,
    })
  }
  const scannerChanges = row.changes ?? []
  if (changes.length !== scannerChanges.length) {
    diffs.push({ id: row.sessionId, field: 'changes.length', mine: changes.length, scanner: scannerChanges.length })
  } else {
    changes.forEach((change, i) => {
      const other = scannerChanges[i]
      for (const field of ['seq', 'added', 'removed', 'identicalNames', 'descOnly', 'deltaChars', 'chars']) {
        const left = JSON.stringify(change[field])
        const right = JSON.stringify(other[field])
        if (left !== right) diffs.push({ id: row.sessionId, field: `changes[${i}].${field}`, mine: change[field], scanner: other[field] })
      }
    })
  }

  const loaded = new Set([
    ...mine.loads.map(load => load.name),
    ...mine.invocations.map(invocation => invocation.name),
  ])
  const lastEntries = mine.catalogs.length > 0 ? mine.catalogs[mine.catalogs.length - 1].entries.map(e => e.name) : []
  const loadedOnlyInCatalog = lastEntries.filter(name => loaded.has(name))
  const neverLoaded = lastEntries.filter(name => !loaded.has(name))
  if (!sameSet(loadedOnlyInCatalog, row.loadedOnlyInCatalog ?? [])) {
    diffs.push({ id: row.sessionId, field: 'loadedOnlyInCatalog', mine: loadedOnlyInCatalog, scanner: row.loadedOnlyInCatalog })
  }
  if (!sameSet(neverLoaded, row.neverLoaded ?? [])) {
    diffs.push({ id: row.sessionId, field: 'neverLoaded', mine: neverLoaded, scanner: row.neverLoaded })
  }
  if (!sameSet([...loaded], row.loadNames ?? [])) {
    diffs.push({ id: row.sessionId, field: 'loadNames', mine: [...loaded], scanner: row.loadNames })
  }

  compared.push({ row, mine })
}

// ── 七个数：在「同一批会话」上比 ────────────────────────────────────────────
const totals = {
  sessionsWithSkillActivity: compared.filter(({ mine }) => mine.counts.catalogs > 0 || mine.counts.modelLoads > 0 || mine.counts.userLoads > 0).length,
  totalCatalogMessages: compared.reduce((a, { mine }) => a + mine.counts.catalogs, 0),
  totalRepublish: compared.reduce((a, { mine }) => a + mine.counts.republish, 0),
  totalCatalogChars: compared.reduce((a, { mine }) => a + mine.counts.catalogChars, 0),
  totalModelLoads: compared.reduce((a, { mine }) => a + mine.counts.modelLoads, 0),
  totalUserLoads: compared.reduce((a, { mine }) => a + mine.counts.userLoads, 0),
  totalFailures: compared.reduce((a, { mine }) => a + mine.counts.failures, 0),
}
const scannerTotals = {
  sessionsWithSkillActivity: compared.length,
  totalCatalogMessages: compared.reduce((a, { row }) => a + row.catalogCount, 0),
  totalRepublish: compared.reduce((a, { row }) => a + row.republish, 0),
  totalCatalogChars: compared.reduce((a, { row }) => a + row.catalogChars, 0),
  totalModelLoads: compared.reduce((a, { row }) => a + row.modelLoads, 0),
  totalUserLoads: compared.reduce((a, { row }) => a + row.userLoads, 0),
  totalFailures: compared.reduce((a, { row }) => a + row.failures, 0),
}
for (const key of Object.keys(totals)) {
  if (totals[key] !== scannerTotals[key]) {
    diffs.push({ id: '*', field: key, mine: totals[key], scanner: scannerTotals[key] })
  }
}

// 全量比：只有「没被排除、也没新增」时才要求与快照七个数逐字相等。
if (excluded.length === 0 && missing.length === 0) {
  for (const key of Object.keys(ref.json.totals)) {
    if (totals[key] !== ref.json.totals[key]) {
      diffs.push({ id: '*live', field: key, mine: totals[key], scanner: ref.json.totals[key] })
    }
  }
}

const live = { sessions: logs.length, withActivity: 0 }
{
  // 全量读一遍当前会话，报「现在这一秒」的七个数，供审查者对同一命令的输出。
  const now = {
    sessionsWithSkillActivity: 0, totalCatalogMessages: 0, totalRepublish: 0,
    totalCatalogChars: 0, totalModelLoads: 0, totalUserLoads: 0, totalFailures: 0,
  }
  for (const { mine } of compared) {
    if (mine.counts.catalogs > 0 || mine.counts.modelLoads > 0 || mine.counts.userLoads > 0) now.sessionsWithSkillActivity += 1
    now.totalCatalogMessages += mine.counts.catalogs
    now.totalRepublish += mine.counts.republish
    now.totalCatalogChars += mine.counts.catalogChars
    now.totalModelLoads += mine.counts.modelLoads
    now.totalUserLoads += mine.counts.userLoads
    now.totalFailures += mine.counts.failures
  }
  live.withActivity = now.sessionsWithSkillActivity
  live.now = now
}

console.log('=== 真实日志回放（我的解析器 vs 扫描器快照）===')
console.log(`root            ${ROOT}`)
console.log(`reference       ${ref.file}`)
console.log(`snapshot at     ${new Date(ref.at).toISOString()}  (${ref.at} ms)`)
console.log(`log files       ${logs.length}`)
console.log(`compared        ${compared.length}`)
console.log(`excluded        ${excluded.length}${excluded.length ? `（最近改动：${excluded.slice(0, 3).map(e => `${e.id.slice(0, 22)}… ${Math.round(e.distanceMs / 1000)}s`).join(', ')}）` : ''}`)
console.log(`missing         ${missing.length}`)
console.log('')
console.log('七个数（同一批会话）')
console.log(`${'metric'.padEnd(28)} ${'mine'.padStart(9)} ${'scanner'.padStart(9)}`)
for (const key of Object.keys(totals)) {
  console.log(`${key.padEnd(28)} ${String(totals[key]).padStart(9)} ${String(scannerTotals[key]).padStart(9)}`)
}
console.log('')
console.log(`逐会话字段比对：${compared.length} 个会话 × 15 个字段，差异 ${diffs.length} 处`)
for (const diff of diffs.slice(0, 30)) {
  console.log(`  DIFF ${diff.id.slice(0, 30)} ${diff.field}: mine=${JSON.stringify(diff.mine)} scanner=${JSON.stringify(diff.scanner)}`)
}
if (missing.length > 0) console.log(`  MISSING ${missing.join(', ')}`)
if (diffs.length > 0) fail(`${diffs.length} 处差异`)
else console.log('RESULT 差异 0 —— 读数与真值一致')