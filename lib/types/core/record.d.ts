import { type CaptureCoverage, type SessionFactRecord, type SkillInstance } from '../schema/telemetry.ts';
export declare function captureCoverage(rows?: readonly Record<string, any>[]): CaptureCoverage | null;
export declare function coverageForInstance(coverage: CaptureCoverage | null | undefined, instance: Partial<SkillInstance> | null | undefined): 'captured' | 'not-captured' | 'unavailable';
export interface SlimRecordOptions {
    estimateTokens?: ((text: string) => number | null) | null;
    textOfInstance?: ((instance: SkillInstance) => string) | null;
}
/** Drop raw instruction bodies & long args while preserving every metric & evidence field. */
export declare function slimRecord(record: SessionFactRecord, options?: SlimRecordOptions): SessionFactRecord;
/**
 * Merge sidecar capture lines into a parsed session record.
 * Log facts always win on content hash conflict; capture fills missing memory-only fields.
 */
export declare function mergeCapture(record: any, captureRows: readonly Record<string, any>[]): SessionFactRecord;
