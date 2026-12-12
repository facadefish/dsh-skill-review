import fs from 'node:fs';
export declare function ensureDirSync(dir: string): void;
export declare function ensureDir(dir: string): void;
export declare function exists(target: string): boolean;
export declare function readJson<T = unknown>(file: string, fallback: T): {
    ok: boolean;
    value: T;
    error: string | null;
};
export declare function writeJsonAtomic(file: string, value: unknown): Promise<void>;
export declare function appendLine(file: string, line: string): Promise<void>;
export declare function readLines(file: string): Promise<{
    ok: boolean;
    lines: string[];
    error: string | null;
}>;
export declare function readdirSafe(dir: string): Promise<fs.Dirent[]>;
