import type { CatalogEntry, CatalogSnapshot, CompactionRecord, InstanceCatalogRelation } from '../schema/telemetry.ts';
export declare function catalogDigest(entries: readonly Pick<CatalogEntry, 'name' | 'description'>[]): string;
/** Count adjacent catalog hash changes (true revisions minus 1). */
export declare function republishCount(catalogs?: readonly Pick<CatalogSnapshot, 'hash'>[]): number;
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
