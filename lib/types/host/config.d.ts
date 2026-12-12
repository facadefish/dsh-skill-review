export declare const PLUGIN_ID = "dsh-skill-review";
export declare const PLUGIN_VERSION: string;
export declare const SCHEMA_VERSION: 6;
export declare const LEGACY_DATA_DIR_NAME = "skill-insight";
export declare const DATA_DIR_NAME = "skill-review";
export declare function defaultDataDir(dshHome: string): string;
export declare const DEFAULTS: Readonly<{
    capture: Readonly<{
        enabled: true;
        maxLineBytes: number;
    }>;
    index: Readonly<{
        autoRefresh: true;
        maxSessions: 5000;
        refreshIntervalMs: number;
        parallelWorkers: 4;
    }>;
    http: Readonly<{
        requireToken: false;
        token: null;
        trustForwardedOrigin: false;
    }>;
    agentTool: Readonly<{
        enabled: false;
    }>;
    ui: Readonly<{
        showRightSidebarTab: true;
    }>;
}>;
export interface PluginConfig {
    dshHome: string;
    dataDir: string;
    sessionsRoot: string;
    capture: {
        enabled: boolean;
        maxLineBytes: number;
    };
    index: {
        autoRefresh: boolean;
        maxSessions: number;
        refreshIntervalMs: number;
        parallelWorkers: number;
    };
    http: {
        requireToken: boolean;
        token: string | null;
        tokenFile: string;
        trustForwardedOrigin: boolean;
    };
    agentTool: {
        enabled: boolean;
    };
    ui: {
        showRightSidebarTab: boolean;
    };
}
export interface DataLayout {
    readonly root: string;
    readonly db: string;
    readonly capture: string;
    readonly sessions: string;
    readonly manifest: string;
    readonly meta: string;
    readonly token: string;
}
export declare function resolveDshHome(first?: {
    env?: NodeJS.ProcessEnv;
    home?: string;
} | NodeJS.ProcessEnv, homeArg?: string): string;
export declare function normalizeConfig(raw: unknown, options?: {
    env?: NodeJS.ProcessEnv;
    home?: string;
    cwd?: string;
}): PluginConfig;
export declare function layout(dataDir: string): DataLayout;
/**
 * Runtime Config Schema descriptor compatible with DSH Settings / plugins.bundle.config.
 * When `@deepseek-ai/schemastery` is present in host, `buildCordisConfigSchema()` wraps this
 * into a native Schemastery object schema; otherwise plain config passthrough still works.
 */
export declare const CONFIG_DEFAULTS_JSON_SCHEMA: Readonly<{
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
                trustForwardedOrigin: {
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
            };
        };
    };
}>;
