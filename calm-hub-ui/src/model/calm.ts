import {
    CalmArchitectureSchema,
    CalmPatternSchema,
    CalmFlowSchema,
    CalmAdrMetaSchema,
} from '@finos/calm-models/types';

export type Namespace = string;
export type PatternID = string;
export type Pattern = CalmPatternSchema;
export type Architecture = CalmArchitectureSchema;
export type ArchitectureID = string;
export type FlowID = string;
export type AdrID = string;
export type Flow = CalmFlowSchema;
export type Version = string;
export type Revision = string;
export type Adr = CalmAdrMetaSchema;
export type CalmType = 'Architectures' | 'Patterns' | 'Flows' | 'ADRs' | 'Standards';

/**
 * Summary returned from the API for namespace-scoped resources.
 */
/** Who created and last updated a stored resource or version, and when (#3912). Each field can be missing. */
export interface WriteStamps {
    creationDateTime?: string;
    createdBy?: string;
    updateDateTime?: string;
    updatedBy?: string;
}

export interface ResourceSummary extends WriteStamps {
    /** `true` for an archived item in a list that asked for archived items. Absent otherwise (#2856). */
    archived?: boolean;
    id: string;
    name: string;
    description: string;
    customId?: string;
    /**
     * Number of stored versions, present for the version-map resource types
     * (architectures, patterns, flows, standards). Absent for resources that don't
     * carry a version map.
     */
    versionCount?: number;
}

/**
 * A mapping from a human-readable custom ID (slug) to a numeric resource ID.
 */
export interface ResourceMapping {
    namespace: string;
    customId: string;
    resourceType: string;
    id: string;
    /** Absent in GitHub mode, where mappings have no numeric id. */
    numericId?: number;
}

/**
 * Returns true when the given identifier is a human-readable slug
 * rather than a legacy numeric ID.
 */
export function isSlug(id: string): boolean {
    return !/^\d+$/.test(id);
}

/**
 * Summary returned from the API for ADR resources (title + status instead of name + description).
 */
export interface AdrSummary extends WriteStamps {
    archived?: boolean;
    id: number;
    title: string;
    status: string;
}

export interface BreadcrumbItem {
    namespace: string;
    type: 'architectures' | 'patterns';
    id: string;
    version: string;
    /** Human-readable display name; falls back to id when absent. */
    name?: string;
}

export type Data =
    | {
        id: string;
        version: string;
        name: Namespace;
        data: Architecture | undefined;
        calmType: 'Architectures';
    }
    | {
        id: string;
        version: string;
        name: Namespace;
        data: Pattern | undefined;
        calmType: 'Patterns';
    }
    | {
        id: string;
        version: string;
        name: Namespace;
        data: Flow | undefined;
        calmType: 'Flows';
    }
    | {
        id: string;
        version: string;
        name: Namespace;
        data: Adr | undefined;
        calmType: 'ADRs';
    }
    | {
        id: string;
        version: string;
        name: Namespace;
        data: unknown;
        calmType: 'Standards';
    };
