import type { CanonicalLogRead, HarnessLogDescriptor } from '../../schema/telemetry.js';
export declare const LOG_BASENAME = "session.v4.jsonl.zstd";
export declare function parseJsonLines(text: string): {
    lines: Array<Record<string, any>>;
    badLines: number;
};
export declare function readSessionLog(file: string): CanonicalLogRead;
export declare function readSessionLogAsync(file: string): Promise<CanonicalLogRead>;
/**
 * List DSH session log files sorted ascending by mtime.
 * Supports `session.v4.jsonl.zstd` as well as forward-compatible `session.v5.jsonl.zstd` / `.jsonl`.
 */
export declare function listSessionLogs(root: string): HarnessLogDescriptor[];
