#!/usr/bin/env node
/**
 * 生成 e2e 用的合成会话语料（`test/fixtures/corpus/`）。
 *
 * 为什么要生成而不是手写二进制：日志是「多帧 zstd 拼接」，手改一个字节
 * 就可能让帧边界错位。这里把每份会话固定成 3 帧，既能证明索引器逐帧解压，
 * 又让内容完全可复现：
 *
 *     node test/helpers/make-corpus.mjs
 *
 * 语料里只有合成 id（session-syn-000N）和合成盘符（C:/proj/demoN），
 * 不含任何真实会话、用户路径或项目名。
 */
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const OUT = path.resolve(HERE, '..', 'fixtures', 'corpus')
const BASE = Date.UTC(2026, 0, 5, 8, 0, 0)
const BODY = '这是合成技能正文，长度足够超过二十个字符，用于通过空内容判定。'

function frame(text) {
  return zlib.zstdCompressSync(Buffer.from(text, 'utf8'))
}

/** 把行数组切成三帧写出；返回写出的文件路径。 */
function writeLog(sessionId, cwd, lines) {
  const dir = path.join(OUT, path.basename(cwd), sessionId)
  fs.mkdirSync(dir, { recursive: true })
  const header = JSON.stringify({ type: 'session', version: 4, id: sessionId, createdAt: BASE, cwd, isSeeded: false })
  const all = [header, ...lines.map(line => JSON.stringify(line))]
  const size = Math.ceil(all.length / 3)
  const chunks = [all.slice(0, size), all.slice(size, size * 2), all.slice(size * 2)]
  const buf = Buffer.concat(chunks.map(chunk => frame(`${chunk.join('\n')}\n`)))
  const file = path.join(dir, 'session.v4.jsonl.zstd')
  fs.writeFileSync(file, buf)
  return file
}

const catalog = (seq, time, text, entries, extra = {}) => ({
  type: 'user/message',
  seq,
  time,
  data: {
    content: [{ type: 'text', text }],
    source: { kind: 'skill-catalog', form: 'table', provider: 'dsh', entries, ...extra },
  },
})

const result = (seq, time, turn, step, callId, text, error) => ({
  type: 'tool/result',
  seq,
  time,
  data: {
    turn,
    step,
    ...(error ? { error } : {}),
    message: { role: 'tool', content: [{ type: 'text', text }], source: { callId } },
  },
})

const skillText = name => `<skill_content name="${name}">\n<skill_resources>\nBase directory for this skill: C:/skills/${name}\n</skill_resources>\n<skill_instructions>\n${BODY}\n</skill_instructions>\n</skill_content>`

const E1 = [
  { name: 'alpha', description: '示例技能：写文档' },
  { name: 'beta', description: '示例技能：看图' },
  { name: 'gamma', description: '示例技能：跑测试' },
]
const E1B = [
  { name: 'alpha', description: '示例技能：写文档' },
  { name: 'beta', description: '示例技能：看图' },
  { name: 'gamma', description: '示例技能：跑单元测试' },
]
const T1 = `<available_skills>\n- alpha: 示例技能：写文档\n- beta: 示例技能：看图\n- gamma: 示例技能：跑测试\n</available_skills>`
const T1B = `<available_skills>\n- alpha: 示例技能：写文档\n- beta: 示例技能：看图\n- gamma: 示例技能：跑单元测试\n</available_skills>`
const T2 = `<available_skills>\n- alpha: 示例技能：写文档\n- beta: 示例技能：看图\n</available_skills>`
const T3 = `<available_skills>\n- gamma: 示例技能：跑测试\n</available_skills>`
const T4 = `<available_skills>\n- delta: 示例技能：查数据\n- epsilon: 示例技能：改配置\n</available_skills>`

// ① 目录曝光 + 成功加载 + 目录重发（只改了一行描述，语义版本变化）
writeLog('session-syn-0001', 'C:/proj/demo1', [
  { type: 'turn/start', seq: 1, time: BASE + 10, data: { turn: 1 } },
  catalog(2, BASE + 20, T1, E1),
  { type: 'tool/call', seq: 3, time: BASE + 30, data: { turn: 1, step: 1, callId: 'c1', name: 'skill', arguments: '{"name":"alpha"}' } },
  result(4, BASE + 80, 1, 1, 'c1', skillText('alpha')),
  { type: 'turn/end', seq: 5, time: BASE + 90, data: { turn: 1 } },
  catalog(6, BASE + 100, T1B, E1B, { update: true }),
  { type: 'turn/start', seq: 7, time: BASE + 110, data: { turn: 2 } },
  { type: 'turn/end', seq: 8, time: BASE + 120, data: { turn: 2 } },
])

// ② 同一会话里重复加载同一技能（两次都成功）
writeLog('session-syn-0002', 'C:/proj/demo2', [
  catalog(1, BASE + 10, T2, E1.slice(0, 2)),
  { type: 'turn/start', seq: 2, time: BASE + 20, data: { turn: 1 } },
  { type: 'step/start', seq: 3, time: BASE + 30, data: { turn: 1, step: 1 } },
  { type: 'tool/call', seq: 4, time: BASE + 40, data: { turn: 1, step: 1, callId: 'c1', name: 'skill', arguments: '{"name":"alpha"}' } },
  result(5, BASE + 90, 1, 1, 'c1', skillText('alpha')),
  { type: 'step/start', seq: 6, time: BASE + 100, data: { turn: 1, step: 2 } },
  { type: 'tool/call', seq: 7, time: BASE + 110, data: { turn: 1, step: 2, callId: 'c2', name: 'skill', arguments: '{"name":"alpha"}' } },
  result(8, BASE + 160, 1, 2, 'c2', skillText('alpha')),
  { type: 'turn/end', seq: 9, time: BASE + 170, data: { turn: 1 } },
])

// ③ 加载失败（技能调用带 error）
writeLog('session-syn-0003', 'C:/proj/demo3', [
  catalog(1, BASE + 10, T3, E1.slice(2)),
  { type: 'turn/start', seq: 2, time: BASE + 20, data: { turn: 1 } },
  { type: 'step/start', seq: 3, time: BASE + 30, data: { turn: 1, step: 1 } },
  { type: 'tool/call', seq: 4, time: BASE + 40, data: { turn: 1, step: 1, callId: 'c1', name: 'skill', arguments: '{"name":"gamma"}' } },
  result(5, BASE + 90, 1, 1, 'c1', '', { name: 'SkillError', code: 'ENOENT', message: 'skill gamma not found' }),
  { type: 'turn/end', seq: 6, time: BASE + 100, data: { turn: 1 } },
])

// ④ compaction/summary + workspace/changes（真实事件体只有 {turn}）
writeLog('session-syn-0004', 'C:/proj/demo4', [
  catalog(1, BASE + 10, T4, [
    { name: 'delta', description: '示例技能：查数据' },
    { name: 'epsilon', description: '示例技能：改配置' },
  ]),
  { type: 'turn/start', seq: 2, time: BASE + 20, data: { turn: 1 } },
  { type: 'user/message', seq: 3, time: BASE + 30, data: { content: [{ type: 'text', text: '帮我看看配置。' }], source: { kind: 'user' } } },
  { type: 'compaction/summary', seq: 4, time: BASE + 40, data: { shadowedSeqs: [1, 2], shadowedTokenCount: 120 } },
  { type: 'workspace/changes', seq: 5, time: BASE + 50, data: { turn: 1 } },
  { type: 'turn/end', seq: 6, time: BASE + 60, data: { turn: 1 } },
])

console.log(JSON.stringify({
  out: OUT,
  chars: {
    'session-syn-0001': [T1.length, T1B.length],
    'session-syn-0002': [T2.length],
    'session-syn-0003': [T3.length],
    'session-syn-0004': [T4.length],
    total: T1.length + T1B.length + T2.length + T3.length + T4.length,
  },
}, null, 2))
