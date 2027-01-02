import { isDeepStrictEqual } from 'node:util';
import type { CalmArchitectureSchema } from '@finos/calm-models/types';
import { isRecord } from './inputs.js';
import type { Classification } from './rule-set.js';

export interface Assessment {
    readonly id: string;
    readonly revision: number;
    readonly flowId: string;
    readonly threats: ReadonlyMap<string, AssessedThreat>;
}

interface AssessedThreat {
    readonly name: string;
    readonly elements: readonly string[];
    readonly classifications: readonly Classification[];
}

function requireInput(condition: unknown, message: string): asserts condition {
    if (!condition) throw new Error(message);
}

function isId(value: unknown): value is string {
    return typeof value === 'string' && value.trim().length > 0;
}

function isClassification(value: unknown): value is Classification {
    return isRecord(value) && isId(value.scheme) && isId(value.value);
}

function isIdList(value: unknown): value is string[] {
    return Array.isArray(value) && value.length > 0 && value.every(isId)
        && new Set(value).size === value.length;
}

export function readAssessment(
    architecture: CalmArchitectureSchema, decorator: unknown, decoratorFile: URL, architectureFile: URL, revision = 1
): Assessment {
    requireInput(isRecord(decorator) && decorator.type === 'threat-model'
        && isDeepStrictEqual(decorator['target-type'], ['architecture'])
        && isIdList(decorator.target) && decorator.target.length === 1
        && new URL(decorator.target[0], decoratorFile).href === architectureFile.href,
    'Threat model must target the demo architecture.');
    requireInput(isId(decorator['unique-id']), 'Missing threat model unique-id.');
    requireInput(Number.isSafeInteger(revision) && revision > 0, 'Invalid assessment revision.');
    const data = decorator.data;
    requireInput(isRecord(data) && isId(data.flow) && data.methodology === 'STRIDE'
        && Array.isArray(data.threats) && isIdList(decorator['applies-to']),
    'Invalid STRIDE threat model.');
    const flow = architecture.flows?.find(candidate => candidate['unique-id'] === data.flow);
    requireInput(flow, `Unknown threat model flow ${data.flow}.`);
    const elements = new Set([
        ...(architecture.nodes ?? []).map(node => node['unique-id']),
        ...(architecture.relationships ?? []).map(relationship => relationship['unique-id'])
    ]);
    const appliesTo = new Set(decorator['applies-to']);
    requireInput(appliesTo.has(data.flow), `Threat model applies-to must include flow ${data.flow}.`);
    for (const id of appliesTo) {
        requireInput(id === data.flow || elements.has(id), `Unknown threat model element ${id}.`);
    }
    const boundaries = data['trust-boundaries'] ?? [];
    requireInput(Array.isArray(boundaries), 'Invalid threat model trust boundaries.');
    const boundaryIds = new Set<string>();
    for (const boundary of boundaries) {
        requireInput(isRecord(boundary) && isId(boundary['unique-id']) && isId(boundary.name)
            && isIdList(boundary.elements), 'Invalid threat model trust boundary.');
        const id = boundary['unique-id'];
        requireInput(!boundaryIds.has(id), `Duplicate trust boundary ${id}.`);
        boundaryIds.add(id);
        for (const element of boundary.elements) {
            requireInput(elements.has(element) && appliesTo.has(element), `Invalid trust boundary element ${element}.`);
        }
    }
    const sequenceNumbers = new Set(flow.transitions.map(transition => transition['sequence-number']));
    const threats = new Map<string, AssessedThreat>();
    for (const threat of data.threats) {
        requireInput(isRecord(threat) && isId(threat['unique-id']) && isId(threat.name)
            && isIdList(threat['applies-to']), 'Invalid threat in threat model.');
        const id = threat['unique-id'];
        requireInput(!threats.has(id), `Duplicate threat ${id}.`);
        for (const element of threat['applies-to']) {
            requireInput(elements.has(element) && appliesTo.has(element), `Invalid element ${element} on threat ${id}.`);
        }
        const steps = threat['sequence-numbers'];
        requireInput(steps === undefined || (Array.isArray(steps) && steps.length > 0
            && new Set(steps).size === steps.length && steps.every(step => sequenceNumbers.has(step))),
        `Invalid transition sequence number on threat ${id}.`);
        const classifications = threat.classification;
        requireInput(Array.isArray(classifications) && classifications.every(isClassification),
            `Invalid classification on threat ${id}.`);
        requireInput(classifications.some(entry => entry.scheme === 'STRIDE'), `Missing STRIDE classification on threat ${id}.`);
        threats.set(id, {
            name: threat.name,
            elements: [...threat['applies-to']],
            classifications: classifications.map(({ scheme, value }) => ({ scheme, value })),
        });
    }
    return { id: decorator['unique-id'], revision, flowId: data.flow, threats };
}
