import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Edge, Node } from '@xyflow/react';
import type { ELK } from 'elkjs/lib/elk-api.js';
import type { CalmArchitectureSchema } from '@finos/calm-models/types';
import { parseCALMData } from './calmTransformer.js';
import { cardSize, ElkLayoutCancelled, ElkLayoutTimeout, ELK_LAYOUT_TIME_LIMIT_MS, layoutWithElk, packOrder } from './elkLayout.js';
import { GRAPH_LAYOUT } from './constants.js';
import { sharedElk } from '../../../../utils/elk.js';
import type { EdgeRoute } from '../../../contracts/edge-contracts.js';

const node = (id: string, name = id) => ({ 'unique-id': id, name, description: id, 'node-type': 'service' });
const connects = (id: string, source: string, destination: string) => ({
    'unique-id': id,
    'relationship-type': { connects: { source: { node: source }, destination: { node: destination } } },
});
const composed = (id: string, container: string, nodes: string[]) => ({
    'unique-id': id,
    'relationship-type': { 'composed-of': { container, nodes } },
});

// Two systems, one with a nested system, edges inside and between them, and an edge from a system to its own member.
const architecture = {
    nodes: [
        node('user'), node('sys-a'), node('a1'), node('a2', 'A service with a name long enough to wrap'), node('a3'),
        node('sys-b'), node('b1'), node('b-inner'), node('b2'), node('b3'),
    ],
    relationships: [
        composed('c-a', 'sys-a', ['a1', 'a2', 'a3']),
        composed('c-b', 'sys-b', ['b1', 'b-inner']),
        composed('c-inner', 'b-inner', ['b2', 'b3']),
        connects('r1', 'user', 'a1'),
        connects('r2', 'a1', 'a2'),
        connects('r3', 'a2', 'a3'),
        connects('r4', 'a1', 'b1'),
        connects('r5', 'a3', 'b2'),
        connects('r6', 'b2', 'b3'),
        connects('r7', 'b1', 'b3'),
        connects('r8', 'user', 'sys-b'),
        connects('r9', 'sys-a', 'a1'),
    ],
} as unknown as CalmArchitectureSchema;

// Six top-level systems with edges between them, which a packed layout routes with orthogonal-router.
const systems = ['p', 'q', 'r', 's', 't', 'u'];
const packed = {
    nodes: [node('client'), node('batch'), ...systems.flatMap((s) => [node(`sys-${s}`), node(`${s}1`), node(`${s}2`)])],
    relationships: [
        ...systems.map((s) => composed(`c-${s}`, `sys-${s}`, [`${s}1`, `${s}2`])),
        ...systems.map((s) => connects(`in-${s}`, `${s}1`, `${s}2`)),
        connects('use-p', 'client', 'p1'),
        // A chain through all six systems, which one layered pass draws as one tall column.
        ...systems.slice(1).map((s, i) => connects(`chain-${s}`, `${systems[i]}2`, `${s}1`)),
        connects('client-batch', 'client', 'batch'),
    ],
} as unknown as CalmArchitectureSchema;

const sizing = { presenting: false, scale: 1 };

interface Box { x: number; y: number; width: number; height: number }

/** Absolute boxes, as React Flow draws them: each position is relative to the parent. */
function absoluteBoxes(nodes: Node[]): Map<string, Box> {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const boxes = new Map<string, Box>();
    const absolute = (n: Node): { x: number; y: number } => {
        const parent = n.parentId ? absolute(byId.get(n.parentId)!) : { x: 0, y: 0 };
        return { x: parent.x + n.position.x, y: parent.y + n.position.y };
    };
    for (const n of nodes) {
        const size = n.type === 'group' ? { width: n.width!, height: n.height! } : cardSize(n, sizing);
        boxes.set(n.id, { ...absolute(n), ...size });
    }
    return boxes;
}

// The same model with sys-b as its only top-level container, which one layered pass lays out.
const oneContainer = {
    ...architecture,
    relationships: (architecture.relationships ?? []).filter((r) => r['unique-id'] !== 'c-a'),
} as CalmArchitectureSchema;

async function laidOut(model: CalmArchitectureSchema = architecture) {
    const parsed = parseCALMData(model);
    return layoutWithElk(parsed.nodes, parsed.edges, sizing, await sharedElk());
}

const routeOf = (edge: Edge) => (edge.data as { route?: EdgeRoute }).route;

describe('layoutWithElk', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    describe.each([
        // sys-a → a1 joins a container to its own member, so it has no route.
        { name: 'two top-level containers, packed', model: architecture, algorithm: 'rectpacking', unrouted: 1 },
        { name: 'one top-level container, in one layered pass', model: oneContainer, algorithm: 'layered', unrouted: 0 },
    ])('with $name', ({ model, algorithm, unrouted }) => {
        it('lays out the top level with the right algorithm', async () => {
            const elk = await sharedElk();
            const layout = vi.spyOn(elk, 'layout');
            const parsed = parseCALMData(model);
            await layoutWithElk(parsed.nodes, parsed.edges, sizing, elk);
            expect(layout.mock.calls[0][0].layoutOptions?.['elk.algorithm']).toBe(algorithm);
            layout.mockRestore();
        });

        it('puts each node inside its container, below the container label', async () => {
            const { nodes } = await laidOut(model);
            const boxes = absoluteBoxes(nodes);
            for (const n of nodes.filter((n) => n.parentId)) {
                const child = boxes.get(n.id)!;
                const parent = boxes.get(n.parentId!)!;
                expect(child.x - parent.x, n.id).toBeGreaterThanOrEqual(GRAPH_LAYOUT.SYSTEM_NODE_SIDE_PADDING);
                expect(child.y - parent.y, n.id).toBeGreaterThanOrEqual(GRAPH_LAYOUT.SYSTEM_NODE_PADDING);
                expect(parent.x + parent.width - (child.x + child.width), n.id).toBeGreaterThanOrEqual(GRAPH_LAYOUT.SYSTEM_NODE_SIDE_PADDING);
                expect(parent.y + parent.height - (child.y + child.height), n.id).toBeGreaterThanOrEqual(GRAPH_LAYOUT.SYSTEM_NODE_SIDE_PADDING);
            }
        });

        it('does not overlap two cards', async () => {
            const { nodes } = await laidOut(model);
            const boxes = absoluteBoxes(nodes);
            const cards = nodes.filter((n) => n.type !== 'group').map((n) => [n.id, boxes.get(n.id)!] as const);
            for (const [i, [a, p]] of cards.entries()) {
                for (const [b, q] of cards.slice(i + 1)) {
                    const apart = p.x + p.width <= q.x || q.x + q.width <= p.x || p.y + p.height <= q.y || q.y + q.height <= p.y;
                    expect(apart, `${a} and ${b}`).toBe(true);
                }
            }
        });

        it('routes each edge in right angles from the border of its source to the border of its target, around every other card', async () => {
            const { nodes, edges } = await laidOut(model);
            const boxes = absoluteBoxes(nodes);
            const cards = nodes.filter((n) => n.type !== 'group');
            const onBorder = (p: { x: number; y: number }, b: Box) =>
                (Math.abs(p.x - b.x) < 1 || Math.abs(p.x - b.x - b.width) < 1) && p.y >= b.y - 1 && p.y <= b.y + b.height + 1
                || (Math.abs(p.y - b.y) < 1 || Math.abs(p.y - b.y - b.height) < 1) && p.x >= b.x - 1 && p.x <= b.x + b.width + 1;
            const routed = edges.filter((e) => routeOf(e));
            expect(routed.length).toBe(edges.length - unrouted);
            for (const edge of routed) {
                const { points } = routeOf(edge)!;
                expect(onBorder(points[0], boxes.get(edge.source)!), `${edge.id} start`).toBe(true);
                expect(onBorder(points[points.length - 1], boxes.get(edge.target)!), `${edge.id} end`).toBe(true);
                for (const [i, a] of points.slice(0, -1).entries()) {
                    const b = points[i + 1];
                    expect(a.x === b.x || a.y === b.y, `${edge.id} segment ${i}`).toBe(true);
                    for (const card of cards.filter((c) => c.id !== edge.source && c.id !== edge.target)) {
                        const box = boxes.get(card.id)!;
                        const crosses = Math.max(a.x, b.x) > box.x + 1 && Math.min(a.x, b.x) < box.x + box.width - 1
                            && Math.max(a.y, b.y) > box.y + 1 && Math.min(a.y, b.y) < box.y + box.height - 1;
                        expect(crosses, `${edge.id} through ${card.id}`).toBe(false);
                    }
                }
            }
        });
    });

    it('leaves room for a visible line between two rows, also in a nested container', async () => {
        const { nodes } = await laidOut();
        const boxes = absoluteBoxes(nodes);
        // a1 → a2 is in a container; b2 → b3 is in a container in a container.
        for (const [source, target] of [['a1', 'a2'], ['b2', 'b3']]) {
            const above = boxes.get(source)!;
            expect(boxes.get(target)!.y - (above.y + above.height), `${source} → ${target}`).toBeGreaterThanOrEqual(60);
        }
    });

    it('gives the route the boxes its ends were laid out at', async () => {
        const { nodes, edges } = await laidOut();
        const boxes = absoluteBoxes(nodes);
        const edge = edges.find((e) => routeOf(e) && e.source === 'a3' && e.target === 'b2')!;
        expect(routeOf(edge)!.source).toEqual(boxes.get('a3'));
        expect(routeOf(edge)!.target).toEqual(boxes.get('b2'));
    });

    it('leaves an edge between a container and its own member without a route', async () => {
        const { edges } = await laidOut();
        const edge = edges.find((e) => e.source === 'sys-a' && e.target === 'a1')!;
        expect(routeOf(edge)).toBeUndefined();
    });

    it('gives the same layout for the same model', async () => {
        const first = await laidOut();
        const second = await laidOut();
        expect(second.nodes.map((n) => n.position)).toEqual(first.nodes.map((n) => n.position));
    });

    it('lays a card out at the size it is drawn at, when React Flow has measured it', async () => {
        const parsed = parseCALMData(architecture);
        const tall = new Map([['a1', { width: 220, height: 140 }]]);
        const { nodes } = await layoutWithElk(parsed.nodes, parsed.edges, sizing, await sharedElk(), tall);
        const byId = new Map(nodes.map((n) => [n.id, n]));
        // a2 is below a1 in the same container: it starts below the measured card, not the estimated one.
        expect(byId.get('a2')!.position.y).toBeGreaterThanOrEqual(byId.get('a1')!.position.y + 140);
    });

    it('packs many top-level systems into a canvas near a square, apart from each other and from the loose cards', async () => {
        const parsed = parseCALMData(packed);
        const { nodes, edges } = await layoutWithElk(parsed.nodes, parsed.edges, sizing, await sharedElk());
        const boxes = absoluteBoxes(nodes);
        const blocks = [...systems.map((s) => `sys-${s}`), 'client', 'batch'].map((id) => [id, boxes.get(id)!] as const);
        for (const [i, [a, p]] of blocks.entries()) {
            for (const [b, q] of blocks.slice(i + 1)) {
                const apart = p.x + p.width <= q.x || q.x + q.width <= p.x || p.y + p.height <= q.y || q.y + q.height <= p.y;
                expect(apart, `${a} and ${b}`).toBe(true);
            }
        }
        const right = Math.max(...blocks.map(([, b]) => b.x + b.width)) - Math.min(...blocks.map(([, b]) => b.x));
        const bottom = Math.max(...blocks.map(([, b]) => b.y + b.height)) - Math.min(...blocks.map(([, b]) => b.y));
        expect(right / bottom).toBeGreaterThan(1 / 2);
        expect(right / bottom).toBeLessThan(2);
        expect(edges.filter((e) => !routeOf(e)).map((e) => e.id)).toEqual([]);
    });

    it('keeps an edge between the blocks off a side that the routes in a block use both ways', async () => {
        const group = (id: string): Node => ({ id, type: 'group', position: { x: 0, y: 0 }, data: { label: id } });
        const card = (id: string, parentId: string): Node => ({ id, type: 'custom', parentId, position: { x: 0, y: 0 }, data: { label: id } });
        const arrow = { type: 'arrowclosed' };
        // s → t as a two-way flow, whose backward edge has its arrow at s, and u in another block → t.
        const edges: Edge[] = [
            { id: 'forward', source: 's', target: 't', markerEnd: arrow },
            { id: 'backward', source: 's', target: 't', markerStart: arrow },
            { id: 'again', source: 's', target: 't', markerEnd: arrow },
            { id: 'across', source: 'u', target: 't', markerEnd: arrow },
        ];
        const laid = await layoutWithElk([group('a'), card('s', 'a'), card('t', 'a'), group('b'), card('u', 'b')], edges, sizing, await sharedElk());
        const t = absoluteBoxes(laid.nodes).get('t')!;
        const sideAtT = (id: string) => {
            const end = routeOf(laid.edges.find((e) => e.id === id)!)!.points.at(-1)!;
            return end.y === t.y ? 'top' : end.y === t.y + t.height ? 'bottom' : end.x === t.x ? 'left' : 'right';
        };

        expect(['forward', 'backward', 'again'].map(sideAtT)).toEqual(['top', 'top', 'top']);
        expect(sideAtT('across')).not.toBe('top');
    });

    describe('with routing workers that never reply', () => {
        let workers: { terminated: boolean }[];
        afterEach(() => {
            vi.unstubAllGlobals();
            vi.restoreAllMocks();
        });
        async function startPacked(signal?: AbortSignal) {
            const elk = await sharedElk();
            workers = [];
            vi.stubGlobal('Worker', class {
                terminated = false;
                constructor() {
                    workers.push(this);
                }
                postMessage() {}
                terminate() {
                    this.terminated = true;
                }
            });
            const parsed = parseCALMData(packed);
            return layoutWithElk(parsed.nodes, parsed.edges, sizing, elk, new Map(), signal);
        }

        it('stops them when the caller cancels the layout', async () => {
            const cancel = new AbortController();
            const result = startPacked(cancel.signal);
            await vi.waitFor(() => expect(workers.length).toBeGreaterThan(0));
            cancel.abort();
            await expect(result).rejects.toBeInstanceOf(ElkLayoutCancelled);
            expect(workers.every((worker) => worker.terminated)).toBe(true);
        });

        it('stops them at the time limit, and keeps the layout with the edges between the blocks as curves', async () => {
            vi.spyOn(console, 'error').mockImplementation(() => {});
            vi.useFakeTimers({ shouldAdvanceTime: true });
            const result = startPacked();
            await vi.waitFor(() => expect(workers.length).toBeGreaterThan(0));
            const settled = result.then(({ edges }) => edges);
            await vi.advanceTimersByTimeAsync(ELK_LAYOUT_TIME_LIMIT_MS);
            const edges = await settled;
            expect(workers.every((worker) => worker.terminated)).toBe(true);
            expect(routeOf(edges.find((e) => e.data?.['unique-id'] === 'chain-q')!)).toBeUndefined();
            expect(routeOf(edges.find((e) => e.data?.['unique-id'] === 'in-p')!)).toBeDefined();
        });
    });

    it('stops a layout that runs too long', async () => {
        vi.useFakeTimers();
        const stuck = { layout: () => new Promise(() => undefined) } as unknown as ELK;
        const parsed = parseCALMData(architecture);
        const result = layoutWithElk(parsed.nodes, parsed.edges, sizing, stuck);
        const rejected = expect(result).rejects.toBeInstanceOf(ElkLayoutTimeout);
        await vi.advanceTimersByTimeAsync(ELK_LAYOUT_TIME_LIMIT_MS);
        await rejected;
    });
});

describe('packOrder', () => {
    it('puts each block after the block it has the most edges with, starting at the busiest', () => {
        // The chain p - q - r - s - t - u, listed out of order, and z with no edges. r has the most edges, and more of
        // them go to s than to q, so the walk goes r, s, t, u, then starts again at q, the busiest block left.
        const chain: [string, string][] = [
            ['p', 'q'], ['q', 'r'], ['q', 'r'], ['r', 's'], ['r', 's'], ['r', 's'], ['s', 't'], ['t', 'u'],
        ];
        const order = packOrder(['u', 'z', 'q', 's', 'p', 't', 'r'], chain);
        expect(order.slice(0, 2)).toEqual(['r', 's']);
        expect(order.indexOf('t')).toBe(order.indexOf('s') + 1);
        expect(order.indexOf('u')).toBe(order.indexOf('t') + 1);
        expect(order.indexOf('p')).toBe(order.indexOf('q') + 1);
        expect(order.at(-1)).toBe('z');
        expect([...order].sort()).toEqual(['p', 'q', 'r', 's', 't', 'u', 'z']);
    });
});

describe('cardSize', () => {
    const card = (label: string, data: Record<string, unknown> = {}) => ({ id: 'n', position: { x: 0, y: 0 }, data: { label, ...data } }) as Node;

    it('gives the size CustomNode draws: 220 wide, and 21px for each line of the label', () => {
        expect(cardSize(card('Payments'), sizing)).toEqual({ width: 220, height: 61 });
        expect(cardSize(card('Payments Gateway Service'), sizing)).toEqual({ width: 220, height: 82 });
    });

    it('makes room for the badges beside the label', () => {
        const label = 'Payments Gateway';
        expect(cardSize(card(label), sizing).height).toBe(61);
        expect(cardSize(card(label, { controls: { a: {}, b: {} } }), sizing).height).toBe(82);
    });

    it('makes room for the node type under the label', () => {
        expect(cardSize(card('Payments', { 'node-type': 'service' }), sizing)).toEqual({ width: 220, height: 79 });
        expect(cardSize(card('Payments', { 'node-type': 'service' }), { presenting: true, scale: 1 }).height
            - cardSize(card('Payments'), { presenting: true, scale: 1 }).height).toBe(27);
    });

    it('follows presentation mode', () => {
        expect(cardSize(card('Payments'), { presenting: true, scale: 1 }).width).toBe(320);
    });
});
