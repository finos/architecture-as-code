import type {
    CalmControlDetailSchema,
    CalmControlsSchema,
    CalmFlowSchema,
    CalmNodeSchema,
    CalmRelationshipSchema,
} from '../types/index.js';

export interface NodeChange {
    original: CalmNodeSchema;
    updated: CalmNodeSchema;
}

export interface RelationshipChange {
    original: CalmRelationshipSchema;
    updated: CalmRelationshipSchema;
}

export interface FlowChange {
    original: CalmFlowSchema;
    updated: CalmFlowSchema;
}

export interface RenameMapping {
    oldId: string;
    newId: string;
    node: CalmNodeSchema;
}

export interface RelationshipRenameMapping {
    oldId: string;
    newId: string;
    relationship: CalmRelationshipSchema;
}

/**
 * Items that were skipped because they lacked a `unique-id`.
 * Surfaced so consumers can flag invalid input rather than silently
 * dropping it from the diff (which would otherwise produce a false
 * "no changes" result).
 */
export interface InvalidDiffItems {
    nodes: unknown[];
    relationships: unknown[];
    flows?: unknown[];
}

/**
 * Pattern items that are legitimate but cannot be diffed: they declare a
 * `unique-id` that is present but not pinned with a `const`, so there's nothing
 * concrete to match on. Unlike {@link InvalidDiffItems} these are not invalid
 * input — a pattern needn't pin every id — but with no content to match they're
 * surfaced (and counted toward `hasChanges`) rather than silently dropped.
 * Items that declare no `unique-id` at all (bare `$ref`s, decision wrappers) are
 * skipped entirely and never reported here.
 */
export interface UndiffableDiffItems {
    nodes: unknown[];
    relationships: unknown[];
}

/**
 * What a pattern asks of an architecture for one item, strongest first:
 * - `required`: a `prefixItems` entry that `minItems` counts. The architecture must have it.
 * - `alternative`: one option of a `oneOf`/`anyOf` entry. The architecture can use another option.
 * - `optional-beyond-minimum`: a `prefixItems` entry that `minItems` does not count.
 *   The architecture can omit it, but only together with each entry after it.
 * - `catalogue`: one option of `items`. The architecture can omit it.
 */
export type PatternObligation = 'required' | 'alternative' | 'optional-beyond-minimum' | 'catalogue';

/** A pattern without `minItems` counts as 0. */
export interface MinItemsChange {
    from: number;
    to: number;
}

export interface MinItemsChanged {
    nodes?: MinItemsChange;
    relationships?: MinItemsChange;
}

export interface ObligationChange<T> {
    item: T;
    from: PatternObligation;
    to: PatternObligation;
}

/**
 * Pattern items that both versions declare, at a different obligation. An item
 * can also be in a `Modified` bucket when its content changed too.
 */
export interface ObligationChangedItems {
    nodes: ObligationChange<CalmNodeSchema>[];
    relationships: ObligationChange<CalmRelationshipSchema>[];
}

export type ChangeType = 'added' | 'removed' | 'unchanged';

export interface StringDiffItem {
    content: string;
    changeType: ChangeType;
}

type AdrDiffItem = StringDiffItem;

interface ControlItemDetailsDiffItem {
    content: CalmControlDetailSchema;
    changeType: ChangeType;
}

export interface ControlItemDiffResult {
    descriptionDiff: StringDiffItem[];
    requirementsDiff: ControlItemDetailsDiffItem[];
}

export type MetadataFieldChangeType = 'added' | 'removed' | 'modified';

export type MetadataItemDiffResult = Record<string, {
    changeType: MetadataFieldChangeType;
    oldValue: unknown;
    newValue: unknown;
}>;

export interface NodesAndRelationshipsDiffResult {
    nodesAdded: CalmNodeSchema[];
    nodesRemoved: CalmNodeSchema[];
    nodesModified: NodeChange[];
    nodesSame: CalmNodeSchema[];
    nodesRenamed: RenameMapping[];

    edgesAdded: CalmRelationshipSchema[];
    edgesRemoved: CalmRelationshipSchema[];
    edgesModified: RelationshipChange[];
    edgesSame: CalmRelationshipSchema[];
    edgesRenamed: RelationshipRenameMapping[];

    invalidItems?: InvalidDiffItems;
    undiffableItems?: UndiffableDiffItems;
    obligationChanged?: ObligationChangedItems;
    minItemsChanged?: MinItemsChanged;
}

/**
 * Represents the result of diffing two lists of ADRs, including which ADRs were added, removed, or unchanged.
 */
export interface AdrDiffResult {
    adrDiffItems: AdrDiffItem[];
}

/**
 * Represents the result of diffing two CALM Controls schema objects.
 */
export interface ControlDiffResult {
    controlItemsAdded: CalmControlsSchema;
    controlItemsRemoved: CalmControlsSchema;
    controlItemsUnchanged: CalmControlsSchema;
    controlItemsModified: { [controlId: string]: ControlItemDiffResult };
}

/**
 * Represents the result of diffing two CALM flow arrays.
 */
export interface FlowDiffResult {
    flowsAdded: CalmFlowSchema[];
    flowsRemoved: CalmFlowSchema[];
    flowsModified: FlowChange[];
    flowsSame: CalmFlowSchema[];
    invalidItems?: InvalidDiffItems;
}

/**
 * Represents the result of diffing two CALM Metadata Schema objects.
 */
export interface MetadataDiffResult {
    metadataObjectsAdded: Record<string, unknown>[];
    metadataObjectsRemoved: Record<string, unknown>[];
    metadataObjectsUnchanged: Record<string, unknown>[];
    metadataObjectsModified: MetadataItemDiffResult[];
}

/**
 * Represents the result of diffing two CALM architecture instances: includes nodes, relationships, flows, ADRs, controls and metadata.
 */
export type ArchitectureDiffResult = NodesAndRelationshipsDiffResult & AdrDiffResult & ControlDiffResult & FlowDiffResult & MetadataDiffResult & {
    /** Set only when the layout or a style changed. These are not model changes. */
    presentationChanges?: PresentationChanges;
};

export interface PresentationChanges {
    layout: boolean;
    /** IDs of items in both documents whose style changed. */
    styles: { nodes: string[]; relationships: string[] };
}
