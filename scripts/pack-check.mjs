import assert from 'node:assert/strict'
import { execSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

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

console.log(`pack:check OK — ${paths.length} files, ${(info.size / 1024).toFixed(1)} KB tarball`)
