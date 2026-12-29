/**
 * Typed Cordis Service (`skillReview`) + optional read-only Agent Tool (`skill_review_facts`).
 *
 * Allows other DSH plugins (e.g. `@michengai/dsh-skills-manager`, `dsh-context`)
 * and — when explicitly enabled by the user — Agents to query objective local
 * skill telemetry facts without touching raw session logs.
 */
import type { TelemetryManifest, SessionFactRecord } from '../schema/telemetry.ts'
import { reviewCandidateSkills } from '../core/metrics.ts'
import { buildCompareView, buildOverview, buildSkillProfile, buildSkills, buildSessionView, type ViewQuery } from '../core/views.ts'
import { buildDiagnosticPrompt, type DiagnosticTemplateKind } from '../core/prompts.ts'
import type { createIndexer } from '../storage/indexer.ts'

export interface SkillReviewService {
  readonly version: string
  isReady(): boolean
  getManifest(): TelemetryManifest | null
  getOverview(query?: ViewQuery): ReturnType<typeof buildOverview> | null
  listSkills(query?: ViewQuery): ReturnType<typeof buildSkills> | null
  getSkill(name: string, query?: ViewQuery): ReturnType<typeof buildSkillProfile> | null
  getSession(id: string): SessionFactRecord | null
  getSessionView(id: string): ReturnType<typeof buildSessionView> | null
  getReviewCandidates(): ReturnType<typeof reviewCandidateSkills>
  compareWindows(query?: Parameters<typeof buildCompareView>[2]): ReturnType<typeof buildCompareView> | null
  buildPrompt(kind: DiagnosticTemplateKind, opts?: { skill?: string; locale?: 'zh' | 'en' }): ReturnType<typeof buildDiagnosticPrompt>
  refresh(mode?: 'incremental' | 'full'): void
}

export function createSkillReviewService(
  indexer: ReturnType<typeof createIndexer>,
  version: string,
): SkillReviewService {
  return {
    version,
    isReady: () => indexer.isReady(),
    getManifest: () => indexer.getManifest(),
    getOverview(query = {}) {
      const m = indexer.getManifest()
      if (!m) return null
      return buildOverview(m, indexer.getRecordLookup(), query)
    },
    listSkills(query = {}) {
      const m = indexer.getManifest()
      if (!m) return null
      return buildSkills(m, indexer.getRecordLookup(), query)
    },
    getSkill(name: string, query = {}) {
      const m = indexer.getManifest()
      if (!m) return null
      return buildSkillProfile(m, indexer.getRecordLookup(), name, query)
    },
    getSession: (id: string) => indexer.getSession(id),
    getSessionView(id: string) {
      const m = indexer.getManifest()
      if (!m) return null
      return buildSessionView(m, indexer.getRecordLookup(), id)
    },
    getReviewCandidates: () => reviewCandidateSkills(indexer.getManifest()),
    compareWindows(query = {}) {
      const m = indexer.getManifest()
      if (!m) return null
      return buildCompareView(m, indexer.getRecordLookup(), query)
    },
    buildPrompt(kind, opts = {}) {
      const m = indexer.getManifest()
      const skillRow = opts.skill ? (m?.skills.find(s => s.name === opts.skill) ?? null) : null
      return buildDiagnosticPrompt(kind, { manifest: m, skill: skillRow, locale: opts.locale ?? 'zh' })
    },
    refresh(mode = 'incremental') {
      indexer.refresh(mode)
    },
  }
}

/**
 * Optional read-only DSH Agent Tool (`skill_review_facts`).
 * Disabled by default; only registered when `config.agentTool.enabled === true`.
 */
export function registerOptionalAgentTool(
  ctx: any,
  service: SkillReviewService,
  logger?: { info?: (m: string) => void; warn?: (m: string) => void } | null,
): (() => void) | null {
  const tools = ctx?.get?.('tools') ?? null
  if (!tools || typeof tools.register !== 'function') return null

  const toolDef = {
    name: 'skill_review_facts',
    description:
      'Read-only query against local DSH skill dispositions, catalog costs, usage evidence, and failure counts.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['overview', 'review', 'skill', 'skills'],
          description: 'Which read-only view to query.',
        },
        name: {
          type: 'string',
          description: 'Exact skill name (required when action is "skill").',
        },
        limit: {
          type: 'number',
          description: 'Maximum rows returned (default 20).',
        },
      },
      required: ['action'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: true,
        description: 'Auditable read-only telemetry facts payload.',
      },
      render(_args: unknown, value: unknown) {
        return [{ type: 'text', text: JSON.stringify(value, null, 2) }]
      },
    },
    async execute(args: { action?: string; name?: string; limit?: number }) {
      if (!service.isReady()) {
        return { ready: false, message: 'Skill Review index is still building.' }
      }
      const limit = Math.max(1, Math.min(50, Number(args?.limit) || 20))
      if (args?.action === 'overview') {
        const ov = service.getOverview()
        return {
          ready: true,
          summary: ov?.summary ?? null,
          rules: ov?.rules ?? null,
          queues: {
            review: (ov?.queues.review ?? []).slice(0, limit),
            repair: (ov?.queues.repair ?? []).slice(0, limit),
            keep: (ov?.queues.keep ?? []).slice(0, limit),
            unexposed: (ov?.queues.unexposed ?? []).slice(0, limit),
          },
        }
      }
      if (args?.action === 'review') {
        return { ready: true, review: service.getReviewCandidates().slice(0, limit) }
      }
      if (args?.action === 'skills') {
        const list = service.listSkills()
        return { ready: true, total: list?.total ?? 0, rows: (list?.rows ?? []).slice(0, limit) }
      }
      if (args?.action === 'skill' && args.name) {
        try {
          const prof = service.getSkill(args.name)
          return {
            ready: true,
            row: prof?.row ?? null,
            failureReasons: prof?.failureReasons ?? [],
            revisions: prof?.revisions ?? [],
          }
        } catch (err: any) {
          return { ready: true, error: String(err?.message ?? err) }
        }
      }
      return { ready: true, error: 'unsupported action; expected overview | review | skills | skill' }
    },
  }

  try {
    const dispose = tools.register(toolDef)
    logger?.info?.('dsh-skill-review: registered optional read-only agent tool `skill_review_facts`')
    return typeof dispose === 'function' ? dispose : () => {}
  } catch (err: any) {
    logger?.warn?.(`dsh-skill-review: failed to register agent tool: ${err?.message ?? err}`)
    return null
  }
}
