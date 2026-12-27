import { describe, expect, it } from 'vitest';
import type { Edge, Node } from 'reactflow';
import { attachLines, freeAutomaticEnds } from './line-ends';

const node = (id: string, x: number, y: number, more: Partial<Node> = {}): Node =>
    ({ id, position: { x, y }, width: 100, height: 40, data: {}, ...more });
const line = (id: string, source: string, target: string, more: Partial<Edge> = {}): Edge =>
    ({ id, source, target, markerEnd: 'arrow', ...more });
const points = (nodes: Node[], edges: Edge[]) => attachLines(nodes, edges).map((e) => `${e.sourceHandle}>${e.targetHandle}`);

describe('attachLines', () => {
    it.each([
        ['below', 0, 200, 'bottom>top'],
        ['above', 0, -200, 'top>bottom'],
        ['right', 300, 0, 'right>left'],
        ['left', -300, 0, 'left>right'],
    ])('joins the points that face each other when the target is %s', (_where, x, y, expected) => {
        expect(points([node('a', 0, 0), node('b', x, y)], [line('r', 'a', 'b')])).toEqual([expected]);
    });

    it.each([
        ['below', 0, 200, ['bottom>top', 'left>left']],
        ['right', 300, 0, ['right>left', 'bottom>bottom']],
    ])('gives the line back its own points when the target is %s', (_where, x, y, expected) => {
        expect(points([node('a', 0, 0), node('b', x, y)], [line('ab', 'a', 'b'), line('ba', 'b', 'a')])).toEqual(expected);
    });

    it('lets lines with the same kind of end share a point', () => {
        const nodes = [node('a', 0, 0), node('b', -60, 200), node('c', 60, 200)];
        expect(points(nodes, [line('ab', 'a', 'b'), line('ac', 'a', 'c')])).toEqual(['bottom>top', 'bottom>top']);
    });

    it('goes by the arrowhead, not by which end is the source', () => {
        const nodes = [node('a', -60, 0), node('b', 0, 200), node('c', 60, 0)];
        // The arrowhead of `bc` is at `b`, as is that of `ab`, so they can share a point there
        const toB = line('bc', 'b', 'c', { markerEnd: undefined, markerStart: 'arrow' });
        expect(points(nodes, [line('ab', 'a', 'b'), toB])).toEqual(['bottom>top', 'top>bottom']);
        expect(points(nodes, [line('ab', 'a', 'b'), line('bc', 'b', 'c')])).toEqual(['bottom>top', 'left>left']);
    });

    it('fits a line around one that has its own points, in either order', () => {
        const nodes = [node('a', 0, 0), node('b', 0, 200)];
        const own = line('ba', 'b', 'a', { sourceHandle: 'top', targetHandle: 'bottom' });
        expect(points(nodes, [line('ab', 'a', 'b'), own])).toEqual(['left>left', 'top>bottom']);
        expect(attachLines(nodes, [line('ab', 'a', 'b'), own])[1]).toBe(own);
    });

    it('does not draw a line over one with its own points when a node moves', () => {
        const nodes = [node('a', 0, 0), node('b', 300, 0)];
        const own = line('side', 'a', 'b', { sourceHandle: 'right', targetHandle: 'left' });
        expect(points(nodes, [line('r', 'a', 'b'), own])).toEqual(['bottom>bottom', 'right>left']);
    });

    it('draws two lines the same way between two nodes apart', () => {
        const nodes = [node('a', 0, 0), node('b', 0, 200)];
        expect(points(nodes, [line('one', 'a', 'b'), line('two', 'a', 'b')])).toEqual(['bottom>top', 'left>left']);
    });

    it('keeps a point that the line has, and chooses the other', () => {
        const nodes = [node('a', 0, 0), node('b', 300, 0)];
        expect(points(nodes, [line('r', 'a', 'b', { sourceHandle: 'top' })])).toEqual(['top>left']);
        expect(points(nodes, [line('r', 'a', 'b', { targetHandle: 'top' })])).toEqual(['right>top']);
    });

    it('goes by where a node is on the canvas, not in its container', () => {
        const nodes = [node('box', 400, 0, { width: 200, height: 200 }), node('a', 0, 0), node('b', 20, 20, { parentId: 'box' })];
        expect(points(nodes, [line('r', 'a', 'b')])).toEqual(['right>left']);
    });

    it('draws from bottom to top when one node is over the other', () => {
        const nodes = [node('box', 0, 0, { width: 400, height: 300 }), node('a', 20, 20, { parentId: 'box' })];
        expect(points(nodes, [line('r', 'box', 'a'), line('self', 'a', 'a')])).toEqual(['bottom>top', 'bottom>top']);
    });
});

describe('freeAutomaticEnds', () => {
    const nodes = [node('a', 0, 0), node('b', 0, 200)];

    it('removes the points of a line that would get the same ones with none', () => {
        const drawn = line('r', 'a', 'b', { sourceHandle: 'bottom', targetHandle: 'top' });
        expect(freeAutomaticEnds(nodes, [drawn], drawn)[0]).toMatchObject({ sourceHandle: undefined, targetHandle: undefined });
    });

    it('keeps both when one differs', () => {
        const edges = [line('r', 'a', 'b', { sourceHandle: 'bottom', targetHandle: 'left' })];
        expect(freeAutomaticEnds(nodes, edges, edges[0]!)).toBe(edges);
    });
});
