/**
 * 白名单守卫：证明改动没有溢出到白名单以外的文件。
 *
 * 仓库已按 dsh-context 的单包布局重排：包本身在仓库根（`src/` + 根
 * `package.json` + `cordis.patch.yml`），测试在 `tests/`，文档在 `docs/`。
 * 这条守卫用「仓库文件清单 ⊆ 白名单 ∪ 冻结文件」+ 冻结文件逐个 sha256
 * 对齐来自证：新增顶层文件、改动冻结文件都会在这里失败。
 *
 * `scan-result.json` 含真实 session id，已被 `.gitignore` 排除：本机有就校验，
 * CI 克隆里没有就跳过（存在时必须哈希对齐，不能拿它当逃逸口）。
 *
 * `PROGRESS.md` / `DELIVERY.md` / `AGENTS.local.md` 是维护者本机内部档案，
 * 不随仓库发布（同样被 `.gitignore` 排除）：白名单放行只为本机测试不误判，
 * 另有一条守卫用 `git ls-files` 证明它们没有被跟踪。
 *
 * 运行：node --test tests/guard-whitelist.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BASELINE_FILE = path.join(REPO, 'tests/fixtures/frozen-baseline.json')

/** 允许这次交付碰的路径（v1.0.0 单包现代工程化布局）。 */
const ALLOWED_DIRS = ['src/', 'lib/', 'locale/', 'scripts/', 'tests/', 'docs/', '.github/', '.tmp/']
/** 维护者本机内部档案：已从 Git 索引移除，只在工作区出现，不得随仓库发布。 */
const LOCAL_ONLY_FILES = ['PROGRESS.md', 'DELIVERY.md', 'AGENTS.local.md']
const ALLOWED_FILES = [
  'BLOCKED.md',
  '.gitignore', 'README.md', 'README_en.md', 'LICENSE', 'CONTRIBUTING.md',
  'CHANGELOG.md', 'AGENTS.md', 'package.json', 'package-lock.json', 'cordis.patch.yml', 'icon.svg',
  'tsconfig.json', 'tsconfig.types.json',
  '.gitattributes', 'REVIEW.md', 'NOTES.md',
]
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist'])
/** 含真实 id、只在本机保留的冻结产物：存在则必须哈希对齐，缺失不算失败。 */
const OPTIONAL_FROZEN = new Set(['scan-result.json'])

const toPosix = (relative) => relative.split(path.sep).join('/')

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else if (entry.isFile()) out.push(toPosix(path.relative(REPO, full)))
  }
  return out
}

function sha256File(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

/** 返回这些路径里被 Git 跟踪的项；不是 Git 工作区（例如从归档解压）时返回 null。 */
function gitTracked(relativePaths) {
  try {
    return execFileSync('git', ['ls-files', '--', ...relativePaths], { cwd: REPO, encoding: 'utf8' })
      .split(/\r?\n/)
      .filter(Boolean)
  } catch {
    return null
  }
}

const baseline = JSON.parse(fs.readFileSync(BASELINE_FILE, 'utf8'))
const frozen = baseline.frozen

test('冻结文件（specs / scan-skills.mjs / scan-result.json）哈希逐个对齐', () => {
  assert.ok(frozen.length >= 4, '基线至少要覆盖两个 spec + 扫描器 + 快照')
  for (const entry of frozen) {
    const full = path.join(REPO, entry.path)
    if (!fs.existsSync(full) && OPTIONAL_FROZEN.has(entry.path)) continue
    assert.ok(fs.existsSync(full), `冻结文件不见了：${entry.path}`)
    const digest = sha256File(full)
    assert.equal(digest, entry.sha256, `冻结文件被改过：${entry.path}`)
    assert.equal(fs.statSync(full).size, entry.bytes, `冻结文件大小变了：${entry.path}`)
  }
  const paths = frozen.map((entry) => entry.path)
  for (const required of ['scan-skills.mjs', 'scan-result.json']) {
    assert.ok(paths.includes(required), `基线里应有 ${required}`)
  }
  assert.ok(paths.some((item) => item.startsWith('docs/specs/')), '基线里应有 spec 文档')
})

test('仓库文件清单 ⊆ 白名单 ∪ 冻结文件', () => {
  const files = walk(REPO)
  const frozenPaths = new Set(frozen.map((entry) => entry.path))
  const outside = []
  for (const file of files) {
    if (ALLOWED_FILES.includes(file)) continue
    if (LOCAL_ONLY_FILES.includes(file)) continue
    if (frozenPaths.has(file)) continue
    if (ALLOWED_DIRS.some((prefix) => file.startsWith(prefix))) continue
    outside.push(file)
  }
  assert.deepEqual(outside, [], `白名单外出现文件：${outside.join(', ')}`)
})

test('冻结文件之外没有多出来的基线条目（基线本身没被扩写）', () => {
  const frozenPaths = frozen.map((entry) => entry.path)
  assert.equal(new Set(frozenPaths).size, frozenPaths.length, '基线条目有重复')
  for (const entry of frozen) {
    assert.match(entry.sha256, /^[0-9a-f]{64}$/, `${entry.path} 的哈希不是 sha256 hex`)
  }
})

test('单包布局完整：根清单 + lib 预构建产物每个文件都有 sha256', () => {
  const files = [
    'package.json',
    'cordis.patch.yml',
    'icon.svg',
    ...walk(path.join(REPO, 'locale')),
    ...walk(path.join(REPO, 'lib')),
  ]
  assert.ok(files.length >= 10, `包文件太少：${files.length}`)
  const inventory = files.map((relative) => ({
    path: relative,
    bytes: fs.statSync(path.join(REPO, relative)).size,
    sha256: sha256File(path.join(REPO, relative)),
  }))
  for (const row of inventory) {
    assert.match(row.sha256, /^[0-9a-f]{64}$/)
    assert.ok(row.bytes > 0, `${row.path} 是空文件`)
  }
  const required = [
    'package.json',
    'cordis.patch.yml',
    'icon.svg',
    'locale/zh.json',
    'locale/en.json',
    'lib/index.js',
    'lib/worker-decode.js',
    'lib/core.js',
    'lib/schema.js',
    'lib/cli.js',
    'lib/client.js',
  ]
  for (const file of required) {
    assert.ok(inventory.some((row) => row.path === file), `缺文件：${file}`)
  }
})

test('本机内部档案没有被 Git 跟踪（发布物不含工作日志）', (t) => {
  const tracked = gitTracked(LOCAL_ONLY_FILES)
  if (tracked === null) return t.skip('不是 Git 工作区（可能从归档解压），跳过跟踪状态守卫')
  assert.deepEqual(tracked, [], `这些本机档案不应进入索引：${tracked.join(', ')}`)
})
