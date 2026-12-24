import type { Edge, Node } from 'reactflow';
import { calmIdOf } from '../transforms/node-instances';
import type { ModelGroup, ModelItem } from './model-tree';
import type { ModelElement, ModelKind } from '../../extension/types/messages';

export const modelKey = (group: ModelGroup['id'], id: string) => `${group}:${id}`;

export function parseModelKey(key: string): ModelElement {
    const colon = key.indexOf(':');
    return { kind: key.slice(0, colon) as ModelKind, id: key.slice(colon + 1) };
}

const relIdsOf = (edge: Edge): string[] =>
    [edge.data?.calmRelId ?? edge.id, edge.data?.calmReverseRelId].filter(Boolean);

/** The rows of what is selected on the canvas. */
export function selectedModelKeys(nodes: Node[], edges: Edge[]): string[] {
    return [...new Set([
        ...nodes.filter((n) => n.selected).map((n) => modelKey('nodes', calmIdOf(n))),
        ...edges.filter((e) => e.selected).flatMap((e) => relIdsOf(e).map((id) => modelKey('relationships', id))),
    ])];
}

export type ModelTarget =
    | { kind: 'node'; node: Node }
    | { kind: 'edge'; edge: Edge }
    /** What has no element of its own to select. It is not selected, so that Delete cannot remove it. */
    | { kind: 'highlight'; nodeIds: string[]; edgeIds: string[] };

/** What a row of the Model pane stands for on the canvas. */
export function resolveModelTarget(group: ModelGroup['id'], item: ModelItem, nodes: Node[], edges: Edge[]): ModelTarget | null {
    if (group === 'nodes') {
        const drawings = nodes.filter((n) => calmIdOf(n) === item.id);
        const node = drawings.find((n) => n.selected) ?? drawings[0];
        return node ? { kind: 'node', node } : null;
    }

    const relIds = group === 'relationships' ? [item.id] : item.relationshipIds ?? [];
    const lines = edges.filter((e) => relIdsOf(e).some((id) => relIds.includes(id)));
    // A line can stand for two relationships, and Delete would remove both
    if (group === 'relationships' && lines.length === 1 && !lines[0]!.data?.calmReverseRelId) return { kind: 'edge', edge: lines[0] };

    // A relationship with no line is shown by the nodes at its ends
    const ends = new Set(item.ends ?? []);
    const nodeIds = nodes
        .filter((n) => ends.has(calmIdOf(n)))
        .map((n) => n.id)
        .concat(lines.flatMap((e) => [e.source, e.target]));
    return nodeIds.length ? { kind: 'highlight', nodeIds: [...new Set(nodeIds)], edgeIds: lines.map((e) => e.id) } : null;
}
