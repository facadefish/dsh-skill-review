import { type PluginConfig } from './config.ts';
import type { HostDescription } from './compat.ts';
import type { createIndexer } from '../storage/indexer.ts';
import type { createCapture } from './capture.ts';
import type { RegistrySnapshot } from './registry.ts';
export declare const API_PREFIX = "/api/dsh-skill-review";
export declare function sendJson(res: any, status: number, value: unknown): string;
export interface CreateApiOptions {
    indexer: ReturnType<typeof createIndexer>;
    capture?: ReturnType<typeof createCapture> | null;
    config: PluginConfig;
    host?: HostDescription | null;
    webServer?: {
        getOrigin?: () => string;
    } | null;
    clientModules?: {
        rebuilt?: (id: string) => unknown;
    } | null;
    registryProvider?: () => RegistrySnapshot | null;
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
        handler: (req: any, res: any) => Promise<string | undefined>;
    }[];
    paths: string[];
};
