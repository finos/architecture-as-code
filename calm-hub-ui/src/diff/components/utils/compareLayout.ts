import type { Edge, Node, Rect } from '@xyflow/react';
import type { ParsedCALMData } from '../../../visualizer/components/reactflow/utils/calmTransformer.js';
import { cardSize, type CardSizing, type Size } from '../../../visualizer/components/reactflow/utils/elkLayout.js';
import type { EdgeRoute } from '../../../visualizer/contracts/edge-contracts.js';

/** Where one pane draws its version: absolute boxes by node id, routes by edge id, and the box of the whole layout. */
export interface PaneLayout {
    boxes: Map<string, Rect>;
    routes: Map<string, EdgeRoute>;
    /** The same for each pane, so that both fit to the same view. */
    bounds: Rect;
}

/** The ids of a version in the union graph: by node id, and in the order of the version's edges. */
interface VersionKeys {
    nodes: Map<string, string>;
    edges: string[];
}

/**
 * The id of each node of each version in the union graph. A node shares one place across the versions only when it
 * is a container in each or a card in each, and its container shares one place too. Otherwise each version has its
 * own copy, so that a node that moves into another container, or becomes one, is drawn where its version puts it.
 */
function nodeKeys(graphs: ParsedCALMData[]): Map<string, string>[] {
    const byId = graphs.map((graph) => new Map(graph.nodes.map((node) => [node.id, node])));
    const kind = (node: Node) => (node.type === 'group' ? 'group' : 'card');
    const shared = new Map<string, boolean>();
    const isShared = (id: string): boolean => {
        const known = shared.get(id);
        if (known !== undefined) return known;
        const copies = byId.flatMap((nodes) => (nodes.has(id) ? [nodes.get(id)!] : []));
        const [first] = copies;
        const same = copies.every((node) => kind(node) === kind(first) && node.parentId === first.parentId)
            && (!first.parentId || isShared(first.parentId));
        shared.set(id, same);
        return same;
    };
    return byId.map((nodes, version) =>
        new Map([...nodes.keys()].map((id) => [id, isShared(id) ? id : JSON.stringify([id, version])])));
}

/**
 * The id of each edge in the union graph: its ends, its relationship and its direction. Edges that share all of these
 * are told apart by their order. The parser's edge ids are list positions, which change between versions.
 */
function edgeKeys(edges: Edge[], nodes: Map<string, string>): string[] {
    const seen = new Map<string, number>();
    return edges.map((edge) => {
        const data = edge.data as { 'unique-id'?: string; direction?: string } | undefined;
        const tuple = JSON.stringify([nodes.get(edge.source), nodes.get(edge.target), data?.['unique-id'] ?? null, data?.direction ?? null]);
        const count = seen.get(tuple) ?? 0;
        seen.set(tuple, count + 1);
        return JSON.stringify([tuple, count]);
    });
}

/**
 * One graph with the nodes and edges of every version (`nodeKeys()`). A card in more than one version takes the size of
 * its largest card, so that it has room on each side.
 */
export function unionGraph(graphs: ParsedCALMData[], sizing: CardSizing): { graph: ParsedCALMData; sizes: Map<string, Size>; keys: VersionKeys[] } {
    const nodes = new Map<string, Node>();
    const sizes = new Map<string, Size>();
    const edges = new Map<string, Edge>();
    const keys = nodeKeys(graphs).map((nodeKeys, version): VersionKeys => ({ nodes: nodeKeys, edges: edgeKeys(graphs[version].edges, nodeKeys) }));
    graphs.forEach((graph, version) => {
        const { nodes: nodeKey, edges: edgeKey } = keys[version];
        for (const node of graph.nodes) {
            const id = nodeKey.get(node.id)!;
            if (!nodes.has(id)) nodes.set(id, { ...node, id, parentId: node.parentId && nodeKey.get(node.parentId) });
            if (node.type === 'group') continue;
            const size = cardSize(node, sizing);
            const before = sizes.get(id);
            sizes.set(id, before ? { width: Math.max(before.width, size.width), height: Math.max(before.height, size.height) } : size);
        }
        graph.edges.forEach((edge, index) => {
            const id = edgeKey[index];
            if (!edges.has(id)) edges.set(id, { id, source: nodeKey.get(edge.source)!, target: nodeKey.get(edge.target)! });
        });
    });
    return { graph: { nodes: [...nodes.values()], edges: [...edges.values()] }, sizes, keys };
}

/** Each version's pane layout, from what `layoutWithElk()` returns for `unionGraph()`. */
export function paneLayouts(graphs: ParsedCALMData[], laid: { nodes: Node[]; edges: Edge[] }, sizes: Map<string, Size>, keys: VersionKeys[]): PaneLayout[] {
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
    const bounds = all.length > 0
        ? { x, y, width: Math.max(...all.map((box) => box.x + box.width)) - x, height: Math.max(...all.map((box) => box.y + box.height)) - y }
        : { x: 0, y: 0, width: 0, height: 0 };
    return graphs.map((graph, version) => ({
        bounds,
        boxes: new Map(graph.nodes.flatMap((node) => {
            const box = boxes.get(keys[version].nodes.get(node.id)!);
            return box ? [[node.id, box] as const] : [];
        })),
        routes: new Map(graph.edges.flatMap((edge, index) => {
            const route = routes.get(keys[version].edges[index]);
            return route ? [[edge.id, route] as const] : [];
        })),
    }));
}

/** One version's graph at the places of its pane layout. */
export function withPaneLayout(parsed: { nodes: Node[]; edges: Edge[] }, layout: PaneLayout): { nodes: Node[]; edges: Edge[] } {
    return {
        nodes: parsed.nodes.map((node) => {
            const box = layout.boxes.get(node.id);
            if (!box) return node;
            const parent = node.parentId ? layout.boxes.get(node.parentId) : undefined;
            const position = { x: box.x - (parent?.x ?? 0), y: box.y - (parent?.y ?? 0) };
            if (node.type !== 'group') return { ...node, position };
            return { ...node, position, width: box.width, height: box.height, style: { ...node.style, width: box.width, height: box.height } };
        }),
        edges: parsed.edges.map((edge) => {
            const route = layout.routes.get(edge.id);
            return route ? { ...edge, data: { ...edge.data, route } } : edge;
        }),
    };
}
