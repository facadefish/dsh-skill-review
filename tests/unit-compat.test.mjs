/**
 * 宿主能力探测：0.2.1 / 0.2.2 两代宿主的降级判断。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { describeHost, lineOf, readHostRelease } from '../lib/index.js'

test('readHostRelease：从 clientModules.graph().release.version 取宿主版本', () => {
  assert.equal(readHostRelease({ graph: () => ({ release: { version: '0.2.2-rc.3' } }) }), '0.2.2-rc.3')
  assert.equal(readHostRelease({ graph: () => ({ release: undefined }) }), null)
  assert.equal(readHostRelease({ graph: () => ({}) }), null)
  assert.equal(readHostRelease({ graph: () => { throw new Error('before listen') } }), null)
  assert.equal(readHostRelease(null), null)
})

test('lineOf：把版本串归到版本线（0.2.2、0.2.3 & 0.3）', () => {
  assert.equal(lineOf('0.2.2-rc.3'), '0.2.2')
  assert.equal(lineOf('0.2.3-alpha.4'), '0.2.3')
  assert.equal(lineOf('0.2.3'), '0.2.3')
  assert.equal(lineOf('0.2.1'), 'other')
  assert.equal(lineOf('0.3.0'), '0.3')
  assert.equal(lineOf('0.3.0-rc.2'), '0.3')
  assert.equal(lineOf('0.4.0'), 'other')
  assert.equal(lineOf(null), null)
})

test('describeHost（0.2.2 / 0.2.3）：release 可用，能力齐全', () => {
  const host = describeHost({
    skillsService: { list: () => {}, snapshot: () => {}, get: () => {} },
    clientModules: {
      graph: () => ({ release: { version: '0.2.3-alpha.4', commit: '38a6a5c' } }),
      rebuilt: () => 'rev-1',
    },
    webServer: { getOrigin: () => 'http://127.0.0.1:3080' },
    workspaceChanges: { summary: () => ({}) },
    tokenMeter: { estimateMessage: () => 1 },
    toolsService: { register: () => () => {} },
    skillsChange: true,
  })
  assert.equal(host.release, '0.2.3-alpha.4')
  assert.equal(host.line, '0.2.3')
  assert.equal(host.lineSource, 'release')
  assert.deepEqual(host.unavailable, [])
  assert.equal(host.skillsChange, true)
})

test('describeHost（缺可选服务）：版本不可知时不猜版本线', () => {
  const host = describeHost({
    skillsService: { list: () => {} },
    clientModules: { rebuilt: () => true },
    webServer: { getOrigin: () => 'http://127.0.0.1:3080' },
  })
  assert.equal(host.release, null)
  assert.equal(host.line, null)
  assert.equal(host.lineSource, 'unknown')
  assert.ok(host.unavailable.includes('skills.snapshot'))
  assert.ok(host.unavailable.includes('skills.get'))
  assert.ok(host.unavailable.includes('clientModules.graph'))
  assert.ok(host.unavailable.includes('workspaceChanges.summary'))
  assert.ok(host.unavailable.includes('tokenMeter.estimateMessage'))
})

test('describeHost：能力齐全但拿不到 release 时仍不推断版本线', () => {
  const host = describeHost({
    skillsService: { list: () => {}, snapshot: () => {}, get: () => {} },
    clientModules: { graph: () => ({}), rebuilt: () => 'rev-1' },
    webServer: { getOrigin: () => 'http://127.0.0.1:3080' },
    workspaceChanges: { summary: () => ({}) },
    tokenMeter: { estimateMessage: () => 1 },
    toolsService: { register: () => () => {} },
  })
  assert.equal(host.release, null)
  assert.equal(host.line, null)
  assert.equal(host.lineSource, 'unknown')
  assert.deepEqual(host.unavailable, [])
})

test('describeHost：缺服务不抛错（插件必须在精简 profile 里也能启动）', () => {
  const host = describeHost()
  assert.equal(host.release, null)
  assert.equal(host.line, null)
  assert.equal(host.unavailable.length, 9)
})
