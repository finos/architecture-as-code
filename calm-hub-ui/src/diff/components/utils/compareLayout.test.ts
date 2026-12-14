import { describe, expect, it } from 'vitest';
import type { Node } from '@xyflow/react';
import type { CalmArchitectureSchema } from '@finos/calm-models/types';
import testArchitectures from '../../fixtures/diff-test-architectures.json' with { type: 'json' };
import { parseCALMData } from '../../../visualizer/components/reactflow/utils/calmTransformer.js';
import { layoutWithElk } from '../../../visualizer/components/reactflow/utils/elkLayout.js';
import { sharedElk } from '../../../utils/elk.js';
import type { EdgeRoute } from '../../../visualizer/contracts/edge-contracts.js';
import { compareLayout, edgeKeys, unionGraph, withCompareLayout } from './compareLayout.js';

const sizing = { presenting: false, scale: 1 };

function absolute(nodes: Node[]): Map<string, { x: number; y: number }> {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const at = (node: Node): { x: number; y: number } => {
        const parent = node.parentId ? byId.get(node.parentId) : undefined;
        const origin = parent ? at(parent) : { x: 0, y: 0 };
        return { x: origin.x + node.position.x, y: origin.y + node.position.y };
    };
    return new Map(nodes.map((node) => [node.id, at(node)]));
}

async function laidOutTogether(...sources: CalmArchitectureSchema[]) {
    const graphs = sources.map((source) => parseCALMData(source));
    const { graph, sizes } = unionGraph(graphs, sizing);
    const laid = await layoutWithElk(graph.nodes, graph.edges, sizing, await sharedElk(), sizes);
    const layout = compareLayout(laid, sizes);
    return graphs.map((parsed) => withCompareLayout(parsed, layout));
}

describe('compare layout', () => {
    it('puts a node that is in both versions in the same place in each pane', async () => {
        const base = testArchitectures.baseArchitecture as CalmArchitectureSchema;
        const added = testArchitectures.additionArchitecture as CalmArchitectureSchema;
        const [before, after] = await laidOutTogether(base, added);

        const beforeAt = absolute(before.nodes);
        const afterAt = absolute(after.nodes);
        const shared = [...beforeAt.keys()].filter((id) => afterAt.has(id));
        expect(shared).toHaveLength(base.nodes!.length);
        for (const id of shared) expect(afterAt.get(id)).toEqual(beforeAt.get(id));

        // The added node has its own place, apart from every node of the baseline.
        const auditAt = afterAt.get('audit-service')!;
        for (const id of shared) expect(auditAt).not.toEqual(afterAt.get(id));
    });

    it('gives an edge its route in both panes when the relationships are in another order', async () => {
        const base = testArchitectures.baseArchitecture as CalmArchitectureSchema;
        const reordered = { ...base, relationships: [...base.relationships!].reverse() };
        const [before, after] = await laidOutTogether(base, reordered);

        const routeOf = (edges: typeof before.edges, source: string, target: string) =>
            (edges.find((edge) => edge.source === source && edge.target === target)?.data as { route?: EdgeRoute } | undefined)?.route;
        for (const edge of before.edges) {
            const route = routeOf(before.edges, edge.source, edge.target);
            expect(route).toBeDefined();
            expect(routeOf(after.edges, edge.source, edge.target)).toEqual(route);
        }
    });

    it('keys edges between the same nodes apart', () => {
        const edges = [
            { id: 'e0', source: 'a', target: 'b' },
            { id: 'e1', source: 'a', target: 'b' },
            { id: 'e2', source: 'b', target: 'a' },
        ];
        expect(edgeKeys(edges)).toEqual(['a->b#0', 'a->b#1', 'b->a#0']);
    });

    it('gives a node the size of its largest card in any version', () => {
        const short = { nodes: [{ 'unique-id': 'n', name: 'N', description: '', 'node-type': 'service' }], relationships: [] };
        const long = { nodes: [{ ...short.nodes[0], name: 'A name long enough to wrap over several lines of the card' }], relationships: [] };
        const { sizes } = unionGraph([parseCALMData(short as CalmArchitectureSchema), parseCALMData(long as CalmArchitectureSchema)], sizing);
        const { sizes: longOnly } = unionGraph([parseCALMData(long as CalmArchitectureSchema)], sizing);
        expect(sizes.get('n')).toEqual(longOnly.get('n'));
    });
});
