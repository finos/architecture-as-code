import type { Edge, Node } from '@xyflow/react';
import type { Point, Shape } from 'orthogonal-router';
import { connectorsFor, crossableNames, finishRoutes, nameAreas, routeEach, ROUTER_OPTIONS, type LayoutEdge, type RouteJob } from '@finos/calm-diagram/layout';
import type { EdgeRoute } from '../../../contracts/edge-contracts.js';

type Box = EdgeRoute['source'];

/** The edges to route again and the diagram they are routed in. `key` is the same for the same work. */
export type RerouteJob = RouteJob;

/** The height of a container's name, which the routes keep off (`SystemGroupNode`). */
export const GROUP_LABEL_HEIGHT = { normal: 48, presenting: 64 };

/** An edge with only a start marker is drawn backward, as the backward edge of a two-way flow. */
export const toLayoutEdge = (edge: Pick<Edge, 'id' | 'source' | 'target' | 'markerStart' | 'markerEnd'>): LayoutEdge => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    backward: !!edge.markerStart && !edge.markerEnd,
});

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
 * moved apart from each other, as after a drag or with a saved layout, or a card or the name of a container that
 * neither end is in now stands on the route. `labelHeight` is the height of a container's name, as in the layout.
 * Undefined when every route fits.
 */
export function rerouteJob(nodes: Node[], edges: Edge[], labelHeight = GROUP_LABEL_HEIGHT.normal): RerouteJob | undefined {
    const boxes = absoluteBoxes(nodes);
    const parentOf = new Map(nodes.map((node) => [node.id, node.parentId]));
    const inside = (id: string, container: string) => {
        for (let at: string | undefined = id; at; at = parentOf.get(at)) if (at === container) return true;
        return false;
    };
    const shapes: Shape[] = nodes.flatMap((node) => {
        const box = boxes.get(node.id);
        return box ? [{ id: node.id, ...box, kind: node.type === 'group' ? 'cluster' as const : 'obstacle' as const }] : [];
    });
    const cards = shapes.filter((shape) => shape.kind === 'obstacle');
    const names = shapes.filter((shape) => shape.kind === 'cluster')
        .flatMap((container) => nameAreas([container], labelHeight).map((name) => ({ name, container: container.id })));
    const routed = edges.filter((edge) => (edge.data as { route?: EdgeRoute } | undefined)?.route);
    const stale = routed.filter((edge) => {
        const route = (edge.data as { route: EdgeRoute }).route;
        const source = boxes.get(edge.source);
        const target = boxes.get(edge.target);
        if (!source || !target) return false;
        return isStale(route, source, target)
            || cards.some((card) => card.id !== edge.source && card.id !== edge.target && crosses(route, source, card))
            || names.some(({ name, container }) => !inside(edge.source, container) && !inside(edge.target, container) && crosses(route, source, name));
    });
    if (stale.length === 0) return undefined;
    const moving = new Set(stale);
    const kept = new Map(routed.filter((edge) => !moving.has(edge)).map((edge) => [edge.id, (edge.data as { route: EdgeRoute }).route]));
    const connectors = connectorsFor(stale.map(toLayoutEdge), routed.map(toLayoutEdge), shapes, kept);
    const key = JSON.stringify([
        connectors.map((c) => [c.id, c.source, c.target]),
        shapes.map(({ id, x, y, width, height, kind }) => [id, x, y, width, height, kind]),
        labelHeight,
    ]);
    return {
        key,
        shapes: [...shapes, ...names.map(({ name }) => name)],
        connectors,
        options: ROUTER_OPTIONS,
        // The router agrees with the check above: a line into a container may cross that container's name.
        crossable: crossableNames(connectors, shapes, (id) => parentOf.get(id)),
    };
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
 * Routes the job in web workers, so that a large diagram does not block the page. Each edge is routed on its own, so
 * the edges are split across a worker for each spare core, and the routes are spread apart once they are joined.
 * Each worker builds the grid from all the edges, so the routes do not depend on the number of workers. Where there
 * is no Worker, as in tests, it routes on the main thread.
 */
export function routeJob(job: RerouteJob): RerouteRun {
    if (typeof Worker === 'undefined') {
        return { routes: Promise.resolve(finishRoutes(job, routeEach(job, job.options))), cancel: () => {} };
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
            if (++done === workers.length) settle?.(finishRoutes(job, joined));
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
