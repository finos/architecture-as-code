import type { Edge, Node } from '@xyflow/react';
import type { ELK, ElkExtendedEdge, ElkNode } from 'elkjs/lib/elk-api.js';
import type { EdgeRoute } from '../../../contracts/edge-contracts.js';
import { GRAPH_LAYOUT } from './constants.js';
import { connectorsFor, ROUTER_OPTIONS, routeJob, type RerouteJob } from './reroute.js';

export interface Size {
    width: number;
    height: number;
}

/** What changes the size of a card: presentation mode and the diagram text size. */
export interface CardSizing {
    presenting: boolean;
    scale: number;
}

export const ELK_LAYOUT_TIME_LIMIT_MS = 10_000;

export class ElkLayoutTimeout extends Error {
    /** The ELK whose worker is still busy with the layout. */
    readonly elk: ELK;

    constructor(elk: ELK) {
        super(`The layout took longer than ${ELK_LAYOUT_TIME_LIMIT_MS / 1000} s.`);
        this.elk = elk;
    }
}

/** A layout that the caller no longer wants, because a newer one replaced it or the diagram went away. */
export class ElkLayoutCancelled extends Error {}

/** The work, unless the deadline passes or the signal aborts first. */
function within<T>(work: Promise<T>, deadline: number, late: () => Error, signal?: AbortSignal): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let abort: (() => void) | undefined;
    const stop = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(late()), Math.max(0, deadline - Date.now()));
        abort = () => reject(new ElkLayoutCancelled('A newer layout replaced this one.'));
        if (signal?.aborted) abort();
        signal?.addEventListener('abort', abort);
    });
    return Promise.race([work, stop]).finally(() => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort!);
    });
}

let canvas: OffscreenCanvasRenderingContext2D | null | undefined;

/**
 * The width of the label text in the page's font. Where there is no canvas, as in tests, an estimate that is a little
 * wide, so that a card is not drawn taller than the layout expected.
 */
function textWidth(text: string, size: number): number {
    canvas ??= typeof OffscreenCanvas === 'undefined' ? null : new OffscreenCanvas(1, 1).getContext('2d');
    if (!canvas) return text.length * size * 0.6;
    canvas.font = `600 ${size}px ${getComputedStyle(document.body).fontFamily}`;
    return canvas.measureText(text).width;
}

/** The number of lines the label wraps to: at spaces, and a word too long for a line takes more than one. */
function lineCount(text: string, room: number, size: number): number {
    let lines = 0;
    let line = '';
    for (const word of text.split(/\s+/).filter(Boolean)) {
        const candidate = line ? `${line} ${word}` : word;
        if (!line || textWidth(candidate, size) <= room) {
            line = candidate;
            continue;
        }
        lines += Math.ceil(textWidth(line, size) / room);
        line = word;
    }
    return Math.max(1, lines + Math.ceil(textWidth(line, size) / room));
}

/**
 * The size CustomNode draws a card at, before it is drawn. ELK needs the sizes first. The route of an edge starts on
 * the card's measured border, so a small error in the height does not show.
 */
export function cardSize(node: Node, { presenting, scale }: CardSizing): { width: number; height: number } {
    const base = presenting
        ? { width: 320, padding: 20, text: 24, icon: 24, zoomIcon: 26, badgeText: 18 }
        : { width: 220, padding: 16, text: 14, icon: 16, zoomIcon: 20, badgeText: 12 };
    const data = node.data as {
        label?: string;
        controls?: object;
        details?: { 'detailed-architecture'?: unknown };
        metadata?: { aigf?: { risks?: unknown[]; mitigations?: unknown[] } };
    };
    const text = base.text * scale;
    const border = 4;
    const badges = [data.metadata?.aigf?.risks?.length, data.metadata?.aigf?.mitigations?.length, Object.keys(data.controls ?? {}).length]
        .filter((count) => !!count).length;
    const badgesBelow = presenting || scale > 1;
    const room = base.width - 2 * base.padding - border - (base.icon * scale + 8)
        - (data.details?.['detailed-architecture'] ? base.zoomIcon * scale + 8 : 0)
        - (badgesBelow ? 0 : badges * 40);
    const lines = lineCount(String(data.label ?? ''), Math.max(room, text), text);
    const badgeRow = badgesBelow && badges > 0 ? base.badgeText * scale * 1.5 + 8 : 0;
    // The page's line height is 1.5.
    return { width: base.width, height: Math.round(2 * base.padding + border + 4 + lines * text * 1.5 + badgeRow) };
}

// Room between layers for a visible line and its arrowhead, and for the edge label on demand.
const SPACING = {
    'elk.spacing.nodeNode': '40',
    // Unconnected cards are parts of their own, which ELK packs 20 apart by default: too close for a line.
    'elk.spacing.componentComponent': '40',
    'elk.layered.spacing.nodeNodeBetweenLayers': '70',
    'elk.spacing.edgeNode': '20',
    'elk.spacing.edgeEdge': '12',
    'elk.layered.spacing.edgeNodeBetweenLayers': '24',
    'elk.layered.spacing.edgeEdgeBetweenLayers': '12',
};

const LAYERED = {
    'elk.algorithm': 'layered',
    'elk.direction': 'DOWN',
    'elk.edgeRouting': 'ORTHOGONAL',
    'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
    ...SPACING,
};

const PADDING = `[top=${GRAPH_LAYOUT.SYSTEM_NODE_PADDING},left=${GRAPH_LAYOUT.SYSTEM_NODE_SIDE_PADDING},`
    + `bottom=${GRAPH_LAYOUT.SYSTEM_NODE_SIDE_PADDING},right=${GRAPH_LAYOUT.SYSTEM_NODE_SIDE_PADDING}]`;

const COORDS = { 'org.eclipse.elk.json.edgeCoords': 'ROOT', 'org.eclipse.elk.json.shapeCoords': 'ROOT' };

// The top level of a diagram with two or more containers: each block keeps its own flow, and the blocks fill a
// near-square canvas instead of one wide row.
const PACKED = {
    'elk.algorithm': 'rectpacking',
    'elk.aspectRatio': '1.6',
    'elk.spacing.nodeNode': '80',
    'elk.hierarchyHandling': 'SEPARATE_CHILDREN',
};

// The block that holds the nodes outside every container when the top level is packed. It is not drawn.
const LOOSE = '__loose';

/**
 * The top-level blocks in the order to pack them: rectpacking keeps the order, so each block follows the one it has
 * the most edges with.
 */
export function packOrder(ids: string[], edges: [string, string][]): string[] {
    const weight = new Map(ids.map((id) => [id, new Map<string, number>()]));
    for (const [a, b] of edges) {
        weight.get(a)!.set(b, (weight.get(a)!.get(b) ?? 0) + 1);
        weight.get(b)!.set(a, (weight.get(b)!.get(a) ?? 0) + 1);
    }
    const degree = (id: string) => [...weight.get(id)!.values()].reduce((sum, count) => sum + count, 0);
    const left = new Set(ids);
    const order: string[] = [];
    const busiest = (candidates: Iterable<string>) => [...candidates].sort((a, b) => degree(b) - degree(a))[0];
    let current = busiest(left);
    while (current) {
        order.push(current);
        left.delete(current);
        const linked = [...weight.get(current)!].filter(([id]) => left.has(id)).sort((a, b) => b[1] - a[1]);
        current = linked[0]?.[0] ?? busiest(left);
    }
    return order;
}

/**
 * Lays out the diagram with ELK and routes each edge around the cards. Positions are relative to the parent, as
 * React Flow wants them. Each routed edge gets its route in absolute coordinates, with the boxes of its ends, so it
 * can tell when an end has moved. A card takes its size from `sizes`, which holds the sizes React Flow measured, else
 * from `cardSize()`.
 *
 * With one container or none at the top level, one layered pass lays out the whole hierarchy. With more, each
 * top-level container, and the nodes outside every container as one block, is laid out alone, rectpacking packs the
 * blocks, and orthogonal-router routes the edges between blocks.
 *
 * The layout and the routing together have `ELK_LAYOUT_TIME_LIMIT_MS`. When the time runs out, or `signal` aborts,
 * the routing workers stop.
 */
export async function layoutWithElk(
    nodes: Node[],
    edges: Edge[],
    sizing: CardSizing,
    elk: ELK,
    sizes: ReadonlyMap<string, Size> = new Map(),
    signal?: AbortSignal,
): Promise<{ nodes: Node[]; edges: Edge[] }> {
    const deadline = Date.now() + ELK_LAYOUT_TIME_LIMIT_MS;
    const containers = new Set(nodes.filter((node) => node.parentId).map((node) => node.parentId!));
    const parentOf = new Map(nodes.map((node) => [node.id, node.parentId]));
    const topOf = (id: string) => {
        let top = id;
        for (let parent = parentOf.get(top); parent; parent = parentOf.get(top)) top = parent;
        return containers.has(top) ? top : LOOSE;
    };
    const packed = nodes.filter((node) => !node.parentId && containers.has(node.id)).length > 1;

    const elkNodes = new Map<string, ElkNode>();
    for (const node of nodes) {
        const container = containers.has(node.id);
        elkNodes.set(node.id, container
            // ELK does not pass options down to a child graph, so each container sets the spacing again.
            ? {
                id: node.id,
                children: [],
                edges: [],
                layoutOptions: {
                    ...(packed && !node.parentId ? { ...LAYERED, 'elk.hierarchyHandling': 'INCLUDE_CHILDREN' } : SPACING),
                    'elk.padding': PADDING,
                },
            }
            // A container with no nodes in it, such as a folded one, keeps the size it has.
            : node.type === 'group'
                ? { id: node.id, width: node.width ?? GRAPH_LAYOUT.SYSTEM_NODE_DEFAULT_WIDTH, height: node.height ?? GRAPH_LAYOUT.SYSTEM_NODE_DEFAULT_HEIGHT }
                : { id: node.id, ...(sizes.get(node.id) ?? cardSize(node, sizing)) });
    }
    const root: ElkNode = {
        id: '__root',
        children: [],
        edges: [],
        layoutOptions: { ...COORDS, ...(packed ? PACKED : { ...LAYERED, 'elk.hierarchyHandling': 'INCLUDE_CHILDREN' }) },
    };
    const loose: ElkNode = {
        id: LOOSE,
        children: [],
        edges: [],
        layoutOptions: { ...LAYERED, 'elk.padding': '[top=0,left=0,bottom=0,right=0]' },
    };
    for (const node of nodes) {
        const parent = node.parentId ? elkNodes.get(node.parentId) : packed && !containers.has(node.id) ? loose : root;
        parent!.children!.push(elkNodes.get(node.id)!);
    }
    if (packed && loose.children!.length > 0) root.children!.push(loose);

    const contains = (outer: string, inner: string) => {
        for (let id = parentOf.get(inner); id; id = parentOf.get(id)) if (id === outer) return true;
        return false;
    };
    // ELK refuses an edge between a container and a node in it. Such an edge, and a loop, stays a floating curve.
    const routable = edges.filter((edge) => elkNodes.has(edge.source) && elkNodes.has(edge.target) && edge.source !== edge.target
        && !contains(edge.source, edge.target) && !contains(edge.target, edge.source));
    const between = packed ? routable.filter((edge) => topOf(edge.source) !== topOf(edge.target)) : [];
    const crossing = new Set(between);
    for (const edge of routable) {
        if (crossing.has(edge)) continue;
        const elkEdge: ElkExtendedEdge = { id: edge.id, sources: [edge.source], targets: [edge.target] };
        const owner = packed ? (topOf(edge.source) === LOOSE ? loose : elkNodes.get(topOf(edge.source))!) : root;
        owner.edges!.push(elkEdge);
    }
    if (packed) {
        const order = packOrder(root.children!.map((child) => child.id), between.map((edge) => [topOf(edge.source), topOf(edge.target)]));
        root.children!.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
    }

    const result = await within(elk.layout(root), deadline, () => new ElkLayoutTimeout(elk), signal);

    const boxes = new Map<string, { x: number; y: number; width: number; height: number }>();
    const walk = (node: ElkNode) => {
        for (const child of node.children ?? []) {
            if (child.id !== LOOSE) boxes.set(child.id, { x: child.x ?? 0, y: child.y ?? 0, width: child.width ?? 0, height: child.height ?? 0 });
            walk(child);
        }
    };
    walk(result);
    const points = new Map<string, { x: number; y: number }[]>();
    const collect = (node: ElkNode) => {
        for (const edge of node.edges ?? []) {
            const section = edge.sections?.[0];
            if (section) points.set(edge.id, [section.startPoint, ...(section.bendPoints ?? []), section.endPoint].map(({ x, y }) => ({ x, y })));
        }
        node.children?.forEach(collect);
    };
    collect(result);

    if (between.length > 0) {
        // The routes inside the blocks stay, so the edges between the blocks keep off the sides they use.
        const kept = new Map(routable.filter((edge) => points.has(edge.id))
            .map((edge) => [edge.id, { points: points.get(edge.id)!, source: boxes.get(edge.source)!, target: boxes.get(edge.target)! }]));
        const shapes = nodes.map((node) => ({ id: node.id, ...boxes.get(node.id)!, kind: node.type === 'group' ? 'cluster' as const : 'obstacle' as const }));
        const job: RerouteJob = {
            key: 'layout',
            shapes,
            connectors: connectorsFor(between, routable, shapes, kept),
            options: ROUTER_OPTIONS,
        };
        // An edge the router cannot route, or cannot route in time, stays a floating curve.
        const run = routeJob(job);
        const late = () => new Error(`The edges between the blocks took longer than ${ELK_LAYOUT_TIME_LIMIT_MS / 1000} s to route.`);
        const routes = await within(run.routes, deadline, late, signal)
            .catch((error: unknown) => {
                if (error instanceof ElkLayoutCancelled) throw error;
                console.error('The edges between the blocks stay curves:', error);
                return new Map<string, { x: number; y: number }[]>();
            })
            .finally(run.cancel);
        for (const [id, route] of routes) points.set(id, route);
    }

    const placed = nodes.map((node) => {
        const box = boxes.get(node.id)!;
        const parent = node.parentId ? boxes.get(node.parentId) : undefined;
        const position = { x: box.x - (parent?.x ?? 0), y: box.y - (parent?.y ?? 0) };
        if (node.type !== 'group') return { ...node, position };
        return { ...node, position, width: box.width, height: box.height, style: { ...node.style, width: box.width, height: box.height } };
    });
    const routed = edges.map((edge) => {
        const route = points.get(edge.id);
        if (!route) return edge;
        return { ...edge, data: { ...edge.data, route: { points: route, source: boxes.get(edge.source)!, target: boxes.get(edge.target)! } satisfies EdgeRoute } };
    });
    return { nodes: placed, edges: routed };
}
