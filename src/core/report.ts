import type { RatioValue, SessionFactRecord, TelemetryManifest } from '../schema/telemetry.ts'

function fmtRate(r: RatioValue | null): string {
  if (!r) return 'N/A'
  return `${r.numerator}/${r.denominator} (${Math.round(r.value * 100)}%)`
}

const REDACTION_RULES: ReadonlyArray<[RegExp, string]> = [
  [/[A-Za-z]:\\Users\\[^\\\s"'`,;)}\]]+(?:\\[^\s"'`,;)}\]]*)?/g, '<HOME_PATH>'],
  [/[A-Za-z]:\\[^\s"'`,;)}\]]+/g, '<DRIVE_PATH>'],
  [/\/Users\/[^/\s"'`,;)}\]]+(?:\/[^\s"'`,;)}\]]*)?/g, '<HOME_PATH>'],
  [/\/home\/[^/\s"'`,;)}\]]+(?:\/[^\s"'`,;)}\]]*)?/g, '<HOME_PATH>'],
  [/\/(?:opt|var|srv|mnt|Volumes|private)\/[^\s"'`,;)}\]]+/g, '<ABS_PATH>'],
  [/\bsession-[0-9a-f]{8,}\b/gi, '<SESSION_ID>'],
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<SESSION_ID>'],
]

/** Redact local home/drive/absolute paths and raw session IDs before sharing externally. */
export function redactText(text: string): string {
  let out = String(text)
  for (const [pattern, replacement] of REDACTION_RULES) {
    out = out.replace(pattern, replacement)
  }
  return out
}

function containsSensitivePattern(text: string): boolean {
  for (const [pattern] of REDACTION_RULES) {
    pattern.lastIndex = 0
    if (pattern.test(text)) return true
  }
  return false
}

/** Recursively redact every string leaf inside a JSON-compatible structure. */
export function redactDeep<T>(input: T): { value: T; replacements: number; clean: boolean } {
  let replacements = 0
  let clean = true
  const walk = (node: unknown): unknown => {
    if (typeof node === 'string') {
      const next = redactText(node)
      if (next !== node) replacements += 1
      if (containsSensitivePattern(next)) clean = false
      return next
    }
    if (Array.isArray(node)) return node.map(walk)
    if (node && typeof node === 'object') {
      const out: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(node)) {
        out[k] = walk(v)
      }
      return out
    }
    return node
  }
  return { value: walk(input) as T, replacements, clean }
}

export function buildRedactedJsonReport(manifest: TelemetryManifest) {
  const rawBody = {
    specVersion: manifest.specVersion ?? '1.1.0',
    schemaVersion: manifest.schemaVersion,
    exportedAt: Date.now(),
    totals: manifest.totals,
    skills: manifest.skills.map(s => ({
      name: s.name,
      source: s.source,
      sourceKind: s.sourceKind,
      registered: s.registered,
      exposures: s.exposures,
      catalogChars: s.catalogChars,
      sessions: s.sessions,
      inCatalogTriggeredSessions: s.inCatalogTriggeredSessions,
      loads: s.loads,
      userLoads: s.userLoads,
      completed: s.completed,
      failures: s.failures,
      triggerRate: s.triggerRate,
      failureRate: s.failureRate,
      advice: s.advice,
    })),
    reviewCandidates: manifest.skills
      .filter(s => s.advice.disposition === 'review')
      .map(s => ({ name: s.name, exposures: s.exposures, catalogChars: s.catalogChars, source: s.source })),
  }
  const { value, replacements, clean } = redactDeep(rawBody)
  return {
    ...value,
    redacted: clean,
    redactionsApplied: replacements,
  }
}

export function buildRedactedSessionReport(record: SessionFactRecord | null) {
  if (!record) return { kind: 'session', exportedAt: Date.now(), redacted: true, redactionsApplied: 0, session: null }
  const stripped = {
    id: '<SESSION_ID>',
    createdAt: record.session?.createdAt ?? null,
    updatedAt: record.session?.updatedAt ?? null,
    title: '<REDACTED_TITLE>',
    project: '<REDACTED_PROJECT>',
    cwd: '<REDACTED_PATH>',
    counts: record.counts,
    skills: [...new Set((record.instances ?? []).map(inst => inst.skill).filter(Boolean))],
    instances: (record.instances ?? []).map(inst => ({
      ...inst,
      trigger: {
        ...inst.trigger,
        args: inst.trigger?.args ? '<REDACTED_ARGS>' : inst.trigger?.args ?? null,
      },
      moment: inst.moment
        ? {
            ...inst.moment,
            userText: inst.moment.userText ? '<REDACTED_USER_TEXT>' : '',
            assistantText: inst.moment.assistantText ? '<REDACTED_ASSISTANT_TEXT>' : '',
          }
        : undefined,
    })),
  }
  const { value, replacements, clean } = redactDeep(stripped)
  return {
    kind: 'session',
    exportedAt: Date.now(),
    redacted: clean,
    redactionsApplied: replacements,
    session: value,
  }
}

export function buildMarkdownReport(manifest: TelemetryManifest, locale: 'zh' | 'en' = 'zh'): string {
  const isEn = locale === 'en'
  const t = manifest.totals
  const review = manifest.skills.filter(s => s.advice.disposition === 'review')
  const labels = isEn
    ? { keep: 'Used', repair: 'Repair', review: 'Review', observe: 'Observe', unexposed: 'Unexposed' }
    : { keep: '有使用证据', repair: '修复', review: '精简候选', observe: '继续观察', unexposed: '未曝光' }
  const counts = manifest.skills.reduce<Record<string, number>>((out, row) => {
    out[row.advice.disposition] = (out[row.advice.disposition] ?? 0) + 1
    return out
  }, {})

  const lines: string[] = [
    isEn ? '# DSH Skill Review Report (Redacted)' : '# DSH 技能审查报告（已脱敏）',
    '',
    `- ${isEn ? 'Built at' : '索引时间'}: ${new Date(manifest.builtAt).toISOString()}`,
    `- ${isEn ? 'Sessions' : '会话数'}: ${t.sessions}`,
    `- ${isEn ? 'Skills / current registry' : '技能数 / 当前注册表'}: ${manifest.skills.length} / ${manifest.skills.filter(s => s.registered).length}`,
    `- ${isEn ? 'Dispositions' : '分档'}: ${Object.entries(counts).map(([key, count]) => `${labels[key as keyof typeof labels]} ${count}`).join(', ')}`,
    `- ${isEn ? 'Review-candidate catalog chars' : '精简候选目录字符'}: ${review.reduce((sum, row) => sum + row.catalogChars, 0)}`,
    '',
    isEn ? '## Skill dispositions' : '## 技能分档',
    '',
    isEn
      ? '| Disposition | Skill | Registered | Exposures | Trigger Rate | Loads | Failures | Catalog Chars |'
      : '| 分档 | 技能 | 当前注册 | 曝光会话 | 目录触发率 | 加载 | 失败 | 目录字符 |',
    '| --- | --- | --- | ---: | --- | ---: | ---: | ---: |',
    ...manifest.skills.map(
      s => `| ${labels[s.advice.disposition]} | ${s.name} | ${s.registered ? (isEn ? 'yes' : '是') : (isEn ? 'no' : '否')} | ${s.exposures} | ${fmtRate(s.triggerRate)} | ${s.loads}+${s.userLoads} | ${s.failures} | ${s.catalogChars} |`,
    ),
    '',
    isEn ? `## Review candidates (${review.length})` : `## 精简候选（${review.length}）`,
    '',
    ...(review.length > 0
      ? review.map(s => `- **${s.name}**: ${s.exposures} ${isEn ? 'exposed sessions' : '个曝光会话'}, ${s.catalogChars} ${isEn ? 'catalog chars' : '目录字符'}`)
      : [isEn ? '_None_' : '_无_']),
    '',
  ]

  return redactText(lines.join('\n'))
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function buildStaticHtmlReport(manifest: TelemetryManifest, locale: 'zh' | 'en' = 'zh'): string {
  const isEn = locale === 'en'
  const review = manifest.skills.filter(s => s.advice.disposition === 'review')
  const counts = manifest.skills.reduce<Record<string, number>>((out, row) => {
    out[row.advice.disposition] = (out[row.advice.disposition] ?? 0) + 1
    return out
  }, {})
  const rows = manifest.skills
    .map(
      s =>
        `<tr><td>${s.advice.disposition}</td><td><code>${escapeHtml(s.name)}</code></td><td>${s.registered}</td><td class="num">${s.exposures}</td><td class="num">${escapeHtml(fmtRate(s.triggerRate))}</td><td class="num">${s.loads}+${s.userLoads}</td><td class="num">${s.failures}</td><td class="num">${s.catalogChars}</td></tr>`,
    )
    .join('\n')

  const html = `<!doctype html>
<html lang="${isEn ? 'en' : 'zh-CN'}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${isEn ? 'DSH Skill Review — Redacted Report' : 'DSH 技能审查 — 脱敏报告'}</title>
<style>
  :root { color-scheme: light dark; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
  body { max-width: 1120px; margin: 32px auto; padding: 0 20px; line-height: 1.5; }
  .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; margin: 20px 0; }
  .kpi { border: 1px solid rgba(128,128,128,.25); border-radius: 8px; padding: 12px 14px; }
  .kpi .label { font-size: 12px; opacity: .7; }
  .kpi .val { font-size: 24px; font-weight: 600; font-variant-numeric: tabular-nums; margin-top: 4px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 16px; }
  th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid rgba(128,128,128,.2); }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; }
</style>
</head>
<body>
  <h1>${isEn ? 'DSH Skill Review Report' : 'DSH 技能审查报告'}</h1>
  <p>${isEn ? 'Redacted local snapshot exported at' : '已脱敏本机快照，导出时间'} ${escapeHtml(new Date(manifest.builtAt).toISOString())}</p>
  <div class="kpis">
    <div class="kpi"><div class="label">${isEn ? 'Sessions' : '会话数'}</div><div class="val">${manifest.totals.sessions}</div></div>
    <div class="kpi"><div class="label">${isEn ? 'Skills / current registry' : '技能数 / 当前注册表'}</div><div class="val">${manifest.skills.length} / ${manifest.skills.filter(s => s.registered).length}</div></div>
    <div class="kpi"><div class="label">${isEn ? 'Review candidates' : '精简候选'}</div><div class="val">${counts.review ?? 0}</div></div>
    <div class="kpi"><div class="label">${isEn ? 'Repair' : '修复'}</div><div class="val">${counts.repair ?? 0}</div></div>
    <div class="kpi"><div class="label">${isEn ? 'Used' : '有使用证据'}</div><div class="val">${counts.keep ?? 0}</div></div>
    <div class="kpi"><div class="label">${isEn ? 'Review-candidate catalog chars' : '精简候选目录字符'}</div><div class="val">${review.reduce((sum, row) => sum + row.catalogChars, 0)}</div></div>
  </div>
  <table>
    <thead><tr><th>${isEn ? 'Disposition' : '分档'}</th><th>${isEn ? 'Skill' : '技能'}</th><th>${isEn ? 'Registered' : '当前注册'}</th><th class="num">${isEn ? 'Exposures' : '曝光'}</th><th class="num">${isEn ? 'Trigger Rate' : '触发率'}</th><th class="num">${isEn ? 'Loads' : '加载'}</th><th class="num">${isEn ? 'Failures' : '失败'}</th><th class="num">${isEn ? 'Catalog Chars' : '目录字符'}</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
</body>
</html>`
  return redactText(html)
}
