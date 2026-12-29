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

describe('diffArchitectures: user data is not hidden', () => {
    const red = { metadata: { _style: { background: 'red' } } };
    const blue = { metadata: { _style: { background: 'blue' } } };
    const node = (id: string, extra: object = {}) => ({ 'unique-id': id, 'node-type': 'system', name: 'N', description: 'N', ...extra });
    const nodes = (...items: object[]) => ({ nodes: items, relationships: [] }) as unknown as CalmArchitectureSchema;

    it('reports data that moves to another item of a list', () => {
        const a = [{ owner: 'x' }, {}];
        const b = [{}, { owner: 'x' }];
        const diff = diffArchitectures(
            architecture({ metadata: a }, { metadata: a }, { metadata: a }),
            architecture({ metadata: b }, { metadata: b }, { metadata: b }),
        );

        expect(diff.nodesModified).toHaveLength(1);
        expect(diff.edgesModified).toHaveLength(1);
        expect(modelChanges(diff).length).toBeGreaterThan(2);
    });

    it('reports data that moves up when a style item before it goes', () => {
        const diff = diffArchitectures(
            architecture({}, { metadata: [{ 'line-style': 'dashed' }, { owner: 'x' }] }),
            architecture({}, { metadata: [{ owner: 'x', _style: { 'line-style': 'dashed' } }] }),
        );

        expect(diff.edgesModified).toHaveLength(1);
        expect(diff.presentationChanges).toBeUndefined();
    });

    it.each(['line-style', 'routing', 'source-handle', 'target-handle'])('compares a %s that is not text as data, also beside _style', (key) => {
        for (const extra of [{}, { _style: { [key]: 'straight' } }]) {
            const diff = diffArchitectures(
                architecture({}, { metadata: { [key]: { owner: 'x' }, ...extra } }),
                architecture({}, { metadata: { [key]: { owner: 'y' }, ...extra } }),
            );

            expect(diff.edgesModified).toHaveLength(1);
        }
    });

    it.each(['_style', 'standard-node-style'])('compares a %s that is not an object as data', (key) => {
        const diff = diffArchitectures(
            architecture({ metadata: { [key]: 'x' } }, { metadata: { [key]: 'x' } }),
            architecture({ metadata: { [key]: 'y' } }, { metadata: { _style: 'y' } }),
        );

        expect(diff.nodesModified).toHaveLength(1);
        expect(diff.edgesModified).toHaveLength(1);
    });

    it('compares a _layout that is not an object as data', () => {
        const diff = diffArchitectures(
            architecture({}, {}, { metadata: { _layout: 'x' } }),
            architecture({}, {}, { metadata: { _layout: 'y' } }),
        );

        expect(modelChanges(diff)).toHaveLength(1);
    });

    it('reports a change to a second _style or _layout in a list', () => {
        const twice = (n: number) => [{ _style: { background: 'red' }, _layout: { a: { x: 0 } } }, { _style: { background: `${n}` }, _layout: { a: { x: n } } }];
        const diff = diffArchitectures(
            architecture({ metadata: twice(1) }, {}, { metadata: twice(1) }),
            architecture({ metadata: twice(2) }, {}, { metadata: twice(2) }),
        );

        expect(diff.presentationChanges).toEqual({ layout: true, styles: { nodes: ['a'], relationships: [] } });
    });

    it('reports a change to the colour that is drawn, when a later item has another', () => {
        const older = (first: string) => [{ 'standard-node-style': { background: first } }, { 'standard-node-style': { background: 'blue' } }];
        const diff = diffArchitectures(architecture({ metadata: older('red') }), architecture({ metadata: older('green') }));

        expect(diff.presentationChanges?.styles.nodes).toEqual(['a']);
    });

    it('reports the rename and the style change of one node', () => {
        const diff = diffArchitectures(nodes(node('a', red)), nodes(node('b', blue)));

        expect(diff.nodesRenamed).toMatchObject([{ oldId: 'a', newId: 'b' }]);
        expect(diff.presentationChanges?.styles.nodes).toEqual(['b']);
    });

    it('pairs renamed nodes that are equal before pairs that differ only in style', () => {
        const diff = diffArchitectures(nodes(node('a', red), node('b', blue)), nodes(node('c', blue), node('d', red)));

        expect(diff.nodesRenamed.map((r) => [r.oldId, r.newId])).toEqual([['a', 'd'], ['b', 'c']]);
        expect(diff.presentationChanges).toBeUndefined();
    });

    it('reports the rename and the style change of one relationship', () => {
        const line = (id: string, style: string) => ({
            'unique-id': id, 'relationship-type': { connects: { source: { node: 'a' }, destination: { node: 'a' } } }, metadata: { _style: { 'line-style': style } },
        });
        const arch = (r: object) => ({ nodes: [node('a')], relationships: [r] }) as unknown as CalmArchitectureSchema;

        const diff = diffArchitectures(arch(line('r1', 'dashed')), arch(line('r2', 'dotted')));

        expect(diff.presentationChanges?.styles.relationships).toEqual(['r2']);
    });

    it('reports no change between a document with duplicate IDs and itself', () => {
        const arch = () => ({
            nodes: [node('a', red), node('a', blue)],
            relationships: [{ 'unique-id': 'r', metadata: { _style: { routing: 'straight' } } }, { 'unique-id': 'r' }],
        }) as unknown as CalmArchitectureSchema;

        expect(diffArchitectures(arch(), arch()).presentationChanges).toBeUndefined();
    });
});
