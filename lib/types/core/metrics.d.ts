import { type SessionFactRecord, type SessionSummaryRow, type SkillAggregateRow, type TelemetryManifest } from '../schema/telemetry.js';
export interface RegistryRowLite {
    readonly name: string;
    readonly description?: string;
    readonly source?: string | null;
    readonly provider?: string | null;
}
export interface RegistrySnapshotLite {
    readonly hash?: string | null;
    readonly rows?: readonly RegistryRowLite[];
}
export declare function sessionRow(record: SessionFactRecord): SessionSummaryRow;
/** Single canonical aggregation formula for all skill-level numbers. */
export declare function skillAggregates(records?: readonly SessionFactRecord[], options?: {
    registry?: RegistrySnapshotLite | null;
}): SkillAggregateRow[];
export declare function buildManifest(records: readonly SessionFactRecord[], options?: {
    builtAt?: number;
    registry?: RegistrySnapshotLite | null;
}): TelemetryManifest;
export declare function reviewCandidateSkills(manifest: TelemetryManifest | null | undefined): {
    name: string;
    exposures: number;
    catalogChars: number;
    description: string;
    source: string | null;
}[];
