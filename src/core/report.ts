import type { RatioValue, TelemetryManifest } from '../schema/telemetry.ts'

function fmtRate(r: RatioValue | null): string {
  if (!r) return 'N/A'
  return `${r.numerator}/${r.denominator} (${Math.round(r.value * 100)}%)`
}

/** Redact local home/drive paths and raw session IDs before sharing externally. */
export function redactText(text: string): string {
  return text
    .replace(/[A-Za-z]:\\Users\\[^\\\s"'`]+/g, '<HOME>')
    .replace(/\/Users\/[^/\s"'`]+/g, '<HOME>')
    .replace(/\/home\/[^/\s"'`]+/g, '<HOME>')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<SESSION_ID>')
}

export function buildRedactedJsonReport(manifest: TelemetryManifest) {
  return {
    specVersion: manifest.specVersion ?? '1.0.0',
    schemaVersion: manifest.schemaVersion,
    exportedAt: Date.now(),
    redacted: true,
    totals: manifest.totals,
    skills: manifest.skills.map(s => ({
      name: s.name,
      source: s.source,
      sourceKind: s.sourceKind,
      exposures: s.exposures,
      sessions: s.sessions,
      inCatalogTriggeredSessions: s.inCatalogTriggeredSessions,
      outsideCatalogLoads: s.outsideCatalogLoads,
      loads: s.loads,
      userLoads: s.userLoads,
      completed: s.completed,
      failures: s.failures,
      duplicates: s.duplicates,
      charsAvg: s.charsAvg,
      tokensAvg: s.tokensAvg,
      triggerRate: s.triggerRate,
      failureRate: s.failureRate,
    })),
    untriggered: manifest.skills
      .filter(s => s.exposures > 0 && s.sessions === 0)
      .map(s => ({ name: s.name, exposures: s.exposures, source: s.source })),
  }
}

export function buildMarkdownReport(manifest: TelemetryManifest, locale: 'zh' | 'en' = 'zh'): string {
  const isEn = locale === 'en'
  const t = manifest.totals
  const untriggered = manifest.skills.filter(s => s.exposures > 0 && s.sessions === 0)
  const topSkills = manifest.skills.slice(0, 20)

  const lines: string[] = [
    isEn ? '# DSH Skill Telemetry Report (Redacted)' : '# DSH 技能使用事实报告（已脱敏）',
    '',
    `- ${isEn ? 'Built at' : '索引时间'}: ${new Date(manifest.builtAt).toISOString()}`,
    `- ${isEn ? 'Sessions' : '会话数'}: ${t.sessions}`,
    `- ${isEn ? 'Skills seen in catalog / loads' : '技能数'}: ${t.skills}`,
    `- ${isEn ? 'Model loads' : '模型加载'}: ${t.loads} (${isEn ? 'User explicit' : '用户显式'}: ${t.userLoads}, ${isEn ? 'Failures' : '失败'}: ${t.failures}/${t.completed})`,
    `- ${isEn ? 'Catalog chars / Injected chars' : '目录字符 / 正文注入字符'}: ${t.chars} / ${t.injectedChars}`,
    '',
    isEn ? '## Top Skills' : '## 技能明细（Top 20）',
    '',
    isEn
      ? '| Skill | Source | Exposures | Triggered | Trigger Rate | Loads | Failures | Failure Rate | Duplicates | Avg Tokens (est) |'
      : '| 技能 | 来源 | 曝光会话 | 触发会话 | 目录触发率 | 加载 | 失败 | 失败率 | 重复 | 均值 token（估算） |',
    '| --- | --- | ---: | ---: | --- | ---: | ---: | --- | ---: | ---: |',
    ...topSkills.map(
      s =>
        `| ${s.name} | ${s.source ?? '-'} | ${s.exposures} | ${s.sessions} | ${fmtRate(s.triggerRate)} | ${s.loads} | ${s.failures} | ${fmtRate(s.failureRate)} | ${s.duplicates} | ${s.tokensAvg ?? '-'} |`,
    ),
    '',
    isEn ? `## Exposed but Never Triggered (${untriggered.length})` : `## 曝光但未触发（${untriggered.length}）`,
    '',
    ...(untriggered.length > 0
      ? untriggered.map(s => `- **${s.name}** (${s.exposures} ${isEn ? 'sessions' : '个会话'}, ${s.source ?? 'unknown'})`)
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
  const t = manifest.totals
  const rows = manifest.skills
    .slice(0, 50)
    .map(
      s =>
        `<tr><td><code>${escapeHtml(s.name)}</code></td><td>${escapeHtml(s.source ?? '-')}</td><td class="num">${s.exposures}</td><td class="num">${s.sessions}</td><td class="num">${escapeHtml(fmtRate(s.triggerRate))}</td><td class="num">${s.loads}</td><td class="num">${s.failures}</td><td class="num">${escapeHtml(fmtRate(s.failureRate))}</td><td class="num">${s.tokensAvg ?? '-'}</td></tr>`,
    )
    .join('\n')

  const html = `<!doctype html>
<html lang="${isEn ? 'en' : 'zh-CN'}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${isEn ? 'DSH Skill Review — Redacted Report' : 'DSH 技能审查 — 脱敏事实报告'}</title>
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
  <h1>${isEn ? 'DSH Skill Telemetry Report' : 'DSH 技能使用事实报告'}</h1>
  <p>${isEn ? 'Redacted local snapshot exported at' : '已脱敏本机快照，导出时间'} ${escapeHtml(new Date(manifest.builtAt).toISOString())}</p>
  <div class="kpis">
    <div class="kpi"><div class="label">${isEn ? 'Sessions' : '会话数'}</div><div class="val">${t.sessions}</div></div>
    <div class="kpi"><div class="label">${isEn ? 'Skills' : '技能数'}</div><div class="val">${t.skills}</div></div>
    <div class="kpi"><div class="label">${isEn ? 'Model Loads' : '模型加载'}</div><div class="val">${t.loads}</div></div>
    <div class="kpi"><div class="label">${isEn ? 'Explicit Invocations' : '显式调用'}</div><div class="val">${t.userLoads}</div></div>
    <div class="kpi"><div class="label">${isEn ? 'Failures' : '失败'}</div><div class="val">${t.failures}/${t.completed}</div></div>
    <div class="kpi"><div class="label">${isEn ? 'Catalog / Injected Chars' : '目录 / 正文字符'}</div><div class="val">${t.chars} / ${t.injectedChars}</div></div>
  </div>
  <table>
    <thead><tr><th>${isEn ? 'Skill' : '技能'}</th><th>${isEn ? 'Source' : '来源'}</th><th class="num">${isEn ? 'Exposures' : '曝光'}</th><th class="num">${isEn ? 'Triggered' : '触发'}</th><th class="num">${isEn ? 'Trigger Rate' : '触发率'}</th><th class="num">${isEn ? 'Loads' : '加载'}</th><th class="num">${isEn ? 'Failures' : '失败'}</th><th class="num">${isEn ? 'Failure Rate' : '失败率'}</th><th class="num">${isEn ? 'Avg Tokens' : 'Token'}</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
</body>
</html>`
  return redactText(html)
}
