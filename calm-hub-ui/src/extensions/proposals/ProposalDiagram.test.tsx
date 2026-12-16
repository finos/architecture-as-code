import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import type { Edge, Node } from '@xyflow/react';
import { ProposalDiagram } from './ProposalDiagram.js';
import { CalmService } from '../../service/calm-service.js';
import type { ExtensionProposal } from './proposal.js';

type Laid = { nodes: Node[]; edges: Edge[] };
const jobs = vi.hoisted(() => [] as { nodes: Node[]; resolve: (laid: Laid) => void; reject: (error: unknown) => void }[]);
const drawn = vi.hoisted(() => ({ layout: undefined as unknown }));

vi.mock('../../visualizer/components/reactflow/utils/elkLayout.js', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    layoutWithElk: (nodes: Node[]) => new Promise<Laid>((resolve, reject) => jobs.push({ nodes, resolve, reject })),
}));
vi.mock('../../utils/elk.js', () => ({ sharedElk: () => Promise.resolve({}), resetElk: vi.fn() }));
vi.mock('../../diff/components/DiffGraph.js', () => ({
    DiffGraph: ({ layout }: { layout?: unknown }) => {
        drawn.layout = layout;
        return <div data-testid="diff-graph" />;
    },
}));

const document = { nodes: [{ 'unique-id': 'svc', name: 'Service', description: 'svc', 'node-type': 'service' }], relationships: [] };
const proposal = (target?: ExtensionProposal['target']): ExtensionProposal => ({ label: 'Add a service', resourceType: 'architectures', target, document });
const elkSettles = async () => {
    await vi.waitFor(() => expect(jobs).toHaveLength(1));
    return jobs[0];
};

afterEach(() => {
    jobs.length = 0;
    drawn.layout = undefined;
    vi.restoreAllMocks();
});

describe('ProposalDiagram', () => {
    it('draws a proposal with no base version with the ELK layout once it resolves', async () => {
        render(<ProposalDiagram proposal={proposal({ namespace: 'finos' })} />);
        expect(screen.getByText('Laying out the diagram…')).toBeInTheDocument();

        const job = await elkSettles();
        await act(async () => job.resolve({ nodes: job.nodes.map((node) => ({ ...node, position: { x: 30, y: 40 } })), edges: [] }));

        expect(screen.getByTestId('diff-graph')).toBeInTheDocument();
        const layout = drawn.layout as { boxes: Map<string, { x: number; y: number }> };
        expect(layout.boxes.get('svc')).toMatchObject({ x: 30, y: 40 });
    });

    it('still draws the proposal, with no layout, when ELK fails', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        render(<ProposalDiagram proposal={proposal({ namespace: 'finos' })} />);

        const job = await elkSettles();
        await act(async () => job.reject(new Error('boom')));

        expect(screen.getByTestId('diff-graph')).toBeInTheDocument();
        expect(drawn.layout).toBeUndefined();
    });

    it('draws the proposal while the base version loads', async () => {
        const service = new CalmService();
        vi.spyOn(service, 'fetchArchitecture').mockReturnValue(new Promise(() => {}));
        render(<ProposalDiagram proposal={proposal({ namespace: 'finos', id: '7', baseVersion: '1.0.0' })} calmService={service} />);
        expect(screen.getByText('Loading version 1.0.0 to compare…')).toBeInTheDocument();

        const job = await elkSettles();
        await act(async () => job.resolve({ nodes: job.nodes.map((node) => ({ ...node, position: { x: 0, y: 0 } })), edges: [] }));

        expect(screen.getByTestId('diff-graph')).toBeInTheDocument();
        expect(drawn.layout).toBeTruthy();
    });
});
