export declare const ZSTD_MAGIC = 4247762216;
export interface ZstdFrameRange {
    readonly start: number;
    readonly end: number;
}
export interface ZstdFrameScan {
    readonly frames: ZstdFrameRange[];
    readonly tornStart?: number;
}
/**
 * Structurally scan all complete Zstandard frames in a concatenated buffer
 * without decompressing block payloads.
 */
export declare function scanZstdFrames(buffer: Buffer, maxFrames?: number): ZstdFrameScan;
export interface DecodedZstdResult {
    readonly text: string;
    readonly frames: number;
    readonly failedFrames: number;
    readonly tornRecovered: boolean;
}
/** Synchronous structural multi-frame decode. */
export declare function decodeZstdFrames(buf: Buffer): DecodedZstdResult;
/**
 * Fast asynchronous structural multi-frame decode.
 * Uses a single streaming ZSTD_DCtx pass across all complete concatenated frames
 * (~10x faster on large 20k-frame logs) with per-frame fallback on corrupt frames.
 */
export declare function decodeZstdFramesAsync(buf: Buffer): Promise<DecodedZstdResult>;
/**
 * Memory-bounded streaming multi-frame zstd line decoder.
 * Emits lines incrementally without allocating a single 100MB+ decompressed string.
 */
export declare function streamZstdLinesAsync(buf: Buffer, onLine: (line: string) => void): Promise<{
    frames: number;
    failedFrames: number;
    tornRecovered: boolean;
}>;
