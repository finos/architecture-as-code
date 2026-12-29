import type { Edge, Node, XYPosition } from 'reactflow';
import type { ContainmentType } from '../transforms/calm-editor-transformer';
import { unparentDrawing } from '../transforms/canvas-edits';
import { calmIdOf, hasSharedDrawings } from '../transforms/node-instances';
import { dropTargetAt, joinTypeOf, makeContainment, otherContainmentType } from './containment';

/** What a drop does. The outline and the drop both use it, so a drop does what the outline shows. */
export interface DropPlan {
    /** The dragged nodes, without those inside another dragged node, which move with it */
    moving: Node[];
    /** The drawing that takes the nodes. None for the empty canvas. */
    target?: Node;
    /** The type of the new memberships */
    type?: ContainmentType;
    joining: string[];
    leaving: string[];
    /** The target is one of the dragged nodes, or a member of one */
    cycle: boolean;
}

/** `calmId` and the containers that hold it, in every drawing */
function holdersOf(calmId: string, nodes: Node[]): Set<string> {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const found = new Set([calmId]);
    for (const id of found) {
        for (const n of nodes) {
            if (calmIdOf(n) !== id) continue;
            const parent = n.parentId ? byId.get(n.parentId) : undefined;
            if (parent) found.add(calmIdOf(parent));
            for (const other of (n.data as { otherParents?: string[] }).otherParents ?? []) found.add(other);
        }
    }
    return found;
}

function selfAndMembers(ids: Set<string>, nodes: Node[]): Set<string> {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const inside = (n: Node): boolean => ids.has(n.id) || (!!n.parentId && !!byId.get(n.parentId) && inside(byId.get(n.parentId)!));
    return new Set(nodes.filter(inside).map((n) => n.id));
}

/**
 * `from` is where a drag started. What was under the pointer there stays no change: a click that moves a
 * little over an overlap must not edit the architecture.
 */
export function planDrop(draggedIds: string[], point: XYPosition, nodes: Node[], flip: boolean, from?: XYPosition): DropPlan {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const dragged = new Set(draggedIds);
    const moving = nodes.filter((n) => dragged.has(n.id) && !(n.parentId && selfAndMembers(dragged, nodes).has(n.parentId)));
    const excluded = selfAndMembers(dragged, nodes);
    const target = dropTargetAt(point, nodes, excluded);
    const stays = !!from && dropTargetAt(from, nodes, excluded)?.id === target?.id;
    const targetId = target && calmIdOf(target);
    const holders = targetId === undefined ? new Set<string>() : holdersOf(targetId, nodes);
    const changing = stays ? [] : moving.filter((n) => {
        const current = n.parentId ? byId.get(n.parentId) : undefined;
        return (current && calmIdOf(current)) !== targetId;
    });
    const joinType = target && joinTypeOf(target.id, nodes);
    return {
        moving,
        target,
        type: joinType && (flip ? otherContainmentType(joinType) : joinType),
        joining: target ? changing.map((n) => n.id) : [],
        leaving: changing.filter((n) => n.parentId).map((n) => n.id),
        cycle: changing.some((n) => holders.has(calmIdOf(n))),
    };
}

const sizeOf = (n: Node) => ({ width: n.width ?? 100, height: n.height ?? 40 });

/** A moved node is wholly inside its container, and each container grows to hold what is in it. */
export function fitIn(nodes: Node[], movedIds: string[]): Node[] {
    const result = new Map(nodes.map((n) => [n.id, { ...n }]));
    for (const id of movedIds) {
        for (let child = result.get(id); child?.parentId; child = result.get(child.parentId)) {
            const parent = result.get(child.parentId)!;
            child.position = { x: Math.max(0, child.position.x), y: Math.max(0, child.position.y) };
            const width = Math.max(sizeOf(parent).width, child.position.x + sizeOf(child).width);
            const height = Math.max(sizeOf(parent).height, child.position.y + sizeOf(child).height);
            if (width !== parent.width || height !== parent.height) Object.assign(parent, { width, height, style: { ...parent.style, width, height } });
        }
    }
    return nodes.map((n) => result.get(n.id)!);
}

/** ReactFlow draws a member above its container by `zIndex`, which is its depth. */
function withDepths(nodes: Node[]): Node[] {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const depthOf = (n: Node): number => (n.parentId && byId.get(n.parentId) ? depthOf(byId.get(n.parentId)!) + 1 : 0);
    return nodes.map((n) => {
        const depth = depthOf(n);
        return (n.zIndex ?? 0) === depth ? n : { ...n, zIndex: depth || undefined };
    });
}

/** A member that stays in its container cannot be left partly outside it. */
export function keptInside(node: Node, nodes: Node[]): Node {
    const parent = nodes.find((n) => n.id === node.parentId);
    if (!parent) return node;
    const within = (at: number, room: number) => Math.max(0, Math.min(at, room));
    return {
        ...node,
        position: {
            x: within(node.position.x, sizeOf(parent).width - sizeOf(node).width),
            y: within(node.position.y, sizeOf(parent).height - sizeOf(node).height),
        },
    };
}

/** `reload` is true when the canvas must be rebuilt from the saved file. */
export function applyDrop(plan: DropPlan, nodes: Node[], edges: Edge[]): { nodes: Node[]; edges: Edge[]; reload: boolean } {
    let next = { nodes, edges };
    for (const id of plan.leaving) {
        // Another dragged drawing of the same membership can have removed this one
        if (next.nodes.some((n) => n.id === id && n.parentId)) next = unparentDrawing(next.nodes, next.edges, id);
    }
    const targetId = plan.target?.id;
    for (const id of plan.joining) {
        const node = next.nodes.find((n) => n.id === id);
        const there = node && next.nodes.some((n) => n.parentId === targetId && calmIdOf(n) === calmIdOf(node));
        if (node && !there) next = { ...next, nodes: makeContainment(targetId!, id, next.nodes, plan.type) };
    }
    const staying = new Set(plan.moving.map((n) => n.id).filter((id) => !plan.joining.includes(id) && !plan.leaving.includes(id)));
    next.nodes = next.nodes.map((n) => (staying.has(n.id) ? keptInside(n, next.nodes) : n));
    const changed = plan.joining.length > 0 || plan.leaving.length > 0;
    return {
        nodes: withDepths(fitIn(next.nodes, plan.moving.map((n) => n.id))),
        edges: next.edges,
        reload: changed && hasSharedDrawings(nodes),
    };
}
