import { describe, expect, it } from 'vitest';
import type { Edge, Node } from 'reactflow';
import { resolveModelTarget, selectedModelKeys } from './model-selection';
import type { ModelItem } from './model-tree';

const node = (id: string, extra: Partial<Node> = {}): Node => ({ id, position: { x: 0, y: 0 }, data: {}, ...extra });
const nodes = [node('zone'), node('web'), node('web@2', { data: { calmId: 'web' }, selected: true }), node('db')];
const edges: Edge[] = [
    { id: 'there', source: 'web', target: 'db', data: { calmRelId: 'there', calmReverseRelId: 'back' }, selected: true },
    { id: 'uses#web', source: 'db', target: 'web', data: { calmRelId: 'uses' } },
    { id: 'uses#zone', source: 'db', target: 'zone', data: { calmRelId: 'uses' } },
];
const item = (id: string, extra: Partial<ModelItem> = {}): ModelItem => ({ id, label: id, title: id, search: id, ...extra });

describe('selectedModelKeys', () => {
    it('gives the CALM ids of the selected drawings and lines', () => {
        expect(selectedModelKeys(nodes, edges)).toEqual(['nodes:web', 'relationships:there', 'relationships:back']);
    });
});

describe('resolveModelTarget', () => {
    it('takes the selected drawing of a node', () => {
        expect(resolveModelTarget('nodes', item('web'), nodes, edges)).toMatchObject({ kind: 'node', node: { id: 'web@2' } });
    });

    it('highlights a line that two relationships share, so that Delete cannot remove both', () => {
        expect(resolveModelTarget('relationships', item('back'), nodes, edges))
            .toEqual({ kind: 'highlight', nodeIds: ['web', 'db'], edgeIds: ['there'] });
    });

    it('takes the line of one relationship', () => {
        const single: Edge[] = [{ id: 'one', source: 'web', target: 'db', data: { calmRelId: 'one' } }];
        expect(resolveModelTarget('relationships', item('one'), nodes, single)).toMatchObject({ kind: 'edge', edge: { id: 'one' } });
    });

    it('highlights a relationship with several lines', () => {
        expect(resolveModelTarget('relationships', item('uses', { ends: ['db', 'web', 'zone'] }), nodes, edges))
            .toMatchObject({ kind: 'highlight', edgeIds: ['uses#web', 'uses#zone'] });
    });

    it('highlights the ends of a relationship with no line', () => {
        expect(resolveModelTarget('relationships', item('in', { ends: ['zone', 'web'] }), nodes, edges))
            .toEqual({ kind: 'highlight', nodeIds: ['zone', 'web', 'web@2'], edgeIds: [] });
    });

    it('highlights the lines of a flow', () => {
        expect(resolveModelTarget('flows', item('pay', { relationshipIds: ['there'] }), nodes, edges))
            .toEqual({ kind: 'highlight', nodeIds: ['web', 'db'], edgeIds: ['there'] });
    });

    it('has nothing for an element that is not drawn', () => {
        expect(resolveModelTarget('nodes', item('gone'), nodes, edges)).toBeNull();
        expect(resolveModelTarget('flows', item('empty'), nodes, edges)).toBeNull();
    });
});
