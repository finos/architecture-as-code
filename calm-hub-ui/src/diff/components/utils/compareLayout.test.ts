import { describe, expect, it } from 'vitest';
import type { Rect } from '@xyflow/react';
import type { CalmArchitectureSchema } from '@finos/calm-models/types';
import testArchitectures from '../../fixtures/diff-test-architectures.json' with { type: 'json' };
import { parseCALMData } from '../../../visualizer/components/reactflow/utils/calmTransformer.js';
import { layoutWithElk } from '../../../visualizer/components/reactflow/utils/elkLayout.js';
import { sharedElk } from '../../../utils/elk.js';
import type { EdgeRoute } from '../../../visualizer/contracts/edge-contracts.js';
import { paneLayouts, unionGraph, withPaneLayout } from './compareLayout.js';

const sizing = { presenting: false, scale: 1 };
const node = (id: string, name = id) => ({ 'unique-id': id, name, description: id, 'node-type': 'service' });
const connects = (id: string, source: string, destination: string) => ({
    'unique-id': id,
    'relationship-type': { connects: { source: { node: source }, destination: { node: destination } } },
});
const composed = (id: string, container: string, nodes: string[]) => ({
    'unique-id': id,
    'relationship-type': { 'composed-of': { container, nodes } },
});
const doc = (nodes: object[], relationships: object[]) => ({ nodes, relationships }) as CalmArchitectureSchema;

/** The two versions laid out together, as each pane draws them, with the absolute box of each node. */
async function laidOutTogether(...sources: CalmArchitectureSchema[]) {
    const graphs = sources.map((source) => parseCALMData(source));
    const { graph, sizes, keys } = unionGraph(graphs, sizing);
    const laid = await layoutWithElk(graph.nodes, graph.edges, sizing, await sharedElk(), sizes);
    return paneLayouts(graphs, laid, sizes, keys).map((layout, version) => {
        const drawn = withPaneLayout(graphs[version], layout);
        const byId = new Map(drawn.nodes.map((n) => [n.id, n]));
        const at = (id: string): Rect => {
            const n = byId.get(id)!;
            const parent = n.parentId ? at(n.parentId) : { x: 0, y: 0 };
            return { x: parent.x + n.position.x, y: parent.y + n.position.y, width: layout.boxes.get(id)!.width, height: layout.boxes.get(id)!.height };
        };
        return { ...drawn, at };
    });
}

const inside = (inner: Rect, outer: Rect) => inner.x >= outer.x && inner.y >= outer.y && inner.x <= outer.x + outer.width && inner.y <= outer.y + outer.height;
const routeOf = (edges: { data?: unknown }[], relationship: string) =>
    (edges.find((edge) => (edge.data as { 'unique-id'?: string })['unique-id'] === relationship)?.data as { route?: EdgeRoute }).route;

describe('compare layout', () => {
    it('puts a node that is in both versions in the same place in each pane', async () => {
        const base = testArchitectures.baseArchitecture as CalmArchitectureSchema;
        const added = testArchitectures.additionArchitecture as CalmArchitectureSchema;
        const [before, after] = await laidOutTogether(base, added);

        for (const { 'unique-id': id } of base.nodes!) expect(after.at(id)).toEqual(before.at(id));
        const audit = after.at('audit-service');
        for (const { 'unique-id': id } of base.nodes!) expect(audit).not.toEqual(after.at(id));
    });

    it('draws a node that moves to another container inside the container of each version', async () => {
        const containers = [node('sys-a'), node('sys-b'), node('a1'), node('b1'), node('x')];
        const inA = doc(containers, [composed('ca', 'sys-a', ['a1', 'x']), composed('cb', 'sys-b', ['b1']), connects('r', 'a1', 'b1')]);
        const inB = doc(containers, [composed('ca', 'sys-a', ['a1']), composed('cb', 'sys-b', ['b1', 'x']), connects('r', 'a1', 'b1')]);
        const [before, after] = await laidOutTogether(inA, inB);

        expect(inside(before.at('x'), before.at('sys-a'))).toBe(true);
        expect(inside(after.at('x'), after.at('sys-b'))).toBe(true);
        expect(after.at('a1')).toEqual(before.at('a1'));
    });

    it.each([
        ['a card that becomes a container', 0],
        ['a container that becomes a card', 1],
    ])('draws %s at the size of its nodes where it is a container', async (_, containerVersion) => {
        const card = doc([node('svc'), node('user')], [connects('r', 'user', 'svc')]);
        const container = doc([node('svc'), node('user'), node('child')], [composed('c', 'svc', ['child']), connects('r', 'user', 'svc')]);
        const versions = containerVersion === 0 ? [container, card] : [card, container];
        const panes = await laidOutTogether(...versions);
        const pane = panes[containerVersion];

        const group = pane.nodes.find((n) => n.id === 'svc')!;
        expect(group.type).toBe('group');
        expect(inside(pane.at('child'), pane.at('svc'))).toBe(true);
        const child = pane.at('child');
        expect(group.height).toBeGreaterThan(child.y - pane.at('svc').y);
    });

    it('gives each relationship its own route when the relationships are in another order', async () => {
        const nodes = [node('a'), node('b')];
        const forward = doc(nodes, [connects('p', 'a', 'b'), connects('q', 'a', 'b')]);
        const reversed = doc(nodes, [connects('q', 'a', 'b'), connects('p', 'a', 'b')]);
        const [before, after] = await laidOutTogether(forward, reversed);

        for (const relationship of ['p', 'q']) {
            expect(routeOf(before.edges, relationship)).toBeDefined();
            expect(routeOf(after.edges, relationship)).toEqual(routeOf(before.edges, relationship));
        }
        expect(routeOf(before.edges, 'p')).not.toEqual(routeOf(before.edges, 'q'));
    });

    it('keeps apart edges whose node ids join to the same text', () => {
        const nodes = [node('a'), node('b->c'), node('a->b'), node('c')];
        const { graph } = unionGraph([parseCALMData(doc(nodes, [connects('r1', 'a', 'b->c'), connects('r2', 'a->b', 'c')]))], sizing);
        expect(graph.edges).toHaveLength(2);
    });

    it('gives a node the size of its largest card in any version', () => {
        const short = doc([node('n', 'N')], []);
        const long = doc([node('n', 'A name long enough to wrap over several lines of the card')], []);
        const { sizes } = unionGraph([parseCALMData(short), parseCALMData(long)], sizing);
        const { sizes: longOnly } = unionGraph([parseCALMData(long)], sizing);
        expect(sizes.get('n')).toEqual(longOnly.get('n'));
    });
});
