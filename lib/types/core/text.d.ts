import type { SkillResourceBase } from '../schema/telemetry.js';
export declare function sha256(text: string): string;
/** Concatenate all text blocks from `message.content[]`. */
export declare function textOf(message: unknown): string;
/** Collapse whitespace into a bounded single-line excerpt. */
export declare function excerpt(text: unknown, limit?: number): string;
export interface ExtractedSkillContent {
    readonly body: string;
    readonly chars: number;
    readonly hash: string;
    readonly resourceBase: SkillResourceBase | null;
    readonly version: string | null;
}
/**
 * Extract skill instructions body, content hash, resource base and frontmatter version
 * from a rendered skill result or invocation message.
 */
export declare function extractContent(text: unknown): ExtractedSkillContent;
export declare function resourceBaseOf(resourcesText: string, fullText?: string): SkillResourceBase | null;
export declare function versionOf(body: unknown): string | null;
