import type { Edge, Node } from '@xyflow/react';
import type { ELK, ElkExtendedEdge, ElkNode } from 'elkjs/lib/elk-api.js';
import type { EdgeRoute } from '../../../contracts/edge-contracts.js';
import { GRAPH_LAYOUT } from './constants.js';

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

/**
 * Lays out the whole hierarchy in one ELK pass, so that the layout knows the edges between containers, and routes
 * each edge around the cards. Positions are relative to the parent, as React Flow wants them. Each routed edge gets
 * its route in absolute coordinates, with the boxes of its ends, so it can tell when an end has moved.
 * A card takes its size from `sizes`, which holds the sizes React Flow measured, else from `cardSize()`.
 */
export async function layoutWithElk(
    nodes: Node[],
    edges: Edge[],
    sizing: CardSizing,
    elk: ELK,
    sizes: ReadonlyMap<string, Size> = new Map(),
): Promise<{ nodes: Node[]; edges: Edge[] }> {
    const containers = new Set(nodes.filter((node) => node.parentId).map((node) => node.parentId!));
    const elkNodes = new Map<string, ElkNode>();
    for (const node of nodes) {
        elkNodes.set(node.id, containers.has(node.id)
            // ELK does not pass options down to a child graph, so each container sets the spacing again.
            ? { id: node.id, children: [], layoutOptions: { ...SPACING, 'elk.padding': PADDING } }
            : node.type === 'group'
                ? { id: node.id, width: GRAPH_LAYOUT.SYSTEM_NODE_DEFAULT_WIDTH, height: GRAPH_LAYOUT.SYSTEM_NODE_DEFAULT_HEIGHT }
                : { id: node.id, ...(sizes.get(node.id) ?? cardSize(node, sizing)) });
    }
    const root: ElkNode = {
        id: '__root',
        children: [],
        edges: [],
        layoutOptions: {
            ...LAYERED,
            'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
            'org.eclipse.elk.json.edgeCoords': 'ROOT',
            'org.eclipse.elk.json.shapeCoords': 'ROOT',
        },
    };
    for (const node of nodes) {
        const parent = node.parentId ? elkNodes.get(node.parentId) : undefined;
        (parent ?? root).children!.push(elkNodes.get(node.id)!);
    }

    const parentOf = new Map(nodes.map((node) => [node.id, node.parentId]));
    const contains = (outer: string, inner: string) => {
        for (let id = parentOf.get(inner); id; id = parentOf.get(id)) if (id === outer) return true;
        return false;
    };
    // ELK refuses an edge between a container and a node in it. Such an edge, and a loop, stays a floating curve.
    const routable = edges.filter((edge) => elkNodes.has(edge.source) && elkNodes.has(edge.target) && edge.source !== edge.target
        && !contains(edge.source, edge.target) && !contains(edge.target, edge.source));
    root.edges = routable.map((edge): ElkExtendedEdge => ({ id: edge.id, sources: [edge.source], targets: [edge.target] }));

    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new ElkLayoutTimeout(elk)), ELK_LAYOUT_TIME_LIMIT_MS);
    });
    const result = await Promise.race([elk.layout(root), limit]).finally(() => clearTimeout(timer));

    const boxes = new Map<string, { x: number; y: number; width: number; height: number }>();
    const walk = (node: ElkNode) => {
        for (const child of node.children ?? []) {
            boxes.set(child.id, { x: child.x ?? 0, y: child.y ?? 0, width: child.width ?? 0, height: child.height ?? 0 });
            walk(child);
        }
    };
    walk(result);
    const routes = new Map<string, ElkExtendedEdge>();
    const collect = (node: ElkNode) => {
        for (const edge of node.edges ?? []) routes.set(edge.id, edge);
        node.children?.forEach(collect);
    };
    collect(result);

    const placed = nodes.map((node) => {
        const box = boxes.get(node.id)!;
        const parent = node.parentId ? boxes.get(node.parentId) : undefined;
        const position = { x: box.x - (parent?.x ?? 0), y: box.y - (parent?.y ?? 0) };
        if (node.type !== 'group') return { ...node, position };
        return { ...node, position, width: box.width, height: box.height, style: { ...node.style, width: box.width, height: box.height } };
    });
    const routed = edges.map((edge) => {
        const section = routes.get(edge.id)?.sections?.[0];
        if (!section) return edge;
        const route: EdgeRoute = {
            points: [section.startPoint, ...(section.bendPoints ?? []), section.endPoint].map(({ x, y }) => ({ x, y })),
            source: boxes.get(edge.source)!,
            target: boxes.get(edge.target)!,
        };
        return { ...edge, data: { ...edge.data, route } };
    });
    return { nodes: placed, edges: routed };
}
