import type { Node, Edge } from 'reactflow';
import type { ValidationIssue } from '../stores/canvas-store';
import { getAbsolutePosition, removeContainment } from '../utils/containment';
import { getDetailNodeVisual } from '../canvas/nodes/nodeVisuals';
import { resolveFlowNodeType } from '../canvas/node-drop';
import { calmIdOf, hasSharedDrawings, occupiedContainerIds, planDelete, reattachEdges, sameMembership, withDescendants } from './node-instances';

/** The canvas after an edit. `reload` is true when the canvas must be rebuilt from the saved file. */
interface CanvasEdit {
    nodes: Node[];
    edges: Edge[];
    reload: boolean;
}

/**
 * A container that an edit left with no member is an ordinary node again, with no record of the
 * containment. A container that was already empty, such as a new one from the palette, stays.
 */
function revertEmptied(before: Node[], after: Node[]): Node[] {
    const hadMembers = occupiedContainerIds(before);
    const hasMembers = occupiedContainerIds(after);
    return after.map((n) => {
        const id = calmIdOf(n);
        if (n.type !== 'container' || !hadMembers.has(id) || hasMembers.has(id)) return n;
        const { containmentType: _type, containerRole: _role, ...data } = n.data as Record<string, unknown>;
        const { style: _style, ...rest } = n;
        const calmType = (data.calmType as string | undefined) ?? 'system';
        const { width, height } = getDetailNodeVisual(calmType);
        return { ...rest, type: resolveFlowNodeType(calmType), width, height, data };
    });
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
    const touches = (e: Edge) => deletedIds.has(e.source) || deletedIds.has(e.target);
    const removed = nodes.filter((n) => deletedIds.has(n.id));
    return {
        nodes: revertEmptied(nodes, remaining),
        edges: [...edges.filter((e) => !touches(e)), ...reattachEdges(edges.filter(touches), removed, remaining)],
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
        nodes: revertEmptied(nodes, removeContainment(nodeId, remaining)),
        edges: [...edges.filter((e) => !touches(e)), ...reattachEdges(edges.filter(touches), nodes.filter((n) => others.has(n.id)), remaining)],
        reload: hasSharedDrawings(nodes),
    };
}

/** Puts the error and warning counts of each CALM node on every drawing of it, for the badges. */
export function withIssueCounts(nodes: Node[], issues: ValidationIssue[]): Node[] {
    const counts: Record<string, { errors: number; warnings: number }> = {};
    for (const issue of issues) {
        if (!issue.nodeId) continue;
        const c = counts[issue.nodeId] ?? { errors: 0, warnings: 0 };
        if (issue.severity === 'error') c.errors++;
        else if (issue.severity === 'warning') c.warnings++;
        counts[issue.nodeId] = c;
    }
    return nodes.map((n) => {
        const calmId = calmIdOf(n);
        return {
            ...n,
            data: { ...(n.data as Record<string, unknown>), validationErrors: counts[calmId]?.errors ?? 0, validationWarnings: counts[calmId]?.warnings ?? 0 },
        };
    });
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
    let n = 1;
    while (taken.has(`${baseId}-${n}`)) n++;
    const candidate = `${baseId}-${n}`;
    taken.add(candidate);
    return candidate;
}

/** A pasted copy of `src`: a new, independent CALM node at the top level. */
export function pastedNode(src: Node, newId: string, usedIds: Iterable<string> = []): Node {
    const data = JSON.parse(JSON.stringify(src.data)) as Record<string, unknown>;
    data.calmId = newId;
    data.label = `${data.label ?? ''} (copy)`;
    // Strip resolved definition data and memberships — the copy is independent
    delete data['definition-id'];
    delete data._resolvedControls;
    delete data.validationErrors;
    delete data.validationWarnings;
    delete data.otherParents;
    delete data.memberships;
    delete data.membershipChoice;

    if (Array.isArray(data.interfaces)) {
        const taken = new Set(usedIds);
        taken.add(newId);
        data.interfaces = data.interfaces.map((iface) => {
            if (!iface || typeof iface !== 'object') return iface;
            const record = iface as Record<string, unknown>;
            const rawId = typeof record['unique-id'] === 'string' && record['unique-id'].trim()
                ? record['unique-id']
                : `${newId}-interface`;
            return { ...record, 'unique-id': nextInterfaceId(rawId, taken) };
        });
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
