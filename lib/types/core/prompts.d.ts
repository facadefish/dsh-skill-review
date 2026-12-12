import type { SkillAggregateRow, TelemetryManifest } from '../schema/telemetry.ts';
export type DiagnosticTemplateKind = 'untriggered' | 'failures' | 'catalog-budget';
export interface DiagnosticPromptResult {
    readonly kind: DiagnosticTemplateKind;
    readonly title: string;
    readonly prompt: string;
}
/**
 * Deterministic structured diagnostic prompts for user-initiated handoff to an Agent.
 * Zero LLM calls inside the plugin; purely factual slices + conservative safety bounds.
 */
export declare function buildDiagnosticPrompt(kind: DiagnosticTemplateKind, input: {
    manifest?: TelemetryManifest | null;
    skill?: SkillAggregateRow | null;
    failureReasons?: readonly {
        reason: string;
        count: number;
    }[];
    locale?: 'zh' | 'en';
}): DiagnosticPromptResult;
