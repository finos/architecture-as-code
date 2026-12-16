import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { Edge, Node } from '@xyflow/react';
import type { CalmArchitectureSchema } from '@finos/calm-models/types';
import { useCompareLayout } from './useCompareLayout.js';

type Laid = { nodes: Node[]; edges: Edge[] };
const jobs = vi.hoisted(() => [] as { nodes: Node[]; resolve: (laid: Laid) => void; reject: (error: unknown) => void }[]);

vi.mock('../../visualizer/components/reactflow/utils/elkLayout.js', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    layoutWithElk: (nodes: Node[]) => new Promise<Laid>((resolve, reject) => jobs.push({ nodes, resolve, reject })),
}));
vi.mock('../../utils/elk.js', () => ({ sharedElk: () => Promise.resolve({}), resetElk: vi.fn() }));

const version = (...ids: string[]) =>
    ({ nodes: ids.map((id) => ({ 'unique-id': id, name: id, description: id, 'node-type': 'service' })), relationships: [] }) as CalmArchitectureSchema;
const placed = (job: (typeof jobs)[number], x: number): Laid => ({ nodes: job.nodes.map((node) => ({ ...node, position: { x, y: 0 } })), edges: [] });

// The callers keep each document while it shows, so the tests pass the same objects on each render.
const a = version('a');
const ab = version('a', 'b');

afterEach(() => {
    jobs.length = 0;
});

describe('useCompareLayout', () => {
    it('waits while a version is not loaded, and sends no layout', async () => {
        const { result } = renderHook(() => useCompareLayout('Architectures', a, null));
        await act(async () => {});
        expect(result.current).toBeUndefined();
        expect(jobs).toHaveLength(0);
    });

    it('falls back to the basic layout when ELK fails', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const { result } = renderHook(() => useCompareLayout('Architectures', a, ab));
        await waitFor(() => expect(jobs).toHaveLength(1));
        await act(async () => jobs[0].reject(new Error('boom')));
        expect(result.current).toBeNull();
    });

    it('shows the newest request when an older layout finishes after it', async () => {
        const { result, rerender } = renderHook(({ second }) => useCompareLayout('Architectures', a, second), {
            initialProps: { second: ab },
        });
        await waitFor(() => expect(jobs).toHaveLength(1));
        rerender({ second: version('a', 'c') });
        await waitFor(() => expect(jobs).toHaveLength(2));

        await act(async () => jobs[1].resolve(placed(jobs[1], 5)));
        await act(async () => jobs[0].resolve(placed(jobs[0], 99)));
        expect([...result.current![1].boxes.keys()].sort()).toEqual(['a', 'c']);
        expect(result.current![1].boxes.get('a')!.x).toBe(5);
    });

    it('sends one layout to ELK when StrictMode runs the effect twice', async () => {
        renderHook(() => useCompareLayout('Architectures', a, ab), { wrapper: StrictMode });
        await waitFor(() => expect(jobs).toHaveLength(1));
        await act(async () => {});
        expect(jobs).toHaveLength(1);
    });

    it('keeps the basic layout for patterns without running ELK', () => {
        const pattern = {};
        const { result } = renderHook(() => useCompareLayout('Patterns', pattern, pattern));
        expect(result.current).toBeNull();
        expect(jobs).toHaveLength(0);
    });
});
