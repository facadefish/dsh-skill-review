/**
 * 分发层单测：版本探测、目标选择、安装计划。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { existsSync } from 'node:fs'
import { detectDshVersion, pickVersionFromOutput } from '../install/detect.mjs'
import { buildPlan, parseArgs, resolveDshCli } from '../install/install.mjs'
import { DEFAULT_MATRIX_FILE, describeMatrix, loadMatrix, selectTarget, verifyTarget } from '../install/select.mjs'
import { resolveNpmCli } from '../install/build.mjs'

const matrix = loadMatrix(DEFAULT_MATRIX_FILE)

test('目标矩阵：两个版本线，区间不重叠', () => {
  const rows = describeMatrix(matrix)
  assert.equal(rows.length, 2)
  assert.deepEqual(rows.map(r => r.id), ['dsh-0.2.2', 'dsh-0.2.1'])
  assert.equal(rows[0].pluginVersion, '0.2.2')
  assert.equal(rows[1].pluginVersion, '0.2.0')
  assert.equal(selectTarget('0.2.1', matrix).target.id, 'dsh-0.2.1')
  assert.equal(selectTarget('0.2.0-rc.2', matrix).target.id, 'dsh-0.2.1')
  assert.equal(selectTarget('0.2.2-rc.3', matrix).target.id, 'dsh-0.2.2')
  assert.equal(selectTarget('0.2.2-rc.3', matrix).fallback, false)
})

test('目标矩阵：0.2.2-rc3 这种写法也能命中 0.2.2 线', () => {
  const hit = selectTarget('0.2.2-rc3', matrix)
  assert.equal(hit.ok, true)
  assert.equal(hit.target.id, 'dsh-0.2.2')
})

test('不支持版本默认拒绝，并给出支持矩阵', () => {
  for (const version of ['0.1.9', '0.3.0', '1.0.0']) {
    const miss = selectTarget(version, matrix)
    assert.equal(miss.ok, false, version)
    assert.equal(miss.reason, 'unsupported-dsh-version')
    assert.match(miss.message, /不在支持范围/)
    assert.equal(miss.supported.length, 2)
  }
})

test('不支持版本可显式回退：legacy 取最旧目标，newest 取最新目标', () => {
  const legacy = selectTarget('0.3.0', matrix, { onUnsupported: 'legacy' })
  assert.equal(legacy.ok, true)
  assert.equal(legacy.target.id, 'dsh-0.2.1')
  assert.equal(legacy.fallback, true)
  const newest = selectTarget('0.1.0', matrix, { onUnsupported: 'newest' })
  assert.equal(newest.ok, true)
  assert.equal(newest.target.id, 'dsh-0.2.2')
  assert.equal(newest.fallback, true)
})

test('矩阵与源码不漂移：两个 source 的 package.json 版本都对得上', () => {
  for (const target of matrix.targets) {
    const check = verifyTarget(target, path.resolve(import.meta.dirname, '..'))
    assert.deepEqual(check.problems, [], target.id)
    assert.equal(check.ok, true)
  }
})

test('pickVersionFromOutput：多行输出取第一条合法 semver', () => {
  assert.equal(pickVersionFromOutput('0.2.2-rc.3\n'), '0.2.2-rc.3')
  assert.equal(pickVersionFromOutput('dsh 0.2.2-rc3'), '0.2.2-rc.3')
  assert.equal(pickVersionFromOutput('node v24.15.0\n0.2.2-rc.3'), '0.2.2-rc.3')
  assert.equal(pickVersionFromOutput('boom'), null)
  assert.equal(pickVersionFromOutput(''), null)
})

test('detectDshVersion：$DSH_INSTALL_DIR/package.json 优先于 CLI 调用', () => {
  const calls = []
  // 用平台无关的绝对路径：detect 内部会 path.resolve，Windows 上落到 C:\dsh\apps\cli，POSIX 上落到 /dsh/apps/cli。
  const dir = path.resolve('/dsh/apps/cli')
  const result = detectDshVersion({
    env: { DSH_INSTALL_DIR: dir },
    exists: file => file === path.join(dir, 'package.json'),
    readFile: () => JSON.stringify({ name: '@deepseek-ai/dsh-cli', version: '0.2.2-rc.3' }),
    run: (cmd, args) => { calls.push([cmd, ...args].join(' ')); return '9.9.9' },
  })
  assert.equal(result.version, '0.2.2-rc.3')
  assert.equal(result.source, 'install-dir-package')
  assert.deepEqual(calls, [])
})

test('detectDshVersion：install-dir 缺 package.json 时退到 lib/bin.js', () => {
  const result = detectDshVersion({
    env: { DSH_INSTALL_DIR: 'C:\\dsh\\apps\\cli' },
    exists: file => file.endsWith('lib\\bin.js') || file.endsWith('lib/bin.js'),
    run: () => '0.2.2-rc.3',
  })
  assert.equal(result.version, '0.2.2-rc.3')
  assert.equal(result.source, 'install-dir-bin')
})

test('detectDshVersion：全失败返回 null 并记录每次尝试', () => {
  const result = detectDshVersion({
    env: {},
    exists: () => false,
    run: () => { throw new Error('not found') },
  })
  assert.equal(result.version, null)
  assert.ok(result.attempts.length >= 1)
})

test('detectDshVersion：显式版本非法时继续探测而不是直接崩', () => {
  const result = detectDshVersion({
    explicit: 'latest',
    env: { DSH_VERSION: '0.2.1' },
  })
  assert.equal(result.version, '0.2.1')
  assert.equal(result.source, 'env')
})

test('resolveDshCli：显式 > DSH_INSTALL_DIR > PATH', () => {
  const explicit = resolveDshCli({ explicit: 'C:\\dsh\\apps\\cli\\lib\\bin.js' })
  assert.equal(explicit.command, process.execPath)
  assert.equal(explicit.source, 'explicit')
  const dir = resolveDshCli({ env: { DSH_INSTALL_DIR: 'C:\\dsh\\apps\\cli' }, exists: () => true })
  assert.equal(dir.source, 'DSH_INSTALL_DIR')
  assert.ok(dir.prefixArgs[0].endsWith('bin.js'))
  const pathHit = resolveDshCli({ env: {}, exists: () => false })
  assert.equal(pathHit.command, 'dsh')
})

test('buildPlan：--profile 一定在 add/remove 之前（0.2.1-alpha.1 规则）', () => {
  const plan = buildPlan({
    target: { id: 'dsh-0.2.2', pluginVersion: '0.2.2' },
    spec: 'C:\\dist\\dsh-skill-review-0.2.2.tgz',
    profile: 'web',
    cli: { command: process.execPath, prefixArgs: ['C:\\dsh\\lib\\bin.js'] },
  })
  assert.deepEqual(plan.remove.slice(-4, -1), ['--profile', 'web', 'remove'])
  assert.equal(plan.remove.at(-1), 'dsh-skill-review')
  const addIndex = plan.add.indexOf('add')
  assert.equal(plan.add[addIndex - 3], 'plugin')
  assert.equal(plan.add[addIndex - 2], '--profile')
  assert.equal(plan.add[addIndex - 1], 'web')
  assert.equal(plan.add[addIndex + 1], 'C:\\dist\\dsh-skill-review-0.2.2.tgz')
})

test('parseArgs：支持 --k=v、--k v 与布尔开关', () => {
  const args = parseArgs(['--profile', 'desktop', '--dry-run', '--dsh-version=0.2.1', '--json'])
  assert.equal(args.profile, 'desktop')
  assert.equal(args['dry-run'], true)
  assert.equal(args['dsh-version'], '0.2.1')
  assert.equal(args.json, true)
})

test('resolveNpmCli：返回可用 node 直接执行的 npm CLI 入口（找不到时返回 null）', () => {
  const cli = resolveNpmCli()
  if (cli === null) return
  assert.equal(path.extname(cli), '.js')
  assert.equal(existsSync(cli), true)
})
