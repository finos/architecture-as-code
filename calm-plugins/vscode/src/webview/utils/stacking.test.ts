import { describe, it, expect } from 'vitest';
import type { Edge, Node } from 'reactflow';
import { stackForClicks } from './stacking';

const node = (id: string, extra: Partial<Node> = {}): Node => ({ id, position: { x: 0, y: 0 }, data: {}, ...extra });
const edge: Edge = { id: 'e', source: 'a', target: 'b' };
const levels = (nodes: Node[]) => {
    const stacked = stackForClicks(nodes, [edge]);
    return { ...Object.fromEntries(stacked.nodes.map((n) => [n.id, n.zIndex])), e: stacked.edges[0]!.zIndex };
};

describe('stackForClicks', () => {
    it('puts lines above every container and below every other node', () => {
        expect(levels([
            node('outer', { type: 'container', selected: true }),
            node('inner', { type: 'container', parentId: 'outer' }),
            node('a', { parentId: 'inner', zIndex: 2 }),
            node('b'),
        ])).toEqual({ outer: 0, inner: 1, e: 2, a: 3, b: 3 });
    });

    it('raises a selected node that is not a container', () => {
        expect(levels([node('a', { selected: true }), node('b')])).toEqual({ e: 0, a: 2, b: 1 });
    });

    it('does not change the nodes and edges of the canvas', () => {
        const a = node('a');
        stackForClicks([a], [edge]);

        expect(a.zIndex).toBeUndefined();
        expect(edge.zIndex).toBeUndefined();
    });
});
