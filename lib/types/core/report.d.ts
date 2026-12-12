import type { RatioValue, TelemetryManifest } from '../schema/telemetry.ts';
/** Redact local home/drive paths and raw session IDs before sharing externally. */
export declare function redactText(text: string): string;
export declare function buildRedactedJsonReport(manifest: TelemetryManifest): {
    specVersion: string;
    schemaVersion: number;
    exportedAt: number;
    redacted: boolean;
    totals: import("./index.ts").ManifestTotals;
    skills: {
        name: string;
        source: string | null;
        sourceKind: "fact" | "inference" | "missing";
        exposures: number;
        sessions: number;
        inCatalogTriggeredSessions: number;
        outsideCatalogLoads: number;
        loads: number;
        userLoads: number;
        completed: number;
        failures: number;
        duplicates: number;
        charsAvg: number | null;
        tokensAvg: number | null;
        triggerRate: RatioValue | null;
        failureRate: RatioValue | null;
    }[];
    untriggered: {
        name: string;
        exposures: number;
        source: string | null;
    }[];
};
export declare function buildMarkdownReport(manifest: TelemetryManifest, locale?: 'zh' | 'en'): string;
export declare function buildStaticHtmlReport(manifest: TelemetryManifest, locale?: 'zh' | 'en'): string;
