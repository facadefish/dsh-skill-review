import type { BlankRange, CatalogSnapshot, CompactionRecord, RatioValue, SkillInstance, TimelineEvent, TodoSnapshot, TurnSpan, WorkspaceChangeRecord } from '../schema/telemetry.ts';
export declare function joinSkillPath(dir: string | null | undefined): string | null;
export interface InstanceCountBreakdown {
    readonly loads: number;
    readonly userLoads: number;
    readonly completed: number;
    readonly failures: number;
    readonly duplicates: number;
    readonly outsideCatalogLoads: number;
}
/** Single source of truth for invocation classification counts. */
export declare function countInstances(instances?: readonly SkillInstance[]): InstanceCountBreakdown;
export declare function failureRate(instances: readonly SkillInstance[]): RatioValue | null;
export interface BuildInstancesInput {
    loads: Array<Record<string, any>>;
    results: Array<Record<string, any>>;
    invocations: Array<Record<string, any>>;
    plans: Array<{
        seq: number;
        time: number | null;
        turn: number | null;
        active: boolean;
    }>;
    todoWrites: Array<{
        seq: number;
        time: number | null;
        turn: number | null;
        todos: TodoSnapshot[];
    }>;
    assistant: Array<{
        seq: number;
        time: number | null;
        turn: number | null;
        step: number | null;
        text: string;
    }>;
    users: Array<{
        seq: number;
        time: number | null;
        turn: number | null;
        step: number | null;
        text: string;
    }>;
    workspace: WorkspaceChangeRecord[];
    turns: Map<number, TurnSpan & {
        steps?: number;
        skills?: string[];
    }>;
    compactions: CompactionRecord[];
    toolCalls: Array<{
        seq: number;
        time: number | null;
        turn: number | null;
        step: number | null;
        name: string;
    }>;
    catalogs?: CatalogSnapshot[];
}
export declare function buildInstances(input: BuildInstancesInput): SkillInstance[];
export declare function blankRanges(turns: readonly TurnSpan[], instances: readonly SkillInstance[]): BlankRange[];
export declare function buildTimeline(input: {
    catalogs: readonly CatalogSnapshot[];
    invocations: readonly Array<Record<string, any>>[number][];
    loads: readonly Array<Record<string, any>>[number][];
    results: readonly Array<Record<string, any>>[number][];
    compactions: readonly CompactionRecord[];
    workspace: readonly WorkspaceChangeRecord[];
    instances: readonly SkillInstance[];
}): TimelineEvent[];
