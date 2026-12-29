import { type HarnessLogAdapter, type SessionFactRecord, type SkillInstance, type TelemetryManifest } from '../schema/telemetry.js';
import { type RegistrySnapshotLite } from '../core/metrics.js';
import type { RecordLookup } from '../core/views.js';
export declare function safeId(id: unknown): string;
export declare function sessionFile(dataLayout: {
    sessions: string;
}, id: unknown): string;
export interface IndexJobState {
    id: string;
    mode: 'incremental' | 'full';
    state: 'running' | 'done' | 'cancelled' | 'error';
    startedAt: number;
    finishedAt: number | null;
    total: number;
    done: number;
    reused: number;
    parsed: number;
    errors: number;
    current: string | null;
    error: string | null;
}
export interface IndexerOptions {
    dataDir: string;
    sessionsRoot: string;
    adapter?: HarnessLogAdapter;
    maxSessions?: number;
    parallelWorkers?: number;
    logger?: {
        info?: (m: string) => void;
        warn?: (m: string) => void;
        error?: (m: string) => void;
    } | null;
    registryProvider?: () => RegistrySnapshotLite | null | Promise<RegistrySnapshotLite | null>;
    estimateTokens?: ((text: string) => number | null) | null;
    now?: () => number;
}
type ChangeListener = (event: {
    kind: 'indexed' | 'capture';
    builtAt: number;
    sessions: number;
    skills: number;
}) => void;
export declare function createIndexer(options: IndexerOptions): {
    layout: import("../host/config.js").DataLayout;
    load: () => void;
    refresh: (mode?: "incremental" | "full") => IndexJobState;
    cancel: () => void;
    close: () => void;
    status: () => {
        ready: boolean;
        state: string;
        schemaVersion: 7;
        builtAt: number | null;
        captureSince: number | null;
        sessions: number;
        indexed: number;
        skills: number;
        totals: import("../schema/telemetry.js").ManifestTotals | null;
        storage: {
            sessionRows: number;
            lruSize: number;
            dbBytes: number;
            engine: string;
        };
        job: {
            id: string;
            mode: "incremental" | "full";
            state: "running" | "done" | "cancelled" | "error";
            startedAt: number;
            finishedAt: number | null;
            total: number;
            done: number;
            reused: number;
            parsed: number;
            errors: number;
            current: string | null;
            error: string | null;
        } | null;
        lastError: string | null;
    };
    jobView: (id?: string) => {
        id: string;
        mode: "incremental" | "full";
        state: "running" | "done" | "cancelled" | "error";
        startedAt: number;
        finishedAt: number | null;
        total: number;
        done: number;
        reused: number;
        parsed: number;
        errors: number;
        current: string | null;
        error: string | null;
    } | null;
    getManifest: () => TelemetryManifest | null;
    getRecordLookup: () => RecordLookup;
    getSession: (id: string) => SessionFactRecord | null;
    getInstance: (sessionId: string, instanceId: string) => SkillInstance | null;
    searchSessions: (q: string, limit?: number) => string[];
    listSessionSummaries: () => import("../schema/telemetry.js").SessionSummaryRow[];
    readCapture: (id: string) => Promise<{
        ok: boolean;
        rows: Array<Record<string, any>>;
        badLines: number;
        error: string | null;
        file: string;
    }>;
    setCaptureSince: (value: number | null) => void;
    waitForIdle: () => Promise<void>;
    captureFileFor: (id: string) => string;
    isReady: () => boolean;
    onChange: (listener: ChangeListener) => () => void;
};
export {};
