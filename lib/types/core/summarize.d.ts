import type { RatioValue, SkillInstance } from '../schema/telemetry.ts';
export declare function ratio(numerator: number, denominator: number): RatioValue | null;
export declare function num(value: unknown): string;
export declare const UNAVAILABLE = "\u4E0D\u53EF\u83B7\u5F97";
export declare const UNOBSERVABLE = "\u4E0D\u53EF\u89C2\u5BDF";
export declare const NOT_CAPTURED = "\u5F53\u65F6\u672A\u91C7\u96C6";
export declare function captureNotice(captured: boolean): string | null;
export declare function overviewSummary(m: {
    sessions?: number;
    skills?: number;
    triggers?: number;
    loads?: number;
    failures?: number;
}): string;
export declare function profileSummary(p: {
    exposures?: number;
    sessions?: number;
    loads?: number;
    failures?: number;
}): string;
export declare function sessionSummary(s: {
    turns?: number;
    skills?: number;
    loads?: number;
    failures?: number;
}): string;
export declare function instanceSentences(instance: Partial<SkillInstance> | null | undefined): string[];
