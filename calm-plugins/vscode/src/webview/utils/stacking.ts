import type { Edge, Node } from 'reactflow';

/**
 * React Flow draws a node above a line of the same `zIndex`, so a container takes the clicks of the lines over it.
 * For drawing only: containers go below the lines, by depth, and other nodes above them. React Flow must not raise a
 * selected node (`elevateNodesOnSelect`), which would put a selected container over its lines.
 */
export function stackForClicks(nodes: Node[], edges: Edge[]): { nodes: Node[]; edges: Edge[] } {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const depthOf = (node: Node): number => {
        const parent = node.parentId ? byId.get(node.parentId) : undefined;
        return parent ? depthOf(parent) + 1 : 0;
    };
    const edgeLevel = 1 + nodes.reduce((max, n) => (n.type === 'container' ? Math.max(max, depthOf(n)) : max), -1);
    return {
        nodes: nodes.map((n) => ({
            ...n,
            zIndex: n.type === 'container' ? depthOf(n) : edgeLevel + (n.selected ? 2 : 1),
        })),
        edges: edges.map((e) => ({ ...e, zIndex: edgeLevel })),
    };
}
