import {
    type AdrDiffResult,
    type ControlDiffResult,
    diffArchitectures,
    diffPatterns,
    diffTimelineAdjacent,
    diffTimelineMoments,
    type ArchitectureResolver,
    type FlowDiffResult,
    type MetadataDiffResult,
    type MomentDiff,
    type NodesAndRelationshipsDiffResult,
    type ObligationChange,
    type PresentationChanges,
    type TimelineInput,
} from '@finos/calm-models/diff';
import type { CalmArchitectureSchema, CalmNodeSchema, CalmRelationshipSchema } from '@finos/calm-models/types';
import { initLogger } from '../../logger.js';

export type DiffOutputFormat = 'json' | 'summary';

export type DiffDocumentType = 'architecture' | 'pattern';

export interface DiffRunResult {
    diff: DiffResult;
    formatted: string;
    hasChanges: boolean;
}

type DiffResult = NodesAndRelationshipsDiffResult & Partial<AdrDiffResult & ControlDiffResult & MetadataDiffResult & FlowDiffResult>
    & { presentationChanges?: PresentationChanges };

interface ArchitectureLevelChangeCounts {
    adrs: { added: number; removed: number; unchanged: number };
    controls: { added: number; removed: number; modified: number };
    metadata: { added: number; removed: number; modified: number };
}

function architectureLevelChangeCounts(diff: DiffResult): ArchitectureLevelChangeCounts {
    const adrItems = diff.adrDiffItems ?? [];
    return {
        adrs: {
            added: adrItems.filter((item) => item.changeType === 'added').length,
            removed: adrItems.filter((item) => item.changeType === 'removed').length,
            unchanged: adrItems.filter((item) => item.changeType === 'unchanged').length,
        },
        controls: {
            added: Object.keys(diff.controlItemsAdded ?? {}).length,
            removed: Object.keys(diff.controlItemsRemoved ?? {}).length,
            modified: Object.keys(diff.controlItemsModified ?? {}).length,
        },
        metadata: {
            added: diff.metadataObjectsAdded?.length ?? 0,
            removed: diff.metadataObjectsRemoved?.length ?? 0,
            modified: diff.metadataObjectsModified?.length ?? 0,
        },
    };
}

export interface HasChangesOptions {
    /** Count layout and style changes, which are not model changes. */
    includeLayout?: boolean;
}

export function hasChanges(diff: DiffResult, options: HasChangesOptions = {}): boolean {
    const counts = architectureLevelChangeCounts(diff);
    return (
        (!!options.includeLayout && diff.presentationChanges !== undefined) ||
        diff.nodesAdded.length > 0 ||
        diff.nodesRemoved.length > 0 ||
        diff.nodesModified.length > 0 ||
        diff.nodesRenamed.length > 0 ||
        diff.edgesAdded.length > 0 ||
        diff.edgesRemoved.length > 0 ||
        diff.edgesModified.length > 0 ||
        diff.edgesRenamed.length > 0 ||
        (diff.flowsAdded?.length ?? 0) > 0 ||
        (diff.flowsRemoved?.length ?? 0) > 0 ||
        (diff.flowsModified?.length ?? 0) > 0 ||
        (diff.invalidItems?.flows?.length ?? 0) > 0 ||
        counts.adrs.added > 0 ||
        counts.adrs.removed > 0 ||
        counts.controls.added > 0 ||
        counts.controls.removed > 0 ||
        counts.controls.modified > 0 ||
        counts.metadata.added > 0 ||
        counts.metadata.removed > 0 ||
        counts.metadata.modified > 0 ||
        (diff.invalidItems?.nodes.length ?? 0) > 0 ||
        (diff.invalidItems?.relationships.length ?? 0) > 0 ||
        (diff.undiffableItems?.nodes.length ?? 0) > 0 ||
        (diff.undiffableItems?.relationships.length ?? 0) > 0 ||
        (diff.obligationChanged?.nodes.length ?? 0) > 0 ||
        (diff.obligationChanged?.relationships.length ?? 0) > 0 ||
        diff.minItemsChanged?.nodes !== undefined ||
        diff.minItemsChanged?.relationships !== undefined
    );
}

/**
 * Label for a node/relationship in the summary view. Falls back to a content
 * hint for pattern items that have no pinned `unique-id`, so they don't render
 * as `undefined`.
 */
function nodeLabel(node: CalmNodeSchema): string {
    const item = node as Record<string, unknown>;
    if (typeof item['unique-id'] === 'string') return item['unique-id'];
    const detail = [item['node-type'], item['name']].filter((v) => typeof v === 'string').join(' ');
    return detail ? `(unpinned ${detail})` : '(unpinned node)';
}

function edgeLabel(edge: CalmRelationshipSchema): string {
    const item = edge as Record<string, unknown>;
    return typeof item['unique-id'] === 'string' ? item['unique-id'] : '(unpinned relationship)';
}

type Identified = { 'unique-id'?: string };

/**
 * A pattern item whose obligation changed is a modification. One that is also
 * modified or renamed keeps its one line, with the obligation change added.
 */
function obligationLabels<T extends Identified>(
    changes: ObligationChange<T>[],
    modified: { updated: T }[],
    renamed: { newId: string }[],
) {
    const byId = new Map(changes.map((c) => [c.item['unique-id'], c]));
    const suffix = (id: string | undefined) => {
        const change = byId.get(id);
        return change ? ` (${change.from} -> ${change.to})` : '';
    };
    const listed = new Set<string | undefined>([...modified.map((m) => m.updated['unique-id']), ...renamed.map((r) => r.newId)]);
    const only = changes.filter((c) => !listed.has(c.item['unique-id']));
    return { suffix, only };
}

export function formatDiff(
    diff: DiffResult,
    format: DiffOutputFormat,
    documentType: DiffDocumentType = 'architecture',
): string {
    if (format === 'json') {
        return JSON.stringify(diff, null, 2);
    }
    const invalidNodes = diff.invalidItems?.nodes.length ?? 0;
    const invalidEdges = diff.invalidItems?.relationships.length ?? 0;
    const invalidFlows = diff.invalidItems?.flows?.length ?? 0;
    const undiffableNodes = diff.undiffableItems?.nodes.length ?? 0;
    const undiffableEdges = diff.undiffableItems?.relationships.length ?? 0;
    const nodeObligations = obligationLabels(diff.obligationChanged?.nodes ?? [], diff.nodesModified, diff.nodesRenamed);
    const edgeObligations = obligationLabels(diff.obligationChanged?.relationships ?? [], diff.edgesModified, diff.edgesRenamed);
    const nodesModified = diff.nodesModified.length + nodeObligations.only.length;
    const edgesModified = diff.edgesModified.length + edgeObligations.only.length;
    const counts = architectureLevelChangeCounts(diff);
    const title = `CALM ${documentType} diff`;
    const lines = [
        title,
        '-'.repeat(title.length),
        'Key: + added  - removed  ~ modified  ↔ renamed  = unchanged',
        `Nodes:         +${diff.nodesAdded.length}  -${diff.nodesRemoved.length}  ~${nodesModified}  ↔${diff.nodesRenamed.length}  =${diff.nodesSame.length}`,
        `Relationships: +${diff.edgesAdded.length}  -${diff.edgesRemoved.length}  ~${edgesModified}  ↔${diff.edgesRenamed.length}  =${diff.edgesSame.length}`,
    ];
    const minItems = diff.minItemsChanged;
    if (minItems?.nodes) lines.push(`Nodes minItems:         ${minItems.nodes.from} -> ${minItems.nodes.to}`);
    if (minItems?.relationships) lines.push(`Relationships minItems: ${minItems.relationships.from} -> ${minItems.relationships.to}`);
    const flows = {
        added: diff.flowsAdded?.length ?? 0,
        removed: diff.flowsRemoved?.length ?? 0,
        modified: diff.flowsModified?.length ?? 0,
        same: diff.flowsSame?.length ?? 0,
    };
    if (flows.added + flows.removed + flows.modified + flows.same > 0) {
        lines.push(`Flows:         +${flows.added}  -${flows.removed}  ~${flows.modified}  =${flows.same}`);
    }
    if (counts.adrs.added + counts.adrs.removed > 0) {
        lines.push(`ADRs:          +${counts.adrs.added}  -${counts.adrs.removed}  =${counts.adrs.unchanged}`);
    }
    if (counts.controls.added + counts.controls.removed + counts.controls.modified > 0) {
        lines.push(`Controls:      +${counts.controls.added}  -${counts.controls.removed}  ~${counts.controls.modified}`);
    }
    if (counts.metadata.added + counts.metadata.removed + counts.metadata.modified > 0) {
        lines.push(`Metadata:      +${counts.metadata.added}  -${counts.metadata.removed}  ~${counts.metadata.modified}`);
    }
    if (invalidNodes + invalidEdges + invalidFlows > 0) {
        lines.push(`Invalid items: ${invalidNodes} node(s) + ${invalidEdges} relationship(s)${invalidFlows > 0 ? ` + ${invalidFlows} flow(s)` : ''} skipped (missing unique-id)`);
    }
    if (undiffableNodes + undiffableEdges > 0) {
        lines.push(`Undiffable items: ${undiffableNodes} node(s) + ${undiffableEdges} relationship(s) (no constrained unique-id to diff by)`);
    }
    const presentation = diff.presentationChanges;
    if (presentation?.layout) lines.push('Layout:        changed');
    const styled = presentation?.styles;
    if (styled && styled.nodes.length + styled.relationships.length > 0) {
        lines.push(`Styles:        ~${styled.nodes.length} node(s)  ~${styled.relationships.length} relationship(s)`);
    }
    lines.push('');
    const list = (label: string, ids: string[]) => {
        if (ids.length === 0) return;
        lines.push(label);
        for (const id of ids) lines.push(`  - ${id}`);
        lines.push('');
    };
    list('Nodes added:', diff.nodesAdded.map(nodeLabel));
    list('Nodes removed:', diff.nodesRemoved.map(nodeLabel));
    list('Nodes modified:', [
        ...diff.nodesModified.map((n) => nodeLabel(n.original) + nodeObligations.suffix(n.updated['unique-id'])),
        ...nodeObligations.only.map((c) => nodeLabel(c.item) + nodeObligations.suffix(c.item['unique-id'])),
    ]);
    list('Nodes renamed:', diff.nodesRenamed.map((r) => `${r.oldId} -> ${r.newId}${nodeObligations.suffix(r.newId)}`));
    list('Relationships added:', diff.edgesAdded.map(edgeLabel));
    list('Relationships removed:', diff.edgesRemoved.map(edgeLabel));
    list('Relationships modified:', [
        ...diff.edgesModified.map((e) => edgeLabel(e.original) + edgeObligations.suffix(e.updated['unique-id'])),
        ...edgeObligations.only.map((c) => edgeLabel(c.item) + edgeObligations.suffix(c.item['unique-id'])),
    ]);
    list('Relationships renamed:', diff.edgesRenamed.map((r) => `${r.oldId} -> ${r.newId}${edgeObligations.suffix(r.newId)}`));
    list('Flows added:', diff.flowsAdded?.map((flow) => flow['unique-id']) ?? []);
    list('Flows removed:', diff.flowsRemoved?.map((flow) => flow['unique-id']) ?? []);
    list('Flows modified:', diff.flowsModified?.map((flow) => flow.original['unique-id']) ?? []);
    const adrItems = diff.adrDiffItems ?? [];
    list('ADRs added:', adrItems.filter((item) => item.changeType === 'added').map((item) => item.content));
    list('ADRs removed:', adrItems.filter((item) => item.changeType === 'removed').map((item) => item.content));
    list('Controls added:', Object.keys(diff.controlItemsAdded ?? {}));
    list('Controls removed:', Object.keys(diff.controlItemsRemoved ?? {}));
    list('Controls modified:', Object.keys(diff.controlItemsModified ?? {}));
    list('Node styles changed:', styled?.nodes ?? []);
    list('Relationship styles changed:', styled?.relationships ?? []);
    return lines.join('\n');
}

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function looksLikePattern(doc: Record<string, unknown>): boolean {
    const hasNodeOrRelProps = (schema: Record<string, unknown>): boolean => {
        const props = isObject(schema['properties']) ? schema['properties'] : undefined;
        return !!props && (isObject(props['nodes']) || isObject(props['relationships']));
    };
    if (hasNodeOrRelProps(doc)) return true;
    return Array.isArray(doc['allOf'])
        && doc['allOf'].some((sub) => isObject(sub) && hasNodeOrRelProps(sub));
}

/**
 * Classifies a document as an architecture instance (top-level
 * `nodes`/`relationships` arrays) or a pattern (a JSON Schema describing those
 * arrays under `properties`/`allOf`). Returns `null` when the input clearly
 * matches neither shape, leaving the decision to the caller.
 */
export function tryDetectDocumentType(doc: Record<string, unknown>): DiffDocumentType | null {
    if (Array.isArray(doc['nodes']) || Array.isArray(doc['relationships'])) {
        return 'architecture';
    }
    if (looksLikePattern(doc)) {
        return 'pattern';
    }
    return null;
}

/**
 * Like {@link tryDetectDocumentType} but throws when the input matches neither
 * shape, so malformed input is surfaced rather than silently diffed to an empty
 * result.
 */
export function detectDocumentType(doc: Record<string, unknown>): DiffDocumentType {
    const detected = tryDetectDocumentType(doc);
    if (detected) {
        return detected;
    }
    throw new Error(
        'Could not determine the CALM document type: expected an architecture ' +
            '(top-level nodes/relationships arrays) or a pattern (a JSON Schema ' +
            'describing them). Pass --type architecture|pattern to specify it explicitly.',
    );
}

export interface TimelineDiffRunOptions {
    /** Diff only this single pair instead of all adjacent pairs. */
    fromMomentId?: string;
    toMomentId?: string;
    verbose?: boolean;
}

export interface TimelineDiffRunResult {
    /** Ordered diffs: one per adjacent pair, or a single entry for an explicit pair. */
    diffs: MomentDiff[];
}

export interface DiffDocumentsOptions {
    format?: DiffOutputFormat;
    verbose?: boolean;
    /** Override automatic architecture/pattern detection. */
    documentType?: DiffDocumentType;
    /** Names used for the two documents in messages (e.g. file paths). */
    labels?: [string, string];
    /** Make layout and style changes count in `hasChanges`. */
    includeLayout?: boolean;
}

export function diffDocuments(
    docA: Record<string, unknown>,
    docB: Record<string, unknown>,
    options: DiffDocumentsOptions = {},
): DiffRunResult {
    const logger = initLogger(!!options.verbose, 'calm-diff');
    const format = options.format ?? 'json';
    const [labelA, labelB] = options.labels ?? ['document A', 'document B'];

    let documentType: DiffDocumentType;
    if (options.documentType) {
        documentType = options.documentType;
        for (const [label, doc] of [[labelA, docA], [labelB, docB]] as const) {
            const detected = tryDetectDocumentType(doc);
            if (detected && detected !== documentType) {
                throw new Error(
                    `--type was set to '${documentType}', but ${label} matches '${detected}'. ` +
                        'Remove --type to auto-detect, or pass inputs of the forced type.',
                );
            }
        }
    } else {
        const typeA = detectDocumentType(docA);
        const typeB = detectDocumentType(docB);
        if (typeA !== typeB) {
            throw new Error(
                `Cannot diff mismatched document types: ${typeA} vs ${typeB}. Both inputs must be the ` +
                    'same CALM document type; pass --type to override detection.',
            );
        }
        documentType = typeA;
    }

    const diff = documentType === 'pattern'
        ? diffPatterns(docA, docB)
        : diffArchitectures(docA as CalmArchitectureSchema, docB as CalmArchitectureSchema);

    const invalidNodeCount = diff.invalidItems?.nodes.length ?? 0;
    const invalidEdgeCount = diff.invalidItems?.relationships.length ?? 0;
    const invalidFlowCount = diff.invalidItems?.flows?.length ?? 0;
    if (invalidNodeCount + invalidEdgeCount + invalidFlowCount > 0) {
        logger.warn(
            `Skipped ${invalidNodeCount} node(s) and ${invalidEdgeCount} relationship(s)${invalidFlowCount > 0 ? ` and ${invalidFlowCount} flow(s)` : ''} ` +
                'because they were missing a unique-id. These items are reported under ' +
                'invalidItems and contribute to hasChanges so --exit-code does not pass on them silently.',
        );
    }
    const undiffableNodeCount = diff.undiffableItems?.nodes.length ?? 0;
    const undiffableEdgeCount = diff.undiffableItems?.relationships.length ?? 0;
    if (undiffableNodeCount + undiffableEdgeCount > 0) {
        logger.warn(
            `Could not diff ${undiffableNodeCount} node(s) and ${undiffableEdgeCount} relationship(s) ` +
                'because they constrain no comparable content (e.g. an unconstrained unique-id). ' +
                'These items are reported under undiffableItems and contribute to hasChanges so ' +
                '--exit-code does not pass on them silently.',
        );
    }

    const formatted = formatDiff(diff, format, documentType);
    return { diff, formatted, hasChanges: hasChanges(diff, { includeLayout: options.includeLayout }) };
}

export async function diffTimeline(
    timeline: TimelineInput,
    resolver: ArchitectureResolver,
    options: TimelineDiffRunOptions = {},
): Promise<TimelineDiffRunResult> {
    if (options.fromMomentId || options.toMomentId) {
        if (!options.fromMomentId || !options.toMomentId) {
            throw new Error('Both fromMomentId and toMomentId must be supplied to diff a specific pair.');
        }
        const diff = await diffTimelineMoments(timeline, options.fromMomentId, options.toMomentId, resolver);
        return { diffs: [diff] };
    }
    const diffs = await diffTimelineAdjacent(timeline, resolver);
    return { diffs };
}
