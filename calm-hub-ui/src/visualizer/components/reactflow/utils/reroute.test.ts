import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Edge, Node } from '@xyflow/react';
import type { EdgeRoute } from '../../../contracts/edge-contracts.js';
import { RerouteCancelled, rerouteJob, routeJob, withRoutes } from './reroute.js';

const card = (id: string, x: number, y: number, parentId?: string): Node =>
    ({ id, type: 'custom', position: { x, y }, parentId, data: {}, measured: { width: 100, height: 50 } });
const box = (x: number, y: number) => ({ x, y, width: 100, height: 50 });
const routed = (id: string, source: string, target: string, route: EdgeRoute): Edge => ({ id, source, target, data: { route } });

// a and b in a row, with c between them. The routes were laid out with a at (0, 0) and b at (400, 0).
const laidOut = { points: [{ x: 100, y: 25 }, { x: 400, y: 25 }], source: box(0, 0), target: box(400, 0) };
const container: Node = { id: 'sys', type: 'group', position: { x: 0, y: 200 }, data: {}, width: 300, height: 200 };

describe('rerouteJob', () => {
    it('routes again only the edges whose ends moved apart', () => {
        const nodes = [card('a', 0, 0), card('b', 400, 120), card('c', 200, 0), card('d', 1000, 0), card('e', 1400, 0)];
        const edges = [
            routed('moved', 'a', 'b', laidOut),
            // d and e moved together by 1000, so the route still joins them.
            routed('together', 'd', 'e', laidOut),
            { id: 'curve', source: 'a', target: 'c', data: {} },
        ];
        expect(rerouteJob(nodes, edges)?.connectors.map((c) => c.id)).toEqual(['moved']);
    });

    it('gives nothing to do when every route still joins its ends', () => {
        expect(rerouteJob([card('a', 0, 0), card('b', 400, 0)], [routed('r', 'a', 'b', laidOut)])).toBeUndefined();
    });

    it('measures a card in a container from the container', () => {
        const nodes = [container, card('a', 50, 100, 'sys'), card('b', 400, 0)];
        const job = rerouteJob(nodes, [routed('r', 'a', 'b', laidOut)])!;
        expect(job.shapes.find((s) => s.id === 'a')).toMatchObject({ x: 50, y: 300 });
        expect(job.shapes.find((s) => s.id === 'sys')).toMatchObject({ kind: 'cluster' });
    });
});

describe('withRoutes', () => {
    it('draws the moved edge in right angles from border to border, around the card between, with the boxes it was routed for', async () => {
        const nodes = [card('a', 0, 0), card('b', 400, 120), card('c', 200, 0)];
        const edges = [routed('r', 'a', 'b', laidOut)];
        const job = rerouteJob(nodes, edges)!;
        const [edge] = withRoutes(edges, job, await routeJob(job).routes);
        const route = (edge.data as { route: EdgeRoute }).route;

        expect(route.source).toEqual(box(0, 0));
        expect(route.target).toEqual(box(400, 120));
        const onBorder = (p: { x: number; y: number }, b: ReturnType<typeof box>) =>
            ((p.x === b.x || p.x === b.x + b.width) && p.y >= b.y && p.y <= b.y + b.height)
            || ((p.y === b.y || p.y === b.y + b.height) && p.x >= b.x && p.x <= b.x + b.width);
        expect(onBorder(route.points[0], route.source)).toBe(true);
        expect(onBorder(route.points[route.points.length - 1], route.target)).toBe(true);
        for (const [p, q] of route.points.slice(1).map((q, i) => [route.points[i], q])) {
            expect(p.x === q.x || p.y === q.y).toBe(true);
            // No segment runs through c, which spans x 200–300 and y 0–50.
            const crossesC = Math.max(p.x, q.x) > 200 && Math.min(p.x, q.x) < 300 && Math.max(p.y, q.y) > 0 && Math.min(p.y, q.y) < 50;
            expect(crossesC).toBe(false);
        }
        expect(rerouteJob(nodes, [edge])).toBeUndefined();
    });

    it('keeps the old route of an edge it could not route, so it is drawn as a curve and is routed again after the next move', async () => {
        const blocked = [card('a', 0, 0), card('b', 400, 120)];
        const edges = [routed('r', 'a', 'b', laidOut)];
        const [failed] = withRoutes(edges, rerouteJob(blocked, edges)!, new Map());
        expect((failed.data as { route?: EdgeRoute }).route).toBe(laidOut);

        const moved = [card('a', 0, 0), card('b', 400, 300)];
        const job = rerouteJob(moved, [failed])!;
        expect(job.connectors.map((c) => c.id)).toEqual(['r']);
        const [edge] = withRoutes([failed], job, await routeJob(job).routes);
        expect((edge.data as { route: EdgeRoute }).route.target).toEqual(box(400, 300));
    });
});

describe('routeJob in a worker', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('stops the worker of a cancelled job and drops its late reply', async () => {
        const workers: { terminate: ReturnType<typeof vi.fn>; onmessage?: (event: { data: unknown }) => void }[] = [];
        vi.stubGlobal('Worker', class {
            terminate = vi.fn();
            onmessage?: (event: { data: unknown }) => void;
            constructor() { workers.push(this); }
            postMessage() {}
        });
        const nodes = [card('a', 0, 0), card('b', 400, 120)];
        const run = routeJob(rerouteJob(nodes, [routed('r', 'a', 'b', laidOut)])!);

        run.cancel();
        workers[0].onmessage?.({ data: [['r', []]] });

        await expect(run.routes).rejects.toBeInstanceOf(RerouteCancelled);
        expect(workers[0].terminate).toHaveBeenCalledTimes(1);
    });
});
