import { DEFAULT_DETAIL_NODE_VISUAL } from '../canvas/nodes/nodeVisuals';
import { fileValue } from './value-text';
import { idPart } from './fallback-ids';
import { idsIn } from '../../core/ids';
import type { Node, Edge } from 'reactflow';
import type { CalmFlow } from '../../core/types';
import { joinEdgeMetadata } from './edge-metadata';
import { metadataValue, withMetadataKey } from './metadata-key';
import { calmIdOf, occupiedContainerIds, pathOf } from './node-instances';
import type { ConnectsEnd } from './relationship-type';
import { parseCALMData, GROUP_PADDING } from './calm-parser';
import { typeOfMembers } from './containment-membership';
import { stripValidationMetadata, type ControlEntry } from '../panels/control-metadata';

export interface LayoutEntry {
    x: number;
    y: number;
    w?: number;
    h?: number;
    /** Set on a container with no members, which no relationship can record. */
    container?: ContainmentType;
}
export type ContainmentType = 'deployed-in' | 'composed-of';
export type LayoutMap = Record<string, LayoutEntry>;

export interface CalmArchitecture {
    nodes?: Array<Record<string, unknown>>;
    relationships?: Array<Record<string, unknown>>;
    flows?: CalmFlow[];
    [key: string]: unknown;
}

let lastParsedArch: CalmArchitecture | null = null;

export function setLastParsedArch(arch: CalmArchitecture | null): void {
    // JSON.parse can give any value; only an object is a document to keep
    lastParsedArch = arch && typeof arch === 'object' && !Array.isArray(arch) ? arch : null;
}

/** The `$schema` of the loaded document. */
export function getDocumentSchema(): unknown {
    return lastParsedArch?.$schema;
}

function sizeOf(value: unknown): number | undefined {
    const size = Number.parseFloat(String(value));
    return Number.isFinite(size) ? size : undefined;
}

export function buildLayoutMap(nodes: Node[]): LayoutMap {
    const layout: LayoutMap = {};
    const occupied = occupiedContainerIds(nodes);
    for (const n of nodes) {
        // A plain node is saved with a size only when the user set one. The measured size is not a choice,
        // and on reload it would become one and could hide the node's label.
        const width = n.type === 'container' ? n.width ?? (n as any).measured?.width : sizeOf(n.style?.width);
        const height = n.type === 'container' ? n.height ?? (n as any).measured?.height : sizeOf(n.style?.height);
        const size = typeof width === 'number' && typeof height === 'number'
            ? { w: Math.round(width), h: Math.round(height) }
            : {};
        layout[n.id] = {
            x: Math.round(n.position.x),
            y: Math.round(n.position.y),
            ...size,
            ...(n.type === 'container' && !occupied.has(calmIdOf(n))
                ? { container: ((n.data as Record<string, unknown> | undefined)?.containmentType as ContainmentType) ?? 'deployed-in' }
                : {}),
        };
    }
    return layout;
}

export function applyLayoutFromMetadata(nodes: Node[], metadata: unknown): Node[] {
    const layoutData = metadataValue(metadata, '_layout') as LayoutMap | undefined;
    if (!layoutData) return nodes;
    // The entry comes from the file, so it can hold anything
    const isPlaced = (n: Node) => Number.isFinite(layoutData[n.id]?.x) && Number.isFinite(layoutData[n.id]?.y);
    const applied = nodes.map((n) => {
        if (!isPlaced(n)) return n;
        const entry = layoutData[n.id]!;
        const shouldApplySize = typeof entry.w === 'number' && typeof entry.h === 'number';
        return {
            ...n,
            position: { x: entry.x, y: entry.y },
            ...(shouldApplySize ? { width: entry.w, height: entry.h, style: { ...n.style, width: entry.w, height: entry.h } } : {}),
        };
    });
    return placeNewMembers(applied, isPlaced);
}

/**
 * A container that the file gives a size, or positions of members, can have a member with no position, such
 * as one added in the text editor. Those go below the others, and the container grows to hold them.
 */
function placeNewMembers(nodes: Node[], isPlaced: (node: Node) => boolean): Node[] {
    const result = nodes.map((n) => ({ ...n }));
    // Inner containers first: each is after the one that holds it
    for (const container of [...result].reverse()) {
        const members = result.filter((n) => n.parentId === container.id);
        const placed = members.filter(isPlaced);
        const added = members.filter((n) => !isPlaced(n));
        if (added.length === 0 || (placed.length === 0 && !isPlaced(container))) continue;
        const top = placed.length
            ? Math.max(...placed.map((n) => n.position.y + (n.height ?? DEFAULT_DETAIL_NODE_VISUAL.height))) + 40
            : GROUP_PADDING + 30;
        let right = GROUP_PADDING - 40;
        for (const node of added) {
            node.position = { x: right + 40, y: top };
            right = node.position.x + (node.width ?? DEFAULT_DETAIL_NODE_VISUAL.width);
        }
        const width = Math.max(container.width ?? 0, right + GROUP_PADDING);
        const height = Math.max(container.height ?? 0, top + Math.max(...added.map((n) => n.height ?? DEFAULT_DETAIL_NODE_VISUAL.height)) + GROUP_PADDING);
        Object.assign(container, { width, height, style: { ...container.style, width, height } });
    }
    return result;
}

export function flowToCalm(
    nodes: Node[],
    edges: Edge[],
    documentControls?: Record<string, unknown>,
    flows?: CalmFlow[],
): CalmArchitecture {
    const calmNodes: Array<Record<string, unknown>> = [];
    const calmRelationships: Array<Record<string, unknown>> = [];
    const originalNodes = new Map((lastParsedArch?.nodes ?? []).map((n) => [n['unique-id'] as string, n]));
    const originalRels = new Map((lastParsedArch?.relationships ?? []).map((r) => [r['unique-id'] as string, r]));

    // A node drawn in several containers has one flow node per container, all with the same calmId
    const calmIdByDrawing = new Map(nodes.map((n) => [n.id, calmIdOf(n)]));
    const toCalmId = (flowId: string) => calmIdByDrawing.get(flowId) ?? flowId;
    const drawnCalmIds = new Set(calmIdByDrawing.values());

    // Memberships: each drawing's container, plus those the canvas does not draw (data.otherParents).
    // A hidden container that was a node and is no longer drawn has been deleted.
    const deletedIds = new Set((lastParsedArch?.nodes ?? []).map((n) => n['unique-id'] as string).filter((id) => !drawnCalmIds.has(id)));
    const membersOf = new Map<string, string[]>();
    for (const n of nodes) {
        const child = toCalmId(n.id);
        if (n.type === 'container' && !membersOf.has(child)) membersOf.set(child, []);
        const otherParents = (((n.data as Record<string, unknown> | undefined)?.otherParents as string[] | undefined) ?? [])
            .filter((p) => !deletedIds.has(p));
        for (const parent of [...(n.parentId ? [toCalmId(n.parentId)] : []), ...otherParents]) {
            const members = membersOf.get(parent) ?? [];
            if (!members.includes(child)) members.push(child);
            membersOf.set(parent, members);
        }
    }

    // Build nodes in the order of the file. The canvas puts containers first, which can differ.
    const fileOrder = new Map((lastParsedArch?.nodes ?? []).map((n, i) => [n['unique-id'] as string, i] as const));
    const orderOf = (n: Node) => fileOrder.get(toCalmId(n.id)) ?? Number.MAX_SAFE_INTEGER;
    const writtenIds = new Set<string>();
    for (const n of [...nodes].sort((a, b) => orderOf(a) - orderOf(b))) {
        if (writtenIds.has(toCalmId(n.id))) continue;
        writtenIds.add(toCalmId(n.id));
        const data = (n.data ?? {}) as Record<string, unknown>;
        const id = (data.calmId ?? n.id) as string;
        let controls: unknown;
        if (data.controls && Object.keys(data.controls as object).length > 0) {
            // For ref-based nodes: only save requirement-url + config (strip resolved descriptions)
            controls = data['definition-id']
                ? stripResolvedNoise(data.controls as Record<string, unknown>)
                : stripControlsValidation(data.controls as Record<string, ControlEntry>);
        }
        calmNodes.push(applyCanvasFields(originalNodes.get(id), {
            'unique-id': id,
            'node-type': fileValue(data, 'calmType') ?? n.type ?? 'system',
            name: fileValue(data, 'label') ?? '',
            description: fileValue(data, 'description') ?? '',
            'definition-id': data['definition-id'] || undefined,
            interfaces: data.interfaces || undefined,
            controls,
            details: data.details || undefined,
            metadata: data.metadata || undefined,
        }));
    }

    // Write each containment relationship back with its id, place and fields, so the drawing that keeps
    // the CALM id is the same after a reload. A member whose type the user chose goes to a relationship
    // of that type, and other new memberships to the container's first relationship.
    const choices = new Map(nodes.map((n) => [
        toCalmId(n.id),
        (n.data as { membershipChoice?: Record<string, ContainmentType> } | undefined)?.membershipChoice,
    ]));
    const written = new Map<string, Set<string>>();
    const relsOf = new Map<string, Record<string, unknown>[]>();
    const formerMembers = new Map<Record<string, unknown>, string[]>();
    const variantOf = (rel: Record<string, unknown>) =>
        Object.keys(rel['relationship-type'] as object)[0] as ContainmentType;
    const membersIn = (rel: Record<string, unknown>) =>
        Object.values(rel['relationship-type'] as Record<string, { nodes: string[] }>)[0]!.nodes;
    for (const rel of lastParsedArch?.relationships ?? []) {
        const rt = rel['relationship-type'] as Record<string, unknown> | undefined;
        const variant = rt?.['deployed-in'] ? 'deployed-in' : rt?.['composed-of'] ? 'composed-of' : undefined;
        if (!variant) continue;
        const containment = rt![variant] as { container: string; nodes?: string[] };
        const members = membersOf.get(containment.container) ?? [];
        const kept = (containment.nodes ?? []).filter((c) =>
            members.includes(c) && (choices.get(c)?.[containment.container] ?? variant) === variant);
        const done = written.get(containment.container) ?? new Set<string>();
        kept.forEach((c) => done.add(c));
        written.set(containment.container, done);
        const out = applyCanvasFields(rel, { 'relationship-type': { [variant]: { ...containment, nodes: kept } } });
        formerMembers.set(out, containment.nodes ?? []);
        relsOf.set(containment.container, [...(relsOf.get(containment.container) ?? []), out]);
        calmRelationships.push(out);
    }
    // Every ID that the document has or will have. A new one must not match the ID of a relationship
    // that the file has, or of an edge that the canvas has added.
    const takenIds = new Set<unknown>([
        ...(lastParsedArch?.relationships ?? []).map((r) => r['unique-id']),
        ...edges.map((e) => (e.data as Record<string, unknown> | undefined)?.calmRelId ?? e.id),
        ...calmNodes.map((n) => n['unique-id']),
        ...idsIn(lastParsedArch),
    ]);
    for (const [containerId, members] of membersOf) {
        const added = members.filter((c) => !written.get(containerId)?.has(c));
        const rels = relsOf.get(containerId) ?? [];
        const containerNode = nodes.find((n) => toCalmId(n.id) === containerId);
        // The members as the canvas has them now, then the file, which can be older than the canvas
        const current = members.flatMap((c) => nodes.find((n) => toCalmId(n.id) === c) ?? []);
        const fallback = typeOfMembers(containerId, current)
            ?? (rels[0]
                ? variantOf(rels[0])
                : ((containerNode?.data as Record<string, unknown>)?.containmentType as ContainmentType) ?? 'deployed-in');
        const byVariant = new Map<ContainmentType, string[]>();
        for (const child of added) {
            const variant = choices.get(child)?.[containerId] ?? fallback;
            byVariant.set(variant, [...(byVariant.get(variant) ?? []), child]);
        }
        // A relationship whose members all moved to one other type follows them, with its id and fields,
        // so that a member that joined later does not take them over.
        for (const rel of rels) {
            if (membersIn(rel).length > 0) continue;
            const former = (formerMembers.get(rel) ?? []).filter((c) => added.includes(c));
            const types = new Set(former.map((c) => choices.get(c)?.[containerId] ?? fallback));
            const [type] = types;
            if (!type || types.size !== 1 || rels.some((r) => r !== rel && variantOf(r) === type)) continue;
            const body = Object.values(rel['relationship-type'] as object)[0] as object;
            rel['relationship-type'] = { [type]: { ...body, nodes: former } };
            const rest = (byVariant.get(type) ?? []).filter((c) => !former.includes(c));
            if (rest.length > 0) byVariant.set(type, rest);
            else byVariant.delete(type);
        }
        for (const [variant, children] of byVariant) {
            const target = rels.find((r) => variantOf(r) === variant);
            if (target) {
                membersIn(target).push(...children);
                continue;
            }
            // A relationship with no member left changes type, so that its id and fields stay
            const emptied = rels.find((r) => membersIn(r).length === 0);
            if (emptied) {
                const body = Object.values(emptied['relationship-type'] as object)[0] as object;
                emptied['relationship-type'] = { [variant]: { ...body, nodes: children } };
                continue;
            }
            const base = `containment-${idPart(containerId)}`;
            let id = takenIds.has(base) ? `${base}-${variant}` : base;
            for (let n = 2; takenIds.has(id); n++) id = `${base}-${variant}-${n}`;
            const rel = {
                'unique-id': id,
                'relationship-type': { [variant]: { container: containerId, nodes: children } },
            };
            takenIds.add(rel['unique-id']);
            rels.push(rel);
            calmRelationships.push(rel);
        }
    }

    // A containment relationship needs a member. The layout records a container that has none.
    for (const rel of calmRelationships.splice(0)) {
        const [{ nodes: members }] = Object.values(rel['relationship-type'] as Record<string, { nodes: string[] }>);
        if (members.length > 0) calmRelationships.push(rel);
    }

    // Build edge relationships — group interacts edges by calmRelId
    const interactsGroups = new Map<string, { actor: string; targets: string[]; data: Record<string, unknown>; edge: Edge }>();

    for (const edge of edges) {
        const data = (edge.data ?? {}) as Record<string, unknown>;
        const variant = (data.calmVariant as string) ?? 'connects';
        if (variant === 'deployed-in' || variant === 'composed-of') continue;
        const relId = (data.calmRelId as string) ?? edge.id;

        if (variant === 'interacts') {
            const existing = interactsGroups.get(relId);
            if (existing) {
                existing.targets.push(toCalmId(edge.target));
            } else {
                interactsGroups.set(relId, { actor: toCalmId(edge.source), targets: [toCalmId(edge.target)], data, edge });
            }
            continue;
        }

        const original = originalRels.get(relId) ?? originalRels.get(data.splitFrom as string);
        const metadata = buildEdgeMetadata(data, original, edge);

        calmRelationships.push(applyCanvasFields(original, {
            'unique-id': relId,
            'relationship-type': buildRelationshipType(variant, toCalmId(edge.source), toCalmId(edge.target), original, data),
            protocol: data.protocol,
            description: fileValue(data, 'description') || undefined,
            controls: data.controls || undefined,
            metadata,
        }));
    }

    // Emit grouped interacts relationships
    for (const [relId, group] of interactsGroups) {
        const data = group.data;
        const original = originalRels.get(relId) ?? originalRels.get(data.splitFrom as string);
        calmRelationships.push(applyCanvasFields(original, {
            'unique-id': relId,
            'relationship-type': {
                interacts: { ...originalVariant(original, 'interacts'), actor: group.actor, nodes: group.targets },
            },
            protocol: data.protocol,
            description: fileValue(data, 'description') || undefined,
            controls: data.controls || undefined,
            metadata: buildEdgeMetadata(data, original, group.edge),
        }));
    }

    // Passthrough: relationships that the canvas does not draw must be kept verbatim
    const emittedIds = new Set(calmRelationships.map((r) => r['unique-id'] as string));
    for (const rel of lastParsedArch?.relationships ?? []) {
        if (emittedIds.has(rel['unique-id'] as string)) continue;
        if (!isDrawnOnCanvas(rel)) calmRelationships.push(rel);
    }

    // Keep the document order, so that an unchanged document gives the same text
    const relOrder = new Map((lastParsedArch?.relationships ?? []).map((r, i) => [r['unique-id'] as string, i]));
    calmRelationships.sort((a, b) =>
        (relOrder.get(a['unique-id'] as string) ?? Infinity) - (relOrder.get(b['unique-id'] as string) ?? Infinity));

    const arch: CalmArchitecture = { ...lastParsedArch, nodes: calmNodes, relationships: calmRelationships };
    if (flows && flows.length > 0) {
        arch.flows = flows;
    } else if (flows !== undefined) {
        delete arch.flows;
    }
    // Both keys are optional in the schema: do not add an empty one to a document that has none
    if (lastParsedArch && !('nodes' in lastParsedArch) && calmNodes.length === 0) delete arch.nodes;
    if (lastParsedArch && !('relationships' in lastParsedArch) && calmRelationships.length === 0) delete arch.relationships;

    if (documentControls && Object.keys(documentControls).length > 0) {
        arch.controls = stripControlsValidation(documentControls as Record<string, ControlEntry>);
    } else {
        delete arch.controls;
    }

    // Persist layout, in file order
    const layout = buildLayoutMap([...nodes].sort((a, b) => orderOf(a) - orderOf(b)));
    arch.metadata = withMetadataKey(lastParsedArch?.metadata, '_layout', layout);

    return arch;
}

/**
 * The layout of `arch` as it is drawn after a reload. A drawing can get another id when another
 * drawing of the same node goes, so each position is found by the drawing's path of CALM ids.
 */
export function relayoutByPath(arch: CalmArchitecture, nodes: Node[]): LayoutMap {
    const current = new Map(nodes.map((n) => [n.id, n]));
    const byPath = new Map(nodes.map((n) => [pathOf(n, current), n]));
    const reloaded = parseCALMData(arch).nodes;
    const reloadedById = new Map(reloaded.map((n) => [n.id, n]));
    const fileOrder = new Map((arch.nodes ?? []).map((n, i) => [n['unique-id'] as string, i] as const));
    return buildLayoutMap(reloaded
        .sort((a, b) => (fileOrder.get(calmIdOf(a)) ?? 0) - (fileOrder.get(calmIdOf(b)) ?? 0))
        .flatMap((n) => {
            const before = byPath.get(pathOf(n, reloadedById));
            return before ? [{ ...before, id: n.id, parentId: n.parentId }] : [];
        }));
}

/** Fields the canvas edits replace those of the original (undefined removes one); all other fields stay. */
function applyCanvasFields(
    original: Record<string, unknown> | undefined,
    canvasFields: Record<string, unknown>,
): Record<string, unknown> {
    const merged: Record<string, unknown> = { ...original };
    for (const [key, value] of Object.entries(canvasFields)) {
        if (value === undefined) delete merged[key];
        else merged[key] = value;
    }
    return merged;
}

function originalVariant(
    rel: Record<string, unknown> | undefined,
    variant: string,
): Record<string, unknown> | undefined {
    const rt = rel?.['relationship-type'] as Record<string, unknown> | undefined;
    return rt?.[variant] as Record<string, unknown> | undefined;
}

function buildEdgeMetadata(
    data: Record<string, unknown>,
    original: Record<string, unknown> | undefined,
    edge?: Edge,
): Record<string, unknown> | unknown[] | undefined {
    return joinEdgeMetadata({
        lineStyle: data.lineStyle as string | undefined,
        routing: data.routing as string | undefined,
        direction: data.direction as string | undefined,
        sourceHandle: edge?.sourceHandle ?? undefined,
        targetHandle: edge?.targetHandle ?? undefined,
        edgeMetadata: data.edgeMetadata as Record<string, unknown> | unknown[] | undefined,
    }, original?.metadata);
}

function buildRelationshipType(
    variant: string,
    source: string,
    target: string,
    original: Record<string, unknown> | undefined,
    data: Record<string, unknown>,
): Record<string, unknown> {
    const inner = originalVariant(original, variant);
    const ends = { source: endpoint(inner?.source, source), destination: endpoint(inner?.destination, target) };
    // The canvas edits the interfaces of a `connects` only
    if (variant === 'connects') {
        setInterfaces(ends.source, data.sourceEnd as ConnectsEnd | undefined);
        setInterfaces(ends.destination, data.destinationEnd as ConnectsEnd | undefined);
    }
    return { [variant]: { ...inner, ...ends } };
}

// Interfaces belong to the node, so a reconnected end loses them
function endpoint(original: unknown, node: string): Record<string, unknown> {
    const end = original as Record<string, unknown> | undefined;
    return end?.node === node ? { ...end } : { node };
}

function setInterfaces(end: Record<string, unknown>, chosen: ConnectsEnd | undefined): void {
    if (chosen?.node === end.node && chosen?.interfaces !== undefined) end.interfaces = chosen.interfaces;
    else delete end.interfaces;
}

/** Mirrors parseCALMData: a relationship it does not draw has no edge or container to write it back from. */
function isDrawnOnCanvas(rel: Record<string, unknown>): boolean {
    const rt = rel['relationship-type'] as Record<string, unknown> | undefined;
    if (!rt) return false;
    if (rt['deployed-in'] || rt['composed-of']) return true;
    const interacts = rt.interacts as { actor?: string; nodes?: string[] } | undefined;
    if (!rt.connects && interacts) return !!interacts.actor && (interacts.nodes ?? []).some(Boolean);
    const variantKey = rt.connects ? 'connects' : Object.keys(rt)[0];
    const inner = rt[variantKey] as { source?: { node?: string }; destination?: { node?: string } } | undefined;
    return !!inner?.source?.node && !!inner?.destination?.node;
}

function stripControlsValidation(controls: Record<string, ControlEntry>): Record<string, ControlEntry> {
    return Object.fromEntries(
        Object.entries(controls).map(([key, control]) => [key, stripValidationMetadata(control)])
    );
}

export function stripResolvedNoise(controls: Record<string, unknown>): Record<string, unknown> {
    const stripped: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(controls)) {
        const ctrl = value as Record<string, unknown> | undefined;
        if (!ctrl) continue;
        // The schema requires both fields, also when they are empty.
        const clean: Record<string, unknown> = { description: ctrl.description ?? '', requirements: [] };
        if (ctrl.requirements && Array.isArray(ctrl.requirements)) {
            clean.requirements = (ctrl.requirements as Array<Record<string, unknown>>).map((req) => {
                if (!req || typeof req !== 'object') return req;
                const r: Record<string, unknown> = {};
                if (req['requirement-url']) r['requirement-url'] = req['requirement-url'];
                if (req['config-url']) r['config-url'] = req['config-url'];
                if (req.config) r.config = req.config;
                return r;
            });
        }
        stripped[key] = clean;
    }
    return stripped;
}
