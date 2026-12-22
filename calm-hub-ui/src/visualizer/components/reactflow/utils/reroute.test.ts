import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Edge, Node } from '@xyflow/react';
import type { EdgeRoute } from '../../../contracts/edge-contracts.js';
import { routeConnectors } from 'orthogonal-router';
import { ROUTER_OPTIONS } from '@finos/calm-diagram/layout';
import { keepRoutes, RerouteCancelled, rerouteJob, routeJob, withRoutes, type RerouteJob } from './reroute.js';

const card = (id: string, x: number, y: number, parentId?: string): Node =>
    ({ id, type: 'custom', position: { x, y }, parentId, data: {}, measured: { width: 100, height: 50 } });
const box = (x: number, y: number) => ({ x, y, width: 100, height: 50 });
const routed = (id: string, source: string, target: string, route: EdgeRoute): Edge => ({ id, source, target, data: { route } });

// a and b in a row, with c between them. The routes were laid out with a at (0, 0) and b at (400, 0).
const laidOut = { points: [{ x: 100, y: 25 }, { x: 400, y: 25 }], source: box(0, 0), target: box(400, 0) };
const container: Node = { id: 'sys', type: 'group', position: { x: 0, y: 200 }, data: {}, width: 300, height: 200 };

// The router finds no route from the right of web-gui to the left of people-service at these positions, though one
// exists; with the x values rounded it does.
const unreachable: RerouteJob = {
    key: 'k',
    shapes: [
        { id: 'web-gui', x: 256.8901576943991, y: 178.3768352365416, width: 220, height: 61 },
        { id: 'position-service', x: 884.0000000000002, y: 386, width: 220, height: 61 },
        { id: 'people-service', x: 1143.999999999999, y: 386, width: 220, height: 61 },
    ],
    connectors: [{ id: 'e', source: { shape: 'web-gui', sides: ['right'] }, target: { shape: 'people-service', sides: ['left'] } }],
    options: ROUTER_OPTIONS,
};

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

    it('routes again an edge that the name of a container now stands on, at the name height of the layout', () => {
        // The route runs at y 25, which the name of a container at y -31 covers when the name is 64 high, not 48.
        const sys: Node = { ...container, position: { x: 150, y: -31 } };
        const nodes = [card('a', 0, 0), card('b', 400, 0), sys];
        expect(rerouteJob(nodes, [routed('r', 'a', 'b', laidOut)])).toBeUndefined();
        expect(rerouteJob(nodes, [routed('r', 'a', 'b', laidOut)], 64)?.connectors.map((c) => c.id)).toEqual(['r']);
    });

    it('leaves an edge into a container across the container\'s own name', () => {
        const route = { points: [{ x: 250, y: -150 }, { x: 250, y: 100 }], source: box(200, -200), target: box(200, 100) };
        const nodes = [card('a', 200, -200), { ...container, position: { x: 150, y: 0 } }, card('m', 50, 100, 'sys')];
        expect(rerouteJob(nodes, [routed('r', 'a', 'm', route)])).toBeUndefined();
    });

    it.each([48, 64])('routes a line into a container straight through its name, at name height %i', async (labelHeight) => {
        // a above G, m in G right below a. The route was laid out with a elsewhere, so a drag made it stale.
        const g: Node = { id: 'G', type: 'group', position: { x: 0, y: 200 }, data: {}, width: 500, height: 300 };
        const nodes = [card('a', 200, 0), g, card('m', 200, 150, 'G')];
        const old = { points: [{ x: 50, y: 50 }, { x: 250, y: 350 }], source: box(0, 0), target: box(200, 350) };
        const job = rerouteJob(nodes, [routed('a-m', 'a', 'm', old)], labelHeight)!;
        const points = (await routeJob(job).routes).get('a-m')!;
        expect(points.every((p) => p.x === 250)).toBe(true);
    });

    it('gives nothing to do when every route still joins its ends', () => {
        expect(rerouteJob([card('a', 0, 0), card('b', 400, 0)], [routed('r', 'a', 'b', laidOut)])).toBeUndefined();
    });

    it('routes again an edge that a card now stands on, though its ends did not move', () => {
        const nodes = [card('a', 0, 0), card('b', 400, 0), card('c', 200, 0), card('d', 200, 100)];
        expect(rerouteJob(nodes, [routed('r', 'a', 'b', laidOut)])?.connectors.map((c) => c.id)).toEqual(['r']);
        // A card beside the route, as d is, leaves it alone.
        expect(rerouteJob([card('a', 0, 0), card('b', 400, 0), card('d', 200, 100)], [routed('r', 'a', 'b', laidOut)])).toBeUndefined();
    });

    it('gives another job when an edge joins other nodes under the same id', () => {
        const nodes = [card('a', 0, 0), card('b', 400, 120), card('e', 400, 120)];
        const toB = rerouteJob(nodes, [routed('r', 'a', 'b', laidOut)])!;
        const toE = rerouteJob(nodes, [routed('r', 'a', 'e', laidOut)])!;
        expect(toE.key).not.toBe(toB.key);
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

    it('does not give an edge the route of the nodes it joined before', () => {
        const nodes = [card('a', 0, 0), card('b', 400, 120), card('e', 400, 120)];
        const job = rerouteJob(nodes, [routed('r', 'a', 'b', laidOut)])!;
        const now = routed('r', 'a', 'e', laidOut);
        const [edge] = withRoutes([now], job, new Map([['r', [{ x: 100, y: 25 }, { x: 400, y: 145 }]]]));
        expect(edge).toBe(now);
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

describe('attach sides', () => {
    const sideOf = (p: { x: number; y: number }, b: { x: number; y: number; width: number; height: number }) =>
        p.y === b.y ? 'top' : p.y === b.y + b.height ? 'bottom' : p.x === b.x ? 'left' : 'right';
    const at = (id: string, x: number, y: number): Node =>
        ({ id, type: 'custom', position: { x, y }, data: {}, measured: { width: 260, height: 70 } });
    const stale = (id: string, source: string, target: string) => routed(id, source, target, laidOut);

    it('brings the edge into a card at the top and takes the edge out of it at the bottom, though both ends lie to the right', async () => {
        // The gateway is above and to the right of the user service, and the database below and to the right.
        const nodes = [at('gateway', 465, 236), at('users', 165, 411), at('orders', 810, 417), at('db', 465, 596)];
        const edges = [stale('in', 'gateway', 'users'), stale('out', 'users', 'db'), stale('o', 'gateway', 'orders'), stale('od', 'orders', 'db')];
        const job = rerouteJob(nodes, edges)!;
        const routes = await routeJob(job).routes;
        const users = job.shapes.find((s) => s.id === 'users')!;

        expect(sideOf(routes.get('in')!.at(-1)!, users)).toBe('top');
        expect(sideOf(routes.get('out')![0], users)).toBe('bottom');
    });

    it('keeps the edges in and out on different sides when both other ends are above the card', async () => {
        // A feedback edge: c takes from a, above and to the left, and gives to b, above and to the right.
        const nodes = [at('a', 0, 0), at('b', 600, 0), at('c', 300, 300)];
        const edges = [stale('in', 'a', 'c'), stale('out', 'c', 'b')];
        const job = rerouteJob(nodes, edges)!;
        const routes = await routeJob(job).routes;
        const c = job.shapes.find((s) => s.id === 'c')!;

        expect(sideOf(routes.get('in')!.at(-1)!, c)).toBe('top');
        expect(sideOf(routes.get('out')![0], c)).toBe('right');
    });

    it('counts an edge with its arrow at the source, as the backward edge of a two-way flow, as an edge into the source', () => {
        const nodes = [at('a', 0, 0), at('c', 0, 300), at('d', 0, 600)];
        const backward = { ...stale('back', 'c', 'd'), markerStart: 'arrow' };
        const job = rerouteJob(nodes, [stale('in', 'a', 'c'), stale('out', 'c', 'd'), backward])!;
        const sides = new Map(job.connectors.map((c) => [c.id, c]));

        expect(sides.get('out')!.source.sides).toEqual(['bottom']);
        expect(sides.get('back')!.source.sides).not.toEqual(['bottom']);
        expect(sides.get('in')!.target.sides).toEqual(['top']);
    });

    it('keeps the moved edges off the side that an edge it does not route again uses the other way', () => {
        // a → c keeps its route into the top of c. b and d moved, and both stand above c, as a does.
        const nodes = [at('a', 0, 0), at('b', 600, 0), at('d', -600, 0), at('c', 0, 300)];
        const kept = routed('in', 'a', 'c', { points: [{ x: 130, y: 70 }, { x: 130, y: 300 }], source: { x: 0, y: 0, width: 260, height: 70 }, target: { x: 0, y: 300, width: 260, height: 70 } });
        const job = rerouteJob(nodes, [kept, stale('cb', 'c', 'b'), stale('cd', 'c', 'd')])!;

        expect(job.connectors.map((c) => [c.id, c.source.sides])).toEqual([['cb', ['right']], ['cd', ['left']]]);
    });

    it('gives the edges out a side of their own when the edges in face every side', () => {
        // a → c keeps its route into the top of c. Edges come in from l, r and b, and the edge out goes to o, above
        // and to the right, which faces the top too.
        const nodes = [at('a', 0, 0), at('o', 600, 0), at('l', -600, 300), at('c', 0, 300), at('r', 600, 300), at('b', 0, 600)];
        const kept = routed('in', 'a', 'c', { points: [{ x: 130, y: 70 }, { x: 130, y: 300 }], source: { x: 0, y: 0, width: 260, height: 70 }, target: { x: 0, y: 300, width: 260, height: 70 } });
        const edges = [kept, stale('lc', 'l', 'c'), stale('rc', 'r', 'c'), stale('bc', 'b', 'c'), stale('co', 'c', 'o')];
        const job = rerouteJob(nodes, edges)!;
        const sides = new Map(job.connectors.map((c) => [c.id, c]));

        const out = sides.get('co')!.source.sides!;
        expect(out).toHaveLength(1);
        expect(['top', ...['lc', 'rc', 'bc'].flatMap((id) => sides.get(id)!.target.sides!)]).not.toContain(out[0]);
    });

    describe.each([
        { gap: 'over the top of c', y: 145 },
        { gap: '1 px above c', y: 139 },
    ])('with a card dropped $gap', ({ y }) => {
        it('routes the edge into c to a side the card leaves clear', async () => {
            const card: Node = { id: 'x', type: 'custom', position: { x: 0, y }, data: {}, measured: { width: 220, height: 60 } };
            const boxOf = (top: number) => ({ x: 0, y: top, width: 260, height: 70 });
            const nodes = [at('a', 0, 0), at('c', 0, 200), at('d', 0, 400), card];
            const edges = [
                routed('ac', 'a', 'c', { points: [{ x: 130, y: 70 }, { x: 130, y: 200 }], source: boxOf(0), target: boxOf(200) }),
                routed('cd', 'c', 'd', { points: [{ x: 130, y: 270 }, { x: 130, y: 400 }], source: boxOf(200), target: boxOf(400) }),
            ];
            const job = rerouteJob(nodes, edges)!;
            const route = (await routeJob(job).routes).get('ac');

            expect(route).toBeDefined();
            expect(sideOf(route!.at(-1)!, boxOf(200))).not.toBe('top');
            expect(sideOf(route!.at(-1)!, boxOf(200))).not.toBe('bottom');
            for (const [p, q] of route!.slice(1).map((q, i) => [route![i], q])) {
                const intoCard = Math.max(p.x, q.x) > 0 && Math.min(p.x, q.x) < 220 && Math.max(p.y, q.y) > y && Math.min(p.y, q.y) < y + 60;
                expect(intoCard).toBe(false);
            }
        });
    });

    it('routes an edge again on any side when the router finds no route on its sides', async () => {
        expect(routeConnectors(unreachable.shapes, unreachable.connectors, ROUTER_OPTIONS).failed).toEqual(['e']);
        expect((await routeJob(unreachable).routes).get('e')).toBeDefined();
    });

    it('leaves every side free to a card with edges only one way', () => {
        const nodes = [at('a', 0, 0), at('b', 600, 0), at('c', 300, 300)];
        const job = rerouteJob(nodes, [stale('ac', 'a', 'c'), stale('bc', 'b', 'c')])!;
        expect(job.connectors.every((c) => !c.source.sides && !c.target.sides)).toBe(true);
    });
});

describe('keepRoutes', () => {
    it('keeps the route of an edge drawn again between the same nodes, and drops it when the edge joins other nodes', () => {
        const drawn = [routed('r', 'a', 'b', laidOut), routed('s', 'a', 'b', laidOut)];
        const next: Edge[] = [{ id: 'r', source: 'a', target: 'b', data: { flowActive: true } }, { id: 's', source: 'a', target: 'c', data: {} }];
        const [r, s] = keepRoutes(drawn, next);
        expect(r.data).toEqual({ flowActive: true, route: laidOut });
        expect(s).toBe(next[1]);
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

    it('routes an edge again on any side when no worker found a route on its sides', async () => {
        vi.stubGlobal('Worker', class {
            terminate = vi.fn();
            onmessage?: (event: { data: unknown }) => void;
            postMessage(job: RerouteJob) {
                const { routes } = routeConnectors(job.shapes, job.connectors, job.options);
                queueMicrotask(() => this.onmessage?.({ data: [...routes] }));
            }
        });
        expect((await routeJob(unreachable).routes).get('e')).toBeDefined();
    });

    it('splits a large job across a worker for each spare core, up to four, and gives the routes of one call', async () => {
        vi.stubGlobal('navigator', { hardwareConcurrency: 8 });
        const parts: string[][] = [];
        vi.stubGlobal('Worker', class {
            terminate = vi.fn();
            onmessage?: (event: { data: unknown }) => void;
            postMessage(job: RerouteJob) {
                parts.push(job.options.routeOnly!);
                const { routes } = routeConnectors(job.shapes, job.connectors, job.options);
                queueMicrotask(() => this.onmessage?.({ data: [...routes] }));
            }
        });
        // Two rows of six cards, and 45 edges between them, many past other cards.
        const shapes = Array.from({ length: 12 }, (_, i) => ({ id: `n${i}`, x: (i % 6) * 200, y: Math.floor(i / 6) * 200, width: 100, height: 50 }));
        const connectors = shapes.flatMap((a, i) => shapes.slice(i + 1).map((b) => ({ id: `${a.id}-${b.id}`, source: { shape: a.id }, target: { shape: b.id } })))
            .slice(0, 45);
        const job: RerouteJob = { key: 'k', shapes, connectors, options: ROUTER_OPTIONS };

        const routes = await routeJob(job).routes;

        // 45 edges are worth three workers of about 20.
        expect(parts.map((part) => part.length)).toEqual([15, 15, 15]);
        expect(new Set(parts.flat()).size).toBe(45);
        expect([...routes].sort()).toEqual([...routeConnectors(shapes, connectors, ROUTER_OPTIONS).routes].sort());
    });
});
