import { describe, expect, it } from 'vitest';
import { diffArchitectures } from './diff.js';
import type { CalmArchitectureSchema } from '../types/index.js';

const architecture = (node: object = {}, relationship: object = {}, rest: object = {}) => ({
    nodes: [{ 'unique-id': 'a', 'node-type': 'system', name: 'A', description: 'A', ...node }],
    relationships: [{ 'unique-id': 'r', 'relationship-type': { connects: { source: { node: 'a' }, destination: { node: 'a' } } }, ...relationship }],
    ...rest,
}) as CalmArchitectureSchema;

const modelChanges = (diff: ReturnType<typeof diffArchitectures>) => [
    ...diff.nodesModified, ...diff.edgesModified,
    ...(diff.metadataObjectsAdded ?? []), ...(diff.metadataObjectsRemoved ?? []), ...(diff.metadataObjectsModified ?? []),
];

describe('diffArchitectures: layout and styles', () => {
    it.each([
        ['object', (x: number) => ({ _layout: { a: { x, y: 0 } } })],
        ['array', (x: number) => [{ _layout: { a: { x, y: 0 } } }]],
    ])('reports a layout change in %s metadata apart from the model', (_form, metadata) => {
        const diff = diffArchitectures(
            architecture({}, {}, { metadata: metadata(1) }),
            architecture({}, {}, { metadata: metadata(2) }),
        );

        expect(modelChanges(diff)).toEqual([]);
        expect(diff.presentationChanges).toEqual({ layout: true, styles: { nodes: [], relationships: [] } });
    });

    it('reports a style change apart from the model, and keeps the whole item in the result', () => {
        const before = architecture({ metadata: { owner: 'x' } });
        const after = architecture({ metadata: { owner: 'x', _style: { background: 'red' } } }, { metadata: [{ _style: { routing: 'straight' } }] });

        const diff = diffArchitectures(before, after);

        expect(modelChanges(diff)).toEqual([]);
        expect(diff.presentationChanges?.styles).toEqual({ nodes: ['a'], relationships: ['r'] });
        expect(diff.nodesSame).toEqual(before.nodes);
    });

    it.each([
        ['object', { routing: 'straight', 'line-style': 'solid' }, { _style: { routing: 'straight' } }],
        ['array', [{ owner: 'x' }, { routing: 'straight' }], [{ owner: 'x', _style: { routing: 'straight' } }]],
    ])('reports no change when %s metadata moves its style to _style', (_form, old, migrated) => {
        const diff = diffArchitectures(architecture({}, { metadata: old }), architecture({}, { metadata: migrated }));

        expect(modelChanges(diff)).toEqual([]);
        expect(diff.presentationChanges).toBeUndefined();
    });

    const style = { _style: { background: 'red' } };

    it.each([
        ['object', {}, style],
        ['array', [], [style]],
        ['array with an empty item', [{}], [style]],
        ['array that keeps its data', [{ owner: 'x' }, {}], [{ owner: 'x' }, style]],
        ['object, and removed', style, {}],
    ])('reports no model change when the first style is added to empty %s metadata', (_form, a, b) => {
        const diff = diffArchitectures(architecture({ metadata: a }, { metadata: a }), architecture({ metadata: b }, { metadata: b }));

        expect(modelChanges(diff)).toEqual([]);
        expect(diff.presentationChanges?.styles).toEqual({ nodes: ['a'], relationships: ['r'] });
    });

    it.each([
        ['object', {}, { _layout: { a: { x: 1, y: 0 } } }],
        ['array', [], [{ _layout: { a: { x: 1, y: 0 } } }]],
    ])('reports no model change when the first layout is added to empty %s architecture metadata', (_form, a, b) => {
        const diff = diffArchitectures(architecture({}, {}, { metadata: a }), architecture({}, {}, { metadata: b }));

        expect(modelChanges(diff)).toEqual([]);
        expect(diff.presentationChanges?.layout).toBe(true);
    });

    it('reports no change between empty metadata and none', () => {
        const diff = diffArchitectures(architecture({ metadata: {} }, { metadata: [] }), architecture());

        expect(modelChanges(diff)).toEqual([]);
        expect(diff.presentationChanges).toBeUndefined();
    });

    it('still reports a change of direction, and of user data beside an older key', () => {
        for (const [a, b] of [[{ direction: 'none' }, {}], [[{ owner: 'x', routing: '1' }], [{ owner: 'x', routing: '2' }]]]) {
            const diff = diffArchitectures(architecture({}, { metadata: a }), architecture({}, { metadata: b }));
            expect(diff.edgesModified).toHaveLength(1);
        }
    });
});
