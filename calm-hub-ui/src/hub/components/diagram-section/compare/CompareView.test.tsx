import { render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import type { DiffResult } from '@finos/calm-models/diff';
import { CompareView } from './CompareView.js';

const layouts = vi.hoisted(() => new Map<boolean, unknown>());

vi.mock('../../../../diff/components/DiffGraph.js', () => ({
    DiffGraph: ({ isFirst, sourceType, layout }: { isFirst: boolean; sourceType: string; layout?: unknown }) => {
        layouts.set(isFirst, layout);
        return (
            <div data-testid={isFirst ? 'diff-graph-a' : 'diff-graph-b'} data-source-type={sourceType}>
                graph
            </div>
        );
    },
}));

const emptyDiff: DiffResult = {
    nodesAdded: [],
    nodesRemoved: [],
    nodesModified: [],
    nodesRenamed: [],
    nodesSame: [],
    edgesAdded: [],
    edgesRemoved: [],
    edgesModified: [],
    edgesRenamed: [],
    edgesSame: [],
};

const sourceA = { nodes: [], relationships: [] };
const sourceB = { nodes: [], relationships: [] };

describe('CompareView', () => {
    it('renders Baseline / Comparison headers and both architecture graphs', async () => {
        render(
            <CompareView
                calmType="Architectures"
                versionA="1.0.0"
                versionB="2.0.0"
                sourceA={sourceA}
                sourceB={sourceB}
                diffResult={emptyDiff}
            />
        );

        expect(screen.getByText('Baseline: 1.0.0')).toBeInTheDocument();
        expect(screen.getByText('Comparison: 2.0.0')).toBeInTheDocument();
        expect(await screen.findByTestId('diff-graph-a')).toBeInTheDocument();
        expect(screen.getByTestId('diff-graph-b')).toBeInTheDocument();
    });

    it('lays out both architecture versions as one, so a node in both stands in the same place', async () => {
        const service = (id: string) => ({ 'unique-id': id, name: id, description: id, 'node-type': 'service' });
        layouts.clear();
        render(
            <CompareView
                calmType="Architectures"
                versionA="1.0.0"
                versionB="2.0.0"
                sourceA={{ nodes: [service('a')], relationships: [] }}
                sourceB={{ nodes: [service('a'), service('b')], relationships: [] }}
                diffResult={emptyDiff}
            />
        );

        expect(screen.getAllByText('Laying out the diagram…')).toHaveLength(2);
        await screen.findByTestId('diff-graph-a');
        await waitFor(() => expect(layouts.get(true)).toBeTruthy());
        type Pane = { boxes: Map<string, unknown>; bounds: unknown };
        const [baseline, comparison] = [layouts.get(true) as Pane, layouts.get(false) as Pane];
        expect([...baseline.boxes.keys()]).toEqual(['a']);
        expect([...comparison.boxes.keys()].sort()).toEqual(['a', 'b']);
        expect(comparison.boxes.get('a')).toEqual(baseline.boxes.get('a'));
        expect(comparison.bounds).toEqual(baseline.bounds);
    });

    it('passes the calmType through to both DiffGraphs', () => {
        render(
            <CompareView
                calmType="Patterns"
                versionA="1.0.0"
                versionB="2.0.0"
                sourceA={sourceA}
                sourceB={sourceB}
                diffResult={emptyDiff}
            />
        );

        expect(screen.getByTestId('diff-graph-a')).toHaveAttribute('data-source-type', 'Patterns');
        expect(screen.getByTestId('diff-graph-b')).toHaveAttribute('data-source-type', 'Patterns');
    });

    it('no longer renders the right-side DiffPanel — its content moved to the timeline', () => {
        render(
            <CompareView
                calmType="Architectures"
                versionA="1.0.0"
                versionB="2.0.0"
                sourceA={sourceA}
                sourceB={sourceB}
                diffResult={emptyDiff}
            />
        );

        expect(screen.queryByTestId('diff-panel')).not.toBeInTheDocument();
    });

    it('renders the error in place of the panes when provided', () => {
        render(
            <CompareView
                calmType="Architectures"
                versionA="1.0.0"
                versionB="2.0.0"
                sourceA={null}
                sourceB={null}
                diffResult={null}
                error="boom"
            />
        );

        expect(screen.getByTestId('compare-error')).toHaveTextContent('boom');
        expect(screen.queryByTestId('diff-graph-a')).not.toBeInTheDocument();
    });
});
