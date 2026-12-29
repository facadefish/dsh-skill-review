import type { RegistryRowLite, RegistrySnapshotLite } from '../core/metrics.js';
export interface NormalizedRegistryRow extends RegistryRowLite {
    readonly name: string;
    readonly description: string;
    readonly whenToUse: string | null;
    readonly invocation: {
        readonly modelInvocable: boolean;
        readonly userInvocable: boolean;
    };
    readonly source: string | null;
    readonly provider: string | null;
    readonly path: string | null;
    readonly resourceBase: {
        readonly kind: string;
        readonly path: string | null;
        readonly url: string | null;
        readonly description: string | null;
    } | null;
    readonly metadata: Record<string, unknown> | null;
}
export interface RegistrySnapshot extends RegistrySnapshotLite {
    readonly rows: NormalizedRegistryRow[];
    readonly hash: string;
    readonly byName: Map<string, NormalizedRegistryRow>;
    readonly complete: boolean | null;
    readonly method: 'snapshot' | 'list' | 'none';
    readonly at: number;
    readonly error: string | null;
}
export declare function normalizeSkillRow(skill: any): NormalizedRegistryRow;
export declare function stableStringify(value: unknown): string;
export declare function registryDigest(rows: readonly NormalizedRegistryRow[]): string;
export declare function findSkill(snapshot: RegistrySnapshot | null | undefined, name: string): NormalizedRegistryRow | null;
export declare function snapshotRegistry(skillsService: any, options?: {
    cwd?: string;
    at?: number;
    logger?: {
        warn?: (m: string) => void;
    } | null;
    now?: () => number;
}): Promise<RegistrySnapshot>;
/** Per-cwd registry tracker: isolates workspace snapshots without clobbering populated data with empty probes. */
export declare function createRegistryTracker(input?: any, now?: () => number): {
    refresh: (cwd?: string) => Promise<RegistrySnapshot>;
    get: (cwd?: string) => RegistrySnapshot | null;
    size: () => number;
    readonly rows: NormalizedRegistryRow[];
    readonly hash: string;
    readonly latest: RegistrySnapshot;
    readonly all: RegistrySnapshot;
};
