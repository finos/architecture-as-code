import { describe, expect, it } from 'vitest';
import type { CalmArchitectureSchema } from '@finos/calm-models/types';
import { parseCALMData } from './calmTransformer.js';
import type { Node } from '@xyflow/react';
import { defaultFolded, foldFrame, foldGraph, foldedOf, FOLDED_SIZE, makeRoom, ROOM_GAP } from './fold.js';

const node = (id: string) => ({ 'unique-id': id, name: id, description: id, 'node-type': 'service' });
const connects = (id: string, source: string, destination: string) => ({
    'unique-id': id,
    'relationship-type': { connects: { source: { node: source }, destination: { node: destination } } },
});
const composed = (id: string, container: string, nodes: string[]) => ({
    'unique-id': id,
    'relationship-type': { 'composed-of': { container, nodes } },
});
const six = (prefix: string) => Array.from({ length: 6 }, (_, i) => `${prefix}${i + 1}`);

// Domain "bank" holds two systems: "payments" with six nodes and "cards" with two. Domain "shop" holds one system
// with six nodes. "client" is outside every container.
const architecture = {
    nodes: [
        node('client'), node('bank'), node('payments'), ...six('p').map(node), node('cards'), node('c1'), node('c2'),
        node('shop'), node('store'), ...six('s').map(node),
    ],
    relationships: [
        composed('bank-has', 'bank', ['payments', 'cards']),
        composed('payments-has', 'payments', six('p')),
        composed('cards-has', 'cards', ['c1', 'c2']),
        composed('shop-has', 'shop', ['store']),
        composed('store-has', 'store', six('s')),
        connects('client-p1', 'client', 'p1'),
        connects('client-p2', 'client', 'p2'),
        connects('p1-p2', 'p1', 'p2'),
        connects('p3-c1', 'p3', 'c1'),
        connects('c1-c2', 'c1', 'c2'),
        connects('s1-p4', 's1', 'p4'),
    ],
} as unknown as CalmArchitectureSchema;

const parsed = parseCALMData(architecture);
const ids = (items: { id: string }[]) => items.map((item) => item.id).sort();

describe('defaultFolded', () => {
    it('folds a system below the top level with more than five nodes, when its domain holds another system', () => {
        // "store" has six nodes too, but it is the only system in "shop". "cards" has only two. A domain never folds.
        expect([...defaultFolded(parsed)]).toEqual(['payments']);
    });
});

describe('foldGraph', () => {
    it('hides the nodes in a folded container and draws the container at the folded size, with the count it hides', () => {
        const { nodes } = foldGraph(parsed, new Set(['payments']));
        expect(nodes.some((n) => n.parentId === 'payments')).toBe(false);
        const payments = nodes.find((n) => n.id === 'payments')!;
        expect(foldedOf(payments)).toEqual({ hidden: 6 });
        expect({ width: payments.width, height: payments.height }).toEqual(FOLDED_SIZE);
        expect(nodes.find((n) => n.id === 'cards')!.data.folded).toBeUndefined();
    });

    it('counts relationships, not edges, and keeps the backward edge of a two-way flow', () => {
        const flow = {
            nodes: [node('actor'), node('sys'), node('a'), node('b')],
            relationships: [
                composed('holds', 'sys', ['a', 'b']),
                { 'unique-id': 'uses', 'relationship-type': { interacts: { actor: 'actor', nodes: ['a', 'b'] } } },
                connects('call', 'actor', 'a'),
            ],
            flows: [{
                'unique-id': 'f', name: 'f', description: 'f',
                transitions: [
                    { 'relationship-unique-id': 'call', 'sequence-number': 1, direction: 'source-to-destination', description: 'ask' },
                    { 'relationship-unique-id': 'call', 'sequence-number': 2, direction: 'destination-to-source', description: 'answer' },
                ],
            }],
        } as unknown as CalmArchitectureSchema;
        const { edges } = foldGraph(parseCALMData(flow), new Set(['sys']));
        const toSys = edges.filter((e) => e.source === 'actor' && e.target === 'sys');
        const forward = toSys.find((e) => e.data?.direction !== 'backward')!;
        // "uses" draws two edges, one to a and one to b, so the merged edge holds two relationships, not three.
        expect(forward.data?.description).toBe('2 relationships');
        expect([...(forward.data?.relationshipIds as string[])].sort()).toEqual(['call', 'uses']);
        expect(toSys.some((e) => e.data?.direction === 'backward')).toBe(true);
    });

    it('gives the edges of hidden nodes to the folded container, as one edge for each pair, and drops the edges inside it', () => {
        const { edges } = foldGraph(parsed, new Set(['payments']));
        const between = (source: string, target: string) => edges.filter((e) => e.source === source && e.target === target);
        // client → p1 and client → p2 become one edge that names both.
        expect(between('client', 'payments')).toHaveLength(1);
        expect(between('client', 'payments')[0].data?.description).toBe('2 relationships');
        expect(between('client', 'payments')[0].data?.relationshipIds).toHaveLength(2);
        // One relationship keeps its own label.
        expect(between('payments', 'c1')).toHaveLength(1);
        expect(between('payments', 'c1')[0].data?.description).not.toBe('1 relationships');
        expect(between('s1', 'payments')).toHaveLength(1);
        // p1 → p2 is inside the folded container. c1 → c2 has no hidden end, so it is the same edge as before.
        expect(edges.some((e) => e.source === 'payments' && e.target === 'payments')).toBe(false);
        expect(edges.find((e) => e.source === 'c1' && e.target === 'c2')).toBe(parsed.edges.find((e) => e.source === 'c1' && e.target === 'c2'));
    });

    it('lets the outermost folded container stand for everything in it', () => {
        const { nodes, edges } = foldGraph(parsed, new Set(['bank', 'payments']));
        expect(ids(nodes.filter((n) => !n.parentId))).toEqual(['bank', 'client', 'shop']);
        expect(foldedOf(nodes.find((n) => n.id === 'bank')!)).toEqual({ hidden: 10 });
        expect(edges.filter((e) => e.target === 'bank').map((e) => e.source).sort()).toEqual(['client', 's1']);
        expect(edges.some((e) => e.source === 'bank' || e.target === 'payments' || e.target === 'cards')).toBe(false);
    });

    it('opens a container again when it leaves the folded set', () => {
        expect(foldGraph(parsed, new Set())).toBe(parsed);
        expect(ids(foldGraph(parsed, new Set(['cards'])).nodes)).toEqual(ids(parsed.nodes.filter((n) => n.parentId !== 'cards')));
    });
});

describe('makeRoom', () => {
    const box = (id: string, x: number, y: number, width: number, height: number, parentId?: string): Node =>
        ({ id, parentId, type: 'group', position: { x, y }, width, height, data: {} });
    const card = (id: string, x: number, y: number, parentId?: string): Node => ({ id, parentId, type: 'custom', position: { x, y }, data: {} });
    const cards = new Map([['b', { width: 220, height: 80 }], ['c', { width: 220, height: 80 }], ['d', { width: 220, height: 80 }], ['far', { width: 220, height: 80 }]]);
    // In domain "dom", the opened system "a" is 600 × 400. Card b lies in it near its right side, c beside b, d just
    // below it and far well away. System "next" stands just right of the domain.
    const layout = () => [
        box('dom', 0, 0, 900, 560), box('a', 24, 80, 600, 400, 'dom'),
        card('b', 524, 130, 'dom'), card('c', 674, 140, 'dom'), card('d', 74, 500, 'dom'), card('far', 2000, 2000),
        box('next', 920, 0, 300, 200),
    ];
    const at = (nodes: Node[], id: string) => nodes.find((n) => n.id === id)!.position;

    it('keeps the opened container and pushes each node it covers the shorter way, and the nodes those push', () => {
        const nodes = makeRoom(layout(), new Set(['a']), cards);
        expect(at(nodes, 'a')).toEqual({ x: 24, y: 80 });
        // b: right 24 + 600 + gap - 524 = 140, down 80 + 400 + gap - 130 = 390.
        expect(at(nodes, 'b')).toEqual({ x: 624 + ROOM_GAP, y: 130 });
        // c now overlaps b: right 664 + 220 + gap - 674 = 250, down 130 + 80 + gap - 140 = 110.
        expect(at(nodes, 'c')).toEqual({ x: 674, y: 210 + ROOM_GAP });
        expect(at(nodes, 'd')).toEqual({ x: 74, y: 480 + ROOM_GAP });
        expect(at(nodes, 'far')).toEqual({ x: 2000, y: 2000 });
    });

    it('grows the container around the pushed nodes, which then pushes the nodes beside it', () => {
        const nodes = makeRoom(layout(), new Set(['a']), cards);
        const dom = nodes.find((n) => n.id === 'dom')!;
        // c reaches furthest right, 674 + 220, and d furthest down, 520 + 80; each needs the side padding.
        expect({ width: dom.width, height: dom.height }).toEqual({ width: 674 + 220 + 24, height: 520 + 80 + 24 });
        expect(at(nodes, 'next').x).toBeGreaterThanOrEqual(dom.width! + ROOM_GAP);
    });

    it('changes nothing when the opened container covers no other node', () => {
        const nodes = [box('a', 0, 0, 300, 200), card('far', 600, 0)];
        expect(makeRoom(nodes, new Set(['a']), cards)).toBe(nodes);
    });
});

describe('foldFrame', () => {
    const group = (id: string, x: number, width: number, height: number): Node => ({ id, type: 'group', position: { x, y: 0 }, width, height, style: { width, height }, data: {} });
    const card = (id: string, x: number, parentId?: string): Node => ({ id, parentId, type: 'custom', position: { x, y: 100 }, data: {} });
    // Folding sys hides its card c and moves n from x 1000 to x 300.
    const open = [group('sys', 0, 800, 400), card('c', 40, 'sys'), card('n', 1000)];
    const folded = [group('sys', 0, 260, 96), card('n', 300)];
    const at = (nodes: Node[], id: string) => nodes.find((node) => node.id === id);

    it('starts where the nodes were and ends where the fold puts them', () => {
        expect(at(foldFrame(open, folded, 0), 'n')!.position.x).toBe(1000);
        expect(foldFrame(open, folded, 1)).toEqual(folded);
    });

    it('moves and resizes part of the way between, and fades out the hidden node in the first half', () => {
        const frame = foldFrame(open, folded, 0.25);
        const x = at(frame, 'n')!.position.x;
        expect(x).toBeLessThan(1000);
        expect(x).toBeGreaterThan(300);
        const sys = at(frame, 'sys')!;
        expect(sys.width).toBeGreaterThan(260);
        expect(sys.width).toBeLessThan(800);
        expect(sys.style!.width).toBe(sys.width);
        expect(at(frame, 'c')!.style!.opacity).toBeCloseTo(0.5);
        expect(at(foldFrame(open, folded, 0.6), 'c')).toBeUndefined();
    });

    it('fades in a node that an open shows over the second half', () => {
        expect(at(foldFrame(folded, open, 0.25), 'c')!.style!.opacity).toBe(0);
        expect(at(foldFrame(folded, open, 0.75), 'c')!.style!.opacity).toBeCloseTo(0.5);
    });
});
