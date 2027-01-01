import { withMetadataKey } from '../transforms/metadata-key';
import { idPart } from '../transforms/fallback-ids';
import { identityHash } from '../../extension/services/control-curie';
import { isObject } from '../transforms/json-text';
import { findStandardNode as findCataloguedStandard } from '../../extension/services/standard-identity';
import type { StandardNodeDef } from '../../core/asset-types';
import { definitionLink, hubReference, isLocalDefinition, splitReference } from '../../core/definition-link';

export function instantiateFromPattern(schema: unknown, standardNodes?: StandardNodeDef[], patternId = ''): any {
    const p = schema as any;
    // An ID that the pattern does not fix comes from the item's place in it. To apply the pattern
    // again then gives the same ID, so the item is not added twice.
    const prefix = idPrefix(patternId);
    const newId = (kind: string, index: number) => `${prefix}-${kind}-${index + 1}`;
    // The IDs that the pattern left open, so that the references to them can follow
    const opened = { node: [] as string[], interface: [] as string[], relationship: [] as string[] };
    const open = (kind: keyof typeof opened, id: string) => {
        opened[kind].push(id);
        return id;
    };

    const nodes = (p?.properties?.nodes?.prefixItems ?? [])
        .map((entry: any, index: number) => {
            const n = firstBuildable(entry);
            if (!n) return n;
            if (isUnfixed(n['unique-id'])) n['unique-id'] = open('node', newId('node', index));
            if (Array.isArray(n.interfaces)) {
                // New objects: a `const` of the pattern must not change
                n.interfaces = n.interfaces.map((iface: any, i: number) => (isObject(iface) && isUnfixed(iface['unique-id'])
                    ? { ...iface, 'unique-id': open('interface', `${newId('node', index)}-interface-${i + 1}`) }
                    : iface));
            }
            return n;
        })
        .filter(Boolean)
        .map((n: any) => {
            if (!n['node-type']) n['node-type'] = 'system';
            if (!n['name']) n['name'] = '[[PLACEHOLDER]]';
            return n;
        });

    if (standardNodes?.length) {
        for (const node of nodes) {
            resolveStandardNode(node, standardNodes);
        }
    }

    const built = new Set<string>(nodes.map((n: any) => n['unique-id']));
    const openNode = only(opened.node);
    const openInterface = only(opened.interface);
    const isBuilt = (id: string) => built.has(id) || (id === PLACEHOLDER && !!openNode);
    const relationships = (p?.properties?.relationships?.prefixItems ?? [])
        .map((entry: any, index: number) => {
            const r = firstBuildable(entry, (candidate) => endpointsOf(candidate).every(isBuilt));
            if (!r) return r;
            if (isUnfixed(r['unique-id'])) r['unique-id'] = open('relationship', newId('relationship', index));
            if (isObject(r['relationship-type'])) {
                r['relationship-type'] = Object.fromEntries(Object.entries(r['relationship-type'])
                    .map(([type, body]) => [type, withReferences(body, openNode, openInterface)]));
            }
            return r;
        })
        // A relationship must have a type, and the pattern does not always fix one.
        .filter((r: any) => Object.keys(r?.['relationship-type'] ?? {}).length > 0);

    const openRelationship = only(opened.relationship);
    const flows = (p?.properties?.flows?.prefixItems ?? [])
        .map((entry: any, index: number) => {
            const flow = firstBuildable(entry);
            return flow && { ...flow, 'unique-id': isUnfixed(flow['unique-id']) ? newId('flow', index) : flow['unique-id'] };
        })
        .filter(Boolean)
        .map((flow: any) => ({
            ...flow,
            name: flow.name || '[[PLACEHOLDER]]',
            description: flow.description ?? '',
            transitions: Array.isArray(flow.transitions)
                ? flow.transitions.map((step: unknown) => withFields(step, {
                    'relationship-unique-id': (id) => filled(id, openRelationship),
                }))
                : flow.transitions ?? [],
        }));

    return { nodes, relationships, ...(flows.length > 0 ? { flows } : {}) };
}

/**
 * The start of the IDs that a pattern gives. An ID has no letters beyond ASCII, so a name that has
 * them gets a hash, to tell its IDs from those of another pattern.
 */
function idPrefix(patternId: string): string {
    const name = patternId.normalize('NFC').toLowerCase();
    // eslint-disable-next-line no-control-regex
    if (/^[\x00-\x7f]*$/.test(name)) return idPart(name) || 'pattern';
    const ascii = name.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return `${ascii || 'pattern'}-${identityHash([name])}`;
}

const PLACEHOLDER = '[[PLACEHOLDER]]';

/** Whether the pattern leaves the ID open: it has none, or only the placeholder for some text. */
const isUnfixed = (id: unknown) => !id || id === PLACEHOLDER;

/** The one ID that an open reference can mean, or undefined when there are more, or none. */
const only = (ids: string[]) => (ids.length === 1 ? ids[0] : undefined);

const filled = (reference: unknown, id: string | undefined) => (id && reference === PLACEHOLDER ? id : reference);

const filledList = (references: unknown, id: string | undefined) => (Array.isArray(references)
    ? references.map((reference) => filled(reference, id))
    : references);

/** A copy of `value` with the given fields changed, where it has them. */
function withFields(value: unknown, changes: Record<string, (field: unknown) => unknown>): unknown {
    if (!isObject(value)) return value;
    return Object.fromEntries(Object.entries(value)
        .map(([key, field]) => [key, Object.prototype.hasOwnProperty.call(changes, key) ? changes[key]!(field) : field]));
}

/** The body of a relationship type, with its open references filled. */
function withReferences(body: unknown, nodeId: string | undefined, interfaceId: string | undefined): unknown {
    const node = (reference: unknown) => filled(reference, nodeId);
    const end = (value: unknown) => withFields(value, { node, interfaces: (list) => filledList(list, interfaceId) });
    return withFields(body, {
        actor: node,
        container: node,
        nodes: (list) => filledList(list, nodeId),
        source: end,
        destination: end,
    });
}

/**
 * The declaration a position is built from. Where it offers alternatives the first one that
 * builds wins, except that a relationship prefers an alternative naming only nodes already
 * built — the two catalogues are read separately, so the first of each can disagree and leave
 * a relationship pointing at a node that is not there.
 */
function firstBuildable(entry: any, prefer?: (built: any) => boolean): any {
    const candidates = alternativesOf(entry).map(instantiate).filter(Boolean);
    return (prefer && candidates.find(prefer)) || candidates[0] || null;
}

/** Every leaf declaration an entry offers, flattening nested `oneOf`/`anyOf`. */
function alternativesOf(schema: any): any[] {
    const alternatives = schema?.oneOf?.length ? schema.oneOf : schema?.anyOf?.length ? schema.anyOf : null;
    return alternatives ? alternatives.flatMap(alternativesOf) : [schema];
}

function instantiate(schema: any): any {
    return schema?.properties ? instantiateObject(schema.properties) : null;
}

/** The nodes a relationship names, across the four relationship types that name any. */
function endpointsOf(relationship: any): string[] {
    const type = relationship?.['relationship-type'] ?? {};
    const connects = type['connects'];
    const endpoints: unknown[] = [connects?.source?.node, connects?.destination?.node];

    for (const key of ['interacts', 'deployed-in', 'composed-of']) {
        const body = type[key];
        if (!body) continue;
        endpoints.push(body.actor, body.container, ...(Array.isArray(body.nodes) ? body.nodes : []));
    }

    return endpoints.filter((id): id is string => typeof id === 'string');
}

function instantiateObject(properties: Record<string, any>): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    for (const [key, schema] of Object.entries(properties)) {
        if (key.startsWith('$') || key === 'type') continue;
        result[key] = extractValue(schema);
    }
    return result;
}

function extractValue(schema: any): unknown {
    if (schema.const !== undefined) return schema.const;
    if (schema.default !== undefined) return schema.default;
    if (schema.properties) return instantiateObject(schema.properties);
    if (schema.prefixItems) return schema.prefixItems.map(extractValue);
    if (schema.type === 'string') return '[[PLACEHOLDER]]';
    if (schema.type === 'integer' || schema.type === 'number') return -1;
    if (schema.type === 'boolean') return false;
    if (schema.type === 'array') return [];
    if (schema.type === 'object') return {};
    return '[[PLACEHOLDER]]';
}

function resolveStandardNode(node: any, standardNodes: StandardNodeDef[]): void {
    const defId = node['definition-id'];
    if (!defId || typeof defId !== 'string') {
        // The older key names a definition too. The node keeps it, and gets the controls.
        const source = definitionLink(defId, node.metadata)?.name;
        const match = source ? findCataloguedStandard(standardNodes, source) : undefined;
        if (match) copyControls(node, match);
        return;
    }

    // If the pattern pins a version, let loadArchitecture → resolveDefinitionId handle it
    if (!isLocalDefinition(defId) && splitReference(defId).reference.includes('@')) return;

    const match = findStandardNode(defId, standardNodes);
    if (!match) return;

    copyControls(node, match);

    const isHubSourced = !!match.namespace;
    const hasCustomId = !!match.id && /[a-zA-Z]/.test(match.id);

    if (isHubSourced && hasCustomId && match.sha) {
        node['definition-id'] = hubReference(match.namespace!, match.id, match.sha, match.tags);
    } else if (!isHubSourced && isLocalDefinition(match.id)) {
        node['definition-id'] = match.id;
    } else {
        delete node['definition-id'];
        node.metadata = withMetadataKey(node.metadata, 'source-standard-node', match.id);
    }
}

function copyControls(node: any, match: StandardNodeDef): void {
    // Deep-copy controls; enrichment seeds the correct identity constants
    const stdControls = JSON.parse(JSON.stringify(match.controls ?? {}));

    const patternControls = node.controls;
    if (patternControls && typeof patternControls === 'object') {
        Object.assign(stdControls, patternControls);
    }
    node.controls = stdControls;
}

function findStandardNode(defId: string, standardNodes: StandardNodeDef[]): StandardNodeDef | undefined {
    if (isLocalDefinition(defId)) return standardNodes.find((n) => !n.namespace && n.id === defId);

    // CURIE: parse {namespace}:standards:{id} and match both namespace and id.
    const { reference, qualifiers } = splitReference(defId);
    const parts = reference.split(':');
    if (parts.length < 3 || parts[1] !== 'standards') return undefined;
    return findCataloguedStandard(
        standardNodes.filter((n) => n.namespace === parts[0]),
        parts[2],
        qualifiers
    );
}
