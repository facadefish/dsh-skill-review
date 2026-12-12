import type { Evidence, InstanceCatalogRelation, SessionFactRecord, SessionSummaryRow, TelemetryManifest } from '../schema/telemetry.ts';
export interface ViewQuery {
    from?: string | number | null;
    to?: string | number | null;
    project?: string | null;
    source?: string | null;
    excludeSubagents?: string | boolean | null;
    q?: string | null;
    sort?: string | null;
    touchedOnly?: string | boolean | null;
    limit?: string | number | null;
    offset?: string | number | null;
}
export interface RecordLookup {
    get(id: string): SessionFactRecord | null | undefined;
    getMany?(ids: readonly string[]): SessionFactRecord[];
}
export declare function selectSessions(manifest: TelemetryManifest | null | undefined, query?: ViewQuery): SessionSummaryRow[];
export declare function catalogEvidence(catalog: InstanceCatalogRelation | null | undefined): Evidence;
export declare function buildOverview(manifest: TelemetryManifest | null | undefined, recordsById: RecordLookup | Map<string, SessionFactRecord>, query?: ViewQuery): {
    filters: {
        from: string | number | null;
        to: string | number | null;
        project: string | null;
        excludeSubagents: boolean;
    };
    kpis: {
        sessions: number;
        sessionsWithSkillActivity: number;
        skills: number;
        catalogMessages: number;
        loads: number;
        userLoads: number;
        completed: number;
        failures: number;
        duplicates: number;
        catalogChars: number;
        exposureSessions: number;
        inCatalogTriggeredSessions: number;
        triggeredSessions: number;
        triggerRate: import("./index.ts").RatioValue | null;
        failureRate: import("./index.ts").RatioValue | null;
    };
    labels: {
        triggerRate: string;
        failureRate: string;
        skills: string;
        duplicate: string;
        sessions: string;
    };
    trend: {
        week: string;
        sessions: number;
        loads: number;
        failures: number;
    }[];
    topSkills: import("./index.ts").SkillAggregateRow[];
    untriggered: {
        name: string;
        exposures: number;
        description: string;
        source: string | null;
    }[];
    projectBreakdown: {
        project: string;
        sessions: number;
        loads: number;
        failures: number;
    }[];
    projects: string[];
    summary: string;
    totals: import("./index.ts").ManifestTotals | null;
    builtAt: number | null;
};
export declare function buildSessions(manifest: TelemetryManifest | null | undefined, query?: ViewQuery): {
    rows: SessionSummaryRow[];
    total: number;
    offset: number;
    limit: number;
    builtAt: number | null;
};
export declare function buildSkills(manifest: TelemetryManifest | null | undefined, recordsById: RecordLookup | Map<string, SessionFactRecord>, query?: ViewQuery): {
    rows: import("./index.ts").SkillAggregateRow[];
    total: number;
    builtAt: number | null;
    labels: {
        exposures: string;
        sessions: string;
    };
};
export declare function buildSkillProfile(manifest: TelemetryManifest | null | undefined, recordsById: RecordLookup | Map<string, SessionFactRecord>, name: string, query?: ViewQuery): {
    row: import("./index.ts").SkillAggregateRow;
    sources: (string | undefined)[];
    sessions: (SessionSummaryRow & {
        inCatalog: boolean;
        loaded: boolean;
        skillLoads: number;
    })[];
    instances: Record<string, unknown>[];
    coParticipants: {
        name: string;
        sessions: number;
        share: number | null;
    }[];
    revisions: import("./diff.ts").SkillCatalogRevisionItem[];
    failureReasons: {
        reason: string;
        count: number;
    }[];
    trend: {
        week: string;
        loads: number;
        failures: number;
    }[];
    summary: string;
    evidence: {
        evidence: Evidence;
        text: string;
    }[];
};
export declare function buildSessionView(manifest: TelemetryManifest | null | undefined, recordsById: RecordLookup | Map<string, SessionFactRecord>, id: string): {
    record: {
        instances: {
            catalogEvidence: Evidence;
            id: string;
            skill: string;
            ordinal?: number;
            repeat?: boolean;
            sameContentAs?: string | null;
            injectionDuplicate?: boolean;
            trigger: import("./index.ts").InstanceTrigger;
            catalog: InstanceCatalogRelation;
            load: import("./index.ts").InstanceLoad;
            moment: import("./index.ts").InstanceMoment;
            impact: import("./index.ts").InstanceImpact;
            activity: "active" | "no-activity" | "pending" | string;
            notes: string[];
            tier?: "log" | "capture";
        }[];
        catalogs: {
            isFirst: boolean;
            isLast: boolean;
            seq: number;
            time: number | null;
            turn: number | null;
            step: number | null;
            update: boolean;
            form: string | null;
            provider: string | null;
            chars: number;
            hash: string;
            entries: readonly import("./index.ts").CatalogEntry[];
            source?: "log" | "capture";
        }[];
        schemaVersion: number;
        session: import("./index.ts").SessionMeta;
        revision: {
            readonly mtimeMs: number | null;
            readonly sizeBytes: number | null;
        };
        counts: import("./index.ts").SessionCounts;
        invocations: Array<Record<string, unknown>>;
        loads: Array<Record<string, unknown>>;
        results: Array<Record<string, unknown>>;
        timeline: import("./index.ts").TimelineEvent[];
        turns: import("./index.ts").TurnSpan[];
        blanks: import("./index.ts").BlankRange[];
        compactions: import("./index.ts").CompactionRecord[];
        workspace: import("./index.ts").WorkspaceChangeRecord[];
        capture?: {
            readonly coverage: import("./index.ts").CaptureCoverage | null;
        };
        unreadable?: string | null;
        notes?: string[];
    };
    summary: SessionSummaryRow | null;
    capture: {
        coverage: import("./index.ts").CaptureCoverage | null;
        evidence: Evidence;
    };
    captured: boolean;
    notice: string | null;
    sentences: {
        session: string;
        instances: string[][];
    };
    evidence: {
        evidence: Evidence;
        text: string;
    }[];
};
export declare function buildInstanceView(manifest: TelemetryManifest | null | undefined, recordsById: RecordLookup | Map<string, SessionFactRecord>, sessionId: string, instanceId: string): {
    session: {
        id: string;
        title: string | null;
        project: string | null;
    };
    instance: import("./index.ts").SkillInstance;
    catalogEvidence: Evidence;
    capture: {
        coverage: import("./index.ts").CaptureCoverage | null;
        instanceCoverage: "not-captured" | "unavailable" | "captured";
        evidence: Evidence;
    };
    captured: boolean;
    notice: string | null;
    sentences: string[];
    sections: {
        key: string;
        title: string;
        evidence: Evidence;
        rows: {
            key: string;
            value: string;
            evidence: Evidence;
        }[];
    }[];
    evidence: {
        evidence: Evidence;
        text: string;
    }[];
};
export interface CompareQuery {
    splitAt?: string | number | null;
    beforeFrom?: string | number | null;
    beforeTo?: string | number | null;
    afterFrom?: string | number | null;
    afterTo?: string | number | null;
    project?: string | null;
    skill?: string | null;
}
/** Deterministic before/after window comparison view. */
export declare function buildCompareView(manifest: TelemetryManifest | null | undefined, recordsById: RecordLookup | Map<string, SessionFactRecord>, query?: CompareQuery): import("./diff.ts").WindowComparisonResult;
