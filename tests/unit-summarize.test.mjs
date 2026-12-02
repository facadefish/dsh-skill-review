/**
 * 纯函数单测：模板句与禁词闸门（产品原稿 §6 / 施工稿 §8）。
 *
 * 这一层是「文案不许给因果」的判卷装置：模板改一个词就会被抓住。
 * 运行：node --test --test-isolation=none test/unit-summarize.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  UNAVAILABLE,
  UNOBSERVABLE,
  instanceSentences,
  num,
  overviewSummary,
  profileSummary,
  ratio,
  sessionSummary,
} from '../src/lib/summarize.js'
import { BANNED, TIERS, assertNoBanned, pct, scanBanned } from './helpers/copy-policy.mjs'

const BANNED_WORDS = ['导致', '带来', '促成', '因为', '所以', '证明', '说明', '显著提升']

test('证据档位是固定五档，含不可观察', () => {
  assert.equal(TIERS.length, 5)
  assert.deepEqual([...TIERS], ['直接记录', '关联行为', '推定', '不可观察', '估算'])
  assert.ok(TIERS.includes(UNOBSERVABLE))
  assert.equal(UNAVAILABLE, '不可获得')
})

test('scanBanned 抓得到每一个禁词，且去重', () => {
  for (const word of BANNED_WORDS) {
    assert.deepEqual(scanBanned(`这次加载${word}了重复注入`), [word], word)
  }
  assert.deepEqual(scanBanned('导致并且导致'), ['导致'])
  assert.deepEqual(scanBanned('正常句子：本会话共 3 轮'), [])
  assert.deepEqual(scanBanned(''), [])
  assert.deepEqual(scanBanned(null), [])
  assert.ok(BANNED instanceof RegExp)
})

test('assertNoBanned 命中就抛，干净就原样返回', () => {
  assert.throws(() => assertNoBanned('因为这样', '模板 t'), /模板 t 含禁词：因为/)
  assert.equal(assertNoBanned('本会话共 1 轮', '模板 t'), '本会话共 1 轮')
})

test('比率一律带分子分母；分母为 0 不是 0', () => {
  assert.deepEqual(ratio(1, 4), { numerator: 1, denominator: 4, value: 0.25 })
  assert.equal(ratio(0, 0), null)
  assert.equal(ratio(3, 0), null)
  assert.equal(ratio(NaN, 4), null)
  assert.equal(pct(1, 0), '分母为 0')
  assert.equal(pct(1, 4), '1/4（25%）')
  assert.equal(pct(2, 3), '2/3（67%）')
})

test('取不到的数显式写「不可获得」，不写 0', () => {
  assert.equal(num(0), '0')
  assert.equal(num(12), '12')
  assert.equal(num(undefined), UNAVAILABLE)
  assert.equal(num(null), UNAVAILABLE)
  assert.equal(num(NaN), UNAVAILABLE)
  assert.equal(num(Infinity), UNAVAILABLE)
})

test('四个模板句都不含禁词，缺值走显式占位', () => {
  const texts = [
    overviewSummary({ sessions: 48, skills: 84, triggers: 22, loads: 32, failures: 0 }),
    overviewSummary({}),
    profileSummary({ exposureSessions: 3, triggeredSessions: 2, loads: 2, failures: 0 }),
    profileSummary({}),
    sessionSummary({ turns: 12, skills: 3, loads: 4, failures: 1 }),
    sessionSummary({}),
  ]
  for (const text of texts) {
    assert.deepEqual(scanBanned(text), [], text)
    assertNoBanned(text)
  }
  assert.equal(
    overviewSummary({ sessions: 48, skills: 84, triggers: 22, loads: 32, failures: 0 }),
    '48 个会话、84 个技能出现候选目录；触发 22 次、加载 32 次（失败 0 次）。',
  )
  assert.equal(overviewSummary({}), '不可获得 个会话、不可获得 个技能出现候选目录；触发 不可获得 次、加载 不可获得 次（失败 不可获得 次）。')
  assert.equal(
    profileSummary({ exposureSessions: 3, triggeredSessions: 2, loads: 2, failures: 0 }),
    '在 3 个会话曝光，2 个会话触发；加载 2 次，失败 0 次。',
  )
  assert.equal(sessionSummary({ turns: 12, skills: 3, loads: 4, failures: 1 }), '本会话共 12 轮，3 个技能被加载 4 次（失败 1 次）。')
})

test('实例五段句：成功、失败、未完成三种形态都不含禁词', () => {
  const base = {
    skill: 'alpha',
    trigger: { seq: 6, kind: 'model' },
    load: { seq: 6, resultSeq: 7, ok: true, chars: 120, ms: 900 },
    moment: { turn: 1, planMode: true, todos: [{}, {}] },
    impact: { nextAssistantSeq: 8, compactedAt: null },
    activity: 'visible',
  }
  const ok = instanceSentences(base)
  assert.equal(ok.length, 5)
  assert.match(ok[0], /触发：第 6 条事件调用 alpha（模型调用）。/)
  assert.match(ok[1], /加载：成功，注入 120 字符，耗时 900 毫秒。/)
  assert.match(ok[2], /当时：第 1 轮，计划模式 开，待办 2 条。/)
  assert.match(ok[3], /后续：第 8 条事件出现助手文本，活动记为 visible。/)
  assert.match(ok[4], /证据：调用事件 6、结果事件 7。/)
  for (const line of ok) assert.deepEqual(scanBanned(line), [], line)

  const failed = instanceSentences({ ...base, load: { ...base.load, ok: false, ms: null }, activity: 'failed' })
  assert.match(failed[1], /加载：失败，注入 120 字符，耗时 不可获得。/)
  for (const line of failed) assert.deepEqual(scanBanned(line), [], line)

  const pending = instanceSentences({
    skill: 'beta',
    trigger: { seq: 11, kind: 'user' },
    load: { seq: 11, resultSeq: null, ok: null, chars: null, ms: null },
    moment: { turn: 2, planMode: null, todos: [] },
    impact: { nextAssistantSeq: null, compactedAt: 20 },
    activity: 'pending',
  })
  assert.match(pending[0], /用户显式调用/)
  assert.match(pending[1], /没有匹配到结果事件，状态记为未完成/)
  assert.match(pending[2], /计划模式 不可观察，待办 0 条。/)
  assert.match(pending[3], /本轮到结束时没有新的助手文本/)
  assert.match(pending[4], /、压缩事件 20。/)
  for (const line of pending) assert.deepEqual(scanBanned(line), [], line)
})

test('禁词闸门对模板是活的（反例必须被抓）', () => {
  // 进化测试：如果有人往模板里塞因果词，闸门必须报出来
  const poisoned = overviewSummary({ sessions: 1, skills: 1, triggers: 1, loads: 1, failures: 0 }) + '因为缓存命中'
  assert.deepEqual(scanBanned(poisoned), ['因为'])
  assert.throws(() => assertNoBanned(poisoned, 'overviewSummary'))
})
