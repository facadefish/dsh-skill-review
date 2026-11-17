/**
 * 纯函数单测：注册表快照（§4）。
 * 运行：node --test --test-isolation=none test/unit-registry.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { findSkill, normalizeSkillRow, registryDigest, snapshotRegistry } from '../plugin/dsh-skill-insight/lib/registry.js'

test('normalizeSkillRow 只留可落盘的字段，缺什么兜什么', () => {
  const row = normalizeSkillRow({
    name: 'video-shotcraft',
    description: '做视频',
    whenToUse: '当用户要做产品片时',
    invocation: { modelInvocable: true, userInvocable: false },
    source: 'user-dsh',
    provider: 'filesystem',
    resourceBase: { kind: 'directory', path: 'C:\\skills\\video' },
    path: 'C:\\skills\\video\\SKILL.md',
    metadata: { version: '1.0.0' },
    content: '不该进快照的正文',
  })
  assert.deepEqual(row, {
    name: 'video-shotcraft',
    description: '做视频',
    whenToUse: '当用户要做产品片时',
    invocation: { modelInvocable: true, userInvocable: false },
    source: 'user-dsh',
    provider: 'filesystem',
    resourceBase: { kind: 'directory', path: 'C:\\skills\\video', url: null, description: null },
    path: 'C:\\skills\\video\\SKILL.md',
    metadata: { version: '1.0.0' },
  })
  assert.ok(!('content' in row))

  const bare = normalizeSkillRow(null)
  assert.equal(bare.name, '?')
  assert.equal(bare.description, '')
  assert.deepEqual(bare.invocation, { modelInvocable: true, userInvocable: true })
  assert.equal(bare.resourceBase, null)
  assert.equal(bare.metadata, null)
})

test('registryDigest 与顺序无关、与描述有关（与目录哈希同规则）', () => {
  const a = [{ name: 'x', description: '1' }, { name: 'y', description: '2' }]
  const b = [{ name: 'y', description: '2' }, { name: 'x', description: '1' }]
  assert.equal(registryDigest(a), registryDigest(b))
  assert.match(registryDigest(a), /^[0-9a-f]{64}$/)
  assert.notEqual(registryDigest(a), registryDigest([{ name: 'x', description: '1' }, { name: 'y', description: '3' }]))
  assert.notEqual(registryDigest(a), registryDigest([{ name: 'x', description: '1' }]))
})

test('snapshotRegistry：服务缺失/抛错都返回空快照 + error，不抛出去', async () => {
  const missing = await snapshotRegistry(undefined, { at: 5 })
  assert.deepEqual(missing.rows, [])
  assert.equal(missing.error, 'skills service unavailable')
  assert.equal(missing.at, 5)
  assert.equal(missing.hash, registryDigest([]))

  const warns = []
  const broken = await snapshotRegistry({ list: async () => { throw new Error('boom') } }, { logger: { warn: message => warns.push(message) } })
  assert.deepEqual(broken.rows, [])
  assert.equal(broken.error, 'boom')
  assert.equal(warns.length, 1)
  assert.match(warns[0], /skills\.list failed: boom/)
})

test('snapshotRegistry：正常取一份排序后的快照，并按名字查得到', async () => {
  const calls = []
  const snapshot = await snapshotRegistry({
    list: async options => {
      calls.push(options)
      return [
        { name: 'zeta', description: 'Z', source: 'bundled' },
        { name: 'alpha', description: 'A', source: 'project-dsh' },
      ]
    },
  }, { cwd: 'C:\\proj\\demo', at: 9 })

  assert.deepEqual(calls, [{ cwd: 'C:\\proj\\demo' }])
  assert.equal(snapshot.error, null)
  assert.deepEqual(snapshot.rows.map(row => row.name), ['alpha', 'zeta'])
  assert.equal(snapshot.hash, registryDigest(snapshot.rows))
  assert.equal(findSkill(snapshot, 'alpha').source, 'project-dsh')
  assert.equal(findSkill(snapshot, '没有这个技能'), null)
  assert.equal(findSkill(null, 'alpha'), null)
})
