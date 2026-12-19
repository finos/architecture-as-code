// SPDX-License-Identifier: Apache-2.0

import { routeConnectors, spreadRoutes, type Connector, type Point, type RouterOptions, type Shape, type Side } from 'orthogonal-router';

export type { Point, Shape };

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A route in absolute coordinates, with the boxes its ends were laid out at, so a caller can tell when an end moved. */
export interface EdgeRoute {
  points: Point[];
  source: Box;
  target: Box;
}

/** An edge to lay out. `backward` marks a line with its arrow at the source, as the backward line of a two-way flow. */
export interface LayoutEdge {
  id: string;
  source: string;
  target: string;
  backward?: boolean;
}

/** The edges to route and the diagram they are routed in. `key` is the same for the same work. */
export interface RouteJob {
  key: string;
  shapes: Shape[];
  connectors: Connector[];
  options: RouterOptions;
  /** For each connector that has some, the shapes it may cross, such as the name of a container that holds one of its ends. */
  crossable?: Record<string, string[]>;
}

/** A job in progress. `cancel` stops it and rejects `routes`. */
export interface RouteRun {
  routes: Promise<Map<string, Point[]>>;
  cancel: () => void;
}

// Lines that end on one side are spread wider than an arrowhead, so that two arrowheads do not touch.
export const ROUTER_OPTIONS: RouterOptions = { buffer: 12, spacing: 14 };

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
  const first: [Side, Side] =
    apartVertically || (!apartHorizontally && Math.abs(dy) >= Math.abs(dx)) ? [vertical, horizontal] : [horizontal, vertical];
  return [...first, OPPOSITE[first[1]], OPPOSITE[first[0]]];
}

/** The side of the box that the point lies on. */
function sideAt(point: Point, box: Box): Side {
  const gaps: Array<[Side, number]> = [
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
  const [dx, dy] = ({ top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] } as const)[side];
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
 * the other way with none. Each end takes the first of the two sides that face its other end that its way owns. An
 * end whose way owns neither takes one that no way owns, or one from the other way when each end of the other way that
 * uses it has another facing side, because a side that faces away sends the line back across its own container. An
 * end that still has none may use any side that no kept route uses the other way: the router spreads the ends that
 * it routes on one side, but not a kept end. A side with a card in front of it is not used. A backward edge counts as
 * an edge into its source. The ends at a node with edges only one way may use any side.
 */
export function connectorsFor(
  edges: LayoutEdge[],
  links: LayoutEdge[],
  shapes: Shape[],
  kept: ReadonlyMap<string, EdgeRoute>,
  buffer = ROUTER_OPTIONS.buffer ?? 0,
): Connector[] {
  type End = { link: string; end: 'source' | 'target'; ranked: Side[]; held?: Side | undefined };
  const boxes = new Map(shapes.map((shape) => [shape.id, shape]));
  const obstacles = shapes.filter((shape) => shape.kind !== 'cluster');
  const ends = new Map<string, Record<Way, End[]>>();
  const at = (id: string) => ends.get(id) ?? ends.set(id, { in: [], out: [] }).get(id)!;
  for (const link of links) {
    const source = boxes.get(link.source);
    const target = boxes.get(link.target);
    if (!source || !target || link.source === link.target) continue;
    const route = kept.get(link.id);
    at(link.source)[link.backward ? 'in' : 'out'].push({
      link: link.id, end: 'source', ranked: facing(source, target), held: route && sideAt(route.points[0]!, route.source),
    });
    at(link.target)[link.backward ? 'out' : 'in'].push({
      link: link.id, end: 'target', ranked: facing(target, source), held: route && sideAt(route.points[route.points.length - 1]!, route.target),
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
    for (const [side, ways] of held) if (ways.size === 1) owner.set(side, [...ways][0]!);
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
    const facing = (end: End) => end.ranked.slice(0, 2).filter((side) => clear.includes(side));
    const facingOwned = (end: End, way: Way) => facing(end).find((side) => owner.get(side) === way);
    for (const way of WAYS) {
      for (const end of free(way)) {
        if (facingOwned(end, way)) continue;
        const open = facing(end).find((side) => !owner.has(side) && !held.has(side));
        if (open) owner.set(open, way);
      }
    }
    // An end with no facing side of its way takes one from the other way, when each end of the other way that uses it
    // has another facing side.
    for (const way of WAYS) {
      for (const end of free(way)) {
        if (facingOwned(end, way)) continue;
        const take = facing(end).find((side) => !held.has(side) && free(other(way)).every((e) =>
          facingOwned(e, other(way)) !== side || facing(e).some((t) => t !== side && owner.get(t) === other(way))));
        if (take) owner.set(take, way);
      }
    }
    for (const way of WAYS) {
      for (const end of free(way)) {
        const side = facingOwned(end, way);
        const open = SIDES.filter((s) => clear.includes(s) && !held.get(s)?.has(other(way)));
        const ranked = side ? [side] : open.length > 0 ? open : undefined;
        if (ranked) sides.set(end.link, { ...sides.get(end.link), [end.end]: ranked });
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

/**
 * The routes of the connectors in `options.routeOnly`, or of all of them, unspread. The router takes one set of
 * obstacles, so the connectors that may cross the same shapes are routed together, without those shapes.
 */
export function routeEach(job: Pick<RouteJob, 'shapes' | 'connectors' | 'crossable'>, options: RouterOptions): Map<string, Point[]> {
  const groups = new Map<string, string[]>();
  for (const id of options.routeOnly ?? job.connectors.map((c) => c.id)) {
    const key = JSON.stringify([...(job.crossable?.[id] ?? [])].sort());
    groups.set(key, [...(groups.get(key) ?? []), id]);
  }
  const routes = new Map<string, Point[]>();
  for (const [key, ids] of groups) {
    const skip = new Set(JSON.parse(key) as string[]);
    const shapes = skip.size > 0 ? job.shapes.filter((shape) => !skip.has(shape.id)) : job.shapes;
    for (const [id, points] of routeConnectors(shapes, job.connectors, { ...options, spread: false, routeOnly: ids }).routes) routes.set(id, points);
  }
  return routes;
}

/**
 * The routes spread apart, after the connectors that found no route on their sides are routed again on any side. The
 * router can fail on one side that it could reach, so such an edge would have no route. `joined` holds the routes
 * found without spreading, as from several workers that each routed part of the job.
 */
export function finishRoutes(job: RouteJob, joined: Map<string, Point[]>): Map<string, Point[]> {
  const failed = new Set(job.connectors.filter((c) => !joined.has(c.id) && (c.source.sides || c.target.sides)).map((c) => c.id));
  const connectors = job.connectors.map((c) => (failed.has(c.id) ? { id: c.id, source: { shape: c.source.shape }, target: { shape: c.target.shape } } : c));
  if (failed.size > 0) {
    for (const [id, points] of routeEach({ ...job, connectors }, { ...job.options, routeOnly: [...failed] })) joined.set(id, points);
  }
  return spreadRoutes(job.shapes, connectors, joined, job.options);
}

/** Routes the job where it is called. A browser can pass its own routing to `layoutGraph`, such as in web workers. */
export function routeJob(job: RouteJob): RouteRun {
  return { routes: Promise.resolve(finishRoutes(job, routeEach(job, job.options))), cancel: () => {} };
}
