import { describe, expect, it } from 'vitest';
import { validateArchitecture } from './validation';

const variant = (type: unknown) => ({ relationships: [{ 'unique-id': 'r', 'relationship-type': type }] });
const flow = (transitions: unknown) => ({ flows: [{ 'unique-id': 'f', name: 'n', description: 'd', transitions }] });

describe('validateArchitecture with malformed input', () => {
    it.each([
        ['a null flow', { flows: [null] }, '/flows/0'],
        ['transitions that are not an array', flow({}), '/flows/0/transitions'],
        ['a null transition', flow([null]), '/flows/0/transitions/0'],
        ['a null node', { nodes: [null] }, '/nodes/0'],
        ['a null relationship', { relationships: [null] }, '/relationships/0'],
        ['a null connects', variant({ connects: null }), '/relationships/0'],
        ['a null composed-of', variant({ 'composed-of': null }), '/relationships/0'],
        ['a null interacts', variant({ interacts: null }), '/relationships/0'],
        ['a null deployed-in', variant({ 'deployed-in': null }), '/relationships/0'],
        ['a requirement-url that is a number', { controls: { c: { description: 'd', requirements: [{ 'requirement-url': 5 }] } } }, '/controls/c'],
    ])('keeps the schema errors for %s', (_name, part, path) => {
        const issues = validateArchitecture({ nodes: [], relationships: [], ...part } as never);

        expect(issues).toContainEqual(expect.objectContaining({ severity: 'error', path: expect.stringContaining(path) }));
    });
});
