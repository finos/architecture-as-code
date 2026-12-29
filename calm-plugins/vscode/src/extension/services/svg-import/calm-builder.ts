import type { ParsedSvgGraph, ImportResult, SvgNode } from './types';
import { mapShapeToNodeType } from './shape-mapper';
import { CALM_META_SCHEMA_BASE_URL } from '../../../core/calm-schema-release';

/** The canvas shows only the icon of a node that is 48 or less on a side */
const MIN_NAMED_SIZE = 60;

export function buildCalmJson(graph: ParsedSvgGraph): ImportResult {
    const warnings: string[] = [];
    const nodeIdMap = new Map<string, string>();
    const usedIds = new Set<string>();
    const drawn = graph.nodes.filter((n) => {
        const { x, y, width, height } = n.geometry;
        const valid = [x, y, width, height].every(Number.isFinite);
        if (!valid) warnings.push(`Shape "${n.id}": its position or size is not a number`);
        return valid;
    });

    // The parser can name the parent. A dashed boundary also holds what is drawn in it.
    const byId = new Map(drawn.map(n => [n.id, n]));
    const boundaries = drawn.filter(n => isContainerNode(n));
    const parentOf = new Map<string, string>();
    for (const node of drawn) {
        // A boundary that is in the shape, by what the parser says, cannot also hold it
        const holders = boundaries.filter(b => !isAbove(node.id, b, byId));
        const parent = node.parentId && byId.has(node.parentId) ? node.parentId : findSmallestContainer(node, holders)?.id;
        if (parent) parentOf.set(node.id, parent);
    }
    const parentIds = new Set(parentOf.values());

    const nodes = drawn.map((n, i) => {
        const { name, description } = splitLabel(n.label);
        const isContainer = isContainerNode(n) || parentIds.has(n.id);
        const nodeType = isContainer ? 'network' : mapShapeToNodeType(n.shapeHint, name);
        const calmId = generateCalmId(nodeType, name, i, usedIds);
        nodeIdMap.set(n.id, calmId);

        const node: Record<string, unknown> = {
            'unique-id': calmId,
            'node-type': nodeType,
            name: name || `Unnamed ${nodeType} ${i + 1}`,
            description,
        };

        const style = extractNodeStyle(n.styleProps);
        if (style) {
            node.metadata = { _style: style };
        }

        return node;
    });

    const relationships: Array<Record<string, unknown>> = [];
    let relIndex = 0;
    // A node can have an ID of this form, from its label
    const nextRelationshipId = () => {
        let id = `rel-${++relIndex}`;
        while (usedIds.has(id)) id = `rel-${++relIndex}`;
        return id;
    };

    // Edges → connects relationships
    for (const edge of graph.edges) {
        const source = nodeIdMap.get(edge.sourceId);
        const target = nodeIdMap.get(edge.targetId);
        if (!source || !target) {
            warnings.push(`Edge "${edge.id}": could not resolve source or target node`);
            continue;
        }
        const rel: Record<string, unknown> = {
            'unique-id': nextRelationshipId(),
            'relationship-type': {
                connects: {
                    source: { node: source },
                    destination: { node: target },
                },
            },
        };
        if (edge.label) rel.description = edge.label;
        relationships.push(rel);
    }

    // Containment → deployed-in relationships
    const containerChildren = new Map<string, string[]>();
    for (const [child, parent] of parentOf) {
        const parentCalmId = nodeIdMap.get(parent)!;
        containerChildren.set(parentCalmId, [...(containerChildren.get(parentCalmId) ?? []), nodeIdMap.get(child)!]);
    }

    for (const [container, children] of containerChildren) {
        relationships.push({
            'unique-id': nextRelationshipId(),
            'relationship-type': {
                'deployed-in': { container, nodes: children },
            },
        });
    }

    const geoMap = new Map(drawn.map(n => [n.id, n.geometry]));

    // Build layout metadata from geometry (relative to parent for contained nodes)
    const layout: Record<string, { x: number; y: number; w: number; h: number }> = {};
    for (const n of drawn) {
        const calmId = nodeIdMap.get(n.id);
        if (calmId) {
            let x = n.geometry.x;
            let y = n.geometry.y;
            // The parsers give positions on the page. A member's is in its container.
            const parentGeo = geoMap.get(parentOf.get(n.id) ?? '');
            if (parentGeo) {
                x -= parentGeo.x;
                y -= parentGeo.y;
            }
            const least = containerChildren.has(calmId) ? 0 : MIN_NAMED_SIZE;
            layout[calmId] = {
                x: Math.round(x),
                y: Math.round(y),
                w: Math.max(least, Math.round(n.geometry.width)),
                h: Math.max(least, Math.round(n.geometry.height)),
            };
        }
    }

    // A member can reach past its container, such as one made large enough to show its name. The container
    // grows to hold it, and so does each one above.
    const holderOf = new Map([...parentOf].map(([member, holder]) => [nodeIdMap.get(member)!, nodeIdMap.get(holder)!]));
    for (const member of holderOf.keys()) {
        const seen = new Set<string>();
        for (let id = member; !seen.has(id);) {
            seen.add(id);
            const holderId = holderOf.get(id);
            const box = layout[id];
            const holder = holderId === undefined ? undefined : layout[holderId];
            if (holderId === undefined || !box || !holder) break;
            const w = Math.max(holder.w, box.x + box.w);
            const h = Math.max(holder.h, box.y + box.h);
            if (w === holder.w && h === holder.h) break;
            Object.assign(holder, { w, h });
            id = holderId;
        }
    }

    const calmDoc = {
        $schema: `${CALM_META_SCHEMA_BASE_URL}/calm.json`,
        nodes,
        relationships,
        metadata: { _layout: layout },
    };

    return {
        json: JSON.stringify(calmDoc, null, 2),
        nodeCount: nodes.length,
        relationshipCount: relationships.length,
        warnings,
    };
}

/** True when `id` is the parent of `node`, or of a parent of it. */
function isAbove(id: string, node: SvgNode, byId: Map<string, SvgNode>): boolean {
    const seen = new Set<string>();
    for (let parent = node.parentId; parent && !seen.has(parent); parent = byId.get(parent)?.parentId) {
        if (parent === id) return true;
        seen.add(parent);
    }
    return false;
}

function splitLabel(label: string): { name: string; description: string } {
    const lines = label.split('\n').map(l => l.trim()).filter(Boolean);
    if (lines.length <= 1) return { name: label.trim(), description: '' };
    return { name: lines[0]!, description: lines.slice(1).join(' ') };
}

function extractNodeStyle(styleProps: SvgNode['styleProps']): { background?: string; text?: string } | null {
    const bg = styleProps.fillColor || styleProps.fill;
    const text = styleProps.fontColor || styleProps.color;

    if (!bg && !text) return null;

    const style: { background?: string; text?: string } = {};
    if (bg && bg !== 'none' && bg !== 'default') style.background = bg;
    if (text && text !== 'none' && text !== 'default') style.text = text;

    return Object.keys(style).length > 0 ? style : null;
}

function generateCalmId(nodeType: string, label: string, index: number, usedIds: Set<string>): string {
    const slug = label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');

    const candidate = slug ? `${nodeType}-${slug}` : `${nodeType}-${index + 1}`;

    if (!usedIds.has(candidate)) {
        usedIds.add(candidate);
        return candidate;
    }

    let counter = 2;
    while (usedIds.has(`${candidate}-${counter}`)) counter++;
    const uniqueId = `${candidate}-${counter}`;
    usedIds.add(uniqueId);
    return uniqueId;
}

function isContainerNode(node: SvgNode): boolean {
    const { fillColor, fill, dashed } = node.styleProps;
    const noFill = !fillColor || fillColor === 'none';
    const noFill2 = !fill || fill === 'none';
    const isDashed = dashed === '1';
    // Container: large, dashed border, no fill (boundary-only)
    if (isDashed && noFill && noFill2 && node.geometry.width >= 200 && node.geometry.height >= 150) {
        return true;
    }
    return false;
}

function isFullyInside(child: SvgNode, container: SvgNode): boolean {
    if (child.id === container.id) return false;
    const cg = child.geometry;
    const pg = container.geometry;
    const margin = 5;
    return (
        cg.x >= pg.x - margin &&
        cg.y >= pg.y - margin &&
        cg.x + cg.width <= pg.x + pg.width + margin &&
        cg.y + cg.height <= pg.y + pg.height + margin
    );
}

function findSmallestContainer(child: SvgNode, candidates: SvgNode[]): SvgNode | null {
    let best: SvgNode | null = null;
    let bestArea = Infinity;
    const childArea = child.geometry.width * child.geometry.height;
    for (const candidate of candidates) {
        if (!isFullyInside(child, candidate)) continue;
        const area = candidate.geometry.width * candidate.geometry.height;
        // Only a larger boundary holds a shape, or two of one size would hold each other
        if (area > childArea && area < bestArea) {
            bestArea = area;
            best = candidate;
        }
    }
    return best;
}
