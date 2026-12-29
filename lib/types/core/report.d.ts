import type { RatioValue, SessionFactRecord, TelemetryManifest } from '../schema/telemetry.js';
/** Redact local home/drive/absolute paths and raw session IDs before sharing externally. */
export declare function redactText(text: string): string;
/** Recursively redact every string leaf inside a JSON-compatible structure. */
export declare function redactDeep<T>(input: T): {
    value: T;
    replacements: number;
    clean: boolean;
};
export declare function buildRedactedJsonReport(manifest: TelemetryManifest): {
    redacted: boolean;
    redactionsApplied: number;
    specVersion: string;
    schemaVersion: number;
    exportedAt: number;
    totals: import("./index.js").ManifestTotals;
    skills: {
        name: string;
        source: string | null;
        sourceKind: "fact" | "inference" | "missing";
        registered: boolean;
        exposures: number;
        catalogChars: number;
        sessions: number;
        inCatalogTriggeredSessions: number;
        loads: number;
        userLoads: number;
        completed: number;
        failures: number;
        triggerRate: RatioValue | null;
        failureRate: RatioValue | null;
        advice: import("./index.js").SkillAdvice;
    }[];
    reviewCandidates: {
        name: string;
        exposures: number;
        catalogChars: number;
        source: string | null;
    }[];
};
export declare function buildRedactedSessionReport(record: SessionFactRecord | null): {
    kind: string;
    exportedAt: number;
    redacted: boolean;
    redactionsApplied: number;
    session: null;
} | {
    kind: string;
    exportedAt: number;
    redacted: boolean;
    redactionsApplied: number;
    session: {
        id: string;
        createdAt: number | null;
        updatedAt: number | null;
        title: string;
        project: string;
        cwd: string;
        counts: import("./index.js").SessionCounts;
        skills: string[];
        instances: {
            trigger: {
                args: string | null;
                kind: "model" | "user";
                callId: string | null;
                seq: number;
                time: number | null;
                turn: number | null;
                step: number | null;
                userSeq: number | null;
                assistantSeq: number | null;
            };
            moment: {
                userText: string;
                assistantText: string;
                turn: number | null;
                step: number | null;
                planMode: boolean | null;
                todos: readonly import("./index.js").TodoSnapshot[];
            } | undefined;
            id: string;
            skill: string;
            ordinal?: number;
            repeat?: boolean;
            sameContentAs?: string | null;
            injectionDuplicate?: boolean;
            catalog: import("./index.js").InstanceCatalogRelation;
            load: import("./index.js").InstanceLoad;
            impact: import("./index.js").InstanceImpact;
            activity: "active" | "no-activity" | "pending" | string;
            notes: string[];
            tier?: "log" | "capture";
        }[];
    };
};
export declare function buildMarkdownReport(manifest: TelemetryManifest, locale?: 'zh' | 'en'): string;
export declare function buildStaticHtmlReport(manifest: TelemetryManifest, locale?: 'zh' | 'en'): string;
