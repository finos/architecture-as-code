import { optionalText, rawValues, valueText } from './value-text';
import type { ContainmentType, LayoutMap } from './calm-editor-transformer';
import type { Membership } from './containment-membership';
import type { Node, Edge } from 'reactflow';
import { MarkerType } from 'reactflow';
import dagre from '@dagrejs/dagre';
import type { CalmArchitecture } from './calm-editor-transformer';
import type { CalmFlow } from '../../core/types';
import { DEFAULT_DETAIL_NODE_VISUAL } from '../canvas/nodes/nodeVisuals';
import { fallbackIds, fallbackNodeId, fallbackRelationshipId, interactsLineId } from './fallback-ids';
import { splitEdgeMetadata } from './edge-metadata';
import { metadataValue } from './metadata-key';

export interface ParsedCALMData {
    nodes: Node[];
    edges: Edge[];
    flows: CalmFlow[];
    copiesLimited: boolean;
}

const MAX_LABEL_LENGTH = 30;

function truncate(text: string | undefined, max: number): string | undefined {
    if (!text) return text;
    return text.length > max ? text.slice(0, max) + '...' : text;
}

const NODE_WIDTH = DEFAULT_DETAIL_NODE_VISUAL.width;
const NODE_HEIGHT = DEFAULT_DETAIL_NODE_VISUAL.height;
export const GROUP_PADDING = 50;
const CONTAINER_BASE_WIDTH = 500;
const CONTAINER_BASE_HEIGHT = 350;
const CONTAINER_CHILD_WIDTH_INCREMENT = 150;
const CONTAINER_CHILD_HEIGHT_INCREMENT = 120;

/** Copies above which a node in several containers is drawn in its last container only. */
const MAX_COPIES = 1000;

interface ConnectsEntry { relId: string; src: string; dst: string; sourceInterfaces?: unknown; destinationInterfaces?: unknown; protocol?: unknown; description?: string; rawDescription?: unknown; controls?: unknown; lineStyle: string; routing: string; sourceHandle?: string; targetHandle?: string; metaDirection?: string; edgeMetadata: Record<string, unknown> | unknown[] }

export function parseCALMData(
    arch: CalmArchitecture,
    direction: 'DOWN' | 'RIGHT' = 'DOWN'
): ParsedCALMData {
    if (!arch || !arch.nodes) return { nodes: [], edges: [], flows: [], copiesLimited: false };

    const nodes: Node[] = [];
    const edges: Edge[] = [];

    // Identify containers from relationships
    const containerIds = new Set<string>();
    const containments: [string, string][] = [];
    const containerVariant = new Map<string, ContainmentType>();
    const membershipsOf = new Map<string, Record<string, Membership>>();

    for (const rel of arch.relationships ?? []) {
        const rt = rel['relationship-type'] as
            | Record<string, unknown>
            | undefined;
        if (!rt) continue;

        const deployedIn = rt['deployed-in'] as
            | { container: string; nodes: string[] }
            | undefined;
        const composedOf = rt['composed-of'] as
            | { container: string; nodes: string[] }
            | undefined;
        const containment = deployedIn ?? composedOf;

        if (containment) {
            containerIds.add(containment.container);
            const variant = deployedIn ? 'deployed-in' : 'composed-of';
            // A new member joins the first relationship of the container, so it has that type
            if (!containerVariant.has(containment.container)) containerVariant.set(containment.container, variant);
            for (const childId of containment.nodes ?? []) {
                containments.push([childId, containment.container]);
                const byContainer = membershipsOf.get(childId) ?? {};
                const known = byContainer[containment.container];
                byContainer[containment.container] = known && known !== variant ? 'both' : variant;
                membershipsOf.set(childId, byContainer);
            }
        }
    }

    // A container with no members has no relationship. The layout records it.
    const layout = metadataValue(arch.metadata, '_layout') as LayoutMap | undefined;
    for (const [id, entry] of Object.entries(layout ?? {})) {
        const variant = entry?.container;
        if (!containerIds.has(id) && (variant === 'deployed-in' || variant === 'composed-of')) {
            containerIds.add(id);
            containerVariant.set(id, variant);
        }
    }

    const nodeIds = fallbackIds(arch.nodes, fallbackNodeId);
    const calmNodes = arch.nodes.map((n, i) => ({ n, id: (n['unique-id'] as string) ?? nodeIds[i]! }));
    const ids = [...new Set(calmNodes.map(({ id }) => id))];
    const calmIds = new Set(ids);

    // Each node's first container is the one it was drawn in before nodes could have several:
    // the last that does not close a cycle. The others follow, last relationship first.
    const parentsMap = new Map<string, string[]>();
    for (const [child, container] of containments) {
        if (!reaches(parentsMap, container, child)) parentsMap.set(child, [container]);
    }
    for (const [child, container] of [...containments].reverse()) {
        const parents = parentsMap.get(child) ?? [];
        if (parents.includes(container) || reaches(parentsMap, container, child)) continue;
        parents.push(container);
        parentsMap.set(child, parents);
    }

    // A container that is already an ancestor through another container adds no drawing,
    // e.g. a service listed in both its cluster and its namespace
    const known = new Map(ids.map((id) => [id, (parentsMap.get(id) ?? []).filter((p) => calmIds.has(p))]));
    const parentsOf = new Map(ids.map((id) => {
        const parents = known.get(id)!;
        return [id, parents.filter((p) => !parents.some((q) => q !== p && reaches(known, q, p)))];
    }));

    // Parents before children
    const childrenOf = new Map<string, string[]>();
    for (const [id, parents] of parentsOf) {
        for (const p of parents) {
            const children = childrenOf.get(p) ?? [];
            children.push(id);
            childrenOf.set(p, children);
        }
    }
    const waiting = new Map(ids.map((id) => [id, parentsOf.get(id)!.length]));
    const order = ids.filter((id) => waiting.get(id) === 0);
    for (let i = 0; i < order.length; i++) {
        for (const child of childrenOf.get(order[i]) ?? []) {
            waiting.set(child, waiting.get(child)! - 1);
            if (waiting.get(child) === 0) order.push(child);
        }
    }

    // Copies multiply with each level of shared containers. Past the limit, draw each node in its
    // last container only.
    const drawings = new Map<string, number>();
    for (const id of order) {
        const parents = parentsOf.get(id)!;
        drawings.set(id, parents.length === 0 ? 1 : parents.reduce((sum, p) => sum + drawings.get(p)!, 0));
    }
    const capped = ids.reduce((sum, id) => sum + drawings.get(id)! - 1, 0) > MAX_COPIES;
    const drawnParentsOf = (id: string) => (capped ? parentsOf.get(id)!.slice(0, 1) : parentsOf.get(id)!);

    // data.otherParents keeps every membership that is not drawn, so that the save writes it back
    const otherParentsOf = new Map<string, string[]>();
    for (const [child, container] of containments) {
        if (!calmIds.has(child) || drawnParentsOf(child).includes(container)) continue;
        const others = otherParentsOf.get(child) ?? [];
        if (!others.includes(container)) others.push(container);
        otherParentsOf.set(child, others);
    }

    // Compute descendant counts for dynamic container sizing
    const descendantCount = new Map<string, number>();
    for (const id of [...order].reverse()) {
        const children = (childrenOf.get(id) ?? []).filter((c) => drawnParentsOf(c).includes(id));
        descendantCount.set(id, children.reduce((sum, c) => sum + 1 + descendantCount.get(c)!, 0));
    }

    // Build nodes. A node with several parents is drawn once in each, with everything nested in it.
    // The drawing in the first container keeps the CALM id, as before, so saved positions still apply.
    // The others are copies with the CALM id in data.calmId.
    type Instance = { id: string; parent?: string; depth: number };
    const takenIds = new Set(calmIds);
    const copyId = (id: string, parentInstance: string) => {
        const base = `${id}__in__${parentInstance}`;
        let candidate = base;
        for (let i = 2; takenIds.has(candidate); i++) candidate = `${base}_${i}`;
        takenIds.add(candidate);
        return candidate;
    };
    const instancesOf = new Map<string, Instance[]>();
    for (const id of order) {
        const instances: Instance[] = [];
        for (const p of drawnParentsOf(id)) {
            for (const parent of instancesOf.get(p)!) {
                const instanceId = instances.length === 0 ? id : copyId(id, parent.id);
                instances.push({ id: instanceId, parent: parent.id, depth: parent.depth + 1 });
            }
        }
        if (instances.length === 0) instances.push({ id, depth: 0 });
        instancesOf.set(id, instances);
    }

    for (const { n, id } of calmNodes) {
        for (const instance of instancesOf.get(id)!) {
            nodes.push(buildNode(n, id, instance.id, instance.parent, instance.depth));
        }
    }
    // React Flow needs every parent before its children
    nodes.sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));

    function buildNode(n: Record<string, unknown>, id: string, instanceId: string, parent: string | undefined, depth: number): Node {
        const isContainer = containerIds.has(id);

        const resolvedType = isContainer
            ? 'container'
            : resolveNodeType(optionalText(n['node-type']) ?? 'system');

        let containerWidth = CONTAINER_BASE_WIDTH;
        let containerHeight = CONTAINER_BASE_HEIGHT;
        if (isContainer) {
            const desc = descendantCount.get(id) ?? 0;
            containerWidth = CONTAINER_BASE_WIDTH + Math.ceil(Math.sqrt(desc)) * CONTAINER_CHILD_WIDTH_INCREMENT;
            containerHeight = CONTAINER_BASE_HEIGHT + Math.ceil(Math.sqrt(desc)) * CONTAINER_CHILD_HEIGHT_INCREMENT;
        }

        // A node can have properties of its own. A new node has no entry in the file to keep them from.
        const {
            'unique-id': _id, 'node-type': _type, name: _name, description: _description, 'definition-id': _definition,
            interfaces: _interfaces, controls: _controls, details: _details, metadata: _metadata,
            ...otherFields
        } = n;

        return {
            id: instanceId,
            type: resolvedType,
            position: { x: 0, y: 0 },
            data: {
                label: optionalText(n.name) ?? id,
                calmId: id,
                calmType: optionalText(n['node-type']) ?? 'system',
                description: valueText(n.description),
                ...rawValues({ label: n.name, calmType: n['node-type'], description: n.description }),
                interfaces: n.interfaces,
                controls: n.controls,
                details: n.details,
                metadata: n.metadata,
                'definition-id': n['definition-id'],
                containmentType: containerVariant.get(id),
                ...(Object.keys(otherFields).length ? { otherFields } : {}),
                ...(membershipsOf.has(id) ? { memberships: membershipsOf.get(id) } : {}),
                ...(otherParentsOf.has(id) ? { otherParents: otherParentsOf.get(id) } : {}),
            },
            ...(parent ? { parentId: parent, zIndex: depth } : {}),
            // Only a container has a size. ReactFlow measures a node with none, and takes one with a size as measured.
            ...(isContainer
                ? {
                      width: containerWidth,
                      height: containerHeight,
                      style: { width: containerWidth, height: containerHeight },
                  }
                : {}),
        };
    }

    // Build edges from non-containment relationships
    const connectsList: ConnectsEntry[] = [];
    const relIds = fallbackIds(arch.relationships ?? [], fallbackRelationshipId);
    for (const [index, rel] of (arch.relationships ?? []).entries()) {
        const rt = rel['relationship-type'] as
            | Record<string, unknown>
            | undefined;
        if (!rt) continue;
        const relId = (rel['unique-id'] as string) ?? relIds[index]!;

        const connects = rt.connects as
            | { source?: { node?: string; interfaces?: unknown }; destination?: { node?: string; interfaces?: unknown } }
            | undefined;
        const interacts = rt.interacts as
            | { actor?: string; nodes?: string[] }
            | undefined;

        if (connects) {
            const src = connects.source?.node;
            const dst = connects.destination?.node;
            if (src && dst) {
                const protocol = (rel as any).protocol as unknown;
                const description = optionalText((rel as any).description);
                const { lineStyle, routing, sourceHandle, targetHandle, direction: metaDirection, edgeMetadata } = splitEdgeMetadata(rel.metadata);
                connectsList.push({ relId, src, dst, sourceInterfaces: connects.source?.interfaces, destinationInterfaces: connects.destination?.interfaces, protocol, description, rawDescription: (rel as any).description, controls: (rel as any).controls, lineStyle, routing, sourceHandle, targetHandle, metaDirection, edgeMetadata });
            }
        } else if (interacts) {
            const actor = interacts.actor;
            const protocol = (rel as any).protocol as unknown;
            const description = optionalText((rel as any).description);
            const { lineStyle, routing, sourceHandle, targetHandle, direction: metaDirection = 'source-to-target', edgeMetadata } = splitEdgeMetadata(rel.metadata);
            for (const target of interacts.nodes ?? []) {
                if (actor && target) {
                    edges.push({
                        id: interactsLineId(relId, target),
                        source: actor,
                        target,
                        label: truncate(description, MAX_LABEL_LENGTH) || undefined,
                        ...(sourceHandle ? { sourceHandle } : {}),
                        ...(targetHandle ? { targetHandle } : {}),
                        data: {
                            calmVariant: 'interacts',
                            calmRelId: relId,
                            protocol,
                            description,
                            ...rawValues({ description: (rel as any).description }),
                            controls: (rel as any).controls,
                            direction: metaDirection,
                            lineStyle,
                            routing,
                            edgeMetadata,
                        },
                        type: 'tooltip',
                        ...(metaDirection === 'source-to-target' ? { markerEnd: { type: MarkerType.ArrowClosed, width: 15, height: 15 } } : {}),
                        ...(metaDirection === 'target-to-source' ? { markerStart: { type: MarkerType.ArrowClosed, width: 15, height: 15 } } : {}),
                        style: { stroke: '#94a3b8', strokeWidth: 1.5 },
                    });
                }
            }
        } else {
            // Custom/unrecognized relationship type — try to parse as source/destination shape
            const variantKey = Object.keys(rt).find((k) => k !== 'deployed-in' && k !== 'composed-of');
            if (!variantKey) continue;
            const variantData = rt[variantKey] as Record<string, unknown> | undefined;
            if (!variantData) continue;
            const src = (variantData.source as { node?: string })?.node;
            const dst = (variantData.destination as { node?: string })?.node;
            if (src && dst) {
                const protocol = (rel as any).protocol as unknown;
                const description = optionalText((rel as any).description);
                const { lineStyle, routing, sourceHandle: srcHandle, targetHandle: tgtHandle, direction: customDirection = 'source-to-target', edgeMetadata } = splitEdgeMetadata(rel.metadata);
                edges.push({
                    id: relId,
                    source: src,
                    target: dst,
                    label: truncate(valueText(protocol) || description || variantKey, MAX_LABEL_LENGTH),
                    ...(srcHandle ? { sourceHandle: srcHandle } : {}),
                    ...(tgtHandle ? { targetHandle: tgtHandle } : {}),
                    data: {
                        calmVariant: variantKey,
                        calmRelId: relId,
                        protocol,
                        description,
                        ...rawValues({ description: (rel as any).description }),
                        controls: (rel as any).controls,
                        direction: customDirection,
                        lineStyle,
                        routing,
                        edgeMetadata,
                    },
                    type: 'tooltip',
                    ...(customDirection === 'source-to-target' ? { markerEnd: { type: MarkerType.ArrowClosed, width: 15, height: 15 } } : {}),
                    ...(customDirection === 'target-to-source' ? { markerStart: { type: MarkerType.ArrowClosed, width: 15, height: 15 } } : {}),
                    style: { stroke: '#94a3b8', strokeWidth: 1.5 },
                });
            }
        }
    }

    for (const entry of connectsList) {
        const directionValue = entry.metaDirection ?? 'source-to-target';
        const arrowMarker = { type: MarkerType.ArrowClosed, width: 15, height: 15 };
        const markerEnd = directionValue === 'source-to-target' ? arrowMarker : undefined;
        const markerStart = directionValue === 'target-to-source' ? arrowMarker : undefined;

        edges.push({
            id: entry.relId,
            source: entry.src,
            target: entry.dst,
            label: truncate(valueText(entry.protocol) || entry.description, MAX_LABEL_LENGTH) || undefined,
            ...(entry.sourceHandle ? { sourceHandle: entry.sourceHandle } : {}),
            ...(entry.targetHandle ? { targetHandle: entry.targetHandle } : {}),
            data: {
                calmVariant: 'connects',
                calmRelId: entry.relId,
                ...(entry.sourceInterfaces !== undefined ? { sourceEnd: { node: entry.src, interfaces: entry.sourceInterfaces } } : {}),
                ...(entry.destinationInterfaces !== undefined ? { destinationEnd: { node: entry.dst, interfaces: entry.destinationInterfaces } } : {}),
                protocol: entry.protocol,
                description: entry.description,
                ...rawValues({ description: entry.rawDescription }),
                controls: entry.controls,
                direction: directionValue,
                lineStyle: entry.lineStyle,
                routing: entry.routing,
                edgeMetadata: entry.edgeMetadata,
            },
            type: 'tooltip',
            markerEnd,
            markerStart,
            style: { strokeWidth: 1.5 },
        });
    }

    // Extract flows (already in the right shape for the store)
    const flows: CalmFlow[] = (arch as Record<string, unknown>).flows as CalmFlow[] ?? [];

    // Apply Dagre auto-layout
    const layoutedNodes = applyDagreLayout(nodes, edges, direction);
    return { nodes: layoutedNodes, edges, flows, copiesLimited: capped };
}

const KNOWN_NODE_TYPES = new Set([
    'service',
    'actor',
    'database',
    'container',
    'webclient',
    'system',
    'ecosystem',
    'network',
    'ldap',
    'data-asset',
]);

function resolveNodeType(calmType: string): string {
    const lower = calmType.toLowerCase();
    if (KNOWN_NODE_TYPES.has(lower)) return lower;
    if (lower === 'datastore' || lower === 'data-store') return 'database';
    if (calmType.includes(':')) return 'extension';
    return 'system';
}

function applyDagreLayout(
    nodes: Node[],
    edges: Edge[],
    direction: 'DOWN' | 'RIGHT' = 'DOWN'
): Node[] {
    try {
        return applyDagreLayoutInner(nodes, edges, direction);
    } catch (err) {
        console.warn('[CALM Canvas] Dagre layout failed, using fallback grid:', err);
        return applyFallbackLayout(nodes);
    }
}

/**
 * Lays out from the inside out: the members of a container first, so that it has its size when it is
 * placed among its own siblings. The size from the number of members is the least that a container has,
 * as saved positions of members can rely on it.
 */
function applyDagreLayoutInner(
    nodes: Node[],
    edges: Edge[],
    direction: 'DOWN' | 'RIGHT' = 'DOWN'
): Node[] {
    // A list, not only a map: a file that opens read-only can give two nodes one ID
    const copies = nodes.map((n) => ({ ...n }));
    const placed = new Map(copies.map((n) => [n.id, n]));
    const childrenOf = new Map<string | undefined, Node[]>();
    for (const node of copies) childrenOf.set(node.parentId, [...(childrenOf.get(node.parentId) ?? []), node]);

    /** The member of `parentId` that is or holds the drawing `id`. */
    const memberWith = (id: string, parentId: string | undefined): string | undefined => {
        const node = placed.get(id);
        return !node || node.parentId === parentId ? node?.id : node.parentId && memberWith(node.parentId, parentId);
    };

    const arrange = (parent: Node | undefined) => {
        const members = childrenOf.get(parent?.id) ?? [];
        if (members.length === 0) return;
        members.forEach(arrange);

        const g = new dagre.graphlib.Graph();
        g.setDefaultEdgeLabel(() => ({}));
        g.setGraph({
            rankdir: direction === 'RIGHT' ? 'LR' : 'TB',
            ranksep: 120,
            nodesep: 80,
            edgesep: 40,
        });
        for (const node of members) g.setNode(node.id, { width: node.width ?? NODE_WIDTH, height: node.height ?? NODE_HEIGHT });
        for (const edge of edges) {
            const source = memberWith(edge.source, parent?.id);
            const target = memberWith(edge.target, parent?.id);
            if (source && target && source !== target) g.setEdge(source, target);
        }
        dagre.layout(g);

        // Dagre gives centres; ReactFlow takes the top left corner
        for (const node of members) {
            const { x, y } = g.node(node.id);
            node.position = { x: x - (node.width ?? NODE_WIDTH) / 2, y: y - (node.height ?? NODE_HEIGHT) / 2 };
        }
        if (!parent) return;

        const left = Math.min(...members.map((n) => n.position.x));
        const top = Math.min(...members.map((n) => n.position.y));
        const right = Math.max(...members.map((n) => n.position.x + (n.width ?? NODE_WIDTH)));
        const bottom = Math.max(...members.map((n) => n.position.y + (n.height ?? NODE_HEIGHT)));
        // The title is above the members
        const width = Math.max(parent.width!, right - left + 2 * GROUP_PADDING);
        const height = Math.max(parent.height!, bottom - top + 2 * GROUP_PADDING + 30);
        for (const node of members) {
            node.position = {
                x: node.position.x - left + (width - (right - left)) / 2,
                y: node.position.y - top + 30 + (height - 30 - (bottom - top)) / 2,
            };
        }
        Object.assign(parent, { width, height, style: { ...parent.style, width, height } });
    };
    arrange(undefined);
    return copies;
}

function applyFallbackLayout(nodes: Node[]): Node[] {
    const topLevel = nodes.filter((n) => !n.parentId);
    const childrenByParent = new Map<string, Node[]>();
    for (const node of nodes) {
        if (node.parentId) {
            const siblings = childrenByParent.get(node.parentId) ?? [];
            siblings.push(node);
            childrenByParent.set(node.parentId, siblings);
        }
    }

    // Layout top-level nodes in a grid
    const cols = Math.ceil(Math.sqrt(topLevel.length));
    const posMap = new Map<string, { x: number; y: number }>();
    topLevel.forEach((node, i) => {
        const col = i % cols;
        const row = Math.floor(i / cols);
        const w = node.width ?? NODE_WIDTH;
        const h = node.height ?? NODE_HEIGHT;
        posMap.set(node.id, { x: col * (w + 80), y: row * (h + 80) });
    });

    // Layout children in a grid within their parent
    for (const [parentId, children] of childrenByParent) {
        const parent = nodes.find((n) => n.id === parentId);
        const pw = parent?.width ?? CONTAINER_BASE_WIDTH;
        const childCols = Math.ceil(Math.sqrt(children.length));
        children.forEach((child, i) => {
            const col = i % childCols;
            const row = Math.floor(i / childCols);
            const cw = child.width ?? NODE_WIDTH;
            const ch = child.height ?? NODE_HEIGHT;
            const spacing = Math.min((pw - GROUP_PADDING * 2) / childCols, cw + 40);
            posMap.set(child.id, {
                x: GROUP_PADDING + col * spacing,
                y: GROUP_PADDING + 30 + row * (ch + 40),
            });
        });
    }

    return nodes.map((node) => ({
        ...node,
        position: posMap.get(node.id) ?? { x: 0, y: 0 },
    }));
}

/** True if `target` is `from` or one of its ancestors. */
function reaches(parentMap: Map<string, string[]>, from: string, target: string): boolean {
    const seen = new Set<string>();
    const stack = [from];
    while (stack.length > 0) {
        const id = stack.pop()!;
        if (id === target) return true;
        if (seen.has(id)) continue;
        seen.add(id);
        stack.push(...(parentMap.get(id) ?? []));
    }
    return false;
}
