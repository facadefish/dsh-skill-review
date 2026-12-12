import type { SkillAggregateRow, TelemetryManifest } from '../schema/telemetry.ts'

export type DiagnosticTemplateKind = 'untriggered' | 'failures' | 'catalog-budget'

export interface DiagnosticPromptResult {
  readonly kind: DiagnosticTemplateKind
  readonly title: string
  readonly prompt: string
}

function fmtRate(rate: { numerator: number; denominator: number; value: number } | null): string {
  if (!rate) return 'N/A (denominator = 0)'
  return `${rate.numerator}/${rate.denominator} (${Math.round(rate.value * 100)}%)`
}

/**
 * Deterministic structured diagnostic prompts for user-initiated handoff to an Agent.
 * Zero LLM calls inside the plugin; purely factual slices + conservative safety bounds.
 */
export function buildDiagnosticPrompt(
  kind: DiagnosticTemplateKind,
  input: {
    manifest?: TelemetryManifest | null
    skill?: SkillAggregateRow | null
    failureReasons?: readonly { reason: string; count: number }[]
    locale?: 'zh' | 'en'
  },
): DiagnosticPromptResult {
  const isEn = input.locale === 'en'

  if (kind === 'untriggered') {
    const rows = input.skill
      ? [input.skill]
      : (input.manifest?.skills ?? []).filter(s => s.exposures > 0 && s.sessions === 0).slice(0, 15)
    const lines = rows.map(
      r => `- \`${r.name}\`: exposed in ${r.exposures} sessions, triggered in ${r.sessions} sessions, source=${r.source ?? 'unknown'}, desc="${r.description.slice(0, 140)}"`,
    )
    const prompt = isEn
      ? [
          '# Skill Catalog Review (Untriggered Skills — Observed Facts)',
          '',
          'Below are local session facts from `dsh-skill-review` showing skills that appeared in `<available_skills>` but were never loaded:',
          '',
          ...(lines.length > 0 ? lines : ['- (no untriggered skills in current scope)']),
          '',
          'Task constraints:',
          '1. Inspect each listed skill `SKILL.md` description and trigger conditions.',
          '2. Propose concrete options (keep, narrow/clarify description, or disable/archive) without editing files until I confirm.',
          '3. Do not invent metrics beyond the facts above.',
        ].join('\n')
      : [
          '# 技能目录排查（曝光但未触发 — 本地观测事实）',
          '',
          '以下为 `dsh-skill-review` 从本机会话日志提取的客观事实（出现在目录中但触发次数为 0）：',
          '',
          ...(lines.length > 0 ? lines : ['- （当前范围内无未触发技能）']),
          '',
          '处理约束：',
          '1. 逐一检查上述技能的 `SKILL.md` 触发描述与适用边界。',
          '2. 给出保留、重写触发词或停用/归档的候选改动方案；在我确认前不要直接修改文件。',
          '3. 仅基于上述事实分析，不要臆造未观测到的指标。',
        ].join('\n')
    return { kind, title: isEn ? 'Untriggered skills audit prompt' : '未触发技能排查提示词', prompt }
  }

  if (kind === 'failures') {
    const skill = input.skill
    const reasons = (input.failureReasons ?? []).map(r => `- ${r.reason} (×${r.count})`)
    const failedRows = skill
      ? [skill]
      : (input.manifest?.skills ?? []).filter(s => s.failures > 0).slice(0, 10)
    const lines = failedRows.map(
      r => `- \`${r.name}\`: loads=${r.loads}, completed=${r.completed}, failures=${r.failures}, failureRate=${fmtRate(r.failureRate)}, outsideCatalog=${r.outsideCatalogLoads}`,
    )
    const prompt = isEn
      ? [
          '# Skill Load Failure Investigation (Observed Facts)',
          '',
          'Facts recorded by `dsh-skill-review`:',
          '',
          ...(lines.length > 0 ? lines : ['- (no failures in current scope)']),
          ...(reasons.length > 0 ? ['', 'Observed error reasons:', ...reasons] : []),
          '',
          'Task constraints:',
          '1. Check skill file paths, frontmatter format, permissions, and invocation policy for each item.',
          '2. Output a concrete diagnosis and minimal fix plan; wait for my approval before applying changes.',
        ].join('\n')
      : [
          '# 技能加载失败排查（本地观测事实）',
          '',
          '以下为 `dsh-skill-review` 记录的技能加载失败事实：',
          '',
          ...(lines.length > 0 ? lines : ['- （当前范围内无失败记录）']),
          ...(reasons.length > 0 ? ['', '已记录的失败原因：', ...reasons] : []),
          '',
          '处理约束：',
          '1. 逐项核查对应技能文件路径、frontmatter 格式、权限与调用策略。',
          '2. 先给出定位结论与最小改动方案；经我确认后再修改文件。',
        ].join('\n')
    return { kind, title: isEn ? 'Load failure audit prompt' : '失败加载排查提示词', prompt }
  }

  // catalog-budget
  const totals = input.manifest?.totals
  const topDuplicates = (input.manifest?.skills ?? [])
    .filter(s => s.duplicates > 0 || (s.charsAvg ?? 0) > 6000)
    .slice(0, 12)
    .map(
      s => `- \`${s.name}\`: loads=${s.loads}, duplicates=${s.duplicates}, charsAvg=${s.charsAvg ?? 'N/A'}, tokensAvgEst=${s.tokensAvg ?? 'N/A'}`,
    )
  const prompt = isEn
    ? [
        '# Skill Catalog & Injection Budget Review (Observed Facts)',
        '',
        `Totals: sessions=${totals?.sessions ?? 0}, catalogChars=${totals?.chars ?? 0}, injectedChars=${totals?.injectedChars ?? 0}, loads=${totals?.loads ?? 0}.`,
        '',
        'Skills with duplicate loads or large injected bodies:',
        ...(topDuplicates.length > 0 ? topDuplicates : ['- (none above threshold)']),
        '',
        'Task constraints:',
        '1. Review whether large skills can move reference material into sub-files loaded on demand.',
        '2. Propose edits without modifying files until I confirm.',
      ].join('\n')
    : [
        '# 技能目录与注入体积核查（本地观测事实）',
        '',
        `总计：会话=${totals?.sessions ?? 0}、目录字符=${totals?.chars ?? 0}、正文注入字符=${totals?.injectedChars ?? 0}、加载=${totals?.loads ?? 0}。`,
        '',
        '存在重复加载或较大注入正文的技能：',
        ...(topDuplicates.length > 0 ? topDuplicates : ['- （当前范围内无超阈值项）']),
        '',
        '处理约束：',
        '1. 核查大体积技能是否可将参考资料拆分到按需读取的子文件中。',
        '2. 仅输出拆分方案，经我确认后再改动文件。',
      ].join('\n')
  return { kind, title: isEn ? 'Catalog budget review prompt' : '目录与注入体积核查提示词', prompt }
}
