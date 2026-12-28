/**
 * Edits of `connects` and `interacts` lines. A `connects` is one line. An `interacts` has a line to each
 * target, and all of them have its ID.
 */
import { fileValue, valueText } from './value-text';
import { MarkerType, updateEdge, type Connection, type Edge, type Node } from 'reactflow';
import type { CalmFlow } from '../../core/types';
import { calmIdOf } from './node-instances';
import { freeAutomaticEnds, isAutomaticEnd } from '../utils/line-ends';

type Data = Record<string, unknown>;

/** The interfaces of one end of a `connects`, with the node that they belong to. */
export interface ConnectsEnd {
    node: string;
    interfaces?: unknown;
}

export interface CombineCandidate {
    relId: string;
    label: string;
    /** The values that the line loses when it joins this relationship. */
    lost: string[];
}

const dataOf = (edge: Edge) => (edge.data ?? {}) as Data;
const relIdOf = (edge: Edge) => (dataOf(edge).calmRelId as string | undefined) ?? edge.id;
const isInteracts = (edge: Edge) => dataOf(edge).calmVariant === 'interacts';
const nodeOf = (nodes: Node[], flowId: string) => nodes.find((n) => n.id === flowId);
const calmId = (nodes: Node[], flowId: string) => {
    const node = nodeOf(nodes, flowId);
    return node ? calmIdOf(node) : flowId;
};

export function isActor(nodes: Node[], flowId: string): boolean {
    return (nodeOf(nodes, flowId)?.data as Data | undefined)?.calmType === 'actor';
}

// A value from the file can be of any type, and not all can become text
const textOr = (value: unknown, fallback: string) => (typeof value === 'string' && value ? value : fallback);

export function labelOf(nodes: Node[], flowId: string): string {
    return textOr((nodeOf(nodes, flowId)?.data as Data | undefined)?.label, calmId(nodes, flowId));
}

export function interfaceIdsOf(nodes: Node[], flowId: string): string[] {
    const interfaces = (nodeOf(nodes, flowId)?.data as Data | undefined)?.interfaces;
    if (!Array.isArray(interfaces)) return [];
    return interfaces.map((i) => (i as Data | null)?.['unique-id']).filter((id): id is string => typeof id === 'string' && id !== '');
}

/** The interfaces that a `connects` line uses at one end. Those of a node that the end has left do not count. */
export function usedInterfaces(nodes: Node[], edge: Edge, end: 'source' | 'destination'): string[] {
    const value = dataOf(edge)[`${end}End`] as ConnectsEnd | undefined;
    const flowId = end === 'source' ? edge.source : edge.target;
    if (value?.node !== calmId(nodes, flowId) || !Array.isArray(value.interfaces)) return [];
    return value.interfaces.filter((id): id is string => typeof id === 'string');
}

/** The label and arrows of a line, from its data. */
export function drawn(edge: Edge, data: Data): Edge {
    const variant = (data.calmVariant as string) ?? 'connects';
    const custom = ['connects', 'interacts', 'deployed-in', 'composed-of', 'options'].includes(variant) ? '' : variant;
    const text = valueText(data.protocol) || (data.description as string) || custom;
    const label = text && text.length > 30 ? text.slice(0, 30) + '...' : text;
    const direction = (data.direction as string) ?? 'source-to-target';
    const arrow = { type: MarkerType.ArrowClosed, width: 15, height: 15 };
    return {
        ...edge,
        data,
        label,
        markerEnd: direction === 'source-to-target' ? arrow : undefined,
        markerStart: direction === 'target-to-source' ? arrow : undefined,
    };
}

export function newRelationshipId(edges: Edge[], documentText: string): string {
    const used = new Set(edges.flatMap((e) => [e.id, relIdOf(e)]));
    const base = `rel-${Date.now()}`;
    let id = base;
    for (let n = 2; used.has(id) || documentText.includes(`"${id}"`); n++) id = `${base}-${n}`;
    return id;
}

/** A new type for one line. `swap` turns the line round, so that its target becomes the actor. */
export function changeType(
    edges: Edge[],
    edgeId: string,
    type: string,
    { newId, swap = false }: { newId: string; swap?: boolean },
): Edge[] {
    const line = edges.find((e) => e.id === edgeId);
    if (!line) return edges;
    const data: Data = { ...dataOf(line), calmVariant: type };
    let changed: Edge = line;
    const others = edges.filter((e) => e !== line && relIdOf(e) === relIdOf(line));
    if (type === 'interacts') {
        delete data.sourceEnd;
        delete data.destinationEnd;
        if (swap) {
            // The points were chosen for the line the other way round, so the turned line has none
            const { sourceHandle: _source, targetHandle: _target, ...rest } = line;
            changed = { ...rest, source: line.target, target: line.source };
            if (data.direction !== 'none') data.direction = 'source-to-target';
        }
        // Lines of one relationship have one actor
        if (others.some((e) => isInteracts(e) && e.source !== changed.source)) data.calmRelId = newId;
    } else if (isInteracts(line) && others.length > 0) {
        data.calmRelId = newId;
        // The new relationship keeps the fields of the old one that the canvas does not edit
        data.splitFrom = dataOf(line).splitFrom ?? relIdOf(line);
    }
    return edges.map((e) => (e === line ? drawn(changed, data) : e));
}

const LOSABLE: [string, string][] = [
    ['description', 'description'],
    ['protocol', 'protocol'],
    ['controls', 'controls'],
    ['edgeMetadata', 'metadata'],
];

const isEmpty = (value: unknown) =>
    value === undefined || value === '' || (typeof value === 'object' && value !== null && Object.keys(value).length === 0);

/** Whether two drawings are of one node. */
export function isSameNode(nodes: Node[], first: string, second: string): boolean {
    return calmId(nodes, first) === calmId(nodes, second);
}

/** The keys of a relationship that the data of a line holds. */
const LINE_KEYS = new Set(['unique-id', 'relationship-type', 'description', 'protocol', 'controls', 'metadata']);

function relationshipsOf(documentText: string): Data[] {
    try {
        const relationships = (JSON.parse(documentText) as { relationships?: unknown } | null)?.relationships;
        return Array.isArray(relationships) ? relationships.map((r) => (r ?? {}) as Data) : [];
    } catch {
        return [];
    }
}

/** The `interacts` relationships of `actor` that a line to `target` can join. */
export function combineCandidates(
    nodes: Node[],
    edges: Edge[],
    edgeId: string,
    actor: string,
    target: string,
    documentText: string,
): CombineCandidate[] {
    const line = edges.find((e) => e.id === edgeId);
    if (!line || !isActor(nodes, actor)) return [];
    const groups = new Map<string, Edge[]>();
    for (const e of edges) {
        if (e !== line && isInteracts(e) && relIdOf(e) !== relIdOf(line)) {
            groups.set(relIdOf(e), [...(groups.get(relIdOf(e)) ?? []), e]);
        }
    }
    const relationships = relationshipsOf(documentText);
    const fieldsOf = (id: unknown) => relationships.find((r) => r['unique-id'] === id) ?? {};
    const own = fieldsOf(dataOf(line).splitFrom ?? relIdOf(line));
    return [...groups].flatMap(([relId, lines]) => {
        const first = lines[0]!;
        if (calmId(nodes, first.source) !== calmId(nodes, actor)) return [];
        if (lines.some((e) => calmId(nodes, e.target) === calmId(nodes, target))) return [];
        const lost = LOSABLE.filter(([key]) => {
            const value = fileValue(dataOf(line), key);
            return !isEmpty(value) && JSON.stringify(value) !== JSON.stringify(fileValue(dataOf(first), key));
        }).map(([, name]) => name);
        const kept = fieldsOf(dataOf(first).splitFrom ?? relId);
        lost.push(...Object.keys(own).filter((key) => !LINE_KEYS.has(key) && JSON.stringify(own[key]) !== JSON.stringify(kept[key])));
        const description = textOr(dataOf(first).description, '');
        return [{ relId, label: description ? `${description} (${relId})` : relId, lost }];
    });
}

/** The line joins an `interacts` relationship and takes its values. */
export function combine(edges: Edge[], edgeId: string, relId: string): Edge[] {
    const line = edges.find((e) => e.id === edgeId);
    const first = edges.find((e) => isInteracts(e) && relIdOf(e) === relId);
    if (!line || !first) return edges;
    const joined = drawn(
        { ...line, source: first.source, sourceHandle: first.sourceHandle, targetHandle: first.targetHandle },
        { ...dataOf(first) },
    );
    // Last, so that the relationship is still written from its own first line
    return [...edges.filter((e) => e !== line), joined];
}

/** Flows go the other way along `relId`, whose ends were swapped. */
export function reverseFlows(flows: CalmFlow[], relId: string): CalmFlow[] {
    return flows.map((flow) => {
        if (!Array.isArray(flow?.transitions) || !flow.transitions.some((t) => t?.['relationship-unique-id'] === relId)) return flow;
        return {
            ...flow,
            transitions: flow.transitions.map((t) => (t?.['relationship-unique-id'] === relId
                ? { ...t, direction: t.direction === 'destination-to-source' ? 'source-to-destination' as const : 'destination-to-source' as const }
                : t)),
        };
    });
}

/** Lines that use the interface `from` of `node` use `to` instead. */
export function repointInterfaces(edges: Edge[], node: string, from: string, to: string): Edge[] {
    const repoint = (value: unknown) => {
        const end = value as ConnectsEnd | undefined;
        if (end?.node !== node || !Array.isArray(end.interfaces) || !end.interfaces.includes(from)) return end;
        return { ...end, interfaces: end.interfaces.map((id) => (id === from ? to : id)) };
    };
    return edges.map((e) => {
        const { sourceEnd, destinationEnd } = dataOf(e);
        const source = repoint(sourceEnd);
        const destination = repoint(destinationEnd);
        if (source === sourceEnd && destination === destinationEnd) return e;
        return { ...e, data: { ...e.data, sourceEnd: source, destinationEnd: destination } };
    });
}

/** Flows that use `from` use `to` instead. */
export function repointFlows(flows: CalmFlow[], from: string, to: string): CalmFlow[] {
    return flows.map((flow) => {
        if (!Array.isArray(flow?.transitions) || !flow.transitions.some((t) => t?.['relationship-unique-id'] === from)) return flow;
        return {
            ...flow,
            transitions: flow.transitions.map((t) =>
                t?.['relationship-unique-id'] === from ? { ...t, 'relationship-unique-id': to } : t),
        };
    });
}

/** Whether a decision of an `options` relationship names `relId`. The canvas cannot change those. */
export function isDecisionTarget(documentText: string, relId: string): boolean {
    try {
        const relationships = (JSON.parse(documentText) as { relationships?: unknown }).relationships;
        return Array.isArray(relationships) && relationships.some((r) => {
            const decisions = (r as Data | null)?.['relationship-type'] as Data | undefined;
            return Array.isArray(decisions?.options)
                && decisions.options.some((d) => (d as { relationships?: unknown[] } | null)?.relationships?.includes(relId));
        });
    } catch {
        return false;
    }
}

/** A line end moved to another connection point. A move that gives a target twice, or makes the actor a target, is refused. */
export function reconnect(nodes: Node[], edges: Edge[], oldEdge: Edge, connection: Connection): Edge[] {
    if (!isInteracts(oldEdge)) {
        const next = updateEdge(oldEdge, connection, edges);
        const line = next.find((e) => !edges.includes(e));
        return line ? freeAutomaticEnds(nodes, next, line) : next;
    }
    const source = connection.source!;
    const target = connection.target!;
    const inGroup = (e: Edge) => isInteracts(e) && relIdOf(e) === relIdOf(oldEdge);
    const actor = calmId(nodes, source);
    const to = calmId(nodes, target);
    const newActor = actor !== calmId(nodes, oldEdge.source);
    const retargeted = to !== calmId(nodes, oldEdge.target);
    const others = edges.filter((e) => e.id !== oldEdge.id && inGroup(e)).map((e) => calmId(nodes, e.target));
    if ((newActor && [to, ...others].includes(actor)) || (retargeted && [actor, ...others].includes(to))) return edges;
    // The relationship is written from one of its lines, so each takes the new actor and connection point.
    // The lines stay in place, as their order is the order of the targets.
    const line = edges.find((e) => e.id === oldEdge.id)!;
    const moved: Pick<Edge, 'sourceHandle' | 'targetHandle'> = {};
    for (const [node, handle] of [['source', 'sourceHandle'], ['target', 'targetHandle']] as const) {
        const point = connection[handle];
        // The same name on another node is another point
        const stayed = connection[node] === oldEdge[node] && point === (oldEdge[handle] ?? null);
        if (stayed || point === line[handle]) continue;
        const dropped = { ...line, source, target, [handle]: point };
        const next = edges.map((e) => (e === line ? dropped : e));
        moved[handle] = isAutomaticEnd(nodes, next, dropped, handle) ? undefined : point;
    }
    return edges.map((e) => {
        if (e.id === oldEdge.id) return { ...e, ...moved, source, target };
        return inGroup(e) ? { ...e, ...moved, ...(newActor ? { source } : {}) } : e;
    });
}
