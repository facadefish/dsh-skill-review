/**
 * 纯函数单测：注册表快照（§4）。
 * 运行：node --test --test-isolation=none test/unit-registry.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRegistryTracker, findSkill, normalizeSkillRow, registryDigest, snapshotRegistry } from '../lib/index.js'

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

test('snapshotRegistry（dsh 0.2.2）：优先走 skills.snapshot()，透出 complete 与分层合并结果', async () => {
  const calls = []
  const snapshot = await snapshotRegistry({
    list: async () => { throw new Error('不该走 list()') },
    snapshot: async options => {
      calls.push(options)
      return {
        complete: true,
        skills: [
          { name: 'global-skill', description: 'G', source: 'user' },
          { name: 'preset-skill', description: 'P', source: 'preset' },
        ],
      }
    },
  }, { cwd: 'C:\\proj\\demo', at: 11 })

  assert.deepEqual(calls, [{ cwd: 'C:\\proj\\demo' }])
  assert.equal(snapshot.error, null)
  assert.equal(snapshot.complete, true)
  assert.deepEqual(snapshot.rows.map(row => row.name), ['global-skill', 'preset-skill'])
})

test('snapshotRegistry：snapshot() 抛错时退回 list()，complete 记未知（null）', async () => {
  const warns = []
  const snapshot = await snapshotRegistry({
    snapshot: async () => { throw new Error('snapshot boom') },
    list: async () => [{ name: 'fallback', description: 'F' }],
  }, { logger: { warn: message => warns.push(message) } })

  assert.deepEqual(snapshot.rows.map(row => row.name), ['fallback'])
  assert.equal(snapshot.error, null, '退回 list() 成功时不把 snapshot 的错误当结果')
  assert.equal(snapshot.complete, null)
  assert.equal(warns.length, 1)
  assert.match(warns[0], /skills\.snapshot failed: snapshot boom/)
})

test('snapshotRegistry：snapshot() 返回的形状不完整时也退回 list()', async () => {
  const snapshot = await snapshotRegistry({
    snapshot: async () => ({ skills: null, complete: true }),
    list: async () => [{ name: 'from-list', description: 'L' }],
  })
  assert.deepEqual(snapshot.rows.map(row => row.name), ['from-list'])
})

test('注册表来源和路径变化会改变身份指纹', () => {
  const before = [normalizeSkillRow({ name: 'a', description: 'A', source: 'user-dsh', path: '/old/SKILL.md' })]
  const after = [normalizeSkillRow({ name: 'a', description: 'A', source: 'project-dsh', path: '/new/SKILL.md' })]
  assert.notEqual(registryDigest(before), registryDigest(after))
  const sameSet = [normalizeSkillRow({ name: 'a', description: 'A', source: 'user-dsh', path: '/old/SKILL.md' })]
  assert.equal(registryDigest(before), registryDigest(sameSet))
})

test('createRegistryTracker 按 cwd 分别保存快照，不拿空表冲掉已有结果', async () => {
  const calls = []
  const skills = {
    snapshot: async options => {
      calls.push(options.cwd ?? '')
      if (options.cwd === 'C:\\empty') return { skills: [], complete: false }
      return { skills: [{ name: 'a', description: 'A' }], complete: true }
    },
  }
  const tracker = createRegistryTracker({ skillsService: skills })
  const first = await tracker.refresh('C:\\proj')
  assert.equal(first.rows.length, 1)
  assert.equal(tracker.get('C:\\proj').rows.length, 1)
  assert.equal(tracker.get('C:\\other'), null)

  const empty = await tracker.refresh('C:\\empty')
  assert.deepEqual(empty.rows, [])
  await tracker.refresh('C:\\empty')
  assert.deepEqual(tracker.get('C:\\empty').rows, [])
  assert.deepEqual(calls, ['C:\\proj', 'C:\\empty', 'C:\\empty'])
})

test('createRegistryTracker 不让较晚完成的旧请求覆盖同 cwd 的新快照', async () => {
  const pending = []
  const tracker = createRegistryTracker({
    skillsService: {
      snapshot: () => new Promise(resolve => pending.push(resolve)),
    },
  })

  const first = tracker.refresh('C:\\proj')
  const second = tracker.refresh('C:\\proj')
  pending[1]({ complete: true, skills: [{ name: 'new', description: 'new snapshot' }] })
  await second
  pending[0]({ complete: true, skills: [{ name: 'old', description: 'stale snapshot' }] })
  await first

  assert.deepEqual(tracker.get('C:\\proj').rows.map(row => row.name), ['new'])
  assert.deepEqual(tracker.latest.rows.map(row => row.name), ['new'])
})


test('createRegistryTracker.all 合并全部 cwd 的当前技能并生成联合指纹', async () => {
  const tracker = createRegistryTracker({
    skillsService: {
      snapshot: async ({ cwd }) => ({
        complete: true,
        skills: cwd === 'one'
          ? [{ name: 'alpha', description: 'A' }]
          : [{ name: 'beta', description: 'B' }, { name: 'alpha', description: 'A' }],
      }),
    },
  })
  await tracker.refresh('one')
  await tracker.refresh('two')
  assert.deepEqual(tracker.all.rows.map(row => row.name), ['alpha', 'beta'])
  assert.equal(tracker.all.complete, true)
  assert.equal(tracker.all.hash, registryDigest(tracker.all.rows))
})
