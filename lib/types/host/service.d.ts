/**
 * Typed Cordis Service (`skillReview`) + optional read-only Agent Tool (`skill_review_facts`).
 *
 * Allows other DSH plugins (e.g. `@michengai/dsh-skills-manager`, `dsh-context`)
 * and — when explicitly enabled by the user — Agents to query objective local
 * skill telemetry facts without touching raw session logs.
 */
import type { TelemetryManifest, SessionFactRecord } from '../schema/telemetry.js';
import { reviewCandidateSkills } from '../core/metrics.js';
import { buildCompareView, buildOverview, buildSkillProfile, buildSkills, buildSessionView, type ViewQuery } from '../core/views.js';
import { buildDiagnosticPrompt, type DiagnosticTemplateKind } from '../core/prompts.js';
import type { createIndexer } from '../storage/indexer.js';
export interface SkillReviewService {
    readonly version: string;
    isReady(): boolean;
    getManifest(): TelemetryManifest | null;
    getOverview(query?: ViewQuery): ReturnType<typeof buildOverview> | null;
    listSkills(query?: ViewQuery): ReturnType<typeof buildSkills> | null;
    getSkill(name: string, query?: ViewQuery): ReturnType<typeof buildSkillProfile> | null;
    getSession(id: string): SessionFactRecord | null;
    getSessionView(id: string): ReturnType<typeof buildSessionView> | null;
    getReviewCandidates(): ReturnType<typeof reviewCandidateSkills>;
    compareWindows(query?: Parameters<typeof buildCompareView>[2]): ReturnType<typeof buildCompareView> | null;
    buildPrompt(kind: DiagnosticTemplateKind, opts?: {
        skill?: string;
        locale?: 'zh' | 'en';
    }): ReturnType<typeof buildDiagnosticPrompt>;
    refresh(mode?: 'incremental' | 'full'): void;
}
export declare function createSkillReviewService(indexer: ReturnType<typeof createIndexer>, version: string): SkillReviewService;
/**
 * Optional read-only DSH Agent Tool (`skill_review_facts`).
 * Disabled by default; only registered when `config.agentTool.enabled === true`.
 */
export declare function registerOptionalAgentTool(ctx: any, service: SkillReviewService, logger?: {
    info?: (m: string) => void;
    warn?: (m: string) => void;
} | null): (() => void) | null;
