import { fallbackFlowId, fallbackIds, fallbackNodeId, fallbackRelationshipId } from '../transforms/fallback-ids';
import { isObject } from '../transforms/json-text';
import type { ModelKind } from '../../extension/types/messages';

export interface ModelItem {
    id: string;
    label: string;
    title: string;
    nodeType?: string;
    /** Lower-case text that a search matches. */
    search: string;
    /** The node ids at the ends of a relationship, or of the relationships of a flow. */
    ends?: string[];
    /** The relationships of a flow. */
    relationshipIds?: string[];
}

export interface ModelGroup {
    id: ModelKind;
    title: string;
    items: ModelItem[];
}

type Item = Record<string, unknown>;

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const objects = (value: unknown): Item[] => (Array.isArray(value) ? value.filter(isObject) as Item[] : []);
const child = (value: unknown, key: string): unknown => (isObject(value) ? (value as Item)[key] : undefined);
const searchOf = (...parts: string[]) => parts.join('\n').toLowerCase();
const lines = (...parts: string[]) => parts.filter(Boolean).join('\n');

/** The ends of a relationship, as `[from, to]` node ids. */
function endsOf(type: unknown): [string[], string[]] {
    const ids = (value: unknown) => (Array.isArray(value) ? value : [value]).map(text).filter(Boolean);
    const connects = child(type, 'connects');
    if (connects) return [ids(child(child(connects, 'source'), 'node')), ids(child(child(connects, 'destination'), 'node'))];
    const interacts = child(type, 'interacts');
    if (interacts) return [ids(child(interacts, 'actor')), ids(child(interacts, 'nodes'))];
    const holder = child(type, 'deployed-in') ?? child(type, 'composed-of');
    if (holder) return [ids(child(holder, 'container')), ids(child(holder, 'nodes'))];
    return [[], []];
}

/** The nodes, relationships and flows of a document, in file order. Text that is not a document has none. */
export function buildModelTree(json: string): ModelGroup[] {
    let document: unknown;
    try {
        document = JSON.parse(json);
    } catch {
        document = undefined;
    }

    const names = new Map<string, string>();
    const nodeObjects = objects(child(document, 'nodes'));
    const nodeIds = fallbackIds(nodeObjects, fallbackNodeId);
    const nodes = nodeObjects.map((node, index): ModelItem => {
        const id = text(node['unique-id']) || nodeIds[index]!;
        const label = text(node.name) || id;
        const nodeType = text(node['node-type']);
        names.set(id, label);
        return { id, label, nodeType, title: lines(label, id, nodeType), search: searchOf(label, id, nodeType) };
    });
    const nameOf = (id: string) => names.get(id) ?? id;

    const endsById = new Map<string, string[]>();
    const relationshipObjects = objects(child(document, 'relationships'));
    const relationshipIds = fallbackIds(relationshipObjects, fallbackRelationshipId);
    const relationships = relationshipObjects.map((rel, index): ModelItem => {
        const id = text(rel['unique-id']) || relationshipIds[index]!;
        const type = rel['relationship-type'];
        const kind = isObject(type) ? Object.keys(type as Item)[0] ?? '' : '';
        const [from, to] = endsOf(type);
        const ends = from.length || to.length ? `${from.map(nameOf).join(', ')} → ${to.map(nameOf).join(', ')}` : '';
        const description = text(rel.description);
        endsById.set(id, [...from, ...to]);
        return {
            id,
            ends: [...from, ...to],
            label: id,
            title: lines(id, kind, ends, description),
            search: searchOf(id, kind, ends, description, ...from, ...to),
        };
    });

    const flowObjects = objects(child(document, 'flows'));
    const flowIds = fallbackIds(flowObjects, fallbackFlowId);
    const flows = flowObjects.map((flow, index): ModelItem => {
        const id = text(flow['unique-id']) || flowIds[index]!;
        const label = text(flow.name) || id;
        const description = text(flow.description);
        const relationshipIds = objects(flow.transitions).map((t) => text(t['relationship-unique-id'])).filter(Boolean);
        const ends = relationshipIds.flatMap((rel) => endsById.get(rel) ?? []);
        return { id, label, relationshipIds, ends, title: lines(label, id, description), search: searchOf(label, id, description) };
    });

    return [
        { id: 'nodes', title: 'Nodes', items: nodes },
        { id: 'relationships', title: 'Relationships', items: relationships },
        { id: 'flows', title: 'Flows', items: flows },
    ];
}

export function filterModelTree(groups: ModelGroup[], query: string): ModelGroup[] {
    const wanted = query.trim().toLowerCase();
    if (!wanted) return groups;
    return groups
        .map((group) => ({ ...group, items: group.items.filter((item) => item.search.includes(wanted)) }))
        .filter((group) => group.items.length > 0);
}
