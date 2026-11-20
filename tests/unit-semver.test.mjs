/**
 * 零依赖 semver 子集：比较、归一、区间匹配。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { compareVersions, normalizeVersion, parseVersion, satisfies } from '../install/semver.mjs'

test('normalizeVersion：dsh 的 rc3 与 rc.3 两种写法归一', () => {
  assert.equal(normalizeVersion('0.2.2-rc3'), '0.2.2-rc.3')
  assert.equal(normalizeVersion('0.2.2-rc.3'), '0.2.2-rc.3')
  assert.equal(normalizeVersion('v0.2.1'), 'v0.2.1')
  assert.equal(normalizeVersion('0.2.1'), '0.2.1')
  assert.equal(normalizeVersion(' 0.2.2-rc.4 '), '0.2.2-rc.4')
})

test('parseVersion 拒绝非 semver', () => {
  assert.equal(parseVersion('0.2'), null)
  assert.equal(parseVersion('dsh 0.2.2'), null)
  assert.equal(parseVersion(''), null)
  assert.equal(parseVersion(null), null)
})

test('compareVersions 按 semver 2.0：正式版 > 同号预发布', () => {
  assert.equal(compareVersions('0.2.2-rc.3', '0.2.2-rc.4'), -1)
  assert.equal(compareVersions('0.2.2-rc.10', '0.2.2-rc.9'), 1, '数字标识符按数值比')
  assert.equal(compareVersions('0.2.2', '0.2.2-rc.4'), 1)
  assert.equal(compareVersions('0.2.2-alpha', '0.2.2-beta'), -1)
  assert.equal(compareVersions('0.2.2-alpha.1', '0.2.2-alpha'), 1, '前缀更短者更小')
  assert.equal(compareVersions('0.2.10', '0.2.9'), 1)
})

test('satisfies：目标矩阵里的两个区间', () => {
  const legacy = '>=0.2.0-rc.2 <0.2.2'
  const modern = '>=0.2.2-rc.1 <0.3.0'
  for (const [version, range, expected] of [
    ['0.2.1', legacy, true],
    ['0.2.0-rc.2', legacy, true],
    ['0.2.0', legacy, true],
    ['0.2.2-rc.1', legacy, false],
    ['0.2.2-rc.1', modern, true],
    ['0.2.2-rc.3', modern, true],
    ['0.2.2-rc3', modern, true],
    ['0.2.2', modern, true],
    ['0.2.3', modern, true],
    ['0.3.0', modern, false],
    ['0.2.2-rc.0', modern, false],
    ['0.1.9', legacy, false],
  ]) {
    assert.equal(satisfies(version, range), expected, `${version} in ${range}`)
  }
})

test('satisfies：^ / ~ / || / 精确匹配', () => {
  assert.equal(satisfies('0.2.3', '^0.2.2'), true)
  assert.equal(satisfies('0.3.0', '^0.2.2'), false, '^0.x 从次版本破位')
  assert.equal(satisfies('1.4.0', '^1.2.3'), true)
  assert.equal(satisfies('2.0.0', '^1.2.3'), false)
  assert.equal(satisfies('0.2.9', '~0.2.2'), true)
  assert.equal(satisfies('0.3.0', '~0.2.2'), false)
  assert.equal(satisfies('0.1.5', '>=0.1.0 <0.2.0 || >=0.3.0'), true)
  assert.equal(satisfies('0.2.5', '>=0.1.0 <0.2.0 || >=0.3.0'), false)
  assert.equal(satisfies('0.2.2', '0.2.2'), true)
  assert.equal(satisfies('0.2.2', '0.2.3'), false)
})

test('satisfies：预发布不被普通区间收进来（semver §11.4）', () => {
  assert.equal(satisfies('0.2.2-rc.3', '>=0.2.1'), false)
  assert.equal(satisfies('0.2.2-rc.3', '>=0.2.1 <0.3.0'), false, '集合里没有同 tuple 的预发布比较符')
  assert.equal(satisfies('0.2.2-rc.3', '>=0.2.2-rc.1 <0.3.0'), true)
})
