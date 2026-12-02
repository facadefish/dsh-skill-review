/**
 * 纯函数单测：解析器（§4/§5 口径）。
 *
 * 只喂内存事件，不碰文件系统；真值口径由 test/verify-real.mjs 用真日志另行证明。
 * 运行：node --test --test-isolation=none test/unit-parse.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  EMPTY_COUNTS,
  analyzeSession,
  deriveSource,
  interpretSkillArguments,
  projectOf,
  skillNameFromArguments,
} from '../src/lib/parse.js'
import { catalogDigest } from '../src/lib/catalog.js'
import { blankRanges } from '../src/lib/instances.js'
import { extractContent, resourceBaseOf, sha256, textOf, versionOf } from '../src/lib/text.js'
import { decodeZstdFrames, parseJsonLines } from '../src/lib/logfile.js'
import zlib from 'node:zlib'

const HEADER = { type: 'session', version: 4, id: 's-synth', createdAt: 1_700_000_000_000, cwd: 'C:\\proj\\demo', isSeeded: false }

/** 造一条事件行：与真日志同形（type/seq/time/data）。 */
function row(seq, type, data, time = HEADER.createdAt + seq * 1000) {
  return { type, seq, time, data }
}

/** 一次技能加载的渲染文本（与真日志结构一致）。 */
function skillResultText(name, body, dir) {
  return [
    `<skill_content name="${name}">`,
    '',
    '# 用法',
    '',
    '<skill_resources>',
    `Base directory for this skill: ${dir}`,
    '<skill_files>',
    '</skill_files>',
    '</skill_resources>',
    '<skill_instructions>',
    body,
    '</skill_instructions>',
  ].join('\n')
}

const BODY_A = 'version: 1.2.0\n\n第一步：读文档。\n第二步：写测试。'
const BODY_B = '第一步：换一种做法。'

function syntheticEvents() {
  return [
    row(1, 'turn/start', { turn: 1 }),
    row(2, 'step/start', { turn: 1, step: 1 }),
    row(3, 'user/message', { turn: 1, step: 1, source: { kind: 'user' }, content: [{ type: 'text', text: '帮我做个页面' }] }),
    row(4, 'user/message', {
      turn: 1,
      step: 1,
      source: {
        kind: 'skill-catalog',
        form: 'full',
        entries: [
          { name: 'alpha', description: 'A 技能' },
          { name: 'beta', description: 'B 技能' },
        ],
      },
      content: [{ type: 'text', text: '<skill_catalog>\n- alpha: A 技能\n- beta: B 技能\n</skill_catalog>' }],
    }),
    row(5, 'assistant/message', { turn: 1, step: 1, message: { role: 'assistant', content: [{ type: 'text', text: '好的，我先看 alpha。' }] } }),
    row(6, 'tool/call', { turn: 1, step: 2, callId: 'c1', name: 'skill', arguments: '{"name":"alpha"}' }),
    row(7, 'tool/result', {
      turn: 1,
      step: 2,
      message: { source: { callId: 'c1' }, content: [{ type: 'text', text: skillResultText('alpha', BODY_A, '/skills/alpha') }] },
    }),
    row(8, 'assistant/message', { turn: 1, step: 2, message: { role: 'assistant', content: [{ type: 'text', text: 'alpha 用完了。' }] } }),
    row(9, 'turn/end', { turn: 1 }),
    row(10, 'turn/start', { turn: 2 }),
    row(11, 'tool/call', { turn: 2, step: 1, callId: 'c2', name: 'skill', arguments: '{"name":"beta"}' }),
    row(12, 'tool/result', { turn: 2, step: 1, error: { name: 'Error', reason: 'boom' }, message: { source: { callId: 'c2' }, content: [{ type: 'text', text: '' }] } }),
    row(13, 'tool/call', { turn: 2, step: 1, callId: 'c3', name: 'bash', arguments: '{"command":"ls"}' }),
    row(14, 'tool/result', { turn: 2, step: 1, error: { name: 'Error', reason: '不是 skill 调用的错误' }, message: { source: { callId: 'c3' }, content: [{ type: 'text', text: '' }] } }),
    row(15, 'turn/end', { turn: 2 }),
  ]
}

test('sha256 是标准 hex 摘要', () => {
  assert.equal(sha256(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
  assert.equal(sha256('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  assert.match(sha256('随便'), /^[0-9a-f]{64}$/)
})

test('catalogDigest 与条目顺序无关，与内容有关', () => {
  const a = [{ name: 'x', description: '1' }, { name: 'y', description: '2' }]
  const b = [{ name: 'y', description: '2' }, { name: 'x', description: '1' }]
  assert.equal(catalogDigest(a), catalogDigest(b))
  assert.notEqual(catalogDigest(a), catalogDigest([{ name: 'x', description: '1' }]))
  assert.notEqual(catalogDigest(a), catalogDigest([{ name: 'x', description: '1' }, { name: 'y', description: '3' }]))
})

test('textOf / projectOf 的兜底', () => {
  assert.equal(textOf({ content: [{ type: 'text', text: 'ab' }, { type: 'text', text: 'cd' }] }), 'abcd')
  // 渲染文本就是事实来源：不带 text 的块直接跳过
  assert.equal(textOf({ content: [{ type: 'reasoning' }, { type: 'text', text: 'x' }] }), 'x')
  assert.equal(textOf({ content: 'not-an-array' }), '')
  assert.equal(textOf(null), '')
  assert.equal(projectOf('C:\\Users\\x\\Documents\\proj'), 'proj')
  assert.equal(projectOf('/home/x/proj/'), 'proj')
  assert.equal(projectOf(''), '未命名项目')
  assert.equal(projectOf(null), '未命名项目')
})

test('skill 参数解析走扫描器口径', () => {
  assert.equal(skillNameFromArguments('{"name":"assets"}'), 'assets')
  assert.equal(skillNameFromArguments({ name: 'genui' }), 'genui')
  assert.equal(skillNameFromArguments('{"name":"assets","extra":1}'), 'assets')
  assert.equal(skillNameFromArguments('不是 JSON'), '不是 JSON')
  assert.equal(skillNameFromArguments('{坏 JSON'), '{坏 JSON')
  assert.equal(skillNameFromArguments(null), '?')
  assert.deepEqual(interpretSkillArguments('{"name":"assets"}'), { name: 'assets', form: 'name', raw: '{"name":"assets"}' })
  assert.deepEqual(interpretSkillArguments('skill-dir/SKILL.md'), { name: 'skill-dir/SKILL.md', form: 'path', raw: 'skill-dir/SKILL.md' })
})

test('extractContent 抽正文、哈希、资源头与版本', () => {
  const text = skillResultText('alpha', BODY_A, '/skills/alpha')
  const content = extractContent(text)
  assert.equal(content.body, BODY_A)
  assert.equal(content.hash, sha256(BODY_A))
  assert.equal(content.chars, text.length)
  assert.equal(content.version, '1.2.0')
  assert.deepEqual(content.resourceBase, { kind: 'directory', path: '/skills/alpha' })
  // 没有标签时退化为整段文本
  const bare = extractContent('就是一段没有标签的文本')
  assert.equal(bare.body, '就是一段没有标签的文本')
  assert.equal(bare.hash, sha256('就是一段没有标签的文本'))
})

test('resourceBaseOf / versionOf 的三种资源形态', () => {
  assert.deepEqual(resourceBaseOf('Base directory for this skill: /a/b'), { kind: 'directory', path: '/a/b' })
  assert.deepEqual(resourceBaseOf('managed by provider "filesystem"'), { kind: 'opaque', description: 'filesystem' })
  assert.deepEqual(resourceBaseOf('see https://example.com/skill.md for details'), { kind: 'url', url: 'https://example.com/skill.md' })
  assert.equal(resourceBaseOf('什么都没有'), null)
  assert.equal(versionOf('version: 2.0.0\n正文'), '2.0.0')
  assert.equal(versionOf('没有版本'), null)
})

test('deriveSource 按路径前缀推定来源', () => {
  const cwd = 'C:\\proj\\demo'
  assert.equal(deriveSource('C:\\proj\\demo\\.dsh\\skills\\x\\SKILL.md', cwd), 'project-dsh')
  assert.equal(deriveSource('C:/proj/demo/.agents/skills/x/SKILL.md', cwd), 'project-agents')
  assert.equal(deriveSource('/home/u/.dsh/profiles/web/node_modules/pkg/skills/x/SKILL.md', cwd), 'bundled')
  assert.equal(deriveSource('/home/u/.dsh/skills/x/SKILL.md', cwd), 'user-dsh')
  assert.equal(deriveSource('/home/u/.agents/skills/x/SKILL.md', cwd), 'user-agents')
  assert.equal(deriveSource('/tmp/skills/x/SKILL.md', cwd), 'custom')
  assert.equal(deriveSource(null, cwd), 'custom')
})

test('analyzeSession 计数与实例形状（含失败口径）', () => {
  const record = analyzeSession(HEADER, syntheticEvents(), { mtimeMs: 123, sizeBytes: 456 })

  assert.equal(record.counts.events, 15)
  assert.equal(record.counts.turns, 2)
  assert.equal(record.counts.catalogMessages, 1)
  assert.equal(record.counts.loads, 2)
  assert.equal(record.counts.userLoads, 0)
  // 非 skill 调用的错误不进入本产品的观测面（与扫描器一致）
  assert.equal(record.counts.failures, 1)
  assert.equal(record.counts.catalogChars, '<skill_catalog>\n- alpha: A 技能\n- beta: B 技能\n</skill_catalog>'.length)
  assert.deepEqual(record.revision, { mtimeMs: 123, sizeBytes: 456 })
  assert.equal(record.session.project, 'demo')
  assert.equal(record.session.subagent, false)

  const [alpha, beta] = record.instances
  assert.equal(alpha.id, 'i-6')
  assert.equal(alpha.skill, 'alpha')
  assert.equal(alpha.trigger.kind, 'model')
  assert.equal(alpha.trigger.callId, 'c1')
  assert.equal(alpha.trigger.turn, 1)
  assert.equal(alpha.trigger.seq, 6)
  assert.equal(alpha.trigger.userSeq, 3)
  assert.equal(alpha.trigger.assistantSeq, 5)
  assert.equal(alpha.load.seq, 6)
  assert.equal(alpha.load.resultSeq, 7)
  assert.equal(alpha.load.ok, true)
  assert.equal(alpha.load.chars, skillResultText('alpha', BODY_A, '/skills/alpha').length)
  assert.equal(alpha.load.contentHash, sha256(BODY_A))
  assert.equal(alpha.load.version, '1.2.0')
  assert.equal(alpha.load.path, '/skills/alpha/SKILL.md')
  assert.equal(alpha.load.emptyContent, false)
  assert.equal(alpha.load.tier, 'direct')
  assert.equal(alpha.activity, 'visible')
  assert.equal(alpha.ordinal, 1)
  assert.equal(alpha.repeat, false)
  assert.equal(alpha.injectionDuplicate, false)
  assert.equal(alpha.moment.turn, 1)
  assert.equal(alpha.moment.userText, '帮我做个页面')
  assert.match(alpha.moment.assistantText, /我先看 alpha/)
  assert.equal(alpha.impact.nextAssistantSeq, 8)
  assert.match(alpha.impact.assistantExcerpt, /alpha 用完了/)
  assert.deepEqual(alpha.notes, [])

  assert.equal(beta.skill, 'beta')
  assert.equal(beta.load.ok, false)
  assert.equal(beta.load.error.reason, 'boom')
  assert.equal(beta.load.emptyContent, true)
  assert.equal(beta.activity, 'failed')
  assert.deepEqual(beta.notes, ['正文为空'])
})

test('同会话同技能重复加载：重复 + 同哈希注入都记上', () => {
  const events = [...syntheticEvents()]
  // 第三个 turn 再加载一次 alpha，正文完全相同
  events.push(row(16, 'turn/start', { turn: 3 }))
  events.push(row(17, 'tool/call', { turn: 3, step: 1, callId: 'c9', name: 'skill', arguments: '{"name":"alpha"}' }))
  events.push(row(18, 'tool/result', {
    turn: 3,
    step: 1,
    message: { source: { callId: 'c9' }, content: [{ type: 'text', text: skillResultText('alpha', BODY_A, '/skills/alpha') }] },
  }))
  events.push(row(19, 'turn/end', { turn: 3 }))

  const record = analyzeSession(HEADER, events)
  const alphas = record.instances.filter(instance => instance.skill === 'alpha')
  assert.equal(alphas.length, 2)
  assert.equal(alphas[0].repeat, false)
  assert.equal(alphas[1].repeat, true)
  assert.equal(alphas[1].ordinal, 2)
  assert.equal(alphas[1].injectionDuplicate, true)
  assert.equal(alphas[1].sameContentAs, alphas[0].id)
  assert.ok(alphas[1].notes.includes('同会话第 2 次加载'))
  assert.ok(alphas[1].notes.includes('同哈希内容再次注入'))
})

test('用户显式调用（目录外 /name）单独成实例', () => {
  const events = [
    row(1, 'turn/start', { turn: 1 }),
    row(2, 'user/message', {
      turn: 1,
      step: 1,
      source: { kind: 'skill-invocation', name: 'video-shotcraft', form: 'slash' },
      content: [{ type: 'text', text: skillResultText('video-shotcraft', BODY_B, '/skills/video') }],
    }),
    row(3, 'turn/end', { turn: 1 }),
  ]
  const record = analyzeSession(HEADER, events)
  assert.equal(record.counts.userLoads, 1)
  assert.equal(record.counts.loads, 0)
  assert.equal(record.counts.failures, 0)
  assert.equal(record.instances.length, 1)
  assert.equal(record.instances[0].trigger.kind, 'user')
  assert.equal(record.instances[0].load.ok, true)
  assert.equal(record.instances[0].load.resultSeq, 2)
  assert.equal(record.instances[0].load.contentHash, sha256(BODY_B))
  assert.equal(record.instances[0].activity, 'no-activity')
})

test('没有结果事件的调用记为未完成', () => {
  const events = [
    row(1, 'turn/start', { turn: 1 }),
    row(2, 'tool/call', { turn: 1, step: 1, callId: 'c1', name: 'skill', arguments: '{"name":"alpha"}' }),
    row(3, 'turn/end', { turn: 1 }),
  ]
  const record = analyzeSession(HEADER, events)
  assert.equal(record.instances.length, 1)
  assert.equal(record.instances[0].load.ok, null)
  assert.equal(record.instances[0].load.resultSeq, null)
  assert.equal(record.instances[0].activity, 'pending')
  assert.equal(record.counts.failures, 0)
})

test('空白区间只覆盖没有 skill 活动的轮次', () => {
  const turns = [
    { turn: 1, startSeq: 1, endSeq: 5 },
    { turn: 2, startSeq: 6, endSeq: 9 },
    { turn: 3, startSeq: 10, endSeq: 12 },
  ]
  const instances = [{ trigger: { turn: 2 } }]
  const ranges = blankRanges(turns, instances)
  assert.equal(ranges.length, 2)
  assert.deepEqual(ranges[0], { fromTurn: 1, toTurn: 1, fromSeq: 1, toSeq: 5, turns: 1 })
  assert.deepEqual(ranges[1], { fromTurn: 3, toTurn: 3, fromSeq: 10, toSeq: 12, turns: 1 })
})

test('多帧 zstd 日志要逐帧解压', () => {
  const frameA = zlib.zstdCompressSync(Buffer.from('{"type":"session","id":"x"}\n'))
  const frameB = zlib.zstdCompressSync(Buffer.from('{"type":"turn/start","seq":1}\n'))
  const buf = Buffer.concat([frameA, frameB])
  const decoded = decodeZstdFrames(buf)
  assert.equal(decoded.frames, 2)
  assert.equal(decoded.failedFrames, 0)
  assert.match(decoded.text, /"type":"session"/)
  assert.match(decoded.text, /"seq":1/)
  // 两帧内容都要在：逐帧解压的结果等于两帧各自解压再拼接。
  // 不比较 zstdDecompressSync(buf)：不同 Node 补丁版本对多帧拼接的处理不一致。
  const expected = zlib.zstdDecompressSync(frameA).toString('utf8')
    + zlib.zstdDecompressSync(frameB).toString('utf8')
  assert.equal(decoded.text, expected)
})

test('坏行只计数，不丢整份日志', () => {
  const parsed = parseJsonLines('{"a":1}\n{坏行\n{"b":2}\n')
  assert.equal(parsed.lines.length, 2)
  assert.equal(parsed.badLines, 1)
})

test('decodeZstdFrames：压缩载荷里出现假魔数也不重复解出内容', () => {
  // 复现真日志里的情形（某次 5.4MB / 4901 帧的会话，id 已脱敏）：
  // 某一帧的「压缩载荷」里恰好包含另一帧的完整字节，于是扫描魔数时会多出
  // 一个偏移。旧实现「从每个魔数一直解到文件末尾」会在那个偏移上把后一帧
  // 再解一遍，事件数凭空 +2。
  //
  // 构造方式（确定性）：把「一整帧」直接嵌进明文再压缩（level 0），
  // 让外层载荷里出现一个内层帧的魔数。不同 zstd/Node 版本对 store 模式的
  // 字节布局不完全一致，因此这里只断言「内层内容恰好一次」这个不变量：
  // 假魔数切出的外层残片允许解不出（丢弃），但不能把内层再解一遍。
  const inner = zlib.zstdCompressSync(Buffer.from('{"seq":9}\n', 'utf8'))
  const payloadText = Buffer.concat([Buffer.from('{"seq":8}\n', 'utf8'), inner, Buffer.from('x\n', 'utf8')])
  const payload = zlib.zstdCompressSync(payloadText, {
    params: { [zlib.constants.ZSTD_c_compressionLevel]: 0 },
  })
  const real = zlib.zstdCompressSync(Buffer.from('{"seq":1,"type":"turn/start"}\n', 'utf8'))
  const buf = Buffer.concat([real, payload, real])

  const decoded = decodeZstdFrames(buf)
  assert.equal(decoded.text.split('"seq":1').length - 1, 2, '两帧真内容各出现一次')
  assert.equal(decoded.text.split('"seq":9').length - 1, 1, '内层内容只出现一次')
})

test('运行时上下文提醒不会被当成触发技能的那条用户消息', () => {
  // 用户消息本身不再落盘，但「哪条才是真正的用户输入」仍然决定实例的「当时」：
  // 宿主注入的 runtime-context 必须被排除，否则实例页会把提醒正文当成用户诉求。
  const events = [
    row(1, 'turn/start', { turn: 1 }),
    row(2, 'user/message', {
      turn: 1,
      step: 1,
      source: { kind: 'runtime-context', form: 'snapshot', sections: [] },
      content: [{ type: 'text', text: '<system-reminder>当前运行时上下文</system-reminder>' }],
    }),
    row(3, 'user/message', {
      turn: 1,
      step: 1,
      source: { kind: 'user' },
      content: [{ type: 'text', text: '真正的问题' }],
    }),
    row(4, 'tool/call', { turn: 1, step: 1, name: 'skill', arguments: '{"name":"alpha"}' }),
    row(5, 'tool/result', { turn: 1, step: 1, ok: true, content: '<skill>正文</skill>' }),
    row(6, 'turn/end', { turn: 1 }),
  ]
  const record = analyzeSession(HEADER, events)
  assert.equal(record.instances.length, 1)
  assert.equal(record.instances[0].trigger.userSeq, 3)
  assert.equal(record.instances[0].moment.userText, '真正的问题')
})

test('counts 的字段集合就是 EMPTY_COUNTS 那十个，不多不少', () => {
  // 索引器给「还没解析过的会话」留空行时直接用 EMPTY_COUNTS 展开。这个用例
  // 保证解析结果和那份占位不会各走各的：刷新前后同一个会话的字段集合必须一样，
  // 否则客户端会读到 undefined（曾经就因为加字段漏改占位踩过一次）。
  const events = [
    row(1, 'turn/start', { turn: 1 }),
    row(2, 'user/message', { turn: 1, step: 1, source: { kind: 'user' }, content: [{ type: 'text', text: '问题' }] }),
    row(3, 'turn/end', { turn: 1 }),
  ]
  const record = analyzeSession(HEADER, events)
  assert.deepEqual(Object.keys(record.counts).sort(), Object.keys(EMPTY_COUNTS).sort())
  // 占位是冻结对象，展开后是普通副本，改副本不会污染原件。
  const copy = { ...EMPTY_COUNTS }
  copy.turns = 3
  assert.equal(EMPTY_COUNTS.turns, 0)
})
