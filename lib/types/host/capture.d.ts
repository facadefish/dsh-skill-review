import type { RegistrySnapshot } from './registry.ts';
export declare function captureFile(captureDir: string, sessionId: unknown): string;
export interface LiveCaptureNotification {
    readonly sessionId: string;
    readonly kind: string;
    readonly seq: number;
    readonly time: number | null;
    readonly skill?: string;
    readonly ok?: boolean;
}
export interface CaptureOptions {
    captureDir: string;
    enabled?: boolean;
    maxLineBytes?: number;
    registryProvider?: (cwd: string) => RegistrySnapshot | null;
    workspaceProvider?: (sessionId: string, seq: number) => any;
    onLiveEvent?: (event: LiveCaptureNotification) => void;
    logger?: {
        warn?: (m: string) => void;
    } | null;
    now?: () => number;
}
export declare function createCapture(options: CaptureOptions): {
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
export declare function readCapture(captureDir: string, sessionId: string): Promise<{
    ok: boolean;
    rows: Array<Record<string, any>>;
    badLines: number;
    error: string | null;
    file: string;
}>;
export declare function listCaptured(dir: string): Promise<string[]>;
