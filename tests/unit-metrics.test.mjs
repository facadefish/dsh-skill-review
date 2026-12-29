/**
 * 纯函数单测：会话记录 → 清单聚合（§5/§6）+ 采集合并。
 *
 * 这里把解析器与聚合器接起来测：真日志口径由 test/verify-real.mjs 另证。
 * 运行：node --test --test-isolation=none test/unit-metrics.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { analyzeSession } from '../lib/core.js'
import { sha256 } from '../lib/core.js'
import { buildManifest, sessionRow } from '../lib/core.js'
import { countInstances, failureRate } from '../lib/core.js'
import { safeId, sessionFile, reviewCandidateSkills } from '../lib/index.js'
import { classifySkill, MIN_EXPOSURE_SESSIONS_FOR_REVIEW } from '../lib/core.js'
import { mergeCapture, slimRecord } from '../lib/core.js'

const HEADER = { type: 'session', version: 4, id: 's-metrics', createdAt: 1_700_000_000_000, cwd: 'C:\\proj\\demo', isSeeded: false }

function row(seq, type, data) {
  return { type, seq, time: HEADER.createdAt + seq * 1000, data }
}

const BODY = 'version: 3.0.0\n\n第一步：读文档。'

function skillText(name, body) {
  return `<skill_content name="${name}">\n<skill_resources>\nBase directory for this skill: /skills/${name}\n</skill_resources>\n<skill_instructions>\n${body}\n</skill_instructions>`
}

function events() {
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
          { name: 'gamma', description: 'G 技能（从不触发）' },
        ],
      },
      content: [{ type: 'text', text: '目录正文' }],
    }),
    row(5, 'tool/call', { turn: 1, step: 2, callId: 'c1', name: 'skill', arguments: '{"name":"alpha"}' }),
    row(6, 'tool/result', { turn: 1, step: 2, message: { source: { callId: 'c1' }, content: [{ type: 'text', text: skillText('alpha', BODY) }] } }),
    row(7, 'assistant/message', { turn: 1, step: 2, message: { role: 'assistant', content: [{ type: 'text', text: '用完了。' }] } }),
    row(8, 'turn/end', { turn: 1 }),
  ]
}

test('safeId / sessionFile 只产生安全文件名', () => {
  assert.equal(safeId('session-syn-0001'), 'session-syn-0001')
  assert.equal(safeId('a/b\\c:d*e'), 'a_b_c_d_e')
  assert.equal(safeId(null), 'unknown')
  const layout = { sessions: 'C:\\data\\sessions' }
  assert.ok(sessionFile(layout, 'session-1').endsWith('session-1.json'))
  assert.ok(sessionFile(layout, 'a/b').endsWith('a_b.json'))
})

test('sessionRow：标题兜底、能力标记、重复与无活动计数', () => {
  const record = analyzeSession(HEADER, events(), { mtimeMs: 42, sizeBytes: 7 })
  record.instances[0].repeat = false
  record.capture = { coverage: { fromSeq: 1, toSeq: 99, since: 100 } }
  const rowView = sessionRow(record)
  assert.equal(rowView.id, 's-metrics')
  assert.equal(rowView.project, 'demo')
  assert.equal(rowView.cwd, 'C:\\proj\\demo')
  assert.match(rowView.title, /^demo · \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)
  assert.deepEqual(rowView.skills, ['alpha'])
  // catalogMessages 是「收到过几条目录事件」，catalogRevisions 是
  // 「内容真正变过几次」。两者必须分开：同一份目录重发两次，
  // messages 涨到 2，revisions 仍是 1。
  assert.equal(rowView.catalogMessages, 1)
  assert.equal(rowView.catalogRevisions, 1)
  assert.equal(rowView.catalogChars, 4)
  assert.equal(rowView.loads, 1)
  assert.equal(rowView.userLoads, 0)
  assert.equal(rowView.failures, 0)
  assert.equal(rowView.duplicates, 0)
  assert.equal(rowView.updatedAt, record.revision.mtimeMs)
  assert.equal(rowView.turns, 1)
  assert.deepEqual(rowView.capture, { fromSeq: 1, toSeq: 99, since: 100 })
  // 任务类型/阶段这类启发式分类已删除：行里不该再出现猜出来的结论。
  assert.equal(rowView.taskType, undefined)
  assert.equal(rowView.classification, undefined)

  const noTitle = sessionRow({ session: { id: 'x', cwd: '' }, counts: {}, catalogs: [], instances: [] }, {})
  assert.equal(noTitle.project, '未命名项目')
  assert.match(noTitle.title, /^未命名项目 · /)
})

test('buildManifest：曝光/触发/注入字符与未触发技能', () => {
  const record = analyzeSession(HEADER, events(), { mtimeMs: 42, sizeBytes: 7 })
  const registry = {
    hash: 'reg-hash',
    rows: [
      { name: 'alpha', description: '注册表里的 A', source: 'project-dsh', provider: 'filesystem' },
      { name: 'gamma', description: 'G 技能（从不触发）', source: 'bundled', provider: 'filesystem' },
    ],
  }
  // 采集覆盖挂在记录上（来自采集行的 seq 区间），不再由索引器传布尔值。
  record.capture = { coverage: { fromSeq: 1, toSeq: 99, since: 100 } }
  const manifest = buildManifest([record], { builtAt: 123, registry })

  assert.equal(manifest.schemaVersion, 7)
  assert.equal(manifest.builtAt, 123)
  assert.equal(manifest.captureSince, 100)
  assert.equal(manifest.registryHash, 'reg-hash')
  assert.equal(manifest.sessions.length, 1)
  assert.equal(manifest.sessions[0].capture.fromSeq, 1)

  const alpha = manifest.skills.find(skill => skill.name === 'alpha')
  assert.ok(alpha)
  assert.equal(alpha.exposures, 1)
  assert.equal(alpha.sessions, 1)
  assert.equal(alpha.loads, 1)
  assert.equal(alpha.failures, 0)
  assert.equal(alpha.description, 'A 技能')
  assert.equal(alpha.source, 'project-dsh')
  assert.equal(alpha.provider, 'filesystem')
  assert.equal(alpha.charsAvg, skillText('alpha', BODY).length)

  const gamma = manifest.skills.find(skill => skill.name === 'gamma')
  assert.ok(gamma)
  assert.equal(gamma.exposures, 1)
  assert.equal(gamma.sessions, 0)
  assert.equal(gamma.loads, 0)
  assert.equal(gamma.source, 'bundled')

  assert.deepEqual(manifest.totals, {
    sessions: 1,
    skills: 2,
    loads: 1,
    userLoads: 0,
    failures: 0,
    completed: 1,
    chars: 4,
    injectedChars: skillText('alpha', BODY).length,
  })

  assert.equal(alpha.registered, true)
  assert.equal(alpha.catalogChars, 'alpha'.length + 'A 技能'.length)
  assert.deepEqual(alpha.advice, { disposition: 'keep', reason: 'completed-loads' })
  assert.equal(gamma.catalogChars, 'gamma'.length + 'G 技能（从不触发）'.length)
  assert.deepEqual(gamma.advice, { disposition: 'observe', reason: 'insufficient-catalog' })
  assert.deepEqual(gamma.sourceEvidence, { kind: 'fact', source: 'registry', reason: null, at: null })
  assert.deepEqual(reviewCandidateSkills(manifest), [])
})

test('slimRecord：丢掉正文、截断长参数、按估算器补 tokensEst', () => {
  const record = analyzeSession(HEADER, events(), {})
  record.loads[0].args = 'x'.repeat(500)
  record.invocations.push({ seq: 90, time: 1, turn: 1, step: 1, name: 'beta', form: 'slash', chars: 10, text: '用户调用正文' })
  record.capture = { coverage: { fromSeq: 1, toSeq: 99, since: 100 } }
  const slim = slimRecord(record, { estimateTokens: text => Math.ceil(text.length / 4), textOfInstance: () => skillText('alpha', BODY) })

  // 会话级「已采集」布尔值换成覆盖区间：空覆盖表示当时未采集。
  assert.deepEqual(slim.capture, { coverage: { fromSeq: 1, toSeq: 99, since: 100 } })
  assert.equal(slim.loads[0].args.length, 401)
  assert.ok(slim.loads[0].args.endsWith('…'))
  assert.ok(!('text' in slim.results[0]))
  assert.ok(!('body' in slim.results[0]))
  assert.ok(!('text' in slim.invocations[0]))
  assert.equal(slim.invocations[0].name, 'beta')
  assert.equal(slim.instances[0].load.tokensEst, Math.ceil(skillText('alpha', BODY).length / 4))

  // 正文不在 slim 里时按字符密度兜底（与 tokenMeter 的兜底同口径），不写 0
  const chars = record.instances[0].load.chars
  const fallback = chars > 0 ? Math.ceil(chars / 4) : null
  const bare = slimRecord(record, { estimateTokens: text => text.length, textOfInstance: () => '' })
  assert.equal(bare.instances[0].load.tokensEst, fallback)
  // 估算器抛错不许把索引拖死，同样退回字符密度
  const broken = slimRecord(record, { estimateTokens: () => { throw new Error('boom') }, textOfInstance: () => 'x' })
  assert.equal(broken.instances[0].load.tokensEst, fallback)
})

test('mergeCapture：采集补字段、补缺失调用、哈希冲突记 note', () => {
  const record = analyzeSession(HEADER, events(), {})
  const rows = [
    { t: 'load', seq: 5, callId: 'c1', name: 'alpha', provider: 'filesystem', source: 'project-dsh', path: '/skills/alpha/SKILL.md', planMode: true, todos: [['写文档', 'completed']], precedingAssistantSeq: 3 },
    { t: 'result', seq: 6, callId: 'c1', ok: true, ms: 1200, chars: 999, contentHash: 'capture-hash' },
    { t: 'load', seq: 9, callId: 'c9', name: 'beta', provider: 'filesystem', source: 'user-dsh', path: '/skills/beta/SKILL.md', args: '{"name":"beta"}', turn: 2, step: 1 },
  ]
  const merged = mergeCapture(record, rows)

  const alpha = merged.instances.find(instance => instance.skill === 'alpha')
  assert.equal(alpha.load.tier, 'capture')
  assert.equal(alpha.load.source, 'project-dsh')
  assert.equal(alpha.load.provider, 'filesystem')
  assert.equal(alpha.load.path, '/skills/alpha/SKILL.md')
  assert.equal(alpha.moment.planMode, true)
  assert.deepEqual(alpha.moment.todos, [{ content: '写文档', status: 'completed' }])
  // 日志已有哈希且与采集不一致 → 保留日志正文并记 note
  assert.equal(alpha.load.contentHash, sha256(BODY))
  assert.ok(alpha.notes.includes('采集哈希与日志正文不一致，采用日志正文'))
  // 日志里已有 ms / chars 时保留日志值（采集只在缺值时补）
  assert.equal(alpha.load.ms, 1000)
  assert.equal(alpha.load.chars, skillText('alpha', BODY).length)

  // 日志里没有的调用 → 补一条最小实例，标「仅采集记录」
  const beta = merged.instances.find(instance => instance.skill === 'beta')
  assert.ok(beta)
  assert.equal(beta.trigger.callId, 'c9')
  assert.equal(beta.load.tier, 'capture')
  assert.equal(beta.activity, 'pending')
  assert.ok(beta.notes.includes('仅采集记录（日志里没有这次调用）'))
  assert.equal(merged.instances.length, 2)
  assert.equal(merged.counts.loads, 2)
  assert.equal(merged.counts.catalogMessages, 1)

  // 空采集行不改动记录
  const untouched = analyzeSession(HEADER, events(), {})
  assert.equal(mergeCapture(untouched, []), untouched)
})

test('失败率只使用已完成实例，目录外调用不进入目录触发分子', () => {
  const instances = [
    { skill: 'alpha', trigger: { kind: 'model' }, load: { ok: false }, catalog: { status: 'in-catalog' } },
    { skill: 'alpha', trigger: { kind: 'model' }, load: { ok: null }, catalog: { status: 'outside-catalog' } },
    { skill: 'alpha', trigger: { kind: 'user' }, load: { ok: true }, catalog: { status: 'outside-catalog' } },
  ]
  assert.deepEqual(countInstances(instances), {
    loads: 2,
    userLoads: 1,
    completed: 2,
    failures: 1,
    duplicates: 0,
    outsideCatalogLoads: 2,
  })
  assert.deepEqual(failureRate(instances), { numerator: 1, denominator: 2, value: 0.5 })
  assert.equal(failureRate([]), null)
})

test('目录建立前的用户调用不进入目录触发会话', () => {
  const before = [
    row(1, 'turn/start', { turn: 1 }),
    row(2, 'user/message', {
      turn: 1,
      step: 1,
      source: { kind: 'skill-invocation', name: 'alpha', form: 'slash' },
      content: [{ type: 'text', text: skillText('alpha', BODY) }],
    }),
    row(3, 'turn/end', { turn: 1 }),
    row(4, 'user/message', {
      turn: 1,
      step: 1,
      source: { kind: 'skill-catalog', form: 'full', entries: [{ name: 'alpha', description: 'A' }] },
      content: [{ type: 'text', text: '目录正文' }],
    }),
  ]
  const record = analyzeSession(HEADER, before)
  assert.equal(record.instances[0].catalog.status, 'outside-catalog')

  const manifest = buildManifest([record], { builtAt: 1 })
  const alpha = manifest.skills.find(skill => skill.name === 'alpha')
  assert.equal(alpha.exposures, 1)
  assert.equal(alpha.inCatalogTriggeredSessions, 0)
  assert.equal(alpha.outsideCatalogLoads, 1)
  assert.equal(manifest.sessions[0].outsideCatalogLoads, 1)
})

test('目录内调用计入目录触发会话', () => {
  const record = analyzeSession(HEADER, events())
  const manifest = buildManifest([record], { builtAt: 1 })
  const alpha = manifest.skills.find(skill => skill.name === 'alpha')
  assert.equal(alpha.exposures, 1)
  assert.equal(alpha.inCatalogTriggeredSessions, 1)
  assert.equal(alpha.outsideCatalogLoads, 0)
})


test('五档分流覆盖阈值、pending、失败优先与零曝光边界', () => {
  const base = { exposures: 0, loads: 0, userLoads: 0, completed: 0, failures: 0 }
  assert.equal(MIN_EXPOSURE_SESSIONS_FOR_REVIEW, 5)
  assert.deepEqual(classifySkill(base), { disposition: 'unexposed', reason: 'no-catalog-exposure' })
  assert.deepEqual(classifySkill({ ...base, exposures: 1 }), { disposition: 'observe', reason: 'insufficient-catalog' })
  assert.deepEqual(classifySkill({ ...base, exposures: 4 }), { disposition: 'observe', reason: 'insufficient-catalog' })
  assert.deepEqual(classifySkill({ ...base, exposures: 5 }), { disposition: 'review', reason: 'inactive-catalog' })
  assert.deepEqual(classifySkill({ ...base, exposures: 5, loads: 1 }), { disposition: 'observe', reason: 'loads-pending' })
  assert.deepEqual(classifySkill({ ...base, exposures: 1, loads: 1, completed: 1 }), { disposition: 'keep', reason: 'completed-loads' })
  assert.deepEqual(classifySkill({ ...base, exposures: 5, loads: 2, completed: 2, failures: 1 }), { disposition: 'repair', reason: 'loads-failed' })
})

test('注册表独有技能进入 unexposed，重复目录事件累计条目字符', () => {
  const empty = buildManifest([], {
    registry: { rows: [{ name: 'registered-only', description: 'R', source: 'user-dsh' }] },
  })
  const registered = empty.skills.find(row => row.name === 'registered-only')
  assert.equal(registered.registered, true)
  assert.equal(registered.exposures, 0)
  assert.equal(registered.catalogChars, 0)
  assert.deepEqual(registered.advice, { disposition: 'unexposed', reason: 'no-catalog-exposure' })
  assert.deepEqual(registered.sourceEvidence, { kind: 'fact', source: 'registry', reason: null, at: null })

  const records = Array.from({ length: 5 }, (_, index) => ({
    session: { id: `s-${index}`, cwd: '', createdAt: index + 1 },
    counts: {},
    catalogs: [
      { entries: [{ name: 'idle', description: 'desc' }] },
      { entries: [{ name: 'idle', description: 'desc' }] },
    ],
    instances: [],
  }))
  const manifest = buildManifest(records)
  const idle = manifest.skills.find(row => row.name === 'idle')
  assert.equal(idle.exposures, 5)
  assert.equal(idle.catalogChars, 10 * 'idle'.length + 10 * 'desc'.length)
  assert.deepEqual(idle.advice, { disposition: 'review', reason: 'inactive-catalog' })
  assert.deepEqual(reviewCandidateSkills(manifest), [{
    name: 'idle', exposures: 5, catalogChars: idle.catalogChars, description: 'desc', source: null,
  }])
})
