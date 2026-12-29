/**
 * Standalone CLI for offline & CI skill telemetry auditing (`dsh-skill-review`).
 *
 * Commands:
 *   dsh-skill-review scan [--sessions <dir>] [--json]
 *   dsh-skill-review audit [--sessions <dir>] [--format md|json|html] [--locale zh|en] [--fail-on-failures] [--out <file>]
 *   dsh-skill-review compare [--sessions <dir>] [--split-at <iso-date>] [--skill <name>] [--json]
 *   dsh-skill-review prompt [--sessions <dir>] [--kind untriggered|failures|catalog-budget] [--skill <name>] [--locale zh|en]
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dshLogAdapter } from '../adapters/dsh/adapter.ts'
import { analyzeSession } from '../core/parse.ts'
import { slimRecord } from '../core/record.ts'
import { buildManifest } from '../core/metrics.ts'
import { buildCompareView } from '../core/views.ts'
import { buildDiagnosticPrompt, type DiagnosticTemplateKind } from '../core/prompts.ts'
import { buildMarkdownReport, buildRedactedJsonReport, buildStaticHtmlReport } from '../core/report.ts'
import { resolveDshHome } from '../host/config.ts'
import type { SessionFactRecord } from '../schema/telemetry.ts'

declare const __PLUGIN_VERSION__: string | undefined

function parseArgs(argv: string[]) {
  const cmd = argv[0] && !argv[0].startsWith('-') ? argv[0] : 'scan'
  const flags: Record<string, string | boolean> = {}
  const start = argv[0] && !argv[0].startsWith('-') ? 1 : 0
  for (let i = start; i < argv.length; i += 1) {
    const arg = argv[i]
    if (!arg.startsWith('--')) continue
    const eq = arg.indexOf('=')
    if (eq >= 0) {
      flags[arg.slice(2, eq)] = arg.slice(eq + 1)
    } else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
      flags[arg.slice(2)] = argv[i + 1]
      i += 1
    } else {
      flags[arg.slice(2)] = true
    }
  }
  return { cmd, flags }
}

function scanDirectory(sessionsRoot: string, maxSessions = 5000) {
  const logs = dshLogAdapter.listLogs(sessionsRoot)
  const target = maxSessions > 0 && logs.length > maxSessions ? logs.slice(-maxSessions) : logs
  const records: SessionFactRecord[] = []
  let unreadable = 0
  for (const log of target) {
    const read = dshLogAdapter.readLog(log.file)
    if (read.error) {
      unreadable += 1
      continue
    }
    const analyzed = analyzeSession(read.header, read.events, {
      mtimeMs: log.mtimeMs,
      sizeBytes: log.sizeBytes,
      harness: log.harness,
    })
    records.push(slimRecord(analyzed))
  }
  const manifest = buildManifest(records)
  return { manifest, records, unreadable }
}

function printHelp() {
  const ver = typeof __PLUGIN_VERSION__ === 'string' ? __PLUGIN_VERSION__ : '1.0.1'
  console.log(`dsh-skill-review v${ver} — Local-first DSH skill telemetry CLI

Usage:
  dsh-skill-review scan    [--sessions <dir>] [--json]
  dsh-skill-review audit   [--sessions <dir>] [--format md|json|html] [--locale zh|en] [--fail-on-failures] [--out <file>]
  dsh-skill-review compare [--sessions <dir>] [--split-at <YYYY-MM-DD>] [--skill <name>] [--json]
  dsh-skill-review prompt  [--sessions <dir>] [--kind untriggered|failures|catalog-budget] [--skill <name>] [--locale zh|en]
  dsh-skill-review --version | --help`)
}

export function runCli(argv: string[] = process.argv.slice(2)): number {
  if (argv.includes('--help') || argv.includes('-h')) {
    printHelp()
    return 0
  }
  if (argv.includes('--version') || argv.includes('-v')) {
    console.log(typeof __PLUGIN_VERSION__ === 'string' ? __PLUGIN_VERSION__ : '1.0.1')
    return 0
  }

  const { cmd, flags } = parseArgs(argv)
  const dshHome = resolveDshHome({ env: process.env, home: os.homedir() })
  const sessionsRoot = typeof flags.sessions === 'string'
    ? path.resolve(flags.sessions)
    : path.join(dshHome, 'sessions')
  const locale = flags.locale === 'en' ? 'en' : 'zh'
  const maxSessions = typeof flags.max === 'string' ? Number(flags.max) || 5000 : 5000

  if (!fs.existsSync(sessionsRoot)) {
    console.error(`dsh-skill-review: sessions directory not found: ${sessionsRoot}`)
    return 2
  }

  const { manifest, records, unreadable } = scanDirectory(sessionsRoot, maxSessions)

  if (cmd === 'scan') {
    const out = {
      sessions: manifest.totals.sessions,
      unreadable,
      skills: manifest.totals.skills,
      loads: manifest.totals.loads,
      userLoads: manifest.totals.userLoads,
      failures: manifest.totals.failures,
      completed: manifest.totals.completed,
      catalogChars: manifest.totals.chars,
      injectedChars: manifest.totals.injectedChars,
      dispositions: manifest.skills.reduce<Record<string, number>>((counts, row) => {
        counts[row.advice.disposition] = (counts[row.advice.disposition] ?? 0) + 1
        return counts
      }, {}),
      reviewCatalogChars: manifest.skills
        .filter(row => row.advice.disposition === 'review')
        .reduce((sum, row) => sum + row.catalogChars, 0),
    }
    if (flags.json) {
      console.log(JSON.stringify(out, null, 2))
    } else {
      console.log(
        `Sessions: ${out.sessions} (unreadable: ${out.unreadable}) | Skills: ${out.skills} (review: ${out.dispositions.review ?? 0}, repair: ${out.dispositions.repair ?? 0}, keep: ${out.dispositions.keep ?? 0}) | Loads: ${out.loads} (+${out.userLoads} user) | Failures: ${out.failures}/${out.completed} | Review catalog chars: ${out.reviewCatalogChars}`,
      )
    }
    return 0
  }

  if (cmd === 'audit') {
    const format = typeof flags.format === 'string' ? flags.format.toLowerCase() : 'md'
    const output =
      format === 'json'
        ? JSON.stringify(buildRedactedJsonReport(manifest), null, 2)
        : format === 'html'
          ? buildStaticHtmlReport(manifest, locale)
          : buildMarkdownReport(manifest, locale)
    if (typeof flags.out === 'string') {
      fs.mkdirSync(path.dirname(path.resolve(flags.out)), { recursive: true })
      fs.writeFileSync(path.resolve(flags.out), output, 'utf8')
    } else {
      console.log(output)
    }
    if (flags['fail-on-failures'] && manifest.totals.failures > 0) return 1
    return 0
  }

  if (cmd === 'compare') {
    const lookup = new Map(records.map(r => [r.session.id, r]))
    const result = buildCompareView(manifest, lookup, {
      splitAt: typeof flags['split-at'] === 'string' ? flags['split-at'] : null,
      skill: typeof flags.skill === 'string' ? flags.skill : null,
    })
    console.log(JSON.stringify(result, null, 2))
    return 0
  }

  if (cmd === 'prompt') {
    const kind = (['untriggered', 'failures', 'catalog-budget'].includes(String(flags.kind))
      ? String(flags.kind)
      : 'untriggered') as DiagnosticTemplateKind
    const skillName = typeof flags.skill === 'string' ? flags.skill : null
    const skillRow = skillName ? (manifest.skills.find(s => s.name === skillName) ?? null) : null
    const res = buildDiagnosticPrompt(kind, { manifest, skill: skillRow, locale })
    console.log(res.prompt)
    return 0
  }

  console.error(`Unknown command: ${cmd}`)
  printHelp()
  return 2
}

// Execute when invoked directly as CLI binary (supports symlinks, npx, and renamed bins)
const isMain = (() => {
  const argv1 = process.argv[1]
  if (!argv1) return false
  try {
    const selfPath = fs.realpathSync(fileURLToPath(import.meta.url))
    const entryPath = fs.realpathSync(path.resolve(argv1))
    return selfPath === entryPath
  } catch {
    return path.resolve(argv1) === path.resolve(fileURLToPath(import.meta.url))
  }
})()
if (isMain) {
  process.exitCode = runCli(process.argv.slice(2))
}
