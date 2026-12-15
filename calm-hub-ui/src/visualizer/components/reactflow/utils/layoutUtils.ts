import { Node, Edge } from '@xyflow/react';
import dagre from '@dagrejs/dagre';
import { GRAPH_LAYOUT } from './constants';

/**
 * Returns the effective width of a node, preferring an explicitly computed
 * dimension (set when a node is a sized container) over the standard default.
 * This lets nested container nodes be laid out at their true size rather than
 * being treated as a standard 250x100 node.
 */
export function getNodeWidth(node: Node): number {
    return (node.width as number) ?? (node.measured?.width as number) ?? (node.style?.width as number) ?? GRAPH_LAYOUT.NODE_WIDTH;
}

/**
 * Returns the effective height of a node (see {@link getNodeWidth}).
 */
export function getNodeHeight(node: Node): number {
    return (node.height as number) ?? (node.measured?.height as number) ?? (node.style?.height as number) ?? GRAPH_LAYOUT.NODE_HEIGHT;
}

/**
 * Containment depth of a node: how many parents are crossed walking up the
 * `parentId` chain (0 for a top-level node). `byId` must map every id that can
 * appear in a chain. Cycle-safe via the `seen` guard.
 */
function nodeDepth(node: Node, byId: Map<string, Node>): number {
    let d = 0;
    let current: Node | undefined = node;
    const seen = new Set<string>();
    while (current?.parentId && byId.has(current.parentId) && !seen.has(current.id)) {
        seen.add(current.id);
        d++;
        current = byId.get(current.parentId);
    }
    return d;
}

/**
 * Orders container nodes so that the most deeply nested containers come first.
 * Containers must be laid out (and therefore sized) bottom-up: an outer
 * container can only be sized correctly once its inner container children
 * already know their own dimensions.
 */
export function sortContainersDeepestFirst(containers: Node[]): Node[] {
    const byId = new Map(containers.map((c) => [c.id, c]));
    return [...containers].sort((a, b) => nodeDepth(b, byId) - nodeDepth(a, byId));
}

/**
 * Orders nodes so that every parent appears before its children (shallowest
 * depth first). React Flow requires a parent node to precede its child nodes in
 * the array, otherwise nested group children are dropped or mispositioned.
 * Returns a new array; the input is not mutated. Stable for equal depths.
 */
export function sortNodesParentsBeforeChildren(nodes: Node[]): Node[] {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    return [...nodes].sort((a, b) => nodeDepth(a, byId) - nodeDepth(b, byId));
}

/**
 * Calculates the bounding box of child nodes, respecting each child's actual
 * dimensions so that nested container children are fully enclosed.
 */
export function calculateChildBounds(children: Node[]): {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
} {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    children.forEach((child) => {
        minX = Math.min(minX, child.position.x);
        minY = Math.min(minY, child.position.y);
        maxX = Math.max(maxX, child.position.x + getNodeWidth(child));
        maxY = Math.max(maxY, child.position.y + getNodeHeight(child));
    });

    return { minX, minY, maxX, maxY };
}

/**
 * Applies Dagre layout to nodes and edges
 */
export function getLayoutedElements(nodes: Node[], edges: Edge[]): { nodes: Node[]; edges: Edge[] } {
    const dagreGraph = new dagre.graphlib.Graph();
    dagreGraph.setDefaultEdgeLabel(() => ({}));

    dagreGraph.setGraph({
        rankdir: 'LR',
        ranksep: GRAPH_LAYOUT.RANK_SEPARATION,
        nodesep: GRAPH_LAYOUT.NODE_SEPARATION,
        edgesep: GRAPH_LAYOUT.EDGE_SEPARATION,
        marginx: GRAPH_LAYOUT.MARGIN_X,
        marginy: GRAPH_LAYOUT.MARGIN_Y,
        ranker: 'longest-path',
    });

    nodes.forEach((node) => {
        dagreGraph.setNode(node.id, { width: getNodeWidth(node), height: getNodeHeight(node) });
    });

    edges.forEach((edge) => {
        dagreGraph.setEdge(edge.source, edge.target);
    });

    dagre.layout(dagreGraph);

    const layoutedNodes = nodes.map((node) => {
        const nodeWithPosition = dagreGraph.node(node.id);
        return {
            ...node,
            position: {
                x: nodeWithPosition.x - getNodeWidth(node) / 2,
                y: nodeWithPosition.y - getNodeHeight(node) / 2,
            },
        };
    });

    return { nodes: layoutedNodes, edges };
}

/**
 * Creates a top-level layout for nodes including system nodes
 */
export function createTopLevelLayout(
    topLevelNodes: Node[],
    topLevelEdges: Edge[]
): Map<string, { x: number; y: number }> {
    const dagreGraph = new dagre.graphlib.Graph();
    dagreGraph.setDefaultEdgeLabel(() => ({}));
    dagreGraph.setGraph({
        rankdir: 'LR',
        ranksep: GRAPH_LAYOUT.TOP_LEVEL_RANK_SEPARATION,
        nodesep: GRAPH_LAYOUT.TOP_LEVEL_NODE_SEPARATION,
        edgesep: GRAPH_LAYOUT.TOP_LEVEL_EDGE_SEPARATION,
        marginx: GRAPH_LAYOUT.TOP_LEVEL_MARGIN,
        marginy: GRAPH_LAYOUT.TOP_LEVEL_MARGIN,
    });

    topLevelNodes.forEach((node) => {
        dagreGraph.setNode(node.id, { width: getNodeWidth(node), height: getNodeHeight(node) });
    });

    topLevelEdges.forEach((edge) => {
        dagreGraph.setEdge(edge.source, edge.target);
    });

    dagre.layout(dagreGraph);

    const positions = new Map<string, { x: number; y: number }>();
    topLevelNodes.forEach((node) => {
        const nodeWithPosition = dagreGraph.node(node.id);
        positions.set(node.id, {
            x: nodeWithPosition.x - getNodeWidth(node) / 2,
            y: nodeWithPosition.y - getNodeHeight(node) / 2,
        });
    });

    return positions;
}

/**
 * Resizes every container node to hug its children with room for its label on top and the side padding on the other
 * sides, growing or shrinking in any direction as the children move.
 *
 * A ReactFlow child's position is relative to its parent's top-left origin, and
 * a container only changes size by adjusting width/height (its origin stays
 * put). So to keep the top/left padding correct we also shift the container's
 * own origin and compensate the children by the same delta, leaving their
 * on-screen positions unchanged — a positive shift follows children dragged
 * past the top/left edge, a negative shift reclaims slack when they move away.
 * Containers are processed deepest-first so a shifted/resized inner container is
 * reflected when its parent is reflowed (the shift can cascade outward). A container
 * with a child that is being dragged keeps its origin and only grows.
 *
 * Used by both ArchitectureGraph and PatternGraph to reflow groups during and
 * after a drag. Returns a new array; the input nodes are not mutated.
 */
export function reflowContainersToFitChildren(nodes: Node[]): Node[] {
    const top = GRAPH_LAYOUT.SYSTEM_NODE_PADDING;
    const side = GRAPH_LAYOUT.SYSTEM_NODE_SIDE_PADDING;

    // Shallow-clone nodes (and the fields we mutate) so callers' state is untouched.
    const working = nodes.map((n) => ({
        ...n,
        position: { ...n.position },
        style: { ...n.style },
    }));

    // Group children by parent in a single pass so the loop below stays O(n)
    // overall rather than filtering all nodes per container (this runs on every
    // drag frame). The arrays hold the same working-node references, so an inner
    // container's mutations are seen when its parent is reflowed.
    const childrenByParent = new Map<string, Node[]>();
    working.forEach((n) => {
        if (!n.parentId) return;
        const siblings = childrenByParent.get(n.parentId);
        if (siblings) siblings.push(n);
        else childrenByParent.set(n.parentId, [n]);
    });

    const containers = working.filter((n) => childrenByParent.has(n.id));

    sortContainersDeepestFirst(containers).forEach((container) => {
        const children = childrenByParent.get(container.id);
        if (!children || children.length === 0) return;

        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        children.forEach((child) => {
            minX = Math.min(minX, child.position.x);
            minY = Math.min(minY, child.position.y);
            maxX = Math.max(maxX, child.position.x + getNodeWidth(child));
            maxY = Math.max(maxY, child.position.y + getNodeHeight(child));
        });

        // Offset that puts the top/left-most child exactly the padding from the
        // container origin. Positive grows up/left, negative shrinks (reclaims
        // slack) — so the box hugs its children, with room for the label on top.
        // While a child is dragged its container keeps its origin. React Flow sends a drag position only when it
        // differs from the last one it sent, relative to the parent, so a moved origin would drop the next step.
        // It also does not shrink, so a child dragged left or up does not collapse it. The container fits its
        // children again when the drag ends.
        const held = children.some((child) => child.dragging);
        const shiftX = held ? 0 : side - minX;
        const shiftY = held ? 0 : top - minY;

        if (shiftX !== 0 || shiftY !== 0) {
            children.forEach((child) => {
                child.position.x += shiftX;
                child.position.y += shiftY;
            });
            container.position.x -= shiftX;
            container.position.y -= shiftY;
        }

        const width = Math.max(maxX + shiftX + side, held ? getNodeWidth(container) : 0);
        const height = Math.max(maxY + shiftY + side, held ? getNodeHeight(container) : 0);
        container.width = width;
        container.height = height;
        container.style = { ...container.style, width, height };
    });

    return working;
}
