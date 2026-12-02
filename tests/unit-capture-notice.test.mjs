/**
 * 「当时未安装插件」语义的单测（m01394 原则）。
 *
 * 三件必须分开的事：
 *   1. 日志里根本没有这类事件        → 不可观察（missing:unobservable）
 *   2. 日志里有事件、细节只在宿主内存 → 当时未安装插件（missing:not-captured）
 *   3. 采集开着却没记到              → 不可获得（missing:unavailable）
 *
 * 接口只输出这三个稳定代码，中文文案由客户端决定——以前接口直接把中文
 * 当字段值，改一个字面量就会同时打断样式与判断。
 *
 * 运行：node --test --test-isolation=none test/unit-capture-notice.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  NOT_CAPTURED,
  UNAVAILABLE,
  UNOBSERVABLE,
  captureNotice,
} from '../src/lib/summarize.js'
import { captureOnly } from './helpers/copy-policy.mjs'
import { coverageEvidence, evidenceKey, fact, inference, isEvidence, missing } from '../src/lib/evidence.js'
import { boot, call, API_PREFIX } from './helpers/host-harness.mjs'

test('captureOnly：有值就给值，三种沉默各自不同', () => {
  // 有值：采集与历史都给真值
  assert.equal(captureOnly(true, 'a.txt'), 'a.txt')
  assert.equal(captureOnly(false, 'a.txt'), 'a.txt')

  // 历史会话（没装插件）没值 → 明说当时没装
  assert.equal(captureOnly(false, null), NOT_CAPTURED)
  assert.equal(captureOnly(false, undefined), NOT_CAPTURED)
  assert.equal(captureOnly(false, ''), NOT_CAPTURED)

  // 装了插件但没记到 → 不可获得，不能甩锅给「当时没装」
  assert.equal(captureOnly(true, null), UNAVAILABLE)

  // 三个占位必须互不相同，否则页面上又混成一句
  assert.notEqual(NOT_CAPTURED, UNAVAILABLE)
  assert.notEqual(NOT_CAPTURED, UNOBSERVABLE)
  assert.notEqual(UNAVAILABLE, UNOBSERVABLE)
})

test('证据构造器产出稳定代码，中文不再进 API', () => {
  assert.deepEqual(fact('log'), { kind: 'fact', source: 'log', reason: null, at: null })
  assert.deepEqual(inference('path'), { kind: 'inference', source: 'path', reason: null, at: null })
  assert.deepEqual(missing('not-captured'), { kind: 'missing', source: null, reason: 'not-captured', at: null })

  // 采集覆盖的三种结果各自对应一条证据，且可被 CSS 直接选择
  assert.equal(evidenceKey(coverageEvidence('captured')), 'fact:capture')
  assert.equal(evidenceKey(coverageEvidence('not-captured')), 'missing:not-captured')
  assert.equal(evidenceKey(coverageEvidence('unavailable')), 'missing:unavailable')

  for (const evidence of [fact('log'), inference(), missing('unobservable')]) {
    assert.equal(isEvidence(evidence), true, JSON.stringify(evidence))
  }
  // 缺失必须带原因；非缺失不许带原因——否则前端无从区分。
  assert.equal(isEvidence({ kind: 'missing', source: null, reason: null, at: null }), false)
  assert.equal(isEvidence({ kind: 'fact', source: 'log', reason: 'unavailable', at: null }), false)
  assert.equal(isEvidence({ kind: '猜的', source: null, reason: null, at: null }), false)
})

test('captureNotice：只对历史会话给说明，装了插件的不打扰', () => {
  assert.equal(captureNotice(true), null)
  const notice = captureNotice(false)
  assert.equal(typeof notice, 'string')
  assert.match(notice, /插件安装之前/)
  assert.match(notice, /当时未安装插件/)
})

test('captureNotice 的文案不含因果禁词', () => {
  // 与 summarize.js 的 BANNED 同表：说明句也不能写成因果断言
  const banned = /导致|带来|促成|因为|所以|证明|说明|显著提升/
  assert.deepEqual(banned.exec(captureNotice(false)), null)
})

test('历史会话的实例页：每行带稳定证据代码，采集专属字段说「当时未安装插件」', async (t) => {
  const host = await boot({ root: '.tmp/unit-notice-history' })
  t.after(() => host.handle.stop())
  const session = (await call(host.handle, { url: `${API_PREFIX}/session?id=${host.sessionId}` })).json
  const instanceId = session.record.instances[0].id
  const view = (await call(host.handle, { url: `${API_PREFIX}/instance?session=${host.sessionId}&id=${instanceId}` })).json

  // 这个会话没有采集文件（合成日志只有会话日志）
  assert.equal(view.captured, false)
  assert.match(view.notice, /插件安装之前/)
  assert.equal(evidenceKey(view.capture.evidence), 'missing:not-captured')

  // 每一段、每一行都要能自证证据代码，不能只在段标题上写一次
  for (const section of view.sections) {
    assert.ok(isEvidence(section.evidence), `段 ${section.key} 证据形状不对`)
    for (const row of section.rows) {
      assert.ok(isEvidence(row.evidence), `行 ${section.key}/${row.key} 证据形状不对`)
    }
  }

  const impact = view.sections.find((section) => section.key === 'impact')
  const filesRow = impact.rows.find((row) => row.key === '后续文件')
  assert.equal(filesRow.value, NOT_CAPTURED, '历史会话的后续文件必须说「当时未安装插件」')
  assert.equal(evidenceKey(filesRow.evidence), 'missing:not-captured')

  const moment = view.sections.find((section) => section.key === 'moment')
  const planRow = moment.rows.find((row) => row.key === '计划模式')
  assert.match(planRow.value, /当时未安装插件/)

  // 来源：合成日志里的路径是 C:/skills/alpha，能推出 project 之外的 custom，
  // 推出来的必须标 inference/path 而不是 fact/capture。
  const load = view.sections.find((section) => section.key === 'load')
  const sourceRow = load.rows.find((row) => row.key === '来源')
  assert.ok(sourceRow.value)
  assert.equal(evidenceKey(sourceRow.evidence), 'inference:path')

  // 后续工具压成「名字 ×次数」，不是几十个同名铺开
  const toolsRow = impact.rows.find((row) => row.key === '后续工具')
  assert.equal(typeof toolsRow.value, 'string')
  assert.ok(toolsRow.value.length < 200, `后续工具太长：${toolsRow.value.length}`)
})
