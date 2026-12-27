import type { Edge, Node } from 'reactflow';
import { DEFAULT_DETAIL_NODE_VISUAL } from '../canvas/nodes/nodeVisuals';

/** The connection points of a node. Files hold these names. */
export type Handle = 'top' | 'bottom' | 'left' | 'right';
type Pair = [source: Handle, target: Handle];
type End = 'arrow' | 'plain';
interface Box { x: number; y: number; width: number; height: number }

function boxes(nodes: Node[]): Map<string, Box> {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const corner = (node: Node): { x: number; y: number } => {
        const parent = node.parentId ? byId.get(node.parentId) : undefined;
        const origin = parent ? corner(parent) : { x: 0, y: 0 };
        return { x: origin.x + node.position.x, y: origin.y + node.position.y };
    };
    const size = (node: Node, side: 'width' | 'height') =>
        node[side] ?? (typeof node.style?.[side] === 'number' ? (node.style[side] as number) : DEFAULT_DETAIL_NODE_VISUAL[side]);
    return new Map(nodes.map((n) => [n.id, { ...corner(n), width: size(n, 'width'), height: size(n, 'height') }]));
}

/** The pairs for a line with no connection points, the best first. */
function pairs(a: Box | undefined, b: Box | undefined): Pair[] {
    if (!a || !b) return [['bottom', 'top']];
    const dx = b.x + b.width / 2 - (a.x + a.width / 2);
    const dy = b.y + b.height / 2 - (a.y + a.height / 2);
    const gapX = Math.abs(dx) - (a.width + b.width) / 2;
    const gapY = Math.abs(dy) - (a.height + b.height) / 2;
    // One node is over the other: a node and the container it is in, or a line from a node to itself
    if (gapX < 0 && gapY < 0) return [['bottom', 'top']];
    if (gapX > gapY) return [dx > 0 ? ['right', 'left'] : ['left', 'right'], ['bottom', 'bottom'], ['top', 'top']];
    return [dy >= 0 ? ['bottom', 'top'] : ['top', 'bottom'], ['left', 'left'], ['right', 'right']];
}

/** The pairs that keep the connection point that the line already has. */
function choices(edge: Edge, ranked: Pair[]): Pair[] {
    const source = edge.sourceHandle as Handle | null | undefined;
    const target = edge.targetHandle as Handle | null | undefined;
    const [facing] = ranked;
    const all: Handle[] = ['bottom', 'top', 'left', 'right'];
    if (source && target) return [[source, target]];
    if (source) return [facing![1], ...all].map((t): Pair => [source, t]);
    if (target) return [facing![0], ...all].map((s): Pair => [s, target]);
    return ranked;
}

/**
 * Gives each line the connection points to draw it between. A point that the line has stays. For the others, the
 * line takes points that face each other. Where it can, it does not take both points of another line, and no point
 * has both an arrowhead and a plain line end.
 */
export function attachLines(nodes: Node[], edges: Edge[]): Edge[] {
    const at = boxes(nodes);
    const used = new Map<string, Set<End>>();
    const key = (node: string, handle: Handle) => JSON.stringify([node, handle]);
    const ends = (edge: Edge, [source, target]: Pair): [string, End][] => [
        [key(edge.source, source), edge.markerStart ? 'arrow' : 'plain'],
        [key(edge.target, target), edge.markerEnd ? 'arrow' : 'plain'],
    ];
    const isFree = ([point, end]: [string, End]) => !used.get(point)?.has(end === 'arrow' ? 'plain' : 'arrow');
    const chosen = new Map<Edge, Pair>();
    // The points that two lines share at both ends, where one would hide the other
    const joined = new Set<string>();
    const span = (edge: Edge, [source, target]: Pair) => JSON.stringify([key(edge.source, source), key(edge.target, target)].sort());
    const given = (edge: Edge) => Number(!!edge.sourceHandle) + Number(!!edge.targetHandle);

    // The lines with their own points take them first, and the others fit around them
    for (const edge of [...edges].sort((a, b) => given(b) - given(a))) {
        const options = choices(edge, pairs(at.get(edge.source), at.get(edge.target)));
        const apart = options.filter((option) => !joined.has(span(edge, option)));
        const pair = apart.find((option) => ends(edge, option).every(isFree)) ?? apart[0] ?? options[0]!;
        chosen.set(edge, pair);
        joined.add(span(edge, pair));
        for (const [point, end] of ends(edge, pair)) used.set(point, (used.get(point) ?? new Set<End>()).add(end));
    }

    return edges.map((edge) => {
        const [sourceHandle, targetHandle] = chosen.get(edge)!;
        return given(edge) === 2 ? edge : { ...edge, sourceHandle, targetHandle };
    });
}

/** Whether `line` would get the point that it has at `end`, if it had none there. */
export function isAutomaticEnd(nodes: Node[], edges: Edge[], line: Edge, end: 'sourceHandle' | 'targetHandle'): boolean {
    const freed = { ...line, [end]: undefined };
    const next = edges.map((edge) => (edge === line ? freed : edge));
    return attachLines(nodes, next)[next.indexOf(freed)]![end] === line[end];
}

/**
 * For a line that the user has just drawn or moved. If its points are those that it would get with none, it has
 * none, so that it follows its nodes.
 */
export function freeAutomaticEnds(nodes: Node[], edges: Edge[], line: Edge): Edge[] {
    const freed = { ...line, sourceHandle: undefined, targetHandle: undefined };
    const next = edges.map((edge) => (edge === line ? freed : edge));
    const drawn = attachLines(nodes, next)[next.indexOf(freed)]!;
    const same = drawn.sourceHandle === line.sourceHandle && drawn.targetHandle === line.targetHandle;
    return same ? next : edges;
}
