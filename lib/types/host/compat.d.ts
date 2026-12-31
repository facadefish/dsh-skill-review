/**
 * Host capability & release line probing (DSH 0.2.2, 0.2.3, 0.3 & 0.4).
 * Reports observable host facts without guessing version lines from capabilities.
 */
export declare const COMPAT_SCHEMA = 2;
export type HostReleaseLine = '0.2.2' | '0.2.3' | '0.3' | '0.4' | 'other' | null;
export declare function readHostRelease(clientModules: {
    graph?: () => any;
} | null | undefined): string | null;
export declare function lineOf(release: string | null | undefined): HostReleaseLine;
export interface HostDescription {
    release: string | null;
    line: HostReleaseLine;
    lineSource: 'release' | 'unknown';
    capabilities: Record<string, boolean>;
    unavailable: string[];
    skillsChange: boolean | null;
    compatSchema: number;
}
export declare function describeHost(services?: {
    skillsService?: any;
    clientModules?: any;
    webServer?: any;
    workspaceChanges?: any;
    tokenMeter?: any;
    toolsService?: any;
    skillsChange?: boolean | null;
}): HostDescription;
