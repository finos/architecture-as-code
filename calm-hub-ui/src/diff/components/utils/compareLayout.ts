import type { Edge, Node, Rect } from '@xyflow/react';
import type { ParsedCALMData } from '../../../visualizer/components/reactflow/utils/calmTransformer.js';
import { cardSize, type CardSizing, type Size } from '../../../visualizer/components/reactflow/utils/elkLayout.js';
import type { EdgeRoute } from '../../../visualizer/contracts/edge-contracts.js';

/** One ELK layout of all the versions on show: absolute boxes by node id, and routes by `edgeKeys()`. */
export interface CompareLayout {
    boxes: Map<string, Rect>;
    routes: Map<string, EdgeRoute>;
    /** The box of the whole layout, so that each pane fits to the same view. */
    bounds: Rect;
}

/** Keys that match an edge across versions. The parser's edge ids are list positions, which change between versions. */
export function edgeKeys(edges: Edge[]): string[] {
    const seen = new Map<string, number>();
    return edges.map((edge) => {
        const pair = `${edge.source}->${edge.target}`;
        const count = seen.get(pair) ?? 0;
        seen.set(pair, count + 1);
        return `${pair}#${count}`;
    });
}

/**
 * One graph with the nodes and edges of every version. A node in more than one version takes its container from the
 * first one, and the size of its largest card, so that it has room on each side.
 */
export function unionGraph(graphs: ParsedCALMData[], sizing: CardSizing): { graph: ParsedCALMData; sizes: Map<string, Size> } {
    const nodes = new Map<string, Node>();
    const sizes = new Map<string, Size>();
    const edges = new Map<string, Edge>();
    for (const graph of graphs) {
        for (const node of graph.nodes) {
            if (!nodes.has(node.id)) nodes.set(node.id, node);
            if (node.type === 'group') continue;
            const size = cardSize(node, sizing);
            const before = sizes.get(node.id);
            sizes.set(node.id, before ? { width: Math.max(before.width, size.width), height: Math.max(before.height, size.height) } : size);
        }
        edgeKeys(graph.edges).forEach((key, index) => {
            const edge = graph.edges[index];
            if (!edges.has(key)) edges.set(key, { id: key, source: edge.source, target: edge.target });
        });
    }
    return { graph: { nodes: [...nodes.values()], edges: [...edges.values()] }, sizes };
}

/** The layout of `unionGraph()`, from what `layoutWithElk()` returns. */
export function compareLayout(laid: { nodes: Node[]; edges: Edge[] }, sizes: Map<string, Size>): CompareLayout {
    const byId = new Map(laid.nodes.map((node) => [node.id, node]));
    const boxes = new Map<string, Rect>();
    const boxOf = (node: Node): Rect => {
        const known = boxes.get(node.id);
        if (known) return known;
        const parent = node.parentId ? byId.get(node.parentId) : undefined;
        const origin = parent ? boxOf(parent) : { x: 0, y: 0 };
        const size = sizes.get(node.id) ?? { width: node.width ?? 0, height: node.height ?? 0 };
        const box = { x: origin.x + node.position.x, y: origin.y + node.position.y, ...size };
        boxes.set(node.id, box);
        return box;
    };
    laid.nodes.forEach(boxOf);
    const routes = new Map(laid.edges.flatMap((edge) => {
        const route = (edge.data as { route?: EdgeRoute } | undefined)?.route;
        return route ? [[edge.id, route] as const] : [];
    }));
    const all = [...boxes.values()];
    const x = Math.min(...all.map((box) => box.x));
    const y = Math.min(...all.map((box) => box.y));
    const width = Math.max(...all.map((box) => box.x + box.width)) - x;
    const height = Math.max(...all.map((box) => box.y + box.height)) - y;
    return { boxes, routes, bounds: all.length > 0 ? { x, y, width, height } : { x: 0, y: 0, width: 0, height: 0 } };
}

/** One version's graph at the places that the shared layout gives its nodes and edges. */
export function withCompareLayout(parsed: { nodes: Node[]; edges: Edge[] }, layout: CompareLayout): { nodes: Node[]; edges: Edge[] } {
    const keys = edgeKeys(parsed.edges);
    return {
        nodes: parsed.nodes.map((node) => {
            const box = layout.boxes.get(node.id);
            if (!box) return node;
            const parent = node.parentId ? layout.boxes.get(node.parentId) : undefined;
            const position = { x: box.x - (parent?.x ?? 0), y: box.y - (parent?.y ?? 0) };
            if (node.type !== 'group') return { ...node, position };
            return { ...node, position, width: box.width, height: box.height, style: { ...node.style, width: box.width, height: box.height } };
        }),
        edges: parsed.edges.map((edge, index) => {
            const route = layout.routes.get(keys[index]);
            return route ? { ...edge, data: { ...edge.data, route } } : edge;
        }),
    };
}
