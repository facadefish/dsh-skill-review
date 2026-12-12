import { type SessionFactRecord, type TelemetryManifest } from '../schema/telemetry.js';
export declare const SQLITE_APPLICATION_ID = 1146311217;
export interface SessionSignatureRow {
    readonly id: string;
    readonly signature: string;
    readonly mtimeMs: number | null;
    readonly sizeBytes: number | null;
}
export declare class SkillReviewStore {
    readonly dbPath: string;
    private db;
    private closed;
    private lru;
    constructor(dbPath: string);
    private initSchema;
    private resetDerivedTables;
    private touchLru;
    readMeta<T>(key: string): T | null;
    readManifest(): TelemetryManifest | null;
    readAllSignatures(): Map<string, SessionSignatureRow>;
    getSession(id: string): SessionFactRecord | null;
    getManyDetailed(ids: readonly string[]): {
        records: SessionFactRecord[];
        corruptedIds: string[];
    };
    getMany(ids: readonly string[]): SessionFactRecord[];
    getAllRecords(): SessionFactRecord[];
    /** Full-text search via SQLite FTS5 across session titles, projects, cwds, and skill names. */
    searchSessionIds(queryText: string, limit?: number): string[];
    /**
     * Single atomic commit: upserts changed sessions, prunes removed sessions,
     * updates FTS5 index, and commits the new manifest together.
     */
    commitGeneration(input: {
        upserts: ReadonlyArray<{
            id: string;
            signature: string;
            record: SessionFactRecord;
        }>;
        keepIds: ReadonlySet<string>;
        manifest: TelemetryManifest;
        captureSince: number | null;
    }): void;
    stats(): {
        sessionRows: number;
        lruSize: number;
        dbBytes: number;
    };
    close(): void;
}
