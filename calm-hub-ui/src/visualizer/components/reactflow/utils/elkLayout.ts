import type { Edge, Node } from '@xyflow/react';
import type { ELK } from 'elkjs/lib/elk-api.js';
import { layoutGraph, LAYOUT_TIME_LIMIT_MS, type ElkLike } from '@finos/calm-diagram/layout';
import type { EdgeRoute } from '../../../contracts/edge-contracts.js';
import { GRAPH_LAYOUT } from './constants.js';
import { GROUP_LABEL_HEIGHT, routeJob, toLayoutEdge } from './reroute.js';

export {
    LayoutTimeout as ElkLayoutTimeout,
    LayoutCancelled as ElkLayoutCancelled,
    LAYOUT_TIME_LIMIT_MS as ELK_LAYOUT_TIME_LIMIT_MS,
    packOrder,
} from '@finos/calm-diagram/layout';

export interface Size {
    width: number;
    height: number;
}

/** What changes the size of a card: presentation mode and the diagram text size. */
export interface CardSizing {
    presenting: boolean;
    scale: number;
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

/**
 * Lays out the diagram with the layout that calm-diagram shares with the docs, and gives each routed edge its route.
 * Positions are relative to the parent, as React Flow wants them. Each routed edge gets its route in absolute
 * coordinates, with the boxes of its ends, so it can tell when an end has moved. A card takes its size from `sizes`,
 * which holds the sizes React Flow measured, else from `cardSize()`. A container with no nodes in it, such as a folded
 * one, keeps the size it has. The edges between packed blocks are routed in web workers (`routeJob()`).
 */
export async function layoutWithElk(
    nodes: Node[],
    edges: Edge[],
    sizing: CardSizing,
    elk: ELK,
    sizes: ReadonlyMap<string, Size> = new Map(),
    signal?: AbortSignal,
): Promise<{ nodes: Node[]; edges: Edge[] }> {
    const layoutNodes = nodes.map((node) => ({
        id: node.id,
        parentId: node.parentId,
        ...(node.type === 'group'
            ? { width: node.width ?? GRAPH_LAYOUT.SYSTEM_NODE_DEFAULT_WIDTH, height: node.height ?? GRAPH_LAYOUT.SYSTEM_NODE_DEFAULT_HEIGHT, container: true }
            : sizes.get(node.id) ?? cardSize(node, sizing)),
    }));
    const { boxes, routes } = await layoutGraph(layoutNodes, edges.map(toLayoutEdge), {
        elk: elk as unknown as ElkLike,
        padding: {
            top: GRAPH_LAYOUT.SYSTEM_NODE_PADDING,
            side: GRAPH_LAYOUT.SYSTEM_NODE_SIDE_PADDING,
            label: sizing.presenting ? GROUP_LABEL_HEIGHT.presenting : GROUP_LABEL_HEIGHT.normal,
        },
        route: routeJob,
        timeLimit: LAYOUT_TIME_LIMIT_MS,
        signal,
    });

    const placed = nodes.map((node) => {
        const box = boxes.get(node.id)!;
        const parent = node.parentId ? boxes.get(node.parentId) : undefined;
        const position = { x: box.x - (parent?.x ?? 0), y: box.y - (parent?.y ?? 0) };
        if (node.type !== 'group') return { ...node, position };
        return { ...node, position, width: box.width, height: box.height, style: { ...node.style, width: box.width, height: box.height } };
    });
    const routed = edges.map((edge) => {
        const route = routes.get(edge.id);
        return route ? { ...edge, data: { ...edge.data, route: route satisfies EdgeRoute } } : edge;
    });
    return { nodes: placed, edges: routed };
}
