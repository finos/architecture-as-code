import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { Edge, Node } from '@xyflow/react';
import type { EdgeRoute } from '../../../contracts/edge-contracts.js';
import { routeJob, RerouteCancelled, type RerouteRun } from '../utils/reroute.js';
import { useEdgeRerouting } from './useEdgeRerouting.js';

vi.mock('../utils/reroute.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../utils/reroute.js')>()),
    routeJob: vi.fn(),
}));

const card = (id: string, x: number, y: number, dragging = false): Node =>
    ({ id, type: 'custom', position: { x, y }, data: {}, measured: { width: 100, height: 50 }, dragging });
const box = (x: number, y: number) => ({ x, y, width: 100, height: 50 });
// The route was laid out with b at (400, 0). b now stands at (400, 120).
const laidOut: EdgeRoute = { points: [{ x: 100, y: 25 }, { x: 400, y: 25 }], source: box(0, 0), target: box(400, 0) };
const edges: Edge[] = [{ id: 'r', source: 'a', target: 'b', data: { route: laidOut } }];
const moved = [card('a', 0, 0), card('b', 400, 120)];

/** A job whose routes arrive when the test resolves them. */
function pendingRun() {
    let resolve!: (routes: Map<string, { x: number; y: number }[]>) => void;
    let reject!: (error: Error) => void;
    const routes = new Promise<Map<string, { x: number; y: number }[]>>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    const cancel = vi.fn(() => reject(new RerouteCancelled('cancelled')));
    vi.mocked(routeJob).mockReturnValueOnce({ routes, cancel } as RerouteRun);
    return { resolve, cancel };
}

describe('useEdgeRerouting', () => {
    afterEach(() => {
        vi.mocked(routeJob).mockReset();
    });

    it('gives the moved edge its new route once the drag ends', async () => {
        const run = pendingRun();
        const setEdges = vi.fn();
        renderHook(() => useEdgeRerouting(moved, edges, setEdges));
        run.resolve(new Map([['r', [{ x: 100, y: 25 }, { x: 250, y: 25 }, { x: 250, y: 145 }, { x: 400, y: 145 }]]]));
        await vi.waitFor(() => expect(setEdges).toHaveBeenCalled());
        const [edge] = (setEdges.mock.calls[0][0] as (edges: Edge[]) => Edge[])(edges);
        expect((edge.data as { route: EdgeRoute }).route.target).toEqual(box(400, 120));
    });

    it('routes nothing while a node is dragged, and a new drag cancels the job in progress', () => {
        const run = pendingRun();
        const setEdges = vi.fn();
        const { rerender } = renderHook(({ nodes }) => useEdgeRerouting(nodes, edges, setEdges), { initialProps: { nodes: moved } });
        rerender({ nodes: [card('a', 0, 0), card('b', 400, 300, true)] });
        expect(run.cancel).toHaveBeenCalled();
        expect(routeJob).toHaveBeenCalledTimes(1);
    });

    it('routes nothing while an animation moves the nodes', () => {
        const setEdges = vi.fn();
        renderHook(() => useEdgeRerouting(moved, edges, setEdges, { current: 1 }));
        expect(routeJob).not.toHaveBeenCalled();
    });

    it('cancels the job in progress on unmount and drops its late routes', async () => {
        const run = pendingRun();
        const setEdges = vi.fn();
        const { unmount } = renderHook(() => useEdgeRerouting(moved, edges, setEdges));
        unmount();
        expect(run.cancel).toHaveBeenCalled();
        run.resolve(new Map([['r', []]]));
        await Promise.resolve();
        expect(setEdges).not.toHaveBeenCalled();
    });
});
