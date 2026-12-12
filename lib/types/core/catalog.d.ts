import type { CatalogEntry, CatalogSnapshot, CompactionRecord, InstanceCatalogRelation } from '../schema/telemetry.js';
export declare function catalogDigest(entries: readonly Pick<CatalogEntry, 'name' | 'description'>[]): string;
/** Count adjacent catalog hash changes (true revisions minus 1). */
export declare function republishCount(catalogs?: readonly Pick<CatalogSnapshot, 'hash'>[]): number;
export interface EffectiveCatalogState {
    readonly seq: number;
    readonly time: number | null;
    readonly hash: string;
    readonly entries: CatalogEntry[];
    readonly map: Map<string, CatalogEntry>;
}
/**
 * Replay catalog snapshots (`update: true` = full replace, `update: false` = merge patch)
 * up to an optional `upToSeq` (inclusive). Optionally seed from a prior effective catalog map.
 */
export declare function effectiveCatalogEntries(catalogs: readonly CatalogSnapshot[] | null | undefined, options?: {
    upToSeq?: number;
    seed?: ReadonlyMap<string, CatalogEntry> | null;
}): EffectiveCatalogState | null;
/** Replay catalog snapshots by seq to determine 3-state relation at invocation time. */
export declare function catalogAt(catalogs: readonly CatalogSnapshot[] | null | undefined, compactions: readonly CompactionRecord[] | null | undefined, seq: number, skillName: string): InstanceCatalogRelation;
export interface CatalogEntryDiff {
    readonly added: CatalogEntry[];
    readonly removed: CatalogEntry[];
    readonly changed: Array<{
        readonly name: string;
        readonly before: string;
        readonly after: string;
    }>;
    readonly unchangedCount: number;
}
/** Deterministic diff between two catalog entry lists (zero scoring). */
export declare function diffCatalogEntries(beforeEntries: readonly CatalogEntry[], afterEntries: readonly CatalogEntry[]): CatalogEntryDiff;
