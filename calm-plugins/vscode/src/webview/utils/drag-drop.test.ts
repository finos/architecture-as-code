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

describe('a drop of several nodes', () => {
    /** Loads the nodes and puts each at the given place */
    function placed(places: Record<string, [number, number]>, relationships: object[] = []) {
        const g = load(Object.keys(places).map((id) => node(id)), relationships);
        const nodes = g.nodes.map((n) => {
            const at = places[(n.data as { calmId: string }).calmId];
            return at && !n.parentId ? { ...n, position: { x: at[0], y: at[1] } } : n;
        });
        return { nodes, edges: g.edges };
    }
    /** Drags the nodes together, so that the first one is at the point */
    function dragAll(graph: { nodes: Node[]; edges: Edge[] }, ids: string[], point: { x: number; y: number }) {
        const first = byId(graph.nodes, ids[0]!).position;
        const nodes = graph.nodes.map((n) => (ids.includes(n.id)
            ? { ...n, position: { x: n.position.x + point.x - first.x, y: n.position.y + point.y - first.y } }
            : n));
        const plan = planDrop(ids, point, nodes, false);
        return applyDrop(plan, nodes, graph.edges);
    }
    const at = (nodes: Node[], id: string) => Object.values(byId(nodes, id).position).map(Math.round);
    const row = { top: [400, 0], a: [0, 200], b: [280, 200], c: [560, 200], d: [840, 200] } as Record<string, [number, number]>;

    it('keeps their arrangement, and the container grows to hold them', () => {
        const g = placed(row);

        const out = dragAll(g, ['a', 'b', 'c', 'd'], on(g.nodes, 'top'));

        const xs = ['a', 'b', 'c', 'd'].map((id) => byId(out.nodes, id).position.x);
        expect(xs.map((x) => x - xs[0]!)).toEqual([0, 280, 560, 840]);
        expect(new Set(['a', 'b', 'c', 'd'].map((id) => byId(out.nodes, id).position.y)).size).toBe(1);
        for (const id of ['a', 'b', 'c', 'd']) expect(inside(out.nodes, id)).toBe(true);
    });

    it('moves what the container would cover right or down by as much as it grows, all together', () => {
        const g = placed({ K: [0, 0], a: [0, 900], b: [600, 900], right: [450, 0], further: [900, 40], below: [0, 350], left: [-500, 0] },
        );
        const nodes = [...g.nodes];
        const k = () => byId(out.nodes, 'K');

        const out = dragAll({ nodes, edges: g.edges }, ['a', 'b'], on(nodes, 'K'));

        const dx = k().width! - byId(nodes, 'K').width!;
        expect(dx).toBeGreaterThan(0);
        expect(at(out.nodes, 'right')).toEqual([450 + dx, 0]);
        expect(at(out.nodes, 'further')).toEqual([900 + dx, 40]);
        expect(at(out.nodes, 'left')).toEqual([-500, 0]);
    });

    it('moves nothing when nothing is in the way', () => {
        const g = placed({ K: [0, 0], a: [0, 900], far: [2000, 0] });

        const out = drop(g, ['a'], on(g.nodes, 'K'));

        expect(at(out.nodes, 'far')).toEqual([2000, 0]);
    });

    it('makes room around each container that grows', () => {
        const g = placed({ Outer: [0, 0], K: [0, 0], a: [0, 1500], beside: [0, 0], under: [0, 0] }, [rel('r1', 'Outer', ['K'])]);
        const outer = byId(g.nodes, 'Outer');
        // Just past the right and bottom edges of the outer container
        byId(g.nodes, 'beside').position = { x: outer.width! + 10, y: 0 };
        byId(g.nodes, 'under').position = { x: 0, y: outer.height! + 10 };

        const out = drop(g, ['a'], on(g.nodes, 'K'));

        const grown = byId(out.nodes, 'Outer');
        const dx = grown.width! - outer.width!, dy = grown.height! - outer.height!;
        expect(inside(out.nodes, 'K')).toBe(true);
        expect(dx + dy).toBeGreaterThan(0);
        expect(at(out.nodes, 'beside')).toEqual([outer.width! + 10 + dx, 0]);
        expect(at(out.nodes, 'under')).toEqual([0, outer.height! + 10 + dy]);
    });

    it('grows each container above one that grows to hold what was moved', () => {
        const g = placed(
            { Cloud: [0, 0], VPC: [0, 0], Orders: [0, 0], Billing: [0, 0], Ledger: [0, 0], x: [-900, 0] },
            [rel('r1', 'Cloud', ['VPC']), rel('r2', 'VPC', ['Orders', 'Billing', 'Ledger'])],
        );
        const orders = getAbsolutePosition(byId(g.nodes, 'Orders'), g.nodes);

        const out = drop(g, ['x'], { x: orders.x + 100, y: orders.y + 40 });

        expect(byId(out.nodes, 'x').parentId).toBe('Orders');
        for (const id of ['VPC', 'Orders', 'Billing', 'Ledger']) expect(inside(out.nodes, id)).toBe(true);
    });

    it('records the chosen type on each drawing of a node in two containers', () => {
        const g = load([node('One'), node('Two'), node('Three'), node('m'), node('x')],
            [rel('r1', 'Two', ['x']), rel('r2', 'One', ['x']), rel('r3', 'Three', ['m'])]);
        const moving = g.nodes.find((n) => n.parentId === 'One' && n.id.startsWith('x'))!;

        const out = drop(g, [moving.id], on(g.nodes, 'Three'), true);

        expect(containment(out.nodes, out.edges)).toEqual(['deployed-in Two[x]', 'deployed-in Three[m]', 'composed-of Three[x]']);
    });
});

describe('the title bar of a container', () => {
    const top = (nodes: Node[], id: string) => byId(nodes, id).position.y;
    /** Where the pointer is near the top left corner of a node */
    const corner = (nodes: Node[], id: string) => ({ x: byId(nodes, id).position.x + 3, y: byId(nodes, id).position.y + 3 });

    it.each(['a plain node', 'a container'])('is not covered by a node that is dropped on %s', (target) => {
        const g = target === 'a container'
            ? load([node('K'), node('m'), node('a')], [rel('r1', 'K', ['m'])])
            : load([node('K'), node('a')]);

        const out = drop(g, ['a'], corner(g.nodes, 'K'));

        expect(byId(out.nodes, 'a').parentId).toBe('K');
        expect(top(out.nodes, 'a')).toBe(30);
    });

    it('is not covered by a member that is dragged up in its container', () => {
        const g = load([node('K'), node('a')], [rel('r1', 'K', ['a'])]);
        const k = getAbsolutePosition(byId(g.nodes, 'K'), g.nodes);

        const out = drop(g, ['a'], { x: k.x + 40, y: k.y + 2 });

        expect(top(out.nodes, 'a')).toBe(30);
    });
});
