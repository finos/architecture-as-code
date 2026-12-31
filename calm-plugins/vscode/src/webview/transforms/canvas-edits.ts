import { fileValue, isComplex } from './value-text';
import { idPart } from './fallback-ids';
import type { Node, Edge } from 'reactflow';
import { getAbsolutePosition, removeContainment, NEW_CONTAINER_SIZE } from '../utils/containment';
import { getDetailNodeVisual } from '../canvas/nodes/nodeVisuals';
import { resolveFlowNodeType } from '../canvas/node-drop';
import { membershipOf } from './containment-membership';
import { calmIdOf, hasSharedDrawings, occupiedContainerIds, planDelete, reattachEdges, sameMembership, withDescendants } from './node-instances';

/** The canvas after an edit. `reload` is true when the canvas must be rebuilt from the saved file. */
interface CanvasEdit {
    nodes: Node[];
    edges: Edge[];
    reload: boolean;
}

/** A container that an edit empties stays a container. It records the type that its members had. */
export function keepEmptied(before: Node[], after: Node[]): Node[] {
    const hasMembers = occupiedContainerIds(after);
    return after.map((n) => {
        const id = calmIdOf(n);
        if (n.type !== 'container' || hasMembers.has(id)) return n;
        const members = before.filter((m) => m.parentId === n.id);
        if (members.length === 0) return n;
        const type = membershipOf(members[0]!, n, members);
        return type === 'both' ? n : { ...n, data: { ...n.data, containmentType: type } };
    });
}

/** Makes a node with no members an empty container, or an ordinary node again. */
export function asContainer(node: Node, container: boolean): Node {
    const { containmentType: _type, containerRole: _role, ...data } = node.data as Record<string, unknown>;
    const { style: _style, ...rest } = node;
    const calmType = (data.calmType as string | undefined) ?? 'system';
    if (container) {
        const { width, height } = NEW_CONTAINER_SIZE;
        return { ...rest, type: 'container', width, height, style: { width, height }, data: { ...data, containmentType: 'deployed-in' } };
    }
    const { width, height } = getDetailNodeVisual(calmType);
    return { ...rest, type: resolveFlowNodeType(calmType), width, height, data };
}

/**
 * Deletes drawings. `deletedNodes` is what React Flow passes: the picked drawings and those nested in them.
 * Edges of a deleted drawing move to a drawing of the same CALM node that remains.
 */
export function deleteDrawings(nodes: Node[], edges: Edge[], deletedNodes: Node[]): CanvasEdit {
    const { deletedIds, keptRoots } = planDelete(deletedNodes, nodes);
    const byId = new Map(nodes.map((n) => [n.id, n]));
    // Measured from the drawing before it left its container
    const moved = new Map(keptRoots.map((n) => [n.id, { ...n, position: getAbsolutePosition(byId.get(n.id)!, nodes) }]));
    const remaining = nodes.filter((n) => !deletedIds.has(n.id)).map((n) => moved.get(n.id) ?? n);
    const removed = nodes.filter((n) => deletedIds.has(n.id));
    return {
        nodes: keepEmptied(nodes, remaining),
        // In place, as the order of the lines is the order of the targets in the file
        edges: reattachEdges(edges, removed, remaining),
        reload: hasSharedDrawings(nodes),
    };
}

/** Moves a drawing out of its container. The membership leaves every drawing of it. */
export function unparentDrawing(nodes: Node[], edges: Edge[], nodeId: string): CanvasEdit {
    const node = nodes.find((n) => n.id === nodeId);
    const others = node ? withDescendants(new Set(sameMembership(node, nodes).map((n) => n.id)), nodes) : new Set<string>();
    const remaining = nodes.filter((n) => !others.has(n.id));
    const touches = (e: Edge) => others.has(e.source) || others.has(e.target);
    return {
        nodes: keepEmptied(nodes, removeContainment(nodeId, remaining)),
        edges: [...edges.filter((e) => !touches(e)), ...reattachEdges(edges.filter(touches), nodes.filter((n) => others.has(n.id)), remaining)],
        reload: hasSharedDrawings(nodes),
    };
}

/** All node, interface, and relationship IDs currently used on the canvas. */
export function usedIdsOf(nodes: Node[], edges: Edge[] = []): Set<string> {
    const ids = new Set<string>();
    for (const n of nodes) {
        ids.add(calmIdOf(n));
        const interfaces = (n.data as { interfaces?: unknown } | undefined)?.interfaces;
        if (Array.isArray(interfaces)) {
            for (const iface of interfaces) {
                const id = iface && typeof iface === 'object' ? (iface as Record<string, unknown>)['unique-id'] : undefined;
                if (typeof id === 'string' && id) ids.add(id);
            }
        }
    }
    for (const e of edges) {
        if (e.id) ids.add(e.id);
    }
    return ids;
}

function nextInterfaceId(baseId: string, taken: Set<string>): string {
    const base = idPart(baseId);
    let n = 1;
    while (taken.has(`${base}-${n}`)) n++;
    const candidate = `${base}-${n}`;
    taken.add(candidate);
    return candidate;
}

/** `interfaces` for a new node, each with an ID that is not in `taken`. `keepFree` keeps an ID that is free. */
export function newInterfaceIds(interfaces: unknown[], nodeId: string, taken: Set<string>, keepFree = false): unknown[] {
    return interfaces.map((iface) => {
        if (!iface || typeof iface !== 'object') return iface;
        const record = iface as Record<string, unknown>;
        const id = typeof record['unique-id'] === 'string' && record['unique-id'].trim() ? record['unique-id'] : undefined;
        if (keepFree && id && !taken.has(id)) {
            taken.add(id);
            return record;
        }
        return { ...record, 'unique-id': nextInterfaceId(id ?? `${nodeId}-interface`, taken) };
    });
}

/** A pasted copy of `src`: a new, independent CALM node at the top level. */
export function pastedNode(src: Node, newId: string, usedIds: Iterable<string> = []): Node {
    const data = JSON.parse(JSON.stringify(src.data)) as Record<string, unknown>;
    data.calmId = newId;
    // A name that is a placeholder stays as it is, so that the file keeps the value
    if (!isComplex(fileValue(data, 'label'))) data.label = `${data.label ?? ''} (copy)`;
    // Strip resolved definition data and memberships. `definition-id` records the origin, so the copy keeps it.
    delete data._resolvedControls;
    delete data.otherParents;
    delete data.memberships;
    delete data.membershipChoice;

    if (Array.isArray(data.interfaces)) {
        data.interfaces = newInterfaceIds(data.interfaces, newId, new Set([...usedIds, newId]));
    }

    const isContainer = src.type === 'container';
    return {
        id: newId,
        type: src.type ?? 'system',
        position: { x: src.position.x + 30, y: src.position.y + 30 },
        data,
        ...(isContainer && src.width && src.height
            ? { width: src.width, height: src.height, style: { width: src.width, height: src.height } }
            : {}),
    };
}

/** One drawing per CALM node: the one that keeps the CALM id. */
export function originalsOf(nodes: Node[]): Node[] {
    return nodes.filter((n) => n.id === calmIdOf(n));
}
