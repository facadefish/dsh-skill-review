/**
 * 「当时未安装插件」语义的单测（m01394 原则）。
 *
 * 三件必须分开的事：
 *   1. 日志里根本没有这类事件        → 不可观察
 *   2. 日志里有事件、细节只在宿主内存 → 当时未安装插件
 *   3. 采集开着却没记到              → 不可获得
 *
 * 另外测实例页的逐行档位、来源三级回退，以及「后续工具」的压缩显示。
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
  captureOnly,
} from '../plugin/dsh-skill-insight/lib/summarize.js'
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

test('历史会话的实例页：每行带证据档位，采集专属字段说「当时未安装插件」', async (t) => {
  const host = await boot({ root: '.tmp/unit-notice-history' })
  t.after(() => host.handle.stop())
  const session = (await call(host.handle, { url: `${API_PREFIX}/session?id=${host.sessionId}` })).json
  const instanceId = session.record.instances[0].id
  const view = (await call(host.handle, { url: `${API_PREFIX}/instance?session=${host.sessionId}&id=${instanceId}` })).json

  // 这个会话没有采集文件（合成日志只有会话日志）
  assert.equal(view.captured, false)
  assert.match(view.notice, /插件安装之前/)

  // 每一段、每一行都要能自证证据档位，不能只在段标题上写一次
  for (const section of view.sections) {
    assert.ok(section.tier, `段 ${section.key} 缺档位`)
    for (const row of section.rows) {
      assert.ok(row.tier, `行 ${section.key}/${row.key} 缺档位`)
    }
  }

  const impact = view.sections.find((section) => section.key === 'impact')
  const filesRow = impact.rows.find((row) => row.key === '后续文件')
  assert.equal(filesRow.value, NOT_CAPTURED, '历史会话的后续文件必须说「当时未安装插件」')

  const moment = view.sections.find((section) => section.key === 'moment')
  const planRow = moment.rows.find((row) => row.key === '计划模式')
  assert.match(planRow.value, /当时未安装插件/)

  // 来源：合成日志里的路径是 C:/skills/alpha，能推出 project 之外的 custom，
  // 推出来的必须标「推定」而不是「直接记录」。
  const load = view.sections.find((section) => section.key === 'load')
  const sourceRow = load.rows.find((row) => row.key === '来源')
  assert.ok(sourceRow.value)
  assert.equal(sourceRow.tier, '推定')

  // 后续工具压成「名字 ×次数」，不是几十个同名铺开
  const toolsRow = impact.rows.find((row) => row.key === '后续工具')
  assert.equal(typeof toolsRow.value, 'string')
  assert.ok(toolsRow.value.length < 200, `后续工具太长：${toolsRow.value.length}`)
})
