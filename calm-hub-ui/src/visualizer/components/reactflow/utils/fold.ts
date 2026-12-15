import type { Edge, Node } from '@xyflow/react';
import type { ParsedCALMData } from './calmTransformer.js';
import { GRAPH_LAYOUT } from './constants.js';

/** A folded container is drawn about as large as a card. */
export const FOLDED_SIZE = { width: 260, height: 96 };

/** A container with more children than this folds by default. */
export const FOLD_CHILDREN = 5;

export interface FoldedData {
    /** The nodes the folded container hides, at every depth. */
    hidden: number;
}

/** The data a node has when it is a folded container. */
export const foldedOf = (node: Node): FoldedData | undefined => (node.data as { folded?: FoldedData } | undefined)?.folded;

function childrenOf(nodes: Node[]): Map<string, string[]> {
    const children = new Map<string, string[]>();
    for (const node of nodes) {
        if (node.parentId) children.set(node.parentId, [...(children.get(node.parentId) ?? []), node.id]);
    }
    return children;
}

/**
 * The drawn node that shows each of `ids`: the node itself, or the outermost folded container that hides it.
 */
export function shownAs(nodes: Node[], folded: ReadonlySet<string>, ids: ReadonlySet<string>): Set<string> {
    if (folded.size === 0) return new Set(ids);
    const parentOf = new Map(nodes.map((node) => [node.id, node.parentId]));
    return new Set([...ids].map((id) => {
        let shown = id;
        for (let parent = parentOf.get(id); parent; parent = parentOf.get(parent)) {
            if (folded.has(parent)) shown = parent;
        }
        return shown;
    }));
}

/**
 * The containers that start folded: a container below the top level with more than `FOLD_CHILDREN` children, when
 * another container stands beside it in the same parent. A container that is alone in its domain, as in an
 * architecture that puts all its nodes in one system, stays open.
 */
export function defaultFolded({ nodes }: ParsedCALMData): Set<string> {
    const children = childrenOf(nodes);
    const parentOf = new Map(nodes.map((node) => [node.id, node.parentId]));
    const containersIn = (parent: string) => children.get(parent)!.filter((id) => children.has(id)).length;
    return new Set([...children].filter(([id, kids]) => {
        const parent = parentOf.get(id);
        return parent && kids.length > FOLD_CHILDREN && containersIn(parent) > 1;
    }).map(([id]) => id));
}

/**
 * The diagram with each folded container drawn as one node. The nodes in it are hidden, and the edges of a hidden
 * node go to the folded container that holds it. Edges that then join the same two nodes become one edge, with the
 * number of relationships as its label, and an edge inside one folded container goes.
 */
export function foldGraph(parsed: ParsedCALMData, folded: ReadonlySet<string>): ParsedCALMData {
    if (folded.size === 0) return parsed;
    const parentOf = new Map(parsed.nodes.map((node) => [node.id, node.parentId]));
    const children = childrenOf(parsed.nodes);
    // The outermost folded container around a node, or the node itself.
    const representative = (id: string) => {
        let shown = id;
        for (let parent = parentOf.get(id); parent; parent = parentOf.get(parent)) if (folded.has(parent)) shown = parent;
        return shown;
    };
    const descendants = (id: string): number =>
        (children.get(id) ?? []).reduce((count, child) => count + 1 + descendants(child), 0);

    const nodes = parsed.nodes.flatMap((node): Node[] => {
        if (representative(node.id) !== node.id) return [];
        if (!folded.has(node.id) || !children.has(node.id)) return [node];
        const data: FoldedData = { hidden: descendants(node.id) };
        return [{ ...node, data: { ...node.data, folded: data }, ...FOLDED_SIZE, style: { ...node.style, ...FOLDED_SIZE } }];
    });

    const lifted = new Map<string, { edge: Edge; count: number; ids: Set<string>; active: boolean; visited: boolean }>();
    const edges: Edge[] = [];
    for (const edge of parsed.edges) {
        const source = representative(edge.source);
        const target = representative(edge.target);
        if (source === edge.source && target === edge.target) {
            edges.push(edge);
            continue;
        }
        if (source === target) continue;
        // One relationship can draw more than one edge, such as the backward edge of a two-way flow, which keeps its
        // own merged edge.
        const key = `${source}\u0000${target}${edge.data?.direction === 'backward' ? '\u0000backward' : ''}`;
        const uniqueId = edge.data?.['unique-id'] as string | undefined;
        const known = lifted.get(key);
        if (known) {
            if (uniqueId) known.ids.add(uniqueId);
            known.count++;
            known.active ||= !!edge.data?.flowActive;
            known.visited ||= !!edge.data?.flowVisited;
            continue;
        }
        const entry = {
            edge: { ...edge, id: `folded:${edge.id}`, source, target },
            count: 1,
            ids: new Set(uniqueId ? [uniqueId] : []),
            active: !!edge.data?.flowActive,
            visited: !!edge.data?.flowVisited,
        };
        lifted.set(key, entry);
        edges.push(entry.edge);
    }
    for (const { edge, count, ids, active, visited } of lifted.values()) {
        const relationships = ids.size || count;
        if (relationships > 1) {
            edge.data = {
                ...edge.data,
                description: `${relationships} relationships`,
                ownDescription: edge.data?.description,
                relationshipIds: [...ids],
                ...(edge.data?.flowActive !== undefined || active ? { flowActive: active } : {}),
                ...(edge.data?.flowVisited !== undefined || visited ? { flowVisited: visited } : {}),
            };
        }
    }
    return { ...parsed, nodes, edges };
}

/** The clear space that `makeRoom()` leaves between an opened container and the nodes it pushes away. */
export const ROOM_GAP = 40;

interface Size {
    width: number;
    height: number;
}

/**
 * The nodes with room made for the containers that just opened, in a layout that keeps its positions, such as a
 * saved or dragged one. An opened container stays where it is. Each node beside it that it now covers moves right or
 * down, the shorter way, and pushes on in the same way. A container whose nodes then reach past it grows, and makes
 * room around itself in turn. A card takes its size from `measured`, the sizes React Flow drew the cards at.
 */
export function makeRoom(nodes: Node[], opened: ReadonlySet<string>, measured: ReadonlyMap<string, Size> = new Map()): Node[] {
    const working = nodes.map((node) => ({ ...node, position: { ...node.position } }));
    const byId = new Map(working.map((node) => [node.id, node]));
    const sizeOf = (node: Node): Size => ({
        width: node.width ?? measured.get(node.id)?.width ?? (node.style?.width as number | undefined) ?? 220,
        height: node.height ?? measured.get(node.id)?.height ?? (node.style?.height as number | undefined) ?? 80,
    });
    const side = GRAPH_LAYOUT.SYSTEM_NODE_SIDE_PADDING;
    let moved = false;
    let grown = [...opened].filter((id) => byId.has(id));
    while (grown.length > 0) {
        const parents = new Set<string>();
        for (const id of grown) {
            const parentId = byId.get(id)!.parentId;
            const siblings = working.filter((node) => node.parentId === parentId);
            const queue = [byId.get(id)!];
            // Each push moves a node right or down, so the pushes end. The cap guards against a cycle all the same.
            for (let steps = 0; queue.length > 0 && steps < 10_000; steps++) {
                const mover = queue.shift()!;
                const a = { ...mover.position, ...sizeOf(mover) };
                for (const other of siblings) {
                    if (other === mover || other.id === id) continue;
                    const b = { ...other.position, ...sizeOf(other) };
                    const apart = b.x >= a.x + a.width + ROOM_GAP || b.x + b.width + ROOM_GAP <= a.x
                        || b.y >= a.y + a.height + ROOM_GAP || b.y + b.height + ROOM_GAP <= a.y;
                    if (apart) continue;
                    const right = a.x + a.width + ROOM_GAP - b.x;
                    const down = a.y + a.height + ROOM_GAP - b.y;
                    if (right <= down) other.position.x += right;
                    else other.position.y += down;
                    moved = true;
                    queue.push(other);
                }
            }
            if (parentId) parents.add(parentId);
        }
        grown = [];
        for (const parentId of parents) {
            const parent = byId.get(parentId)!;
            const children = working.filter((node) => node.parentId === parentId);
            const { width, height } = sizeOf(parent);
            const needed = {
                width: Math.max(width, ...children.map((child) => child.position.x + sizeOf(child).width + side)),
                height: Math.max(height, ...children.map((child) => child.position.y + sizeOf(child).height + side)),
            };
            if (needed.width <= width && needed.height <= height) continue;
            Object.assign(parent, { ...needed, style: { ...parent.style, ...needed } });
            grown.push(parentId);
        }
    }
    return moved ? working : nodes;
}

/**
 * An animation frame on the nodes as they are drawn now, so that a selection made while the nodes move stays. A node
 * that a drag holds keeps its place. The frame gives the opacity, so it must carry the search that shows now.
 */
export function onDrawn(drawn: Node[], frame: Node[]): Node[] {
    const now = new Map(drawn.map((node) => [node.id, node]));
    return frame.map((node) => {
        const shown = now.get(node.id);
        if (!shown) return node;
        return {
            ...node,
            selected: shown.selected,
            position: shown.dragging ? shown.position : node.position,
            dragging: shown.dragging,
        };
    });
}

/** How long a fold or an open moves the nodes to their new places. */
export const FOLD_MS = 450;

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOut = (t: number) => 1 - (1 - t) ** 3;

/**
 * The nodes part of the way, `t` from 0 to 1, from where they were drawn to where a fold or an open puts them. A node
 * in both moves, and a container also changes size. A node that the change adds fades in over the second half; one
 * that it hides stays where it was and fades out over the first half, so it is gone before its container is small.
 */
export function foldFrame(from: Node[], to: Node[], t: number, ease: (t: number) => number = easeOut): Node[] {
    const before = new Map(from.map((node) => [node.id, node]));
    const after = new Set(to.map((node) => node.id));
    const k = ease(t);
    const fade = (node: Node, opacity: number): Node =>
        (node.style?.opacity === undefined ? { ...node, style: { ...node.style, opacity } } : node);
    const moved = to.map((node): Node => {
        const old = before.get(node.id);
        if (!old) return fade(node, Math.max(0, 2 * t - 1));
        const position = { x: mix(old.position.x, node.position.x, k), y: mix(old.position.y, node.position.y, k) };
        if (node.type !== 'group' || old.width === undefined || old.height === undefined || node.width === undefined || node.height === undefined) {
            return { ...node, position };
        }
        const size = { width: mix(old.width, node.width, k), height: mix(old.height, node.height, k) };
        return { ...node, position, ...size, style: { ...node.style, ...size } };
    });
    const leaving = from.filter((node) => !after.has(node.id) && (!node.parentId || before.has(node.parentId)) && t < 0.5)
        .map((node) => fade({ ...node, selected: false }, 1 - 2 * t));
    return [...moved, ...leaving];
}
