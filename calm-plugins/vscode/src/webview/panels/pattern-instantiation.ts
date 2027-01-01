import { withMetadataKey } from '../transforms/metadata-key';
import { idPart } from '../transforms/fallback-ids';
import { identityHash } from '../../extension/services/control-curie';
import { isObject } from '../transforms/json-text';
import { findStandardNode as findCataloguedStandard } from '../../extension/services/standard-identity';
import type { StandardNodeDef } from '../../core/asset-types';
import { definitionLink, hubReference, isLocalDefinition, splitReference } from '../../core/definition-link';
import { alternativesOf, partsOf, standardRefs } from '../../core/pattern-standards';
import { idsIn } from '../../core/ids';
import { withoutTemplateKeys } from '../transforms/template-metadata';
import { migrateNodeStyle } from '../utils/standard-node-style';
import { newInterfaceIds } from '../transforms/canvas-edits';

/** A Standard that a pattern names with `$ref`, as the host read it. */
export interface PatternStandard {
    /** The `default` of the Standard. */
    node: Record<string, unknown>;
    definitionId: string;
}

/** A node of the pattern needs a Standard that could not be read. */
export class UnreadStandardError extends Error {}

export interface PatternOptions {
    /** The Standards that could be read, by the `$ref` that names them. */
    standards?: ReadonlyMap<string, PatternStandard>;
    /** The document that the pattern is applied to. It keeps the nodes that it has. */
    document?: { nodes?: unknown };
}

export function instantiateFromPattern(schema: unknown, standardNodes?: StandardNodeDef[], patternId = '', options: PatternOptions = {}): any {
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

    // Nodes whose interfaces come from a Standard, which two nodes can share
    const fromStandard: StandardInterfaces[] = [];
    const nodes = (p?.properties?.nodes?.prefixItems ?? [])
        .map((entry: any, index: number) => {
            const { node: n, standard } = buildNode(entry, options.standards);
            if (!n) return n;
            if (isUnfixed(n['unique-id'])) n['unique-id'] = open('node', newId('node', index));
            if (standard) fromStandard.push({ node: n, ...standard });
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

    const renamed = separateInterfaceIds(nodes, fromStandard, options.document);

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
                    .map(([type, body]) => [type, withRenamedInterfaces(withReferences(body, openNode, openInterface), renamed)]));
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

/** What a node got from a Standard: its interfaces, and the interface IDs that the pattern itself fixes. */
interface FromStandard {
    interfaces: any[];
    fixedIds: Set<unknown>;
}
type StandardInterfaces = FromStandard & { node: any };

/**
 * The node of one position. Where a Standard is named, its `default` is the node, and the values that
 * the pattern fixes are put on it.
 */
function buildNode(entry: unknown, standards?: PatternOptions['standards']): { node: any; standard?: FromStandard } {
    let unread = false;
    for (const alternative of alternativesOf(entry)) {
        const refs = standardRefs(alternative);
        if (refs.length === 0) {
            const node = instantiate(alternative);
            if (node) return { node };
            continue;
        }
        const standard = refs.map((ref) => standards?.get(ref)).find(Boolean);
        if (!standard) {
            unread = true;
            continue;
        }
        const { 'unique-id': _id, 'definition-id': _definition, ...base } = structuredClone(standard.node) as any;
        base.metadata = migrateNodeStyle(withoutTemplateKeys(base.metadata));
        if (base.metadata === undefined) delete base.metadata;
        const { 'definition-id': definition, ...properties }: Record<string, any> =
            Object.assign({}, ...partsOf(alternative).map((part) => part.properties ?? {}));
        const node: any = overlay(base, { properties });
        node['definition-id'] = definition?.const ?? definition?.default ?? standard.definitionId;
        // A control that the pattern fixes whole does not remove the others of the Standard
        if (isObject(base.controls) && isObject(node.controls)) node.controls = { ...base.controls, ...node.controls };
        const fixedIds = new Set<unknown>((properties.interfaces?.prefixItems ?? []).map(fixedId).filter(Boolean));
        return { node, standard: Array.isArray(node.interfaces) ? { interfaces: node.interfaces, fixedIds } : undefined };
    }
    if (unread) throw new UnreadStandardError();
    return { node: null };
}

const fixedId = (schema: any): unknown => schema?.properties?.['unique-id']?.const;

/**
 * `base` with the values that `schema` fixes. A value that the schema only types stays as it is, and
 * one that `base` does not have gets a placeholder.
 */
function overlay(base: any, schema: any): unknown {
    if (schema.const !== undefined) return schema.const;
    if (schema.default !== undefined) return schema.default;
    if (schema.properties && (base === undefined || isObject(base))) {
        const result: Record<string, unknown> = { ...(base as Record<string, unknown> | undefined) };
        for (const [key, property] of Object.entries(schema.properties)) {
            if (!key.startsWith('$') && key !== 'type') result[key] = overlay(result[key], property);
        }
        return result;
    }
    if (schema.prefixItems && (base === undefined || Array.isArray(base))) {
        const result: any[] = [...(base ?? [])];
        schema.prefixItems.forEach((item: any, index: number) => {
            const id = fixedId(item);
            const found = id === undefined ? index : result.findIndex((existing) => existing?.['unique-id'] === id);
            const at = found === -1 ? result.length : found;
            result[at] = overlay(result[at], item);
        });
        return result;
    }
    return base === undefined ? extractValue(schema) : base;
}

/**
 * Gives the interfaces that come from a Standard IDs that no other item has, and returns the new IDs
 * by node. A node that the document has keeps its own interfaces, which the new IDs then name.
 */
function separateInterfaceIds(nodes: any[], fromStandard: StandardInterfaces[], document?: PatternOptions['document']): Map<string, Map<string, string>> {
    const existing = new Map<unknown, any>((Array.isArray(document?.nodes) ? document.nodes : []).map((n: any) => [n?.['unique-id'], n]));
    const taken = document ? idsIn(document) : new Set<string>();
    const own = new Map(fromStandard.map((item) => [item.node, item]));
    for (const node of nodes) {
        taken.add(node['unique-id']);
        for (const iface of Array.isArray(node.interfaces) ? node.interfaces : []) {
            const from = own.get(node);
            if (!from || from.fixedIds.has(iface?.['unique-id'])) taken.add(iface?.['unique-id']);
        }
    }
    const renamed = new Map<string, Map<string, string>>();
    for (const { node, interfaces, fixedIds } of fromStandard) {
        const kept = existing.get(node['unique-id']);
        const after: any[] = kept
            ? interfaces.map((iface, i) => {
                const list: any[] = Array.isArray(kept.interfaces) ? kept.interfaces : [];
                return list.find((other) => other?.['unique-id'] === iface?.['unique-id']) ?? list[i] ?? iface;
            })
            : interfaces.map((iface) => (fixedIds.has(iface?.['unique-id'])
                ? iface
                : newInterfaceIds([iface], node['unique-id'], taken, true)[0]));
        node.interfaces = after;
        const changes = interfaces.flatMap((iface, i): [string, string][] =>
            (iface?.['unique-id'] === after[i]?.['unique-id'] ? [] : [[iface?.['unique-id'], after[i]?.['unique-id']]]));
        if (changes.length) renamed.set(node['unique-id'], new Map(changes));
    }
    return renamed;
}

/** The body of a relationship type, where an end names an interface that got a new ID. */
function withRenamedInterfaces(body: unknown, renamed: Map<string, Map<string, string>>): unknown {
    const end = (value: unknown) => {
        const ids = isObject(value) ? renamed.get(value.node as string) : undefined;
        return ids ? withFields(value, { interfaces: (list) => (Array.isArray(list) ? list.map((id) => ids.get(id) ?? id) : list) }) : value;
    };
    return withFields(body, { source: end, destination: end });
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
