import { type PluginConfig } from './config.ts';
export declare const name = "dsh-skill-review";
export declare const version: string;
export declare const inject: string[];
export declare const ConfigSchema: Readonly<{
    type: "object";
    properties: {
        capture: {
            type: string;
            properties: {
                enabled: {
                    type: string;
                    default: boolean;
                };
            };
        };
        index: {
            type: string;
            properties: {
                autoRefresh: {
                    type: string;
                    default: boolean;
                };
                maxSessions: {
                    type: string;
                    default: number;
                    minimum: number;
                    maximum: number;
                };
            };
        };
        http: {
            type: string;
            properties: {
                requireToken: {
                    type: string;
                    default: boolean;
                };
            };
        };
        agentTool: {
            type: string;
            properties: {
                enabled: {
                    type: string;
                    default: boolean;
                };
            };
        };
        ui: {
            type: string;
            properties: {
                showRightSidebarTab: {
                    type: string;
                    default: boolean;
                };
                showSessionPanelCard: {
                    type: string;
                    default: boolean;
                };
            };
        };
    };
}>;
export declare function estimateTokensOf(tokenMeter: {
    estimateMessage?: (msg: unknown) => number;
} | null | undefined, text: string): number;
export declare function apply(ctx: any, rawConfig?: Record<string, any>): {
    name: string;
    version: string;
    config: PluginConfig;
    paths: import("./config.ts").DataLayout;
    capture: {
        record: (session: any, event: any) => void;
        flush: () => Promise<void>;
        close: () => Promise<void>;
        setEnabled: (next: boolean) => void;
        status: () => {
            enabled: boolean;
            sessions: number;
            closed: boolean;
            lines: number;
            skipped: number;
            oversize: number;
            errors: number;
            lastError: string | null;
            since: number | null;
            lastWriteAt: number | null;
        };
        captureFile: (sessionId: string) => string;
    };
    indexer: {
        layout: import("./config.ts").DataLayout;
        load: () => void;
        refresh: (mode?: "incremental" | "full") => import("../storage/indexer.ts").IndexJobState;
        cancel: () => void;
        close: () => void;
        status: () => {
            ready: boolean;
            state: string;
            schemaVersion: 6;
            builtAt: number | null;
            captureSince: number | null;
            sessions: number;
            indexed: number;
            skills: number;
            totals: import("../schema/telemetry.ts").ManifestTotals | null;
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
        getManifest: () => import("../schema/telemetry.ts").TelemetryManifest | null;
        getRecordLookup: () => import("../core/views.ts").RecordLookup;
        getSession: (id: string) => import("../schema/telemetry.ts").SessionFactRecord | null;
        getInstance: (sessionId: string, instanceId: string) => import("../schema/telemetry.ts").SkillInstance | null;
        searchSessions: (q: string, limit?: number) => string[];
        listSessionSummaries: () => import("../schema/telemetry.ts").SessionSummaryRow[];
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
        onChange: (listener: (event: {
            kind: "indexed" | "capture";
            builtAt: number;
            sessions: number;
            skills: number;
        }) => void) => () => void;
    };
    api: {
        handle: (req: any, res: any) => Promise<string | undefined>;
        handlers: Map<string, (ctx: {
            req: any;
            res: any;
            query: Record<string, string>;
            body: Record<string, any>;
        }) => Promise<any>>;
        broadcastSse: (event: string, data: unknown) => void;
        closeStreams: () => void;
        routes: {
            kind: string;
            path: string;
            handler: (req: any, res: any) => Promise<string | undefined>;
        }[];
        paths: string[];
    };
    service: import("./service.ts").SkillReviewService;
    registryProvider: (cwd?: string) => import("./registry.ts").RegistrySnapshot;
    refreshRegistry: (cwd?: string) => Promise<import("./registry.ts").RegistrySnapshot>;
    host: import("./compat.ts").HostDescription;
    stop(): void;
};
declare const _default: {
    name: string;
    version: string;
    inject: string[];
    ConfigSchema: Readonly<{
        type: "object";
        properties: {
            capture: {
                type: string;
                properties: {
                    enabled: {
                        type: string;
                        default: boolean;
                    };
                };
            };
            index: {
                type: string;
                properties: {
                    autoRefresh: {
                        type: string;
                        default: boolean;
                    };
                    maxSessions: {
                        type: string;
                        default: number;
                        minimum: number;
                        maximum: number;
                    };
                };
            };
            http: {
                type: string;
                properties: {
                    requireToken: {
                        type: string;
                        default: boolean;
                    };
                };
            };
            agentTool: {
                type: string;
                properties: {
                    enabled: {
                        type: string;
                        default: boolean;
                    };
                };
            };
            ui: {
                type: string;
                properties: {
                    showRightSidebarTab: {
                        type: string;
                        default: boolean;
                    };
                    showSessionPanelCard: {
                        type: string;
                        default: boolean;
                    };
                };
            };
        };
    }>;
    apply: typeof apply;
};
export default _default;
export { API_PREFIX, createApi, } from './api.ts';
export { createCapture, listCaptured, readCapture, captureFile, } from './capture.ts';
export { DEFAULTS, PLUGIN_ID, PLUGIN_VERSION, SCHEMA_VERSION, LEGACY_DATA_DIR_NAME, DATA_DIR_NAME, defaultDataDir, layout, normalizeConfig, resolveDshHome, } from './config.ts';
export { adoptLegacyDataDir } from './datadir.ts';
export { describeHost, lineOf, readHostRelease, COMPAT_SCHEMA } from './compat.ts';
export { createRegistryTracker, findSkill, normalizeSkillRow, registryDigest, snapshotRegistry, } from './registry.ts';
export { createIndexer, safeId, sessionFile } from '../storage/indexer.ts';
export { untriggeredSkills } from '../core/metrics.ts';
export { SkillReviewStore, SQLITE_APPLICATION_ID } from '../storage/sqlite-store.ts';
export { createSkillReviewService } from './service.ts';
