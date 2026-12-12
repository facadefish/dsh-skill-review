import assert from 'node:assert/strict'
import { execFileSync, execSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))

const raw = execSync('npm pack --dry-run --json --ignore-scripts', {
  cwd: ROOT,
  encoding: 'utf8',
})

const parsed = JSON.parse(raw)
const info = Array.isArray(parsed) ? parsed[0] : parsed
assert.ok(info && Array.isArray(info.files), 'npm pack --dry-run --json did not return file list')

const paths = info.files.map(file => file.path)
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
  'lib/types/host/index.d.ts',
  'lib/types/core/index.d.ts',
  'lib/types/schema/telemetry.d.ts',
  'README.md',
  'README_en.md',
  'LICENSE',
]

for (const item of required) {
  assert.ok(paths.includes(item), `Missing required artifact in npm pack: ${item}`)
}

const forbiddenPrefixes = ['.tmp/', 'tests/', 'docs/design/', 'src/', 'node_modules/']
const forbiddenExact = ['scan-result.json', 'PROGRESS.md', 'DELIVERY.md', 'AGENTS.local.md']

for (const item of paths) {
  for (const prefix of forbiddenPrefixes) {
    assert.ok(!item.startsWith(prefix), `Forbidden file leaked into npm pack: ${item}`)
  }
  assert.ok(!forbiddenExact.includes(item), `Forbidden file leaked into npm pack: ${item}`)
}

// Verify emitted .d.ts files contain zero raw `.ts` / `.tsx` import specifiers (TS5097 guard)
const DTS_TS_SPECIFIER = /(?:from\s+|import\(\s*)['"]\.[^'"]+?\.tsx?['"]/
for (const item of paths) {
  if (!item.endsWith('.d.ts')) continue
  const text = fs.readFileSync(path.join(ROOT, item), 'utf8')
  assert.ok(!DTS_TS_SPECIFIER.test(text), `Emitted declaration file contains .ts specifier (TS5097): ${item}`)
}

// Verify GitHub Actions workflows never use illegal `secrets.*` inside `steps[].if`
for (const wf of ['.github/workflows/ci.yml', '.github/workflows/release.yml']) {
  const wfPath = path.join(ROOT, wf)
  if (!fs.existsSync(wfPath)) continue
  const wfText = fs.readFileSync(wfPath, 'utf8')
  assert.ok(!/^\s*if:.*secrets\./m.test(wfText), `Illegal secrets context in steps.if: ${wf}`)
}

// Verify client bundle matches DSH __ModuleLoader__ contract
const clientSrc = fs.readFileSync(path.join(ROOT, 'lib/client.js'), 'utf8')
assert.ok(clientSrc.includes('window.__ModuleLoader__.load('), 'lib/client.js missing __ModuleLoader__.load wrapper')
assert.ok(clientSrc.includes('"dsh-skill-review"'), 'lib/client.js missing package id')

// Verify zero PII in published files
const PII_RE = /C:\\Users\\|\/Users\/[a-zA-Z0-9_-]+\/\.dsh\/sessions\/|session-[0-9a-f]{8}-[0-9a-f]{4}/i
for (const item of paths) {
  if (!/\.(js|mjs|json|md|yml|ts|svg)$/.test(item)) continue
  const text = fs.readFileSync(path.join(ROOT, item), 'utf8')
  assert.ok(!PII_RE.test(text), `Potential PII pattern detected in packed file: ${item}`)
}

// Real tarball install + ESM exports + CLI binary + consumer tsc --noEmit smoke test
const smokeDir = path.join(ROOT, '.tmp', 'pack-smoke')
fs.rmSync(smokeDir, { recursive: true, force: true })
fs.mkdirSync(smokeDir, { recursive: true })
try {
  const packOut = execSync(`npm pack --ignore-scripts --pack-destination "${smokeDir}" --json`, {
    cwd: ROOT,
    encoding: 'utf8',
  })
  const packMeta = JSON.parse(packOut)
  const tarballName = (Array.isArray(packMeta) ? packMeta[0] : packMeta).filename
  const tarballPath = path.join(smokeDir, tarballName)
  assert.ok(fs.existsSync(tarballPath), `Tarball not created: ${tarballPath}`)

  const consumerDir = path.join(smokeDir, 'consumer')
  fs.mkdirSync(consumerDir, { recursive: true })
  fs.writeFileSync(
    path.join(consumerDir, 'package.json'),
    JSON.stringify({ name: 'pack-smoke-consumer', private: true, type: 'module' }, null, 2),
  )
  execSync(`npm install --no-audit --no-fund --ignore-scripts "${tarballPath}"`, {
    cwd: consumerDir,
    stdio: 'pipe',
  })

  // 1) ESM subpath imports smoke
  const importProbe = path.join(consumerDir, 'probe.mjs')
  fs.writeFileSync(
    importProbe,
    [
      "import assert from 'node:assert/strict'",
      "import * as host from 'dsh-skill-review'",
      "import * as core from 'dsh-skill-review/core'",
      "import * as schema from 'dsh-skill-review/schema'",
      "assert.equal(typeof host.apply, 'function')",
      "assert.equal(typeof core.analyzeSession, 'function')",
      "assert.equal(typeof core.effectiveCatalogEntries, 'function')",
      "assert.equal(typeof schema.validateManifest, 'function')",
      "assert.equal(schema.INDEX_SCHEMA_VERSION, 6)",
    ].join('\n'),
  )
  execFileSync(process.execPath, [importProbe], { cwd: consumerDir, stdio: 'pipe' })

  // 2) Installed CLI bin smoke (renamed/symlinked bin entry must run, not exit silently)
  const cliBin = path.join(consumerDir, 'node_modules', 'dsh-skill-review', 'lib', 'cli.js')
  const cliVer = execFileSync(process.execPath, [cliBin, '--version'], {
    cwd: consumerDir,
    encoding: 'utf8',
  }).trim()
  assert.equal(cliVer, PKG.version, `Installed CLI --version mismatch: ${cliVer}`)

  // Also test invoking via symlink/copy with non-`cli` filename
  const renamedBin = path.join(consumerDir, 'dsh-skill-review.mjs')
  fs.copyFileSync(cliBin, renamedBin)
  const renamedVer = execFileSync(process.execPath, [renamedBin, '--version'], {
    cwd: consumerDir,
    encoding: 'utf8',
  }).trim()
  assert.equal(renamedVer, PKG.version, `Renamed CLI binary must still run (--version got "${renamedVer}")`)

  // 3) Consumer TypeScript declaration smoke (NodeNext strict check)
  fs.writeFileSync(
    path.join(consumerDir, 'tsconfig.json'),
    JSON.stringify(
      {
        compilerOptions: {
          target: 'ES2023',
          module: 'NodeNext',
          moduleResolution: 'NodeNext',
          strict: true,
          noEmit: true,
          skipLibCheck: false,
        },
        include: ['consumer.ts'],
      },
      null,
      2,
    ),
  )
  fs.writeFileSync(
    path.join(consumerDir, 'consumer.ts'),
    [
      "import type { TelemetryManifest, SkillInstance } from 'dsh-skill-review/schema'",
      "import { validateManifest, INDEX_SCHEMA_VERSION } from 'dsh-skill-review/schema'",
      "import { analyzeSession, buildManifest, compareSessionWindows } from 'dsh-skill-review/core'",
      "import { apply, createApi, PLUGIN_ID } from 'dsh-skill-review'",
      'export const check = { validateManifest, INDEX_SCHEMA_VERSION, analyzeSession, buildManifest, compareSessionWindows, apply, createApi, PLUGIN_ID }',
      'export type T = [TelemetryManifest, SkillInstance]',
    ].join('\n'),
  )
  const tscJs = path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc')
  execFileSync(process.execPath, [tscJs, '-p', path.join(consumerDir, 'tsconfig.json')], {
    cwd: consumerDir,
    stdio: 'inherit',
  })
} finally {
  fs.rmSync(smokeDir, { recursive: true, force: true })
}

console.log(`pack:check OK — ${paths.length} files, ${(info.size / 1024).toFixed(1)} KB tarball (install + CLI + tsc consumer smoke passed)`)
