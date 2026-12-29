import type { SkillAdvice, SkillAggregateRow } from '../schema/telemetry.js';
export declare const MIN_EXPOSURE_SESSIONS_FOR_REVIEW: 5;
export interface SkillDispositionInput {
    readonly exposures: number;
    readonly loads: number;
    readonly userLoads: number;
    readonly completed: number;
    readonly failures: number;
}
export declare function classifySkill(row: SkillDispositionInput, minExposureSessions?: 5): SkillAdvice;
export declare function compareSkillDisposition(a: SkillAggregateRow, b: SkillAggregateRow): number;
