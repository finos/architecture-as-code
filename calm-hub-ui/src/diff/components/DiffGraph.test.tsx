import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { CompareView } from '../../hub/components/diagram-section/compare/CompareView.js';
import testArchitectures from '../fixtures/diff-test-architectures.json' with { type: 'json' };
import { DiffResult } from '@finos/calm-models/diff';
import { DiffGraph } from './DiffGraph.js';

describe('DiffGraph', () => {
    it('should render without crashing', () => {
        const architecture = testArchitectures.baseArchitecture;
        const diffResult: DiffResult = {
            nodesAdded: [],
            nodesRemoved: [],
            nodesModified: [],
            nodesSame: architecture.nodes,
            nodesRenamed: [],
            edgesAdded: [],
            edgesRemoved: [],
            edgesModified: [],
            edgesSame: architecture.relationships,
            edgesRenamed: [],
        };

        render(
            <DiffGraph
                source={architecture}
                sourceType="Architectures"
                diffResult={diffResult}
                isFirst={true}
            />
        );

        // Check if nodes are rendered by looking for names
        testArchitectures.baseArchitecture.nodes.forEach(node => {
            expect(screen.getByText(node.name)).toBeInTheDocument();
        });

        // Expect there to be as many edges rendered as in the architecture
        screen.findAllByRole('edge').then(edges => {
            expect(edges).toHaveLength(testArchitectures.baseArchitecture.relationships.length);
        });
    });

    it('should handle empty architecture gracefully', () => {
        const emptyArchitecture = {
            nodes: [],
            relationships: [],
        };
        const diffResult: DiffResult = {
            nodesAdded: [],
            nodesRemoved: [],
            nodesModified: [],
            nodesSame: [],
            nodesRenamed: [],
            edgesAdded: [],
            edgesRemoved: [],
            edgesModified: [],
            edgesSame: [],
            edgesRenamed: [],
        };

        render(
            <DiffGraph
                source={emptyArchitecture}
                sourceType="Architectures"
                diffResult={diffResult}
                isFirst={true}
            />
        );

        screen.findAllByRole('node').then(nodes => {
            expect(nodes).toHaveLength(0);
        });
        screen.findAllByRole('edge').then(edges => {
            expect(edges).toHaveLength(0);
        });
    });

    it('renders a pattern source via the pattern transformer', () => {
        const pattern = {
            properties: {
                nodes: {
                    type: 'array',
                    prefixItems: [
                        {
                            properties: {
                                'unique-id': { const: 'svc-a' },
                                name: { const: 'Service A' },
                                'node-type': { const: 'service' },
                            },
                        },
                    ],
                },
                relationships: { type: 'array', prefixItems: [] },
            },
        };
        const diffResult: DiffResult = {
            nodesAdded: [{ 'unique-id': 'svc-a', name: 'Service A', 'node-type': 'service' }],
            nodesRemoved: [],
            nodesModified: [],
            nodesSame: [],
            nodesRenamed: [],
            edgesAdded: [],
            edgesRemoved: [],
            edgesModified: [],
            edgesSame: [],
            edgesRenamed: [],
        };

        render(
            <DiffGraph
                source={pattern}
                sourceType="Patterns"
                diffResult={diffResult}
                isFirst={false}
            />
        );

        expect(screen.getByText('Service A')).toBeInTheDocument();
    });

    it('offers a pause-animation control on desktop', () => {
        const architecture = testArchitectures.baseArchitecture;
        const diffResult: DiffResult = {
            nodesAdded: [],
            nodesRemoved: [],
            nodesModified: [],
            nodesSame: architecture.nodes,
            nodesRenamed: [],
            edgesAdded: [],
            edgesRemoved: [],
            edgesModified: [],
            edgesSame: architecture.relationships,
            edgesRenamed: [],
        };

        render(
            <DiffGraph
                source={architecture}
                sourceType="Architectures"
                diffResult={diffResult}
                isFirst={true}
            />
        );

        expect(screen.getByRole('button', { name: /pause animation/i })).toBeInTheDocument();
    });

    it('draws a node that is in both versions at the same place in each pane of a comparison', async () => {
        const base = testArchitectures.baseArchitecture;
        const added = testArchitectures.additionArchitecture;
        const { container } = render(
            <CompareView calmType="Architectures" versionA="1.0.0" versionB="1.1.0" sourceA={base} sourceB={added} diffResult={null} />
        );

        const placeIn = (pane: number, id: string) =>
            container.querySelectorAll('.architecture-panel')[pane].querySelector<HTMLElement>(`.react-flow__node[data-id="${id}"]`)?.style.transform;
        await waitFor(() => expect(placeIn(1, 'audit-service')).toBeTruthy());
        for (const { 'unique-id': id } of base.nodes) {
            expect(placeIn(0, id)).toMatch(/^translate\(/);
            expect(placeIn(1, id)).toBe(placeIn(0, id));
        }
        expect(placeIn(1, 'audit-service')).not.toBe(placeIn(1, 'payment-service'));
    });
});
