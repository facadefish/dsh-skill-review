import type { RatioValue, SessionFactRecord, SkillAggregateRow } from '../schema/telemetry.js';
import { type CatalogEntryDiff } from './catalog.js';
export interface WindowMetricsSummary {
    readonly label: string;
    readonly from: number | null;
    readonly to: number | null;
    readonly sessions: number;
    readonly loads: number;
    readonly userLoads: number;
    readonly completed: number;
    readonly failures: number;
    readonly duplicates: number;
    readonly catalogChars: number;
    readonly injectedChars: number;
    readonly failureRate: RatioValue | null;
}
export interface SkillDeltaRow {
    readonly name: string;
    readonly before: SkillAggregateRow | null;
    readonly after: SkillAggregateRow | null;
    readonly delta: {
        readonly exposures: number;
        readonly sessions: number;
        readonly loads: number;
        readonly failures: number;
        readonly duplicates: number;
        readonly triggerRatePp: number | null;
        readonly failureRatePp: number | null;
        readonly charsAvg: number | null;
    };
    readonly descriptionChanged: boolean;
}
export interface WindowComparisonResult {
    readonly before: WindowMetricsSummary;
    readonly after: WindowMetricsSummary;
    readonly delta: {
        readonly sessions: number;
        readonly loads: number;
        readonly failures: number;
        readonly duplicates: number;
        readonly catalogChars: number;
        readonly injectedChars: number;
        readonly failureRatePp: number | null;
    };
    readonly skills: SkillDeltaRow[];
    readonly catalogDiff: CatalogEntryDiff | null;
}
/**
 * Deterministic side-by-side comparison between two session slices (e.g. before vs after
 * a SKILL.md revision or two time windows). Pure factual deltas — zero scoring.
 */
export declare function compareSessionWindows(beforeRecords: readonly SessionFactRecord[], afterRecords: readonly SessionFactRecord[], options?: {
    beforeLabel?: string;
    afterLabel?: string;
    beforeRange?: [number | null, number | null];
    afterRange?: [number | null, number | null];
    skillName?: string | null;
}): WindowComparisonResult;
export interface SkillCatalogRevisionItem {
    readonly hash: string;
    readonly firstSeenAt: number | null;
    readonly lastSeenAt: number | null;
    readonly description: string;
    readonly sessions: number;
    readonly loads: number;
    readonly failures: number;
}
/** Extract chronological description revisions for one skill across all indexed sessions. */
export declare function skillRevisionHistory(records: readonly SessionFactRecord[], skillName: string): SkillCatalogRevisionItem[];
