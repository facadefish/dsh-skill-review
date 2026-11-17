/**
 * 纯函数单测：任务类型与阶段分类（§7）。
 *
 * 分类永远是「推定」：必须带 confidence 与 basis，没有信号就落到「其它/不确定」。
 * 运行：node --test --test-isolation=none test/unit-classify.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PHASES,
  TASK_TYPES,
  classifyPhase,
  classifySession,
  classifyTaskType,
} from '../plugin/dsh-skill-insight/lib/classify.js'

const CONFIDENCE = new Set(['高', '中', '低'])

function record(partial = {}) {
  return {
    instances: [],
    tools: {},
    plans: [],
    todoWrites: [],
    firstUserText: '',
    lastUserText: '',
    ...partial,
  }
}

test('固定词表：11 种任务类型、6 个阶段', () => {
  assert.equal(TASK_TYPES.length, 11)
  assert.equal(PHASES.length, 6)
  assert.deepEqual([...TASK_TYPES], ['前端实现', '文档写作', '代码审查', '重构', '调试', '调研', '数据分析', '办公文档', '图像视频', '插件开发', '其它'])
  assert.deepEqual([...PHASES], ['计划形成', '信息收集', '实现', '验证', '收尾', '不确定'])
})

test('没有信号：其它 / 不确定，且都标低置信度', () => {
  const task = classifyTaskType(record())
  assert.deepEqual(task, { label: '其它', confidence: '低', basis: ['无命中信号'] })
  const phase = classifyPhase(record())
  assert.deepEqual(phase, { label: '不确定', confidence: '低', basis: ['无命中信号'] })
})

test('技能名是强信号：单技能 → 低置信度', () => {
  const task = classifyTaskType(record({ instances: [{ skill: 'video-shotcraft' }] }))
  assert.equal(task.label, '图像视频')
  assert.equal(task.confidence, '低')
  assert.deepEqual(task.basis, ['技能 video-shotcraft'])
})

test('技能 + 工具两个信号族 → 中置信度；再加原话 → 高置信度', () => {
  const mid = classifyTaskType(record({ instances: [{ skill: 'video-shotcraft' }], tools: { generate_image: 4 } }))
  assert.equal(mid.label, '图像视频')
  assert.equal(mid.confidence, '中')
  assert.deepEqual(mid.basis, ['技能 video-shotcraft', '工具 generate_image'])

  const high = classifyTaskType(record({
    instances: [{ skill: 'video-shotcraft' }],
    tools: { generate_image: 4 },
    firstUserText: '帮我做个产品视频',
  }))
  assert.equal(high.label, '图像视频')
  assert.equal(high.confidence, '高')
  assert.ok(high.basis.includes('原话关键词'))
})

test('只有原话关键词 → 中置信度（0.4 + 0.8 工具）', () => {
  const task = classifyTaskType(record({ tools: { web_search: 2 }, firstUserText: '帮我调研一下选型' }))
  assert.equal(task.label, '调研')
  assert.equal(task.confidence, '中')
  assert.ok(task.basis.includes('工具 web_search'))
})

test('两个类型同分 → 低置信度并把两边依据都列出', () => {
  const task = classifyTaskType(record({
    instances: [{ skill: 'video-shotcraft' }, { skill: 'univer' }],
    tools: { generate_image: 1, univer_api: 1 },
  }))
  assert.equal(task.confidence, '低')
  assert.ok(task.basis.includes('技能 video-shotcraft'))
  assert.ok(task.basis.includes('技能 univer'))
})

test('阶段：计划模式优先，其次待办收尾', () => {
  const planned = classifyPhase(record({ plans: [{ active: true }] }))
  assert.equal(planned.label, '计划形成')
  assert.equal(planned.confidence, '中')
  assert.deepEqual(planned.basis, ['末尾处于计划模式'])

  const finished = classifyPhase(record({ todoWrites: [{ todos: [{ status: 'completed' }, { status: 'completed' }] }] }))
  assert.equal(finished.label, '收尾')
  assert.equal(finished.confidence, '高')
  assert.deepEqual(finished.basis, ['末次待办 2/2 已完成'])

  const stillOpen = classifyPhase(record({
    todoWrites: [{ todos: [{ status: 'completed' }, { status: 'completed' }] }],
    instances: [{ skill: 'alpha', activity: 'pending' }],
  }))
  assert.equal(stillOpen.label, '收尾')
  assert.equal(stillOpen.confidence, '中')
})

test('阶段：工具形态推断验证/实现', () => {
  const verify = classifyPhase(record({ tools: { bash: 3 } }))
  assert.equal(verify.label, '验证')
  assert.equal(verify.confidence, '中')
  assert.deepEqual(verify.basis, ['工具 bash'])

  const implement = classifyPhase(record({ tools: { write: 2, edit: 2 } }))
  assert.equal(implement.label, '实现')
  assert.equal(implement.confidence, '高')
})

test('分类结果永远是固定词表里的标签，且带依据', () => {
  const samples = [
    record(),
    record({ instances: [{ skill: 'genui' }] }),
    record({ instances: [{ skill: 'office' }] }),
    record({ instances: [{ skill: 'cordis-plugin-development' }] }),
    record({ instances: [{ skill: 'neat-freak' }] }),
    record({ instances: [{ skill: 'anysearch' }], tools: { web_search: 1 } }),
    record({ tools: { echart: 1 }, firstUserText: '做个趋势报表' }),
    record({ instances: [{ skill: 'agent-experience' }], tools: { edit: 1 }, firstUserText: '改成插件' }),
  ]
  for (const sample of samples) {
    const result = classifySession(sample)
    assert.ok(TASK_TYPES.includes(result.taskType.label), result.taskType.label)
    assert.ok(PHASES.includes(result.phase.label), result.phase.label)
    assert.ok(CONFIDENCE.has(result.taskType.confidence))
    assert.ok(CONFIDENCE.has(result.phase.confidence))
    assert.ok(Array.isArray(result.taskType.basis) && result.taskType.basis.length > 0)
    assert.ok(Array.isArray(result.phase.basis) && result.phase.basis.length > 0)
  }
})
