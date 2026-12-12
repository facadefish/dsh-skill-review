import { slimRecord } from '../../core/record.js';
export interface WorkerDecodeRequest {
    readonly taskId: number;
    readonly jobs: Array<{
        readonly id: string;
        readonly file: string;
        readonly mtimeMs: number;
        readonly sizeBytes: number;
    }>;
}
export interface WorkerDecodeItemResult {
    readonly id: string;
    readonly record: ReturnType<typeof slimRecord>;
    readonly error: string | null;
    readonly frames: number;
    readonly failedFrames: number;
    readonly badLines: number;
}
