import { CALM_META_SCHEMA_BASE_URL } from '../../core/calm-schema-release';
import { isLocalDefinition } from '../../core/definition-link';

// Builds the pattern that "Export as Pattern" saves. Kept apart from CanvasPanel
// so that it can be unit-tested without the VS Code API.

const SKIP_KEYS = new Set(['$schema', '$id', 'type']);

/** JSON Schema does not allow an empty `prefixItems`. */
const prefixItems = (items: unknown[]) => (items.length > 0 ? { prefixItems: items } : {});

/** `calm validate` does not allow a zero in a pattern, and no `minItems` means the same. */
const minItems = (items: unknown[]) => (items.length > 0 ? { minItems: items.length } : {});

function toSchema(value: unknown): unknown {
    if (value === null || value === undefined) return undefined;
    // A pattern matches a list by position, so a null keeps its place with a schema that allows any value
    if (Array.isArray(value)) return { type: 'array', ...prefixItems(value.map((item) => toSchema(item) ?? {})) };
    if (typeof value === 'object') {
        const props: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
            if (SKIP_KEYS.has(k)) continue;
            const s = toSchema(v);
            if (s !== undefined) props[k] = s;
        }
        return { type: 'object', properties: props };
    }
    return { const: value };
}

// How CALM tools draw an element (#3194), with the older names. A pattern gives these no meaning.
const NODE_STYLE_KEYS = ['_style', 'standard-node-style'];
// A name of a local file means nothing to another user of the pattern
const NODE_OMITTED_KEYS = [...NODE_STYLE_KEYS, 'source-standard-node'];
const OLD_RELATIONSHIP_STYLE_KEYS = ['line-style', 'routing', 'source-handle', 'target-handle'];
const RELATIONSHIP_STYLE_KEYS = ['_style', ...OLD_RELATIONSHIP_STYLE_KEYS];

/** In a list, the older relationship keys are style only in an item of their own, as the canvas reads them. */
function isStyleKey(key: string, keys: string[], item: object, inList: boolean): boolean {
    if (!keys.includes(key)) return false;
    if (!inList || !OLD_RELATIONSHIP_STYLE_KEYS.includes(key)) return true;
    return Object.keys(item).every((k) => k === 'direction' || OLD_RELATIONSHIP_STYLE_KEYS.includes(k));
}

/** `entry` without the style keys in its metadata. A list keeps its items, as a pattern matches them by position. */
function withoutStyle(entry: Record<string, unknown>, keys: string[]): Record<string, unknown> {
    const { metadata, ...rest } = entry;
    if (metadata === undefined) return entry;
    let found = false;
    const items = [metadata].flat().map((item) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
        const kept = Object.entries(item).filter(([k]) => !isStyleKey(k, keys, item, Array.isArray(metadata)));
        found ||= kept.length < Object.keys(item).length;
        return Object.fromEntries(kept);
    });
    // Metadata with no style stays as it is, also when empty
    if (!found) return entry;
    if (items.every((item) => JSON.stringify(item) === '{}')) return rest;
    return { ...rest, metadata: Array.isArray(metadata) ? items : items[0] };
}

function withoutLocalLink(node: Record<string, unknown>): Record<string, unknown> {
    if (!isLocalDefinition(node['definition-id'])) return node;
    const { 'definition-id': _definition, ...rest } = node;
    return rest;
}

function itemSchema(entry: Record<string, unknown>, ref: string): Record<string, unknown> {
    const props: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(entry)) {
        if (SKIP_KEYS.has(k) || v === undefined) continue;
        props[k] = toSchema(v);
    }
    return { $ref: ref, type: 'object', properties: props };
}

/** The most bytes that common file systems take in a file name. */
const MAX_FILE_NAME_BYTES = 255;

/** The start of `slug` that fits in `bytes`. A letter keeps its marks. */
function cutToBytes(slug: string, bytes: number): string {
    let start = '';
    for (const [character] of slug.matchAll(/\P{M}\p{M}*/gu)) {
        if (new TextEncoder().encode(start + character).length > bytes) break;
        start += character;
    }
    return start.replace(/-$/, '');
}

/** The pattern file name and JSON for an architecture document exported under `name`. */
export function buildArchitecturePattern(
    doc: Record<string, unknown>,
    name: string
): { fileName: string; json: string } {
    const title = name.trim();
    // Words of letters and digits of any script, so nothing that means something in a path. A mark stays
    // only with the letter before it.
    const words = (title.normalize('NFC').toLowerCase().match(/(?:[\p{L}\p{N}]\p{M}*)+/gu) ?? []).join('-');
    const suffix = '.pattern.json';
    const fileName = `${cutToBytes(words, MAX_FILE_NAME_BYTES - suffix.length) || 'untitled'}${suffix}`;

    const nodes = (doc.nodes ?? []) as Record<string, unknown>[];
    const rels = (doc.relationships ?? []) as Record<string, unknown>[];
    const flows = (doc.flows ?? []) as Record<string, unknown>[];
    const pattern = {
        $schema: `${CALM_META_SCHEMA_BASE_URL}/calm.json`,
        $id: `patterns/${fileName}`,
        type: 'object',
        title,
        description: `Pattern derived from architecture: ${title}`,
        properties: {
            nodes: {
                type: 'array',
                ...minItems(nodes),
                ...prefixItems(nodes.map((n) =>
                    itemSchema(withoutStyle(withoutLocalLink(n), NODE_OMITTED_KEYS), `${CALM_META_SCHEMA_BASE_URL}/core.json#/defs/node`)
                )),
            },
            relationships: {
                type: 'array',
                ...minItems(rels),
                ...prefixItems(rels.map((r) =>
                    itemSchema(withoutStyle(r, RELATIONSHIP_STYLE_KEYS), `${CALM_META_SCHEMA_BASE_URL}/core.json#/defs/relationship`)
                )),
            },
            ...(flows.length > 0 ? {
                flows: {
                    type: 'array',
                    minItems: flows.length,
                    prefixItems: flows.map((flow) =>
                        itemSchema(flow, `${CALM_META_SCHEMA_BASE_URL}/flow.json#/defs/flow`)
                    ),
                },
            } : {}),
        },
        required: ['nodes', 'relationships', ...(flows.length > 0 ? ['flows'] : [])],
    };

    return { fileName, json: JSON.stringify(pattern, null, 2) };
}
