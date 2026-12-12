import { type SessionCounts, type SessionFactRecord, type SkillSourceKind } from '../schema/telemetry.ts';
export declare const EMPTY_COUNTS: Readonly<SessionCounts>;
export declare function projectOf(cwd: unknown): string;
export declare function skillNameFromArguments(arg: unknown): string;
export declare function interpretSkillArguments(arg: unknown): {
    name: string;
    form: 'name' | 'path' | 'raw';
    raw: string;
};
export declare function deriveSource(skillPath: unknown, cwd: unknown): SkillSourceKind;
export interface AnalyzeSessionMeta {
    mtimeMs?: number | null;
    sizeBytes?: number | null;
    harness?: string;
}
/**
 * Pure, harness-agnostic canonical event stream analyzer.
 */
export declare function analyzeSession(header: Record<string, any> | null | undefined, events: readonly Record<string, any>[], meta?: AnalyzeSessionMeta): SessionFactRecord;
