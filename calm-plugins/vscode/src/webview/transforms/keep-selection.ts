import type { Node, Edge } from 'reactflow';
import { pathOf } from './node-instances';

/**
 * `next` with what is selected in `previous`. A reload builds new objects, which React Flow draws as
 * not selected. A drawing is found by its path of CALM ids, because its own id can change.
 */
export function keepSelectedNodes(next: Node[], previous: Node[]): Node[] {
    const placesOf = (nodes: Node[]) => {
        const byId = new Map(nodes.map((n) => [n.id, n]));
        return (n: Node) => pathOf(n, byId);
    };
    const before = placesOf(previous);
    const selected = new Set(previous.filter((n) => n.selected).map(before));
    const after = placesOf(next);
    return next.map((n) => (selected.has(after(n)) ? { ...n, selected: true } : n));
}

export function keepSelectedEdges(next: Edge[], previous: Edge[]): Edge[] {
    const selected = new Set(previous.filter((e) => e.selected).map((e) => e.id));
    return next.map((e) => (selected.has(e.id) ? { ...e, selected: true } : e));
}
