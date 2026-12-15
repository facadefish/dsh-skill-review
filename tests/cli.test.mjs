/**
 * Standalone CLI verification (`lib/cli.js`).
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const CLI = path.resolve(HERE, '..', 'lib', 'cli.js')
const CORPUS = path.join(HERE, 'fixtures', 'corpus')
const TMP = path.resolve('.tmp', 'cli-test')

test('CLI --version 与 --help 正常输出', () => {
  const ver = execFileSync(process.execPath, [CLI, '--version'], { encoding: 'utf8' }).trim()
  assert.equal(ver, '1.1.0')
  const help = execFileSync(process.execPath, [CLI, '--help'], { encoding: 'utf8' })
  assert.ok(help.includes('dsh-skill-review scan'))
  assert.ok(help.includes('dsh-skill-review audit'))
})

test('CLI scan --json 返回合成语料精确汇总', () => {
  const raw = execFileSync(process.execPath, [CLI, 'scan', '--sessions', CORPUS, '--json'], { encoding: 'utf8' })
  const data = JSON.parse(raw)
  assert.equal(data.sessions, 4)
  assert.equal(data.loads, 4)
  assert.equal(data.failures, 1)
  assert.equal(data.catalogChars, 386)
})

test('CLI audit 支持 md/json/html 导出且 --fail-on-failures 在存在失败时返回退出码 1', () => {
  fs.rmSync(TMP, { recursive: true, force: true })
  const outMd = path.join(TMP, 'report.md')
  const outHtml = path.join(TMP, 'report.html')

  execFileSync(process.execPath, [CLI, 'audit', '--sessions', CORPUS, '--format', 'md', '--out', outMd])
  assert.ok(fs.readFileSync(outMd, 'utf8').includes('# DSH 技能使用事实报告'))

  execFileSync(process.execPath, [CLI, 'audit', '--sessions', CORPUS, '--format', 'html', '--locale', 'en', '--out', outHtml])
  assert.ok(fs.readFileSync(outHtml, 'utf8').includes('<!doctype html>'))

  const gate = spawnSync(process.execPath, [CLI, 'audit', '--sessions', CORPUS, '--format', 'json', '--fail-on-failures'], {
    encoding: 'utf8',
  })
  assert.equal(gate.status, 1, '语料中存在 1 次失败加载，--fail-on-failures 应返回退出码 1')
  const rep = JSON.parse(gate.stdout)
  assert.equal(rep.redacted, true)
  assert.equal(rep.totals.failures, 1)

  fs.rmSync(TMP, { recursive: true, force: true })
})

test('CLI compare 与 prompt 子命令正常输出结构化结果', () => {
  const cmpRaw = execFileSync(process.execPath, [CLI, 'compare', '--sessions', CORPUS, '--json'], { encoding: 'utf8' })
  const cmp = JSON.parse(cmpRaw)
  assert.equal(cmp.before.sessions + cmp.after.sessions, 4)

  const promptOut = execFileSync(process.execPath, [CLI, 'prompt', '--sessions', CORPUS, '--kind', 'untriggered', '--locale', 'en'], {
    encoding: 'utf8',
  })
  assert.ok(promptOut.includes('Skill Catalog Review'))
})
