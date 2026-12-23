import { type PluginConfig } from './config.js';
import type { HostDescription } from './compat.js';
import type { createIndexer } from '../storage/indexer.js';
import type { createCapture } from './capture.js';
import type { RegistrySnapshot } from './registry.js';
export declare const API_PREFIX = "/api/dsh-skill-review";
export declare function sendJson(res: any, status: number, value: unknown): string;
export interface HostAdmission {
    requestRejection?: (request: any) => number | undefined;
    admit?: (request: any) => {
        peer?: unknown;
        rejection?: number;
    } | null | undefined;
}
export type HostAdmissionSource = HostAdmission | (() => HostAdmission | null) | null;
export interface CreateApiOptions {
    indexer: ReturnType<typeof createIndexer>;
    capture?: ReturnType<typeof createCapture> | null;
    config: PluginConfig;
    host?: HostDescription | null;
    webServer?: {
        getOrigin?: () => string;
    } | null;
    connection?: HostAdmissionSource;
    clientModules?: {
        rebuilt?: (id: string) => unknown;
    } | null;
    registryProvider?: () => RegistrySnapshot | null;
    isAgentToolRegistered?: () => boolean;
    updateRuntimeConfig?: (patch: Record<string, any>) => PluginConfig;
    logger?: {
        warn?: (m: string) => void;
    } | null;
}
export declare function createApi(options: CreateApiOptions): {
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
        auth: string;
        handler: (req: any, res: any) => Promise<string | undefined>;
    }[];
    paths: string[];
};
