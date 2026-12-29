import { describe, it, expect } from 'vitest';
import type { Edge, Node } from 'reactflow';
import { parseCALMData } from '../transforms/calm-parser';
import { flowToCalm, setLastParsedArch, type CalmArchitecture } from '../transforms/calm-editor-transformer';
import { getAbsolutePosition } from './containment';
import { applyDrop, planDrop } from './drag-drop';
import { dropMarks } from './drop-marks';

const node = (id: string, type = 'service') => ({ 'unique-id': id, 'node-type': type, name: id, description: id });
const rel = (id: string, container: string, nodes: string[], type = 'deployed-in') =>
    ({ 'unique-id': id, 'relationship-type': { [type]: { container, nodes } } });

function load(nodes: object[], relationships: object[] = []) {
    const arch = { nodes, relationships } as unknown as CalmArchitecture;
    setLastParsedArch(arch);
    const drawn = parseCALMData(arch);
    // As ReactFlow measures the nodes that have no size of their own
    return { ...drawn, nodes: drawn.nodes.map((n): Node => ({ width: 200, height: 80, ...n })) };
}
const byId = (nodes: Node[], id: string) => nodes.find((n) => n.id === id)!;
/** A point near the bottom right corner of a drawing, which its members do not cover */
const on = (nodes: Node[], id: string) => {
    const n = byId(nodes, id);
    const { x, y } = getAbsolutePosition(n, nodes);
    return { x: x + n.width! - 2, y: y + n.height! - 2 };
};
const nowhere = { x: -5000, y: -5000 };
const containment = (nodes: Node[], edges: Edge[]) => (flowToCalm(nodes, edges).relationships ?? []).map((r) => {
    const [[type, body]] = Object.entries(r['relationship-type'] as Record<string, { container: string; nodes: string[] }>);
    return `${type} ${body!.container}[${body!.nodes.join(',')}]`;
});
/** Moves the dragged drawings onto the point, as a drag does, and drops them there */
function drop(graph: { nodes: Node[]; edges: Edge[] }, ids: string[], point: { x: number; y: number }, flip = false) {
    const nodes = graph.nodes.map((n) => {
        if (!ids.includes(n.id)) return n;
        const parent = n.parentId ? getAbsolutePosition(byId(graph.nodes, n.parentId), graph.nodes) : { x: 0, y: 0 };
        return { ...n, position: { x: point.x - parent.x - 5, y: point.y - parent.y - 5 } };
    });
    const plan = planDrop(ids, point, nodes, flip);
    return { plan, ...applyDrop(plan, nodes, graph.edges) };
}
const inside = (nodes: Node[], id: string) => {
    const child = byId(nodes, id), parent = byId(nodes, child.parentId!);
    return child.position.x >= 0 && child.position.y >= 0
        && child.position.x + child.width! <= parent.width! && child.position.y + child.height! <= parent.height!;
};

describe('a drag', () => {
    const two = () => load([node('K'), node('a'), node('L'), node('b'), node('c')], [rel('r1', 'K', ['a']), rel('r2', 'L', ['b'], 'composed-of')]);

    it('takes a member out of its container onto the empty canvas, which stays a container', () => {
        const out = drop(two(), ['a'], nowhere);

        expect(byId(out.nodes, 'a').parentId).toBeUndefined();
        expect(byId(out.nodes, 'K').type).toBe('container');
        expect(containment(out.nodes, out.edges)).toEqual(['composed-of L[b]']);
    });

    it('moves a member to another container, with the type of that one', () => {
        const graph = two();

        const out = drop(graph, ['a'], on(graph.nodes, 'L'));

        expect(containment(out.nodes, out.edges)).toEqual(['composed-of L[b,a]']);
        expect(inside(out.nodes, 'a')).toBe(true);
        expect(byId(out.nodes, 'a').zIndex).toBe(1);
    });

    it('nests a container, with its members one deeper', () => {
        const graph = two();

        const out = drop(graph, ['K'], on(graph.nodes, 'L'));

        expect(containment(out.nodes, out.edges)).toEqual(['deployed-in K[a]', 'composed-of L[b,K]']);
        expect([byId(out.nodes, 'K').zIndex, byId(out.nodes, 'a').zIndex]).toEqual([1, 2]);
        expect(inside(out.nodes, 'K')).toBe(true);
    });

    it('gives each node of a selection the one target', () => {
        const graph = two();

        const out = drop(graph, ['a', 'c'], on(graph.nodes, 'L'));

        expect(containment(out.nodes, out.edges)).toEqual(['composed-of L[b,c,a]']);
        expect([inside(out.nodes, 'a'), inside(out.nodes, 'c')]).toEqual([true, true]);
    });

    it('moves only the container of a selection that also has its member', () => {
        const graph = two();

        const out = drop(graph, ['K', 'a'], on(graph.nodes, 'L'));

        expect(containment(out.nodes, out.edges)).toEqual(['deployed-in K[a]', 'composed-of L[b,K]']);
    });

    it('keeps a member that stays in its container wholly inside it', () => {
        const graph = two();
        const k = getAbsolutePosition(byId(graph.nodes, 'K'), graph.nodes);

        const out = drop(graph, ['a'], { x: k.x + byId(graph.nodes, 'K').width! - 2, y: k.y + 2 });

        expect(inside(out.nodes, 'a')).toBe(true);
        expect(containment(out.nodes, out.edges)).toContain('deployed-in K[a]');
    });

    it('grows each parent container to hold a member that becomes a container', () => {
        const graph = load([node('K'), node('a'), node('c')], [rel('r1', 'K', ['a'])]);

        const out = drop(graph, ['c'], on(graph.nodes, 'a'));

        expect(byId(out.nodes, 'a').type).toBe('container');
        expect([inside(out.nodes, 'c'), inside(out.nodes, 'a')]).toEqual([true, true]);
    });

    it('refuses a container that would go into its own member, through a second drawing', () => {
        const graph = load([node('K'), node('M'), node('N'), node('x')], [rel('r1', 'K', ['M']), rel('r2', 'N', ['M']), rel('r3', 'M', ['x'])]);
        const copy = graph.nodes.find((n) => n.data.calmId === 'M' && n.parentId === 'N')!;

        const plan = planDrop(['K'], on(graph.nodes, copy.id), graph.nodes, false);

        expect(plan.cycle).toBe(true);
        expect(dropMarks(plan, { kind: 'cycle', reason: '' }, graph.nodes)).toEqual({ marks: { [plan.target!.id]: 'calm-drop-refused-cycle' }, cursor: 'refused' });
    });

    it('does not refuse a move that changes no membership, when the file already has a loop', () => {
        const graph = load([node('K'), node('M')], [rel('r1', 'K', ['M']), rel('r2', 'M', ['K'])]);
        const member = graph.nodes.find((n) => n.parentId)!;

        const plan = planDrop([member.id], on(graph.nodes, member.parentId!), graph.nodes, false);

        expect([plan.cycle, plan.joining, plan.leaving]).toEqual([false, [], []]);
    });

    it('leaves only the container that the drawing was in', () => {
        const graph = load([node('A'), node('B'), node('n')], [rel('r1', 'A', ['n']), rel('r2', 'B', ['n'])]);
        const inB = graph.nodes.find((n) => n.data.calmId === 'n' && n.parentId === 'B')!;

        const out = drop(graph, [inB.id], nowhere);

        expect(containment(out.nodes, out.edges)).toEqual(['deployed-in A[n]']);
        expect(out.reload).toBe(true);
    });

    it('marks the container that a member would leave, and the one that would take it', () => {
        const graph = two();

        const move = planDrop(['a'], on(graph.nodes, 'L'), graph.nodes, false);
        const out = planDrop(['a'], nowhere, graph.nodes, false);

        expect(dropMarks(move, undefined, graph.nodes)).toEqual({ marks: { K: 'calm-drop-leave', L: 'calm-drop-target-composed-of' }, cursor: 'composed-of' });
        expect(dropMarks(out, undefined, graph.nodes)).toEqual({ marks: { K: 'calm-drop-leave' } });
    });
});

describe('a drag that ends on the target that it started on', () => {
    const graph = () => load([node('K'), node('a'), node('b')], [rel('r1', 'K', ['a'])]);
    const changes = (g: ReturnType<typeof graph>, id: string, from: { x: number; y: number }, to: { x: number; y: number }) => {
        const plan = planDrop([id], to, g.nodes, false, from);
        return [...plan.joining, ...plan.leaving];
    };

    it.each([
        ['a node that the dragged one covers', 'a', (g: ReturnType<typeof graph>) => on(g.nodes, 'b')],
        ['the empty canvas, as by a member that sticks out of its container', 'a', () => nowhere],
        ['a container that the dragged node lies across', 'b', (g: ReturnType<typeof graph>) => on(g.nodes, 'K')],
    ])('changes no membership: %s', (_, id, at) => {
        const g = graph();
        const from = at(g);

        expect(changes(g, id, from, { x: from.x + 1, y: from.y })).toEqual([]);
    });

    it('changes membership when the pointer moves to another target', () => {
        const g = graph();

        expect(changes(g, 'b', nowhere, on(g.nodes, 'K'))).toEqual(['b']);
    });
});
