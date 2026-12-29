import type { Node } from 'reactflow';
import type { ContainmentType } from '../transforms/calm-editor-transformer';
import { typeOfMembers } from '../transforms/containment-membership';
import { calmIdOf } from '../transforms/node-instances';

export const NEW_CONTAINER_SIZE = { width: 400, height: 300 };
/** The height that the name of a container takes at its top. A member is not put over it. */
export const TITLE_HEIGHT = 30;
const PLAIN_NODE_SIZE = { width: 100, height: 40 };
/** A node of these types is never made a container by a drop. */
const CANNOT_CONTAIN = new Set(['actor']);

/**
 * The type that a node dropped into `parentId` takes: that of the members it has now, then the type the
 * container records, then `deployed-in`.
 */
export function joinTypeOf(parentId: string, nodes: Node[]): ContainmentType {
    const container = nodes.find((n) => n.id === parentId);
    return typeOfMembers(container ? calmIdOf(container) : parentId, nodes.filter((n) => n.parentId === parentId))
        ?? (container?.data as { containmentType?: ContainmentType } | undefined)?.containmentType
        ?? 'deployed-in';
}

export const otherContainmentType = (type: ContainmentType): ContainmentType =>
    type === 'deployed-in' ? 'composed-of' : 'deployed-in';

/**
 * Puts the nodes in the container. They move as one group, so that they keep their arrangement. `type` is the
 * type of the new memberships. It is `joinTypeOf` when not given.
 */
export function makeContainment(parentId: string, childIds: string[], nodes: Node[], type?: ContainmentType): Node[] {
    let depth = 1;
    let currentId: string | undefined = parentId;
    while (currentId) {
        const parent = nodes.find((n) => n.id === currentId);
        if (parent?.parentId) {
            depth++;
            currentId = parent.parentId as string;
        } else {
            break;
        }
    }

    const container = nodes.find((n) => n.id === parentId)!;
    const containerId = calmIdOf(container);
    // It is kept on the member, so that a later change to another member does not change this one.
    const joinType = type ?? joinTypeOf(parentId, nodes);
    // The size that the container has after this edit: a plain node grows to the size of a new one, and keeps a larger size.
    const size = container.type === 'container'
        ? { width: container.width ?? NEW_CONTAINER_SIZE.width, height: container.height ?? NEW_CONTAINER_SIZE.height }
        : { width: Math.max(container.width ?? 0, NEW_CONTAINER_SIZE.width), height: Math.max(container.height ?? 0, NEW_CONTAINER_SIZE.height) };

    const parentPos = getAbsolutePosition(container, nodes);
    const joining = new Map(nodes.filter((n) => childIds.includes(n.id)).map((n) => {
        const at = getAbsolutePosition(n, nodes);
        return [n.id, { x: at.x - parentPos.x, y: at.y - parentPos.y, width: n.width ?? PLAIN_NODE_SIZE.width, height: n.height ?? PLAIN_NODE_SIZE.height }];
    }));
    // The pointer chooses the target, so a node can be partly outside it. New members start inside: the group
    // moves as far as that needs, and a group larger than the container starts at its corner, below its name.
    const shift = (side: 'x' | 'y', length: 'width' | 'height', least: number) => {
        const boxes = [...joining.values()];
        const from = Math.min(...boxes.map((b) => b[side]));
        const room = size[length] - (Math.max(...boxes.map((b) => b[side] + b[length])) - from);
        return Math.max(least, Math.min(from, room)) - from;
    };
    const dx = shift('x', 'width', 0), dy = shift('y', 'height', TITLE_HEIGHT);
    const joinedIds = new Set(nodes.filter((n) => joining.has(n.id)).map(calmIdOf));

    return nodes.map((node) => {
        if (node.id === parentId && node.type !== 'container') {
            // A plain node is small, so it grows to the size of a new container
            return {
                ...node,
                type: 'container',
                ...size,
                style: { ...node.style, ...size },
                data: { ...node.data, containmentType: joinType },
            };
        }
        // Each drawing of a node records the choice: the save reads it from any one of them
        if (!joinedIds.has(calmIdOf(node))) return node;
        const data = node.data as { membershipChoice?: Record<string, ContainmentType> } | undefined;
        const chosen = { ...node, data: { ...node.data, membershipChoice: { ...data?.membershipChoice, [containerId]: joinType } } };
        const box = joining.get(node.id);
        return box ? { ...chosen, parentId, zIndex: depth, position: { x: box.x + dx, y: box.y + dy } } : chosen;
    });
}

export function removeContainment(childId: string, nodes: Node[]): Node[] {
    const child = nodes.find((n) => n.id === childId);
    if (!child || !child.parentId) return nodes;

    const absolutePos = getAbsolutePosition(child, nodes);

    return nodes.map((node) => {
        if (node.id !== childId) return node;
        const { parentId: _pid, zIndex: _z, ...rest } = node as any;
        return { ...rest, position: absolutePos } as Node;
    });
}

function isInsideBounds(
    point: { x: number; y: number },
    bounds: { x: number; y: number; width: number; height: number },
): boolean {
    return point.x >= bounds.x && point.x <= bounds.x + bounds.width
        && point.y >= bounds.y && point.y <= bounds.y + bounds.height;
}

/** The container drawn on top at `point`: the deepest, then the last. */
export function containerAt(point: { x: number; y: number }, nodes: Node[], excluded = new Set<string>()): Node | undefined {
    let found: Node | undefined;
    for (const n of nodes) {
        if (n.type !== 'container' || excluded.has(n.id)) continue;
        const { x, y } = getAbsolutePosition(n, nodes);
        const bounds = { x, y, width: ((n as any).width ?? 400) as number, height: ((n as any).height ?? 300) as number };
        if (isInsideBounds(point, bounds) && (n.zIndex ?? 0) >= (found?.zIndex ?? 0)) found = n;
    }
    return found;
}

/**
 * Where nodes dropped at `point` go: the container drawn there, or a plain node drawn there, which then
 * becomes a container. A plain node is drawn above a container. A node in `excluded` is not a target, nor
 * is an actor.
 */
export function dropTargetAt(point: { x: number; y: number }, nodes: Node[], excluded: Set<string>): Node | undefined {
    let plain: Node | undefined;
    for (const n of nodes) {
        if (n.type === 'container' || excluded.has(n.id)) continue;
        if (CANNOT_CONTAIN.has((n.data as { calmType?: string } | undefined)?.calmType ?? '')) continue;
        const { x, y } = getAbsolutePosition(n, nodes);
        const bounds = { x, y, width: n.width ?? PLAIN_NODE_SIZE.width, height: n.height ?? PLAIN_NODE_SIZE.height };
        if (isInsideBounds(point, bounds) && (n.zIndex ?? 0) >= (plain?.zIndex ?? 0)) plain = n;
    }
    return plain ?? containerAt(point, nodes, excluded);
}

/** Where the pointer was at the end of a drag, in screen coordinates. A touch has no `clientX`. */
export function pointerOf(event: unknown): { x: number; y: number } | undefined {
    const e = event as { clientX?: unknown; clientY?: unknown; changedTouches?: ArrayLike<{ clientX: number; clientY: number }> } | null;
    const at = typeof e?.clientX === 'number' && typeof e.clientY === 'number' ? e : e?.changedTouches?.[0];
    return at && typeof at.clientX === 'number' && typeof at.clientY === 'number' ? { x: at.clientX, y: at.clientY } : undefined;
}

export function getAbsolutePosition(node: Node, allNodes: Node[]): { x: number; y: number } {
    let x = node.position.x;
    let y = node.position.y;
    let current = node;
    while (current.parentId) {
        const parent = allNodes.find((n) => n.id === current.parentId);
        if (!parent) break;
        x += parent.position.x;
        y += parent.position.y;
        current = parent;
    }
    return { x, y };
}
