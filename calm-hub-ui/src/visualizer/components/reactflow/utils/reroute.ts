import type { Edge, Node } from '@xyflow/react';
import { routeConnectors, type Connector, type Point, type RouterOptions, type Shape } from 'orthogonal-router';
import type { EdgeRoute } from '../../../contracts/edge-contracts.js';

type Box = EdgeRoute['source'];

/** The edges to route again and the diagram they are routed in. `key` is the same for the same work. */
export interface RerouteJob {
    key: string;
    shapes: Shape[];
    connectors: Connector[];
    options: RouterOptions;
}

const OPTIONS: RouterOptions = { buffer: 12, spacing: 8 };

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

/**
 * The edges whose ends no longer stand where their route expects them relative to each other, as after a drag or
 * with a saved layout, with the cards as obstacles and the containers as clusters. Undefined when no route is stale.
 */
export function rerouteJob(nodes: Node[], edges: Edge[]): RerouteJob | undefined {
    const boxes = absoluteBoxes(nodes);
    const stale = edges.filter((edge) => {
        const route = (edge.data as { route?: EdgeRoute } | undefined)?.route;
        const source = boxes.get(edge.source);
        const target = boxes.get(edge.target);
        return route && source && target && isStale(route, source, target);
    });
    if (stale.length === 0) return undefined;
    const shapes: Shape[] = nodes.flatMap((node) => {
        const box = boxes.get(node.id);
        return box ? [{ id: node.id, ...box, kind: node.type === 'group' ? 'cluster' as const : 'obstacle' as const }] : [];
    });
    const connectors = stale.map((edge) => ({ id: edge.id, source: { shape: edge.source }, target: { shape: edge.target } }));
    const key = JSON.stringify([connectors.map((c) => c.id), shapes.map(({ id, x, y, width, height }) => [id, x, y, width, height])]);
    return { key, shapes, connectors, options: OPTIONS };
}

let worker: Worker | undefined;

/**
 * Routes the job in a web worker, so that a large diagram does not block the page. A new job stops the one before
 * it, as its positions are out of date. Where there is no Worker, as in tests, it routes on the main thread.
 */
export function routeJob(job: RerouteJob): Promise<Map<string, Point[]>> {
    if (typeof Worker === 'undefined') return Promise.resolve(routeConnectors(job.shapes, job.connectors, job.options).routes);
    worker?.terminate();
    const current = new Worker(new URL('./reroute.worker.ts', import.meta.url), { type: 'module' });
    worker = current;
    return new Promise((resolve, reject) => {
        current.onmessage = (event: MessageEvent<[string, Point[]][]>) => {
            current.terminate();
            if (worker === current) worker = undefined;
            resolve(new Map(event.data));
        };
        current.onerror = (error) => {
            current.terminate();
            if (worker === current) worker = undefined;
            reject(error);
        };
        current.postMessage(job);
    });
}

/** The edges with the job's new routes. An edge the router could not route loses its route and is drawn as a curve. */
export function withRoutes(edges: Edge[], job: RerouteJob, routes: Map<string, Point[]>): Edge[] {
    const shapes = new Map(job.shapes.map(({ id, x, y, width, height }) => [id, { x, y, width, height }]));
    const routed = new Set(job.connectors.map((connector) => connector.id));
    return edges.map((edge) => {
        if (!routed.has(edge.id)) return edge;
        const points = routes.get(edge.id);
        const route: EdgeRoute | undefined = points && { points, source: shapes.get(edge.source)!, target: shapes.get(edge.target)! };
        return { ...edge, data: { ...edge.data, route } };
    });
}
