import type { Node } from 'reactflow';
import type { ContainmentType } from '../transforms/calm-editor-transformer';
import { typeOfMembers } from '../transforms/containment-membership';
import { calmIdOf } from '../transforms/node-instances';

const NEW_CONTAINER_SIZE = { width: 400, height: 300 };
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

/** `type` is the type of the new membership. It is `joinTypeOf` when not given. */
export function makeContainment(parentId: string, childId: string, nodes: Node[], type?: ContainmentType): Node[] {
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

    const container = nodes.find((n) => n.id === parentId);
    const containerId = container ? calmIdOf(container) : parentId;
    // It is kept on the member, so that a later change to another member does not change this one.
    const joinType = type ?? joinTypeOf(parentId, nodes);

    return nodes.map((node) => {
        if (node.id === parentId && node.type !== 'container') {
            // A plain node is small, so it grows to the size of a new container
            const width = Math.max(node.width ?? 0, NEW_CONTAINER_SIZE.width);
            const height = Math.max(node.height ?? 0, NEW_CONTAINER_SIZE.height);
            return {
                ...node,
                type: 'container',
                width,
                height,
                style: { ...node.style, width, height },
                data: { ...node.data, containmentType: joinType },
            };
        }
        if (node.id === childId) {
            const parentNode = nodes.find((n) => n.id === parentId);
            const parentPos = getAbsolutePosition(parentNode!, nodes);
            const childAbsPos = getAbsolutePosition(node, nodes);
            // The pointer chooses the target, so the corner of the node can be outside it. A member stays inside.
            // The size that the container has after this edit: a plain node grows to the size of a new one, and keeps a larger size.
            const size = parentNode?.type === 'container'
                ? { width: parentNode.width ?? NEW_CONTAINER_SIZE.width, height: parentNode.height ?? NEW_CONTAINER_SIZE.height }
                : { width: Math.max(parentNode?.width ?? 0, NEW_CONTAINER_SIZE.width), height: Math.max(parentNode?.height ?? 0, NEW_CONTAINER_SIZE.height) };
            const room = {
                x: Math.max(0, size.width - (node.width ?? PLAIN_NODE_SIZE.width)),
                y: Math.max(0, size.height - (node.height ?? PLAIN_NODE_SIZE.height)),
            };
            const relativePos = {
                x: Math.min(room.x, Math.max(0, childAbsPos.x - parentPos.x)),
                y: Math.min(room.y, Math.max(0, childAbsPos.y - parentPos.y)),
            };
            const data = node.data as { membershipChoice?: Record<string, ContainmentType> } | undefined;
            return {
                ...node,
                parentId,
                extent: 'parent' as const,
                zIndex: depth,
                position: relativePos,
                data: { ...node.data, membershipChoice: { ...data?.membershipChoice, [containerId]: joinType } },
            };
        }
        return node;
    });
}

export function removeContainment(childId: string, nodes: Node[]): Node[] {
    const child = nodes.find((n) => n.id === childId);
    if (!child || !child.parentId) return nodes;

    const absolutePos = getAbsolutePosition(child, nodes);

    return nodes.map((node) => {
        if (node.id !== childId) return node;
        const { parentId: _pid, extent: _ext, zIndex: _z, ...rest } = node as any;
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
export function containerAt(point: { x: number; y: number }, nodes: Node[]): Node | undefined {
    let found: Node | undefined;
    for (const n of nodes) {
        if (n.type !== 'container') continue;
        const { x, y } = getAbsolutePosition(n, nodes);
        const bounds = { x, y, width: ((n as any).width ?? 400) as number, height: ((n as any).height ?? 300) as number };
        if (isInsideBounds(point, bounds) && (n.zIndex ?? 0) >= (found?.zIndex ?? 0)) found = n;
    }
    return found;
}

/**
 * Where a node dropped at `point` goes: the container drawn there, or a plain node drawn there, which
 * then becomes a container. A plain node is drawn above a container. A drawing that is not the first of
 * its node is not a target, because its node has other parents. An actor is not a target either.
 */
export function dropTargetAt(point: { x: number; y: number }, nodes: Node[], dragged: Node): Node | undefined {
    let plain: Node | undefined;
    for (const n of nodes) {
        const data = (n.data ?? {}) as { calmId?: string; calmType?: string };
        if (n.type === 'container' || n.id === dragged.id || n.id !== (data.calmId ?? n.id)) continue;
        if (CANNOT_CONTAIN.has(data.calmType ?? '')) continue;
        const { x, y } = getAbsolutePosition(n, nodes);
        const bounds = { x, y, width: n.width ?? PLAIN_NODE_SIZE.width, height: n.height ?? PLAIN_NODE_SIZE.height };
        if (isInsideBounds(point, bounds) && (n.zIndex ?? 0) >= (plain?.zIndex ?? 0)) plain = n;
    }
    return plain ?? containerAt(point, nodes);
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
