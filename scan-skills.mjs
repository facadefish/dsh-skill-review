// 一次性扫描：~/.dsh/sessions 下所有会话日志里的 skill 目录发布与加载/触发记录。
// 用法: node scan-skills.mjs [--json out.json] [--verbose]
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import zlib from 'node:zlib'

const ROOT = path.join(os.homedir(), '.dsh', 'sessions')
const verbose = process.argv.includes('--verbose')
const jsonFlag = process.argv.indexOf('--json')
const jsonOut = jsonFlag >= 0 ? process.argv[jsonFlag + 1] : null

function walk(dir, out = []) {
  let entries
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return out }
  for (const ent of entries) {
    const full = path.join(dir, ent.name)
    if (ent.isDirectory()) walk(full, out)
    else if (ent.name === 'session.v4.jsonl.zstd') out.push(full)
  }
  return out
}

// 会话日志是「多帧 zstd」拼接（每帧一次追加），必须逐帧解压；单次 zstdDecompressSync 只解第一帧。
const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])
function decompressAll(buf) {
  const offsets = []
  let i = 0
  while ((i = buf.indexOf(ZSTD_MAGIC, i)) !== -1) { offsets.push(i); i += 4 }
  if (offsets.length === 0) return zlib.zstdDecompressSync(buf).toString('utf8')
  const parts = []
  for (let k = 0; k < offsets.length; k += 1) {
    const slice = buf.subarray(offsets[k], k + 1 < offsets.length ? offsets[k + 1] : buf.length)
    try { parts.push(zlib.zstdDecompressSync(slice)) } catch { /* 尾部残帧忽略 */ }
  }
  return Buffer.concat(parts).toString('utf8')
}

function readLines(file) {
  try {
    return decompressAll(fs.readFileSync(file)).split('\n').filter(Boolean)
  } catch (err) {
    return { error: String(err) }
  }
}

const textOf = (message) => {
  const parts = message?.content
  if (!Array.isArray(parts)) return ''
  let s = ''
  for (const p of parts) if (p && typeof p.text === 'string') s += p.text
  return s
}

const nameOf = (source) => {
  const p = source?.provider ? `${source.provider}:` : ''
  return `${p}${source?.name ?? '?'}`
}

// 与 src/lib/catalog.js 同口径：排序后拼接，顺序变化不算版本变化。
const digestOf = (entries) => entries.map(e => `${e.name}\u0000${e.description ?? ''}`).sort().join('\n')

const sessions = []
const files = walk(ROOT)

for (const file of files) {
  const lines = readLines(file)
  if (!Array.isArray(lines)) continue
  const head = (() => { try { return JSON.parse(lines[0]) } catch { return {} } })()
  const sessionId = head.id ?? path.basename(path.dirname(file))
  const s = {
    sessionId, cwd: head.cwd ?? '', createdAt: head.createdAt ?? null,
    parentSession: head.parentSession ?? null,
    events: 0, catalogs: [], modelLoads: [], userLoads: [], loadResults: [], turns: 0, steps: 0,
  }
  const callIndex = new Map()
  for (const line of lines) {
    let e
    try { e = JSON.parse(line) } catch { continue }
    if (e.type === 'session') continue
    s.events += 1
    const seq = e.seq
    if (e.type === 'turn/start') s.turns += 1
    if (e.type === 'step/start') s.steps += 1
    if (e.type === 'user/message') {
      const src = e.data?.source
      if (src?.kind === 'skill-catalog') {
        const entries = Array.isArray(src.entries) ? src.entries.map(x => ({ name: x.name, description: x.description })) : []
        s.catalogs.push({
          seq, update: src.update === true, entries,
          chars: textOf(e.data).length, turn: e.turn, step: e.step,
          provider: src.provider,
        })
      } else if (src?.kind === 'skill-invocation') {
        s.userLoads.push({ seq, name: src.name, chars: textOf(e.data).length, turn: e.turn, step: e.step })
      }
    }
    if (e.type === 'tool/call') {
      const d = e.data ?? {}
      if (d.callId !== undefined) callIndex.set(d.callId, { name: d.name, seq, turn: e.turn, step: e.step })
      if (d.name === 'skill') {
        const arg = d.arguments
        let skillName = typeof arg === 'string' ? arg : arg?.name
        if (typeof skillName === 'string' && skillName.trim().startsWith('{')) {
          try { skillName = JSON.parse(skillName).name ?? skillName } catch { /* 保留原文 */ }
        }
        s.modelLoads.push({ seq, skill: skillName ?? '?', callId: d.callId, turn: e.turn, step: e.step })
      }
    }
    if (e.type === 'tool/result') {
      const d = e.data ?? {}
      const callId = d.message?.source?.callId
      const call = callId === undefined ? undefined : callIndex.get(callId)
      if (call?.name === 'skill') {
        s.loadResults.push({
          seq, skill: s.modelLoads.find(m => m.callId === callId)?.skill ?? call.name,
          callId, chars: textOf(d.message).length,
          error: d.error === undefined ? null : String(d.error?.message ?? d.error),
          turn: e.turn, step: e.step,
        })
      }
    }
  }
  if (s.catalogs.length || s.modelLoads.length || s.userLoads.length) sessions.push(s)
}

// ---- 汇总 ----
const perSession = []
for (const s of sessions) {
  // republish 按相邻哈希比较：整表替换但内容没变不算重发。
  const republish = s.catalogs.slice(1).filter((current, index) =>
    digestOf(s.catalogs[index].entries) !== digestOf(current.entries)).length
  const events = []
  for (let i = 1; i < s.catalogs.length; i += 1) {
    const prev = s.catalogs[i - 1]
    const cur = s.catalogs[i]
    const prevNames = new Set(prev.entries.map(e => e.name))
    const curNames = new Set(cur.entries.map(e => e.name))
    events.push({
      seq: cur.seq, turn: cur.turn, step: cur.step,
      added: [...curNames].filter(n => !prevNames.has(n)),
      removed: [...prevNames].filter(n => !curNames.has(n)),
      identicalNames: JSON.stringify([...prevNames].sort()) === JSON.stringify([...curNames].sort()),
      descOnly: JSON.stringify([...prevNames].sort()) === JSON.stringify([...curNames].sort())
        && digestOf(prev.entries) !== digestOf(cur.entries),
      deltaChars: cur.chars - prev.chars,
      chars: cur.chars,
    })
  }
  const loaded = new Set([...s.modelLoads.map(m => m.skill), ...s.userLoads.map(u => u.name)])
  const lastEntries = s.catalogs.length ? s.catalogs[s.catalogs.length - 1].entries.map(e => e.name) : []
  perSession.push({
    sessionId: s.sessionId, cwd: s.cwd,
    events: s.events, turns: s.turns, steps: s.steps,
    catalogCount: s.catalogs.length, republish,
    firstEntries: s.catalogs.length ? s.catalogs[0].entries.length : 0,
    lastEntries: lastEntries.length,
    catalogChars: s.catalogs.reduce((a, c) => a + c.chars, 0),
    modelLoads: s.modelLoads.length,
    userLoads: s.userLoads.length,
    failures: s.loadResults.filter(r => r.error).length,
    loadedOnlyInCatalog: lastEntries.filter(n => loaded.has(n)),
    neverLoaded: lastEntries.filter(n => !loaded.has(n)),
    changes: events,
    loadNames: [...loaded],
  })
}
perSession.sort((a, b) => (b.catalogCount + b.modelLoads) - (a.catalogCount + a.modelLoads))

const totals = {
  sessionsWithSkillActivity: sessions.length,
  totalCatalogMessages: perSession.reduce((a, s) => a + s.catalogCount, 0),
  totalRepublish: perSession.reduce((a, s) => a + s.republish, 0),
  totalCatalogChars: perSession.reduce((a, s) => a + s.catalogChars, 0),
  totalModelLoads: perSession.reduce((a, s) => a + s.modelLoads, 0),
  totalUserLoads: perSession.reduce((a, s) => a + s.userLoads, 0),
  totalFailures: perSession.reduce((a, s) => a + s.failures, 0),
}

const skillTotals = new Map()
for (const s of sessions) {
  for (const m of s.modelLoads) {
    const k = m.skill
    const rec = skillTotals.get(k) ?? { skill: k, loads: 0, chars: 0, failures: 0, sessions: new Set() }
    rec.loads += 1; rec.sessions.add(s.sessionId)
    const r = s.loadResults.find(x => x.callId === m.callId)
    if (r) { rec.chars += r.chars; if (r.error) rec.failures += 1 }
    skillTotals.set(k, rec)
  }
  for (const u of s.userLoads) {
    const k = u.name
    const rec = skillTotals.get(k) ?? { skill: k, loads: 0, chars: 0, failures: 0, sessions: new Set() }
    rec.loads += 1; rec.sessions.add(s.sessionId)
    skillTotals.set(k, rec)
  }
}

console.log('=== 总量 ===')
console.log(JSON.stringify(totals, null, 2))

console.log('\n=== 按会话（目录消息 / 重发 / 模型加载 / 用户 /触发 / 失败）===')
for (const s of perSession) {
  console.log(`${s.sessionId}  目录${s.catalogCount}(重发${s.republish}) 条目${s.firstEntries}->${s.lastEntries} 目录字符${s.catalogChars} 模型加载${s.modelLoads} 用户触发${s.userLoads} 失败${s.failures}  steps${s.steps}\n    cwd=${s.cwd}`)
  if (verbose || s.republish > 0) {
    for (const c of s.changes) {
      const why = c.added.length || c.removed.length
        ? `+${JSON.stringify(c.added)} -${JSON.stringify(c.removed)}`
        : (c.descOnly ? '仅描述变化' : '内容不一致但名单相同')
      console.log(`      step${c.step} turn${c.turn} seq${c.seq} ${why} Δchars=${c.deltaChars}`)
    }
  }
}

console.log('\n=== 技能排行榜（加载次数 / 注入字符 / 失败）===')
const rank = [...skillTotals.values()].sort((a, b) => b.loads - a.loads)
for (const r of rank) {
  console.log(`${r.skill.padEnd(28)} 次数${String(r.loads).padStart(3)} 会话${String(r.sessions.size).padStart(3)} 正文${String(r.chars).padStart(7)}字符 失败${r.failures}`)
}

if (jsonOut) {
  fs.writeFileSync(jsonOut, JSON.stringify({ totals, perSession, skills: rank.map(r => ({ ...r, sessions: [...r.sessions] })) }, null, 2))
  console.log(`\nJSON -> ${jsonOut}`)
}
