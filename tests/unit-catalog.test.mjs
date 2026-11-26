/**
 * 目录状态反例测试：证明「调用时」与「会话并集」是两件事。
 *
 * 运行：node --test tests/unit-catalog.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { catalogAt, catalogDigest, republishCount } from '../src/lib/catalog.js'

const catalog = (seq, names, update = false) => ({
  seq,
  update,
  entries: names.map(name => ({ name, description: name })),
  hash: catalogDigest(names.map(name => ({ name, description: name }))),
})
const invoke = (catalogs, name = 'alpha') => catalogAt(catalogs, [], 99, name)

test('调用时使用当时的目录，而不是会话并集', () => {
  assert.equal(invoke([], 'alpha').status, 'outside-catalog')
  assert.equal(invoke([catalog(1, ['alpha'])], 'alpha').status, 'in-catalog')
  assert.equal(invoke([catalog(1, ['alpha']), catalog(2, ['beta'], true)], 'alpha').status, 'outside-catalog')
  assert.equal(invoke([catalog(1, ['alpha'])], 'beta').status, 'outside-catalog')
})

test('后续非替换目录合并，替换目录才移除', () => {
  const state = invoke([catalog(1, ['alpha']), catalog(2, ['beta'])], 'alpha')
  assert.equal(state.status, 'in-catalog')
  assert.equal(state.catalogSeq, 2)
})

test('有效目录被压缩后候选状态不可观察', () => {
  const result = catalogAt([catalog(1, ['alpha'])], [{ seq: 2, shadowed: [1] }], 99, 'alpha')
  assert.deepEqual(result, {
    status: 'unobservable',
    catalogSeq: 1,
    catalogHash: catalogDigest([{ name: 'alpha', description: 'alpha' }]),
  })
})

test('目录之后建立的新目录让状态重新可观察', () => {
  const catalogs = [catalog(1, ['alpha']), catalog(5, ['alpha'], true)]
  const result = catalogAt(catalogs, [{ seq: 2, shadowed: [1] }], 99, 'alpha')
  assert.equal(result.status, 'in-catalog')
  assert.equal(result.catalogSeq, 5)
})

test('调用早于任何目录时不归因到后来的目录', () => {
  const result = catalogAt([catalog(10, ['alpha'])], [], 3, 'alpha')
  assert.deepEqual(result, { status: 'outside-catalog', catalogSeq: null, catalogHash: null })
})

test('republish 只计算相邻哈希变化', () => {
  assert.equal(republishCount([catalog(1, ['alpha']), catalog(2, ['alpha'], true)]), 0)
  assert.equal(republishCount([catalog(1, ['alpha']), catalog(2, ['beta']), catalog(3, ['alpha'])]), 2)
  assert.equal(republishCount([]), 0)
})

test('目录哈希与条目顺序无关，但受描述影响', () => {
  assert.equal(
    catalogDigest([{ name: 'a', description: 'A' }, { name: 'b', description: 'B' }]),
    catalogDigest([{ name: 'b', description: 'B' }, { name: 'a', description: 'A' }]),
  )
  assert.notEqual(
    catalogDigest([{ name: 'a', description: 'A' }]),
    catalogDigest([{ name: 'a', description: 'A2' }]),
  )
})
