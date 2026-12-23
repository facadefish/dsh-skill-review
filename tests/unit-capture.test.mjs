/**
 * 纯函数单测：采集器落盘（任务 1）。
 *
 * 只写 <workspace>/.tmp/**（沙箱与地界要求：开发与测试不碰 $DSH_HOME）。
 * 运行：node --test --test-isolation=none test/unit-capture.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createCapture, listCaptured, readCapture } from '../lib/index.js'
import { captureCoverage, coverageForInstance } from '../lib/core.js'

const TMP = path.resolve('.tmp/unit-capture')
const CAPTURE_DIR = path.join(TMP, 'capture')

const REGISTRY = {
  hash: 'reg-1',
  rows: [{
    name: 'alpha',
    description: 'A 技能',
    source: 'project-dsh',
    provider: 'filesystem',
    path: '/skills/alpha/SKILL.md',
    resourceBase: { kind: 'directory', path: '/skills/alpha' },
  }],
}

function fresh() {
  fs.rmSync(TMP, { recursive: true, force: true })
  fs.mkdirSync(CAPTURE_DIR, { recursive: true })
}

const HEADER = { id: 's-cap', createdAt: 1_700_000_000_000, cwd: 'C:\\proj\\demo' }
const SESSION = { id: 's-cap', header: HEADER }

function row(seq, type, data) {
  return { type, seq, time: HEADER.createdAt + seq * 1000, data }
}

const SKILL_TEXT = '<skill_content name="alpha">\n<skill_resources>\nBase directory for this skill: /skills/alpha\n</skill_resources>\n<skill_instructions>\n第一步：读文档，确认口径。\n第二步：写测试，跑一遍。\n</skill_instructions>'

function script() {
  return [
    row(1, 'turn/start', { turn: 1 }),
    row(2, 'plan/mode', { turn: 1, active: true }),
    row(3, 'todo/write', { turn: 1, todos: [{ content: '写文档', status: 'completed' }, { content: '跑测试', status: 'pending' }] }),
    row(4, 'assistant/message', { turn: 1, step: 1, message: { role: 'assistant', content: [{ type: 'text', text: '先看 alpha。' }] } }),
    row(5, 'user/message', {
      turn: 1,
      step: 1,
      source: { kind: 'skill-catalog', form: 'full', entries: [{ name: 'alpha', description: 'A 技能' }] },
      content: [{ type: 'text', text: '目录正文' }],
    }),
    row(6, 'tool/call', { turn: 1, step: 2, callId: 'c1', name: 'skill', arguments: '{"name":"alpha"}' }),
    row(7, 'tool/result', { turn: 1, step: 2, message: { source: { callId: 'c1' }, content: [{ type: 'text', text: SKILL_TEXT }] } }),
    row(8, 'tool/call', { turn: 1, step: 2, callId: 'c2', name: 'bash', arguments: '{"command":"ls"}' }),
    row(9, 'tool/result', { turn: 1, step: 2, message: { source: { callId: 'c2' }, content: [{ type: 'text', text: 'out' }] } }),
    row(10, 'compaction/summary', { shadowedSeqs: [7], shadowedTokenCount: 128 }),
    row(11, 'user/message', {
      turn: 1,
      step: 3,
      source: { kind: 'skill-invocation', name: 'beta', form: 'slash' },
      content: [{ type: 'text', text: SKILL_TEXT }],
    }),
  ]
}

test('采集器逐事件追加，行形态可回读', async () => {
  fresh()
  const warns = []
  const capture = createCapture({ captureDir: CAPTURE_DIR, logger: { warn: message => warns.push(message) }, registryProvider: () => REGISTRY })

  for (const event of script()) capture.record(SESSION, event)
  // 重复投递同一条（seq 更小或相等）不重复落盘
  capture.record(SESSION, script()[4])
  await capture.flush()

  const read = await readCapture(CAPTURE_DIR, 's-cap')
  assert.equal(read.ok, true)
  assert.equal(read.badLines, 0)
  const byType = {}
  for (const line of read.rows) (byType[line.t] ??= []).push(line)

  assert.equal(read.rows.length, 11)
  assert.deepEqual(read.rows.map(line => line.seq), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
  assert.ok(read.rows.every(line => line.v === 1))
  assert.equal(byType.catalog.length, 1)
  assert.deepEqual(byType.catalog[0].entries, [['alpha', 'A 技能']])
  assert.equal(byType.catalog[0].update, false)
  assert.match(byType.catalog[0].hash, /^[0-9a-f]{64}$/)

  assert.equal(byType.load.length, 1)
  const load = byType.load[0]
  assert.equal(load.callId, 'c1')
  assert.equal(load.name, 'alpha')
  assert.equal(load.registryHash, 'reg-1')
  assert.equal(load.provider, 'filesystem')
  assert.equal(load.source, 'project-dsh')
  assert.equal(load.path, '/skills/alpha/SKILL.md')
  assert.equal(load.planMode, true)
  assert.deepEqual(load.todos, [['写文档', 'completed'], ['跑测试', 'pending']])
  assert.equal(load.precedingAssistantSeq, 4)

  assert.equal(byType.result.length, 1)
  const result = byType.result[0]
  assert.equal(result.callId, 'c1')
  assert.equal(result.ok, true)
  assert.equal(result.ms, 1000)
  assert.equal(result.chars, SKILL_TEXT.length)
  assert.equal(result.emptyContent, false)
  assert.equal(result.path, '/skills/alpha/SKILL.md')

  assert.equal(byType.compact.length, 1)
  assert.equal(byType.compact[0].kind, 'summary')
  assert.deepEqual(byType.compact[0].shadowed, [7])
  assert.equal(byType.compact[0].shadowedTokens, 128)

  assert.equal(byType.invoke.length, 1)
  assert.equal(byType.invoke[0].name, 'beta')
  assert.match(byType.invoke[0].contentHash, /^[0-9a-f]{64}$/)

  // 非 skill 工具只留一条泛事件，不当成加载
  const events = byType.event
  assert.ok(events.some(line => line.seq === 8 && line.tool === 'bash'))

  const status = capture.status()
  assert.equal(status.enabled, true)
  assert.equal(status.lines, 11)
  assert.equal(status.skipped, 1)
  assert.equal(status.errors, 0)
  assert.deepEqual(warns, [])
  assert.deepEqual(await listCaptured(CAPTURE_DIR), ['s-cap'])

  // 只落盘到指定目录，别处没有新文件
  assert.deepEqual(fs.readdirSync(CAPTURE_DIR), ['s-cap.jsonl'])
  await capture.close()
})

test('关闭采集：一条都不写', async () => {
  fresh()
  const capture = createCapture({ captureDir: CAPTURE_DIR, enabled: false, registryProvider: () => REGISTRY })
  for (const event of script()) capture.record(SESSION, event)
  await capture.flush()
  assert.equal(capture.status().lines, 0)
  const read = await readCapture(CAPTURE_DIR, 's-cap')
  assert.equal(read.ok, false)
  assert.deepEqual(read.rows, [])
  assert.deepEqual(fs.readdirSync(CAPTURE_DIR), [])
})

test('超长行降级成 oversize 记录，不写半个 JSON', async () => {
  fresh()
  const capture = createCapture({ captureDir: CAPTURE_DIR, maxLineBytes: 200, registryProvider: () => REGISTRY })
  const big = {
    type: 'user/message',
    seq: 1,
    time: HEADER.createdAt,
    data: {
      source: { kind: 'skill-catalog', form: 'full', entries: Array.from({ length: 80 }, (_, i) => ({ name: `skill-${i}`, description: 'x'.repeat(40) })) },
      content: [{ type: 'text', text: 'y'.repeat(500) }],
    },
  }
  capture.record(SESSION, big)
  await capture.flush()
  const read = await readCapture(CAPTURE_DIR, 's-cap')
  assert.equal(read.ok, true)
  assert.equal(read.rows.length, 1)
  assert.equal(read.rows[0].t, 'oversize')
  assert.equal(read.rows[0].type, 'user/message')
  assert.ok(read.rows[0].bytes > 200)
  assert.equal(capture.status().oversize, 1)
})

test('超长判断按 UTF-8 字节数而不是 JavaScript 字符数', async () => {
  fresh()
  const capture = createCapture({ captureDir: CAPTURE_DIR, maxLineBytes: 600, registryProvider: () => REGISTRY })
  capture.record(SESSION, row(1, 'user/message', {
    source: {
      kind: 'skill-catalog',
      form: 'full',
      entries: [{ name: '技'.repeat(120), description: '' }],
    },
    content: [{ type: 'text', text: '目录正文' }],
  }))
  await capture.flush()

  const read = await readCapture(CAPTURE_DIR, 's-cap')
  assert.equal(read.rows[0].t, 'oversize')
  assert.ok(read.rows[0].bytes > 600)
  assert.equal(capture.status().oversize, 1)
})

test('坏行只计数，行里有坏 JSON 也不丢整份采集', async () => {
  fresh()
  const capture = createCapture({ captureDir: CAPTURE_DIR, registryProvider: () => REGISTRY })
  capture.record(SESSION, row(1, 'turn/start', { turn: 1 }))
  await capture.flush()
  fs.appendFileSync(path.join(CAPTURE_DIR, 's-cap.jsonl'), '{这不是 JSON\n', 'utf8')
  capture.record(SESSION, row(2, 'turn/start', { turn: 2 }))
  await capture.flush()
  const read = await readCapture(CAPTURE_DIR, 's-cap')
  assert.equal(read.ok, true)
  assert.equal(read.badLines, 1)
  assert.deepEqual(read.rows.map(line => line.seq), [1, 2])
})

test('会话 id 里的路径字符被替换，不会写出目录', async () => {
  fresh()
  const capture = createCapture({ captureDir: CAPTURE_DIR, registryProvider: () => REGISTRY })
  capture.record({ id: 'a/../../evil' }, row(1, 'turn/start', { turn: 1 }))
  await capture.flush()
  assert.deepEqual(fs.readdirSync(CAPTURE_DIR), ['a_.._.._evil.jsonl'])
})

test('会话中途采集不会把早期实例标为已采集', () => {
  const coverage = captureCoverage([{ seq: 10, time: 100 }, { seq: 20, time: 200 }])
  assert.deepEqual(coverage, { fromSeq: 10, toSeq: 20, since: 100 })
  const instanceFromTo = (fromSeq, toSeq) => ({
    trigger: { seq: fromSeq },
    impact: { window: { fromSeq, toSeq } },
  })
  assert.equal(coverageForInstance(coverage, instanceFromTo(1, 5)), 'not-captured')
  assert.equal(coverageForInstance(coverage, instanceFromTo(10, 20)), 'captured')
  assert.equal(coverageForInstance(coverage, instanceFromTo(15, 25)), 'unavailable')
  assert.equal(coverageForInstance(null, instanceFromTo(1, 5)), 'not-captured')
})

test('采集器按会话 cwd 取注册表快照', async () => {
  fresh()
  const asked = []
  const capture = createCapture({
    captureDir: CAPTURE_DIR,
    registryProvider: cwd => {
      asked.push(cwd)
      return REGISTRY
    },
  })
  capture.record({ id: 's-cwd', header: { id: 's-cwd', cwd: 'C:\\proj\\a' } }, row(1, 'turn/start', { turn: 1 }))
  await capture.flush()
  assert.deepEqual(asked, ['C:\\proj\\a'])
})
