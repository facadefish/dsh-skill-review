import fs from 'node:fs';
export interface AdoptDataDirResult {
    readonly dataDir: string;
    readonly migrated: boolean;
    readonly legacyDir: string | null;
    readonly warning: string | null;
}
/**
 * One-time safe adoption of legacy `<dshHome>/skill-insight` into `<dshHome>/skill-review`.
 * Never deletes the legacy directory; falls back to legacy on copy error.
 */
export declare function adoptLegacyDataDir(options?: {
    dataDir?: string;
    dshHome?: string;
    fsImpl?: typeof fs;
}): AdoptDataDirResult;
