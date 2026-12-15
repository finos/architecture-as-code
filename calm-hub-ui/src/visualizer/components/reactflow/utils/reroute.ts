import type { Edge, Node } from '@xyflow/react';
import { routeConnectors, spreadRoutes, type Connector, type Point, type RouterOptions, type Shape, type Side } from 'orthogonal-router';
import type { EdgeRoute } from '../../../contracts/edge-contracts.js';

type Box = EdgeRoute['source'];

/** The edges to route again and the diagram they are routed in. `key` is the same for the same work. */
export interface RerouteJob {
    key: string;
    shapes: Shape[];
    connectors: Connector[];
    options: RouterOptions;
}

export const ROUTER_OPTIONS: RouterOptions = { buffer: 12, spacing: 8 };

const OPPOSITE: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

/**
 * The sides of `from` that face `to`, best first. The layout flows down, so a box wholly above or below faces the top
 * or bottom first, also when it stands to one side.
 */
function facing(from: Box, to: Box): Side[] {
    const dx = to.x + to.width / 2 - (from.x + from.width / 2);
    const dy = to.y + to.height / 2 - (from.y + from.height / 2);
    const horizontal: Side = dx > 0 ? 'right' : 'left';
    const vertical: Side = dy > 0 ? 'bottom' : 'top';
    const apartVertically = to.y >= from.y + from.height || to.y + to.height <= from.y;
    const apartHorizontally = to.x >= from.x + from.width || to.x + to.width <= from.x;
    const first = apartVertically || (!apartHorizontally && Math.abs(dy) >= Math.abs(dx)) ? [vertical, horizontal] : [horizontal, vertical];
    return [...first, OPPOSITE[first[1]], OPPOSITE[first[0]]];
}

type Link = Pick<Edge, 'id' | 'source' | 'target' | 'markerStart' | 'markerEnd'>;

/** The side of the box that the point lies on. */
function sideAt(point: Point, box: Box): Side {
    const gaps: [Side, number][] = [
        ['top', Math.abs(point.y - box.y)],
        ['bottom', Math.abs(point.y - box.y - box.height)],
        ['left', Math.abs(point.x - box.x)],
        ['right', Math.abs(point.x - box.x - box.width)],
    ];
    return gaps.reduce((best, gap) => (gap[1] < best[1] ? gap : best))[0];
}

const SIDES: Side[] = ['top', 'right', 'bottom', 'left'];
type Way = 'in' | 'out';
const WAYS: Way[] = ['in', 'out'];
const other = (way: Way): Way => (way === 'in' ? 'out' : 'in');

/**
 * True when a card stands in front of the middle of the side, less than twice `buffer` away: the router keeps lines
 * `buffer` from each card, so a line cannot leave the side there.
 */
function blocked(id: string, box: Box, side: Side, obstacles: Shape[], buffer: number): boolean {
    const x = side === 'left' ? box.x : side === 'right' ? box.x + box.width : box.x + box.width / 2;
    const y = side === 'top' ? box.y : side === 'bottom' ? box.y + box.height : box.y + box.height / 2;
    const [dx, dy] = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] }[side];
    const [x1, x2] = [Math.min(x, x + dx * buffer), Math.max(x, x + dx * buffer)];
    const [y1, y2] = [Math.min(y, y + dy * buffer), Math.max(y, y + dy * buffer)];
    return obstacles.some((o) => o.id !== id
        && x2 >= o.x - buffer && x1 <= o.x + o.width + buffer && y2 >= o.y - buffer && y1 <= o.y + o.height + buffer);
}

/**
 * The connectors for the edges, with each end on one side, so that the arrows into a node and the lines out of it
 * meet it on different sides. `links` are all the edges drawn with a route, and `kept` holds the routes that stay as
 * they are: each of their ends holds its side for its way, and a side that kept routes use both ways is left to
 * them. Each other side of a node with edges both ways goes to the way that faces it with more edges; the edges in win
 * a tie on the top and the left. A way with no side then takes the side that suits its edges best, unless that leaves
 * the other way with none. Each end takes the first side that faces its other end and that its way owns. A side with
 * a card in front of it is not used. An end with no side left may use any side. An edge with its arrow at the source,
 * as the backward edge of a two-way flow, counts as an edge into its source. The ends at a node with edges only one
 * way may use any side.
 */
export function connectorsFor(
    edges: Link[],
    links: Link[],
    shapes: Shape[],
    kept: ReadonlyMap<string, EdgeRoute>,
    buffer = ROUTER_OPTIONS.buffer ?? 0,
): Connector[] {
    type End = { link: string; end: 'source' | 'target'; ranked: Side[]; held?: Side };
    const boxes = new Map(shapes.map((shape) => [shape.id, shape]));
    const obstacles = shapes.filter((shape) => shape.kind !== 'cluster');
    const ends = new Map<string, Record<Way, End[]>>();
    for (const link of links) {
        const source = boxes.get(link.source);
        const target = boxes.get(link.target);
        if (!source || !target || link.source === link.target) continue;
        const route = kept.get(link.id);
        const backward = !!link.markerStart && !link.markerEnd;
        const at = (id: string) => ends.get(id) ?? ends.set(id, { in: [], out: [] }).get(id)!;
        at(link.source)[backward ? 'in' : 'out'].push({
            link: link.id, end: 'source', ranked: facing(source, target), held: route && sideAt(route.points[0], route.source),
        });
        at(link.target)[backward ? 'out' : 'in'].push({
            link: link.id, end: 'target', ranked: facing(target, source), held: route && sideAt(route.points[route.points.length - 1], route.target),
        });
    }

    const sides = new Map<string, { source?: Side[]; target?: Side[] }>();
    for (const [id, group] of ends) {
        if (group.in.length === 0 || group.out.length === 0) continue;
        const box = boxes.get(id)!;
        const clear = SIDES.filter((side) => !blocked(id, box, side, obstacles, buffer));
        const held = new Map<Side, Set<Way>>();
        for (const way of WAYS) {
            for (const end of group[way]) if (end.held) (held.get(end.held) ?? held.set(end.held, new Set()).get(end.held)!).add(way);
        }
        const owner = new Map<Side, Way>();
        for (const [side, ways] of held) if (ways.size === 1) owner.set(side, [...ways][0]);
        const free = (way: Way) => group[way].filter((end) => !end.held);
        const owned = (way: Way) => clear.filter((side) => owner.get(side) === way);

        for (const side of clear) {
            if (held.has(side)) continue;
            const ins = free('in').filter((end) => end.ranked[0] === side).length;
            const outs = free('out').filter((end) => end.ranked[0] === side).length;
            if (ins + outs === 0) continue;
            owner.set(side, ins > outs || (ins === outs && (side === 'top' || side === 'left')) ? 'in' : 'out');
        }
        for (const way of WAYS) {
            if (free(way).length === 0 || owned(way).length > 0) continue;
            const fit = (side: Side) => free(way).reduce((sum, end) => sum + 4 - end.ranked.indexOf(side), 0);
            const spare = (side: Side) => owner.get(side) !== other(way) || owned(other(way)).length > 1 || free(other(way)).length === 0;
            const take = clear.filter((side) => !held.has(side) && spare(side)).sort((a, b) => fit(b) - fit(a))[0];
            if (take) owner.set(take, way);
        }
        for (const way of WAYS) {
            for (const end of free(way)) {
                if (owner.get(end.ranked[0]) === way && clear.includes(end.ranked[0])) continue;
                const open = end.ranked.find((side) => clear.includes(side) && !owner.has(side) && !held.has(side));
                if (open) owner.set(open, way);
            }
        }
        for (const way of WAYS) {
            for (const end of free(way)) {
                const side = end.ranked.find((s) => owner.get(s) === way && clear.includes(s));
                if (side) sides.set(end.link, { ...sides.get(end.link), [end.end]: [side] });
            }
        }
    }
    return edges.map((edge) => {
        const { source, target } = sides.get(edge.id) ?? {};
        return {
            id: edge.id,
            source: { shape: edge.source, ...(source && { sides: source }) },
            target: { shape: edge.target, ...(target && { sides: target }) },
        };
    });
}

/** Each node's box in absolute coordinates, at its drawn size. A node not drawn yet has no box. */
function absoluteBoxes(nodes: Node[]): Map<string, Box> {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const boxes = new Map<string, Box>();
    const boxOf = (node: Node): Box | undefined => {
        const known = boxes.get(node.id);
        if (known) return known;
        const width = node.measured?.width ?? node.width;
        const height = node.measured?.height ?? node.height;
        if (width === undefined || height === undefined) return undefined;
        const parent = node.parentId ? byId.get(node.parentId) : undefined;
        const origin = parent ? boxOf(parent) : { x: 0, y: 0 };
        if (!origin) return undefined;
        const box = { x: origin.x + node.position.x, y: origin.y + node.position.y, width, height };
        boxes.set(node.id, box);
        return box;
    };
    nodes.forEach(boxOf);
    return boxes;
}

/** True when the route's ends moved apart from each other, so the route no longer joins them. */
function isStale(route: EdgeRoute, source: Box, target: Box): boolean {
    const dx = source.x - route.source.x;
    const dy = source.y - route.source.y;
    return Math.abs(target.x - route.target.x - dx) > 0.5 || Math.abs(target.y - route.target.y - dy) > 0.5;
}

/** True when a segment of the route, drawn from where its source now stands, runs through the card. */
function crosses(route: EdgeRoute, source: Box, card: Box): boolean {
    const dx = source.x - route.source.x;
    const dy = source.y - route.source.y;
    const left = card.x + 1;
    const right = card.x + card.width - 1;
    const top = card.y + 1;
    const bottom = card.y + card.height - 1;
    return route.points.some((point, i) => {
        const next = route.points[i + 1];
        if (!next) return false;
        // This runs for each segment, card and edge on every change of the nodes, so it allocates nothing.
        return Math.min(point.x, next.x) + dx < right && Math.max(point.x, next.x) + dx > left
            && Math.min(point.y, next.y) + dy < bottom && Math.max(point.y, next.y) + dy > top;
    });
}

/**
 * The edges whose route no longer fits, with the cards as obstacles and the containers as clusters: the route's ends
 * moved apart from each other, as after a drag or with a saved layout, or a card now stands on the route. Undefined
 * when every route fits.
 */
export function rerouteJob(nodes: Node[], edges: Edge[]): RerouteJob | undefined {
    const boxes = absoluteBoxes(nodes);
    const shapes: Shape[] = nodes.flatMap((node) => {
        const box = boxes.get(node.id);
        return box ? [{ id: node.id, ...box, kind: node.type === 'group' ? 'cluster' as const : 'obstacle' as const }] : [];
    });
    const cards = shapes.filter((shape) => shape.kind === 'obstacle');
    const routed = edges.filter((edge) => (edge.data as { route?: EdgeRoute } | undefined)?.route);
    const stale = routed.filter((edge) => {
        const route = (edge.data as { route: EdgeRoute }).route;
        const source = boxes.get(edge.source);
        const target = boxes.get(edge.target);
        if (!source || !target) return false;
        return isStale(route, source, target)
            || cards.some((card) => card.id !== edge.source && card.id !== edge.target && crosses(route, source, card));
    });
    if (stale.length === 0) return undefined;
    const moving = new Set(stale);
    const kept = new Map(routed.filter((edge) => !moving.has(edge)).map((edge) => [edge.id, (edge.data as { route: EdgeRoute }).route]));
    const connectors = connectorsFor(stale, routed, shapes, kept);
    const key = JSON.stringify([
        connectors.map((c) => [c.id, c.source, c.target]),
        shapes.map(({ id, x, y, width, height, kind }) => [id, x, y, width, height, kind]),
    ]);
    return { key, shapes, connectors, options: ROUTER_OPTIONS };
}

/**
 * The edges drawn again, with the route that each edge drawn before had, when it joins the same nodes. A redraw of
 * the same diagram, such as a flow step, then keeps the routes that orthogonal-router gave after a drag.
 */
export function keepRoutes(drawn: Edge[], next: Edge[]): Edge[] {
    const before = new Map(drawn.map((edge) => [edge.id, edge]));
    return next.map((edge) => {
        const old = before.get(edge.id);
        const route = (old?.data as { route?: EdgeRoute } | undefined)?.route;
        if (!route || old!.source !== edge.source || old!.target !== edge.target) return edge;
        return { ...edge, data: { ...edge.data, route } };
    });
}

/** A job in progress. `cancel` stops its worker and rejects `routes` with a `RerouteCancelled`. */
export interface RerouteRun {
    routes: Promise<Map<string, Point[]>>;
    cancel: () => void;
}

export class RerouteCancelled extends Error {}

/** At most this many workers route one job. */
const MAX_WORKERS = 4;
/** A worker is worth its start-up only with about this many edges to route. */
const EDGES_PER_WORKER = 20;

/**
 * The routes spread apart, after the connectors that found no route on their sides are routed again on any side. The
 * router can fail on one side that it could reach, so such an edge would stay a curve.
 */
function finish(job: RerouteJob, joined: Map<string, Point[]>): Map<string, Point[]> {
    const failed = new Set(job.connectors.filter((c) => !joined.has(c.id) && (c.source.sides || c.target.sides)).map((c) => c.id));
    const connectors = job.connectors.map((c) => (failed.has(c.id) ? { id: c.id, source: { shape: c.source.shape }, target: { shape: c.target.shape } } : c));
    if (failed.size > 0) {
        const { routes } = routeConnectors(job.shapes, connectors, { ...job.options, spread: false, routeOnly: [...failed] });
        for (const [id, points] of routes) joined.set(id, points);
    }
    return spreadRoutes(job.shapes, connectors, joined, job.options);
}

/**
 * Routes the job in web workers, so that a large diagram does not block the page. Each edge is routed on its own, so
 * the edges are split across a worker for each spare core, and the routes are spread apart once they are joined.
 * Each worker builds the grid from all the edges, so the routes do not depend on the number of workers. Where there
 * is no Worker, as in tests, it routes on the main thread.
 */
export function routeJob(job: RerouteJob): RerouteRun {
    if (typeof Worker === 'undefined') {
        const { routes } = routeConnectors(job.shapes, job.connectors, { ...job.options, spread: false });
        return { routes: Promise.resolve(finish(job, routes)), cancel: () => {} };
    }
    const count = Math.max(1, Math.min(MAX_WORKERS, (navigator.hardwareConcurrency ?? 2) - 1, Math.ceil(job.connectors.length / EDGES_PER_WORKER)));
    const parts = Array.from({ length: count }, (_, i) => job.connectors.filter((_, j) => j % count === i).map((c) => c.id));
    const workers = parts.map(() => new Worker(new URL('./reroute.worker.ts', import.meta.url), { type: 'module' }));
    let settle: ((routes: Map<string, Point[]> | Error) => void) | undefined;
    const routes = new Promise<Map<string, Point[]>>((resolve, reject) => {
        settle = (result) => {
            settle = undefined;
            workers.forEach((worker) => worker.terminate());
            if (result instanceof Error) reject(result);
            else resolve(result);
        };
    });
    const joined = new Map<string, Point[]>();
    let done = 0;
    workers.forEach((worker, i) => {
        worker.onmessage = (event: MessageEvent<[string, Point[]][]>) => {
            for (const [id, points] of event.data) joined.set(id, points);
            if (++done === workers.length) settle?.(finish(job, joined));
        };
        worker.onerror = (event) => settle?.(new Error(event.message));
        worker.postMessage({ ...job, options: { ...job.options, spread: false, routeOnly: parts[i] } });
    });
    return { routes, cancel: () => settle?.(new RerouteCancelled('The edges moved again before they were routed.')) };
}

/**
 * The edges with the job's new routes. An edge the router could not route keeps its old route, which no longer fits
 * its ends, so it is drawn as a curve and is routed again when a node moves.
 */
export function withRoutes(edges: Edge[], job: RerouteJob, routes: Map<string, Point[]>): Edge[] {
    const shapes = new Map(job.shapes.map(({ id, x, y, width, height }) => [id, { x, y, width, height }]));
    const routed = new Map(job.connectors.map((connector) => [connector.id, connector]));
    return edges.map((edge) => {
        const connector = routed.get(edge.id);
        // An edge that now joins other nodes keeps its route until it is routed for them.
        if (connector?.source.shape !== edge.source || connector.target.shape !== edge.target) return edge;
        const points = routes.get(edge.id);
        if (!points) return edge;
        const route: EdgeRoute = { points, source: shapes.get(edge.source)!, target: shapes.get(edge.target)! };
        return { ...edge, data: { ...edge.data, route } };
    });
}
