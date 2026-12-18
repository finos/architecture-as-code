// SPDX-License-Identifier: Apache-2.0

import { afterEach, describe, expect, it, vi } from 'vitest';
import ELKImport from 'elkjs/lib/elk.bundled.js';
import { crossableNames, layoutGraph, LayoutCancelled, LayoutTimeout, LAYOUT_TIME_LIMIT_MS, packOrder, type ElkLike, type LayoutNode } from './layoutGraph.js';
import { connectorsFor, ROUTER_OPTIONS, routeJob, type Box, type LayoutEdge, type RouteJob } from './route.js';

const ELK = (ELKImport as unknown as { default?: new () => ElkLike }).default ?? (ELKImport as unknown as new () => ElkLike);
const elk = new ELK();
const padding = { top: 80, side: 24 };

const card = (id: string, parentId?: string, height = 61): LayoutNode => ({ id, parentId, width: 220, height });
const group = (id: string, parentId?: string): LayoutNode => ({ id, parentId, width: 300, height: 200 });
const edge = (id: string, source: string, target: string, backward?: boolean): LayoutEdge => ({ id, source, target, ...(backward && { backward }) });

// Two systems, one with a nested system, edges inside and between them, and an edge from a system to its own member.
const nodes: LayoutNode[] = [
  card('user'), group('sys-a'), card('a1', 'sys-a'), card('a2', 'sys-a', 82), card('a3', 'sys-a'),
  group('sys-b'), card('b1', 'sys-b'), group('b-inner', 'sys-b'), card('b2', 'b-inner'), card('b3', 'b-inner'),
];
const edges: LayoutEdge[] = [
  edge('r1', 'user', 'a1'), edge('r2', 'a1', 'a2'), edge('r3', 'a2', 'a3'), edge('r4', 'a1', 'b1'), edge('r5', 'a3', 'b2'),
  edge('r6', 'b2', 'b3'), edge('r7', 'b1', 'b3'), edge('r8', 'user', 'sys-b'), edge('r9', 'sys-a', 'a1'),
];
// The same nodes with sys-b as the only top-level container, which one layered pass lays out.
const oneContainer = nodes.map((n) => (n.parentId === 'sys-a' ? { ...n, parentId: undefined } : n));

// Six top-level systems with edges between them, which a packed layout routes with orthogonal-router.
const systems = ['p', 'q', 'r', 's', 't', 'u'];
const packedNodes = [card('client'), card('batch'), ...systems.flatMap((s) => [group(`sys-${s}`), card(`${s}1`, `sys-${s}`), card(`${s}2`, `sys-${s}`)])];
const packedEdges = [
  ...systems.map((s) => edge(`in-${s}`, `${s}1`, `${s}2`)),
  edge('use-p', 'client', 'p1'),
  ...systems.slice(1).map((s, i) => edge(`chain-${s}`, `${systems[i]}2`, `${s}1`)),
  edge('client-batch', 'client', 'batch'),
];

const apart = (p: Box, q: Box) => p.x + p.width <= q.x || q.x + q.width <= p.x || p.y + p.height <= q.y || q.y + q.height <= p.y;

describe('layoutGraph', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe.each([
    // sys-a → a1 joins a container to its own member, so it has no route.
    { name: 'two top-level containers, packed', model: nodes, algorithm: 'rectpacking', unrouted: 1 },
    { name: 'one top-level container, in one layered pass', model: oneContainer, algorithm: 'layered', unrouted: 0 },
  ])('with $name', ({ model, algorithm, unrouted }) => {
    it('lays out the top level with the right algorithm', async () => {
      const layout = vi.spyOn(elk, 'layout');
      await layoutGraph(model, edges, { elk, padding });
      expect(layout.mock.calls[0]![0].layoutOptions?.['elk.algorithm']).toBe(algorithm);
    });

    it('puts each node inside its container, below the container label', async () => {
      const { boxes } = await layoutGraph(model, edges, { elk, padding });
      for (const n of model.filter((n) => n.parentId)) {
        const child = boxes.get(n.id)!;
        const parent = boxes.get(n.parentId!)!;
        expect(child.x - parent.x, n.id).toBeGreaterThanOrEqual(padding.side);
        expect(child.y - parent.y, n.id).toBeGreaterThanOrEqual(padding.top);
        expect(parent.x + parent.width - (child.x + child.width), n.id).toBeGreaterThanOrEqual(padding.side);
        expect(parent.y + parent.height - (child.y + child.height), n.id).toBeGreaterThanOrEqual(padding.side);
      }
    });

    it('lays each card out at the size the caller gives and does not overlap two cards', async () => {
      const { boxes } = await layoutGraph(model, edges, { elk, padding });
      expect(boxes.get('a2')).toMatchObject({ width: 220, height: 82 });
      const parents = new Set(model.map((n) => n.parentId));
      const cards = model.filter((n) => !parents.has(n.id)).map((n) => [n.id, boxes.get(n.id)!] as const);
      for (const [i, [a, p]] of cards.entries()) {
        for (const [b, q] of cards.slice(i + 1)) expect(apart(p, q), `${a} and ${b}`).toBe(true);
      }
    });

    it('routes each edge in right angles from the border of its source to the border of its target, around every other card', async () => {
      const { boxes, routes } = await layoutGraph(model, edges, { elk, padding });
      const parents = new Set(model.map((n) => n.parentId));
      const cards = model.filter((n) => !parents.has(n.id));
      const onBorder = (p: { x: number; y: number }, b: Box) =>
        ((Math.abs(p.x - b.x) < 1 || Math.abs(p.x - b.x - b.width) < 1) && p.y >= b.y - 1 && p.y <= b.y + b.height + 1)
        || ((Math.abs(p.y - b.y) < 1 || Math.abs(p.y - b.y - b.height) < 1) && p.x >= b.x - 1 && p.x <= b.x + b.width + 1);
      expect(routes.size).toBe(edges.length - unrouted);
      for (const e of edges.filter((e) => routes.has(e.id))) {
        const { points } = routes.get(e.id)!;
        expect(onBorder(points[0]!, boxes.get(e.source)!), `${e.id} start`).toBe(true);
        expect(onBorder(points.at(-1)!, boxes.get(e.target)!), `${e.id} end`).toBe(true);
        for (const [i, a] of points.slice(0, -1).entries()) {
          const b = points[i + 1]!;
          expect(a.x === b.x || a.y === b.y, `${e.id} segment ${i}`).toBe(true);
          for (const c of cards.filter((c) => c.id !== e.source && c.id !== e.target)) {
            const box = boxes.get(c.id)!;
            const crosses = Math.max(a.x, b.x) > box.x + 1 && Math.min(a.x, b.x) < box.x + box.width - 1
              && Math.max(a.y, b.y) > box.y + 1 && Math.min(a.y, b.y) < box.y + box.height - 1;
            expect(crosses, `${e.id} through ${c.id}`).toBe(false);
          }
        }
      }
    });
  });

  it('leaves room for a visible line between two rows, also in a nested container', async () => {
    const { boxes } = await layoutGraph(nodes, edges, { elk, padding });
    for (const [source, target] of [['a1', 'a2'], ['b2', 'b3']] as const) {
      const above = boxes.get(source)!;
      expect(boxes.get(target)!.y - (above.y + above.height), `${source} → ${target}`).toBeGreaterThanOrEqual(60);
    }
  });

  it('gives each route the boxes its ends were laid out at', async () => {
    const { boxes, routes } = await layoutGraph(nodes, edges, { elk, padding });
    expect(routes.get('r5')!.source).toEqual(boxes.get('a3'));
    expect(routes.get('r5')!.target).toEqual(boxes.get('b2'));
    expect(routes.has('r9')).toBe(false);
  });

  it('gives the same layout for the same nodes', async () => {
    const first = await layoutGraph(nodes, edges, { elk, padding });
    const second = await layoutGraph(nodes, edges, { elk, padding });
    expect([...second.boxes]).toEqual([...first.boxes]);
    expect([...second.routes]).toEqual([...first.routes]);
  });

  it('packs many top-level systems into a canvas near a square, apart from each other and from the loose cards', async () => {
    const { boxes, routes } = await layoutGraph(packedNodes, packedEdges, { elk, padding });
    const blocks = [...systems.map((s) => `sys-${s}`), 'client', 'batch'].map((id) => [id, boxes.get(id)!] as const);
    for (const [i, [a, p]] of blocks.entries()) {
      for (const [b, q] of blocks.slice(i + 1)) expect(apart(p, q), `${a} and ${b}`).toBe(true);
    }
    const width = Math.max(...blocks.map(([, b]) => b.x + b.width)) - Math.min(...blocks.map(([, b]) => b.x));
    const height = Math.max(...blocks.map(([, b]) => b.y + b.height)) - Math.min(...blocks.map(([, b]) => b.y));
    expect(width / height).toBeGreaterThan(1 / 2);
    expect(width / height).toBeLessThan(2);
    expect(packedEdges.filter((e) => !routes.has(e.id)).map((e) => e.id)).toEqual([]);
  });

  it('keeps an edge between the blocks off a side that the routes in a block use both ways', async () => {
    // s → t as a two-way flow, whose backward line has its arrow at s, and u in another block → t.
    const laid = await layoutGraph(
      [group('a'), card('s', 'a'), card('t', 'a'), group('b'), card('u', 'b')],
      [edge('forward', 's', 't'), edge('backward', 's', 't', true), edge('again', 's', 't'), edge('across', 'u', 't')],
      { elk, padding },
    );
    const t = laid.boxes.get('t')!;
    const sideAtT = (id: string) => {
      const end = laid.routes.get(id)!.points.at(-1)!;
      return end.y === t.y ? 'top' : end.y === t.y + t.height ? 'bottom' : end.x === t.x ? 'left' : 'right';
    };
    expect(['forward', 'backward', 'again'].map(sideAtT)).toEqual(['top', 'top', 'top']);
    expect(sideAtT('across')).not.toBe('top');
  });

  it('starts and ends each edge between the blocks on a side that faces its other end', async () => {
    // The illustrative example on the DirectUrlAuth page: a two-way chain in one block, and two-way edges from its
    // middle card to the cards of another block, which used to leave on the far side and run back across the block.
    const laid = await layoutGraph(
      [group('local'), card('cli', 'local'), card('plugin', 'local'), card('config', 'local'),
        group('identity'), card('vault', 'identity'), card('oauth', 'identity'), group('repo'), card('docs', 'repo')],
      [edge('cli-plugin', 'cli', 'plugin'), edge('cli-plugin-back', 'cli', 'plugin', true),
        edge('plugin-config', 'plugin', 'config'), edge('plugin-config-back', 'plugin', 'config', true),
        edge('vault', 'plugin', 'vault'), edge('vault-back', 'plugin', 'vault', true),
        edge('oauth', 'plugin', 'oauth'), edge('oauth-back', 'plugin', 'oauth', true),
        edge('docs', 'cli', 'docs'), edge('docs-back', 'cli', 'docs', true)],
      { elk, padding },
    );
    const faces = (point: { x: number; y: number }, from: Box, to: Box) => {
      const [dx, dy] = [to.x + to.width / 2 - (from.x + from.width / 2), to.y + to.height / 2 - (from.y + from.height / 2)];
      if (point.x === from.x) return dx < 0;
      if (point.x === from.x + from.width) return dx > 0;
      return point.y === from.y ? dy < 0 : dy > 0;
    };
    for (const id of ['vault', 'vault-back', 'oauth', 'oauth-back', 'docs', 'docs-back']) {
      const { points, source, target } = laid.routes.get(id)!;
      expect(faces(points[0]!, source, target), `${id} start side`).toBe(true);
      expect(faces(points.at(-1)!, target, source), `${id} end side`).toBe(true);
    }
  });

  it('lays out a loose node whose id is the one the layout uses for the block of loose nodes', async () => {
    const laid = await layoutGraph([card('__loose'), card('other'), group('a'), card('a1', 'a'), group('b'), card('b1', 'b')],
      [edge('in-a', '__loose', 'a1'), edge('a-b', 'a1', 'b1')], { elk, padding });
    for (const id of ['__loose', 'other', 'a', 'a1', 'b', 'b1']) {
      expect(Object.values(laid.boxes.get(id) ?? {}).every(Number.isFinite), id).toBe(true);
    }
    expect(laid.routes.get('in-a')).toBeDefined();
  });

  it('runs an edge between the blocks into its target container through the container\'s name, not round it', async () => {
    const laid = await layoutGraph(
      [group('a'), card('a1', 'a'), card('a2', 'a'), group('b'), card('b1', 'b'), card('b2', 'b'), card('u')],
      [edge('x', 'a1', 'a2'), edge('y', 'b1', 'b2'), edge('e', 'u', 'b1'), edge('f', 'a2', 'b2')],
      { elk, padding: { ...padding, label: 48 } },
    );
    const b = laid.boxes.get('b')!;
    const inside = (p: { x: number; y: number }) => p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height;
    // Without the name to cross, the line went past b's side and came in below the name.
    const entry = laid.routes.get('e')!.points.find(inside)!;
    expect(entry.y).toBeLessThan(b.y + 48);
  });

  it('gives the connectors between the same containers the same names, and a connector between cards none', () => {
    const shapes = [
      { id: 'G', x: 0, y: 0, width: 500, height: 300, kind: 'cluster' as const },
      { id: 'H', x: 600, y: 0, width: 500, height: 300, kind: 'cluster' as const },
      ...['m', 'n', 'p', 'q', 'a', 'b'].map((id) => ({ id, x: 0, y: 0, width: 10, height: 10 })),
    ];
    const parentOf = (id: string) => ({ m: 'G', n: 'G', p: 'H', q: 'H' } as Record<string, string | undefined>)[id];
    const join = (id: string, source: string, target: string) => ({ id, source: { shape: source }, target: { shape: target } });
    const crossable = crossableNames([join('m-p', 'm', 'p'), join('n-q', 'n', 'q'), join('a-b', 'a', 'b'), join('a-G', 'a', 'G')], shapes, parentOf);
    expect(crossable['m-p']).toEqual(crossable['n-q']);
    expect(crossable['m-p']).toHaveLength(2);
    expect(crossable['a-b']).toBeUndefined();
    expect(crossable['a-G']).toHaveLength(1);
  });

  it('routes a connector through only the shapes it may cross', async () => {
    const name = { id: 'name', x: 0, y: 100, width: 300, height: 40 };
    const shapes = [{ id: 'a', x: 100, y: 0, width: 100, height: 50 }, { id: 'b', x: 100, y: 200, width: 100, height: 50 }, name];
    const connectors = ['in', 'other'].map((id) => ({ id, source: { shape: 'a', sides: ['bottom' as const] }, target: { shape: 'b', sides: ['top' as const] } }));
    const routes = await routeJob({ key: 'k', shapes, connectors, options: ROUTER_OPTIONS, crossable: { in: ['name'] } }).routes;
    expect(routes.get('in')!.every((p) => p.x === routes.get('in')![0]!.x)).toBe(true);
    expect(Math.max(...routes.get('other')!.map((p) => p.x))).toBeGreaterThan(300);
  });

  it('lets the caller route the edges between the blocks, as in web workers', async () => {
    const jobs: RouteJob[] = [];
    const { routes } = await layoutGraph(packedNodes, packedEdges, {
      elk,
      padding,
      route: (job) => {
        jobs.push(job);
        return { routes: Promise.resolve(new Map([['chain-q', [{ x: 1, y: 2 }, { x: 1, y: 9 }]]])), cancel: () => {} };
      },
    });
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.connectors.map((c) => c.id)).toContain('chain-q');
    expect(jobs[0]!.connectors.map((c) => c.id)).not.toContain('in-p');
    expect(routes.get('chain-q')!.points).toEqual([{ x: 1, y: 2 }, { x: 1, y: 9 }]);
  });

  describe('with routing that never finishes', () => {
    let cancelled: boolean;
    const never = () => {
      cancelled = false;
      return { routes: new Promise<never>(() => undefined), cancel: () => { cancelled = true; } };
    };

    it('stops it when the caller cancels the layout', async () => {
      const abort = new AbortController();
      const routing = vi.fn(never);
      const result = layoutGraph(packedNodes, packedEdges, { elk, padding, route: routing, signal: abort.signal });
      await vi.waitFor(() => expect(routing).toHaveBeenCalled());
      abort.abort();
      await expect(result).rejects.toBeInstanceOf(LayoutCancelled);
      expect(cancelled).toBe(true);
    });

    it('stops it at the time limit, and keeps the layout with the edges between the blocks unrouted', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const { routes, boxes } = await layoutGraph(packedNodes, packedEdges, { elk, padding, route: never, timeLimit: 2000 });
      expect(cancelled).toBe(true);
      expect(boxes.has('sys-p')).toBe(true);
      expect(routes.has('chain-q')).toBe(false);
      expect(routes.has('in-p')).toBe(true);
    });
  });

  it('stops a layout that runs too long', async () => {
    vi.useFakeTimers();
    const stuck: ElkLike = { layout: () => new Promise(() => undefined) };
    const rejected = expect(layoutGraph(nodes, edges, { elk: stuck, padding, timeLimit: LAYOUT_TIME_LIMIT_MS })).rejects.toBeInstanceOf(LayoutTimeout);
    await vi.advanceTimersByTimeAsync(LAYOUT_TIME_LIMIT_MS);
    await rejected;
  });

  it.each([undefined, Infinity])('waits for the layout with a time limit of %s', async (timeLimit) => {
    vi.useFakeTimers();
    let finish!: (graph: Awaited<ReturnType<ElkLike['layout']>>) => void;
    const slow: ElkLike = { layout: (graph) => new Promise((resolve) => { finish = () => resolve(graph); }) };
    let settled = false;
    const result = layoutGraph([card('a'), card('b')], [edge('e', 'a', 'b')], { elk: slow, padding, ...(timeLimit !== undefined && { timeLimit }) }).finally(() => { settled = true; });
    await vi.advanceTimersByTimeAsync(10 * LAYOUT_TIME_LIMIT_MS);
    expect(settled).toBe(false);
    finish(undefined as never);
    await expect(result).resolves.toBeDefined();
  });
});

describe('packOrder', () => {
  it('puts each block after the block it has the most edges with, starting at the busiest', () => {
    // The chain p - q - r - s - t - u, listed out of order, and z with no edges. r has the most edges, and more of
    // them go to s than to q, so the walk goes r, s, t, u, then starts again at q, the busiest block left.
    const chain: Array<[string, string]> = [
      ['p', 'q'], ['q', 'r'], ['q', 'r'], ['r', 's'], ['r', 's'], ['r', 's'], ['s', 't'], ['t', 'u'],
    ];
    const order = packOrder(['u', 'z', 'q', 's', 'p', 't', 'r'], chain);
    expect(order.slice(0, 2)).toEqual(['r', 's']);
    expect(order.indexOf('t')).toBe(order.indexOf('s') + 1);
    expect(order.indexOf('u')).toBe(order.indexOf('t') + 1);
    expect(order.indexOf('p')).toBe(order.indexOf('q') + 1);
    expect(order.at(-1)).toBe('z');
    expect([...order].sort()).toEqual(['p', 'q', 'r', 's', 't', 'u', 'z']);
  });
});

describe('connectorsFor', () => {
  const box = (id: string, x: number, y: number) => ({ id, x, y, width: 100, height: 50 });
  const c = box('c', 200, 200);
  const sidesOf = (connectors: ReturnType<typeof connectorsFor>, id: string, end: 'source' | 'target') =>
    connectors.find((connector) => connector.id === id)![end].sides;

  it('keeps an end off a side where a kept route arrives, also when that side faces its other end', () => {
    const shapes = [c, box('above', 200, 0), box('right', 400, 200), box('upper-right', 400, 0)];
    const kept = new Map([
      ['from-above', { points: [{ x: 250, y: 50 }, { x: 250, y: 200 }], source: shapes[1]!, target: c }],
      ['from-right', { points: [{ x: 400, y: 225 }, { x: 300, y: 225 }], source: shapes[2]!, target: c }],
    ]);
    const out = edge('out', 'c', 'upper-right');
    const links = [edge('from-above', 'above', 'c'), edge('from-right', 'right', 'c'), out];
    const sides = sidesOf(connectorsFor([out], links, shapes, kept), 'out', 'source');
    expect(sides?.length).toBeGreaterThan(0);
    expect(sides).not.toContain('top');
    expect(sides).not.toContain('right');
  });

  it('gives the lines in and out of a card facing sides of their own, when the lines in can move to another facing side', () => {
    // From the upper left and the left into c, out of c up and to the right.
    const shapes = [c, box('nw', 0, 0), box('w', 0, 200), box('n', 200, 0), box('e', 400, 200)];
    const edges = [edge('nw', 'nw', 'c'), edge('w', 'w', 'c'), edge('n', 'c', 'n'), edge('e', 'c', 'e')];
    const connectors = connectorsFor(edges, edges, shapes, new Map());
    expect([sidesOf(connectors, 'nw', 'target'), sidesOf(connectors, 'w', 'target')]).toEqual([['left'], ['left']]);
    expect([sidesOf(connectors, 'n', 'source'), sidesOf(connectors, 'e', 'source')]).toEqual([['top'], ['right']]);
  });
});
