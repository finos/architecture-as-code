// Pure builder for node Standards: JSON Schemas whose `default` is the node to drop.
// Extracted from StandardNodeCreator so the authoring logic can be unit-tested
// without rendering the React component.

import { makeControlMapKey } from '../../extension/services/control-curie';
import type { ControlIdentity } from '../../extension/types/messages';
import type { ParsedRequirement } from '../../extension/services/requirement-parser';
import { slugify as generateId } from './control-doc';
import { buildControlEntry } from './control-metadata';
import { CALM_META_SCHEMA_BASE_URL } from '../../core/calm-schema-release';

/** A control attached via the control picker — a Hub CURIE or local path ref plus its parsed requirement. */
export interface AttachedControl {
    ref: string;
    parsed: ParsedRequirement;
    identity?: ControlIdentity;
}

export interface StandardNodeInput {
    name: string;
    nodeType: string;
    description: string;
    controls: AttachedControl[];
}

export interface BuiltStandardNode {
    json: string;
    fileName: string;
}

export { generateId };

/**
 * The values that a `requirement-url` can have on a node. The canvas adds `@<version>` to a CALM Hub
 * reference that has none, when it reads the node from CALM Hub.
 */
function requirementUrlSchema(url: string) {
    const parts = url.split(':');
    if (url.includes('@') || parts.length !== 3 || parts[1] !== 'controls') return { const: url };
    return { type: 'string', pattern: `^${url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(@[A-Za-z0-9._-]+)?$` };
}

/**
 * Build a node Standard and its file name. The schema enforces the node type and each attached
 * control, and `default` holds the node that a drop copies. It has no `$id` until it is published.
 */
export function buildStandardNodeDoc(
    input: StandardNodeInput
): BuiltStandardNode {
    // A CALM Hub name starts with a letter
    const slug = generateId(input.name) || 'untitled';
    const name = /^[a-z]/.test(slug) ? slug : `node-${slug}`;
    // As the Properties panel saves them
    const controls = Object.fromEntries(
        input.controls.map(({ ref, parsed, identity }) => [
            makeControlMapKey(ref, identity),
            buildControlEntry(ref, parsed, identity),
        ])
    );
    const keys = Object.keys(controls);
    const enforced = Object.fromEntries(
        Object.entries(controls).map(([key, control]) => [
            key,
            {
                type: 'object',
                required: ['requirements'],
                properties: {
                    requirements: {
                        type: 'array',
                        contains: {
                            type: 'object',
                            required: ['requirement-url'],
                            properties: { 'requirement-url': requirementUrlSchema(control.requirements![0]!['requirement-url']!) },
                        },
                    },
                },
            },
        ])
    );

    const doc = {
        $schema: 'https://json-schema.org/draft/2020-12/schema',
        title: input.name,
        allOf: [
            { $ref: `${CALM_META_SCHEMA_BASE_URL}/core.json#/defs/node` },
            {
                type: 'object',
                properties: {
                    'node-type': { const: input.nodeType },
                    ...(keys.length ? { controls: { type: 'object', required: keys, properties: enforced } } : {}),
                },
                ...(keys.length ? { required: ['controls'] } : {}),
            },
        ],
        default: {
            'unique-id': name,
            'node-type': input.nodeType,
            name: input.name,
            description: input.description,
            ...(keys.length ? { controls } : {}),
        },
    };

    return {
        json: JSON.stringify(doc, null, 2),
        fileName: `${name}.json`,
    };
}
