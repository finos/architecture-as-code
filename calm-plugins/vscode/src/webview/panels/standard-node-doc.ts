// Pure builder for governed standard-node ("standard node") CALM documents.
// Extracted from StandardNodeCreator so the authoring logic can be unit-tested
// without rendering the React component.

import { makeControlMapKey } from '../../extension/services/control-curie';
import type { ControlIdentity } from '../../extension/types/messages';
import type { ParsedRequirement } from '../../extension/services/requirement-parser';
import { slugify as generateId } from './control-doc';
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
 * Build a CALM document (plus its target file name) for a governed building
 * block. Each attached control is emitted as a slim reference: the description,
 * the `requirement-url` (CURIE or local path) and an empty `config`, which is
 * filled in when the standard node is instantiated on a node.
 */
export function buildStandardNodeDoc(
    input: StandardNodeInput
): BuiltStandardNode {
    // A name with no Latin letter or digit gives an empty ID
    const nodeId = generateId(input.name) || 'untitled';
    const controlsObj: Record<string, unknown> = {};

    for (const ctrl of input.controls) {
        const key = makeControlMapKey(ctrl.ref, ctrl.identity);
        // The schema requires both. The values are filled in on the node that uses this one.
        controlsObj[key] = {
            description: ctrl.parsed.identity.description,
            requirements: [{ 'requirement-url': ctrl.ref, config: {} }],
        };
    }

    const doc = {
        $schema: `${CALM_META_SCHEMA_BASE_URL}/core.json`,
        nodes: [
            {
                'unique-id': `standard-node-${nodeId}`,
                'node-type': input.nodeType,
                name: input.name,
                description: input.description,
                controls: controlsObj,
                metadata: { 'standard-node-type': 'infrastructure' },
            },
        ],
        relationships: [],
    };

    return {
        json: JSON.stringify(doc, null, 2),
        fileName: `${nodeId}.calm.json`,
    };
}
