// SPDX-License-Identifier: Apache-2.0

import type { Connector, Point, Shape } from 'orthogonal-router';
import { connectorsFor, ROUTER_OPTIONS, routeJob, type Box, type EdgeRoute, type LayoutEdge, type RouteJob, type RouteRun } from './route.js';

/** The part of an ELK instance the layout uses. The docs build passes a bundled ELK, CALM Hub one in a web worker. */
export interface ElkLike {
  layout(graph: ElkGraph): Promise<ElkGraph>;
}

export interface ElkGraph {
  id: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  children?: ElkGraph[];
  edges?: Array<{ id: string; sources: string[]; targets: string[]; sections?: Array<{ startPoint: Point; endPoint: Point; bendPoints?: Point[] }> }>;
  layoutOptions?: Record<string, string>;
}

/**
 * A node to lay out. A node that another node names as its parent is a container, and ELK sizes it to fit. Any
 * other node has the size the caller gives: the caller measures its label, because only it knows the font.
 */
export interface LayoutNode {
  id: string;
  parentId?: string | undefined;
  width: number;
  height: number;
  /** A container drawn with no children, such as a folded one. The router may cross it, as any container. */
  container?: boolean | undefined;
}

export interface Padding {
  top: number;
  side: number;
  /** The height of a container's name at its top. The router keeps lines between blocks off it. Default 0. */
  label?: number;
}

export interface LayoutOptions {
  elk: ElkLike;
  /** Room in a container above its children, for its label, and on its other sides. */
  padding: Padding;
  /** The way the layers flow. Default DOWN. */
  direction?: 'DOWN' | 'RIGHT';
  /** ELK spacing options that replace the defaults, in every container. */
  spacing?: Record<string, string>;
  /** Routes the edges between packed blocks. Defaults to `routeJob`, on the calling thread. */
  route?: (job: RouteJob) => RouteRun;
  /**
   * Milliseconds for the layout and the routing together, when set and finite. A browser sets it, so that it can stop
   * an ELK worker that hangs. In Node, ELK runs on the calling thread, so a timer cannot stop it.
   */
  timeLimit?: number;
  signal?: AbortSignal | undefined;
}

/** Absolute boxes of the nodes, and the routes of the edges that could be routed, in absolute coordinates. */
export interface GraphLayout {
  boxes: Map<string, Box>;
  routes: Map<string, EdgeRoute>;
}

export const LAYOUT_TIME_LIMIT_MS = 10_000;

export class LayoutTimeout extends Error {
  /** The ELK whose worker is still busy with the layout. */
  readonly elk: ElkLike;

  constructor(elk: ElkLike, limit = LAYOUT_TIME_LIMIT_MS) {
    super(`The layout took longer than ${limit / 1000} s.`);
    this.elk = elk;
  }
}

/** A layout that the caller no longer wants, because a newer one replaced it or the diagram went away. */
export class LayoutCancelled extends Error {}

/** The work, unless the deadline passes or the signal aborts first. */
function within<T>(work: Promise<T>, deadline: number | undefined, late: () => Error, signal?: AbortSignal): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort: (() => void) | undefined;
  const stop = new Promise<never>((_, reject) => {
    if (deadline !== undefined) timer = setTimeout(() => reject(late()), Math.max(0, deadline - Date.now()));
    abort = () => reject(new LayoutCancelled('A newer layout replaced this one.'));
    if (signal?.aborted) abort();
    signal?.addEventListener('abort', abort);
  });
  return Promise.race([work, stop]).finally(() => {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort!);
  });
}

// Room between layers for a visible line and its arrowhead, and for a label or a flow badge on it.
const SPACING = {
  'elk.spacing.nodeNode': '40',
  // Unconnected cards are parts of their own, which ELK packs 20 apart by default: too close for a line.
  'elk.spacing.componentComponent': '40',
  'elk.layered.spacing.nodeNodeBetweenLayers': '70',
  'elk.spacing.edgeNode': '20',
  'elk.spacing.edgeEdge': '12',
  'elk.layered.spacing.edgeNodeBetweenLayers': '24',
  'elk.layered.spacing.edgeEdgeBetweenLayers': '12',
};

const LAYERED = {
  'elk.algorithm': 'layered',
  'elk.direction': 'DOWN',
  'elk.edgeRouting': 'ORTHOGONAL',
  'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
  ...SPACING,
};

const COORDS = { 'org.eclipse.elk.json.edgeCoords': 'ROOT', 'org.eclipse.elk.json.shapeCoords': 'ROOT' };

// The top level of a diagram with two or more containers: each block keeps its own flow, and the blocks fill a
// near-square canvas instead of one wide row.
const PACKED = {
  'elk.algorithm': 'rectpacking',
  'elk.aspectRatio': '1.6',
  'elk.spacing.nodeNode': '80',
  'elk.hierarchyHandling': 'SEPARATE_CHILDREN',
};


/**
 * The top-level blocks in the order to pack them: rectpacking keeps the order, so each block follows the one it has
 * the most edges with.
 */
export function packOrder(ids: string[], edges: Array<[string, string]>): string[] {
  const weight = new Map(ids.map((id) => [id, new Map<string, number>()]));
  for (const [a, b] of edges) {
    weight.get(a)!.set(b, (weight.get(a)!.get(b) ?? 0) + 1);
    weight.get(b)!.set(a, (weight.get(b)!.get(a) ?? 0) + 1);
  }
  const degree = (id: string) => [...weight.get(id)!.values()].reduce((sum, count) => sum + count, 0);
  const left = new Set(ids);
  const order: string[] = [];
  const busiest = (candidates: Iterable<string>) => [...candidates].sort((a, b) => degree(b) - degree(a))[0];
  let current = busiest(left);
  while (current) {
    order.push(current);
    left.delete(current);
    const linked = [...weight.get(current)!].filter(([id]) => left.has(id)).sort((a, b) => b[1] - a[1]);
    current = linked[0]?.[0] ?? busiest(left);
  }
  return order;
}

/**
 * An obstacle over the name of each container, so that a line between blocks does not run over it. It stands 1px
 * inside the container's border, so a line can still end on the container's top side.
 */
export function nameAreas(shapes: Shape[], height: number): Shape[] {
  if (height <= 0) return [];
  return shapes
    .filter((shape) => shape.kind === 'cluster')
    .map((c) => ({ id: nameId(c.id), x: c.x + 1, y: c.y + 1, width: Math.max(0, c.width - 2), height: Math.min(height, c.height - 2), kind: 'obstacle' as const }));
}

const nameId = (container: string) => `${container}\u0000name`;

/**
 * For each connector, the names from `nameAreas` of the containers that are or hold either of its ends, which it may cross: a
 * line into a container runs straight in through its name, as ELK draws it, and does not go round to come in below.
 * Only the clusters in `shapes` have a name, so the connectors between the same containers share one list, and
 * `routeEach` routes them together.
 */
export function crossableNames(connectors: Connector[], shapes: Shape[], parentOf: (id: string) => string | undefined): Record<string, string[]> {
  const clusters = new Set(shapes.filter((shape) => shape.kind === 'cluster').map((shape) => shape.id));
  const crossable: Record<string, string[]> = {};
  for (const c of connectors) {
    const names = new Set<string>();
    for (const end of [c.source.shape, c.target.shape]) {
      for (let at: string | undefined = end; at; at = parentOf(at)) if (clusters.has(at)) names.add(nameId(at));
    }
    if (names.size > 0) crossable[c.id] = [...names];
  }
  return crossable;
}

/**
 * Lays out the nodes with ELK and routes each edge around the cards.
 *
 * With one container or none at the top level, one layered pass lays out the whole hierarchy. With more, each
 * top-level container, and the nodes outside every container as one block, is laid out alone, rectpacking packs the
 * blocks, and orthogonal-router routes the edges between blocks.
 *
 * An edge between a container and a node in it, and a loop, gets no route. So does an edge between blocks that the
 * router cannot route in the time left.
 */
export async function layoutGraph(nodes: LayoutNode[], edges: LayoutEdge[], options: LayoutOptions): Promise<GraphLayout> {
  const { elk, padding, route = routeJob, timeLimit, signal } = options;
  const spacing = { ...SPACING, ...options.spacing };
  const layered = { ...LAYERED, ...spacing, 'elk.direction': options.direction ?? 'DOWN' };
  const deadline = timeLimit !== undefined && Number.isFinite(timeLimit) ? Date.now() + timeLimit : undefined;
  // The block that holds the nodes outside every container when the top level is packed. It is not drawn, so its id
  // must not be a node's.
  const ids = new Set(nodes.map((node) => node.id));
  let looseId = '__loose';
  while (ids.has(looseId)) looseId = `_${looseId}`;
  const containers = new Set(nodes.filter((node) => node.parentId).map((node) => node.parentId!));
  const parentOf = new Map(nodes.map((node) => [node.id, node.parentId]));
  const topOf = (id: string) => {
    let top = id;
    for (let parent = parentOf.get(top); parent; parent = parentOf.get(top)) top = parent;
    return containers.has(top) ? top : looseId;
  };
  const packed = nodes.filter((node) => !node.parentId && containers.has(node.id)).length > 1;
  const elkPadding = `[top=${padding.top},left=${padding.side},bottom=${padding.side},right=${padding.side}]`;

  const elkNodes = new Map<string, ElkGraph>();
  for (const node of nodes) {
    elkNodes.set(node.id, containers.has(node.id)
      // ELK does not pass options down to a child graph, so each container sets the spacing again.
      ? {
        id: node.id,
        children: [],
        edges: [],
        layoutOptions: {
          ...(packed && !node.parentId ? { ...layered, 'elk.hierarchyHandling': 'INCLUDE_CHILDREN' } : spacing),
          'elk.padding': elkPadding,
        },
      }
      : { id: node.id, width: node.width, height: node.height });
  }
  const root: ElkGraph = {
    id: '__root',
    children: [],
    edges: [],
    layoutOptions: { ...COORDS, ...(packed ? PACKED : { ...layered, 'elk.hierarchyHandling': 'INCLUDE_CHILDREN' }) },
  };
  const loose: ElkGraph = {
    id: looseId,
    children: [],
    edges: [],
    layoutOptions: { ...layered, 'elk.padding': '[top=0,left=0,bottom=0,right=0]' },
  };
  for (const node of nodes) {
    const parent = node.parentId ? elkNodes.get(node.parentId) : packed && !containers.has(node.id) ? loose : root;
    parent!.children!.push(elkNodes.get(node.id)!);
  }
  if (packed && loose.children!.length > 0) root.children!.push(loose);

  const contains = (outer: string, inner: string) => {
    for (let id = parentOf.get(inner); id; id = parentOf.get(id)) if (id === outer) return true;
    return false;
  };
  // ELK refuses an edge between a container and a node in it.
  const routable = edges.filter((edge) => elkNodes.has(edge.source) && elkNodes.has(edge.target) && edge.source !== edge.target
    && !contains(edge.source, edge.target) && !contains(edge.target, edge.source));
  const between = packed ? routable.filter((edge) => topOf(edge.source) !== topOf(edge.target)) : [];
  const crossing = new Set(between);
  for (const edge of routable) {
    if (crossing.has(edge)) continue;
    const owner = packed ? (topOf(edge.source) === looseId ? loose : elkNodes.get(topOf(edge.source))!) : root;
    owner.edges!.push({ id: edge.id, sources: [edge.source], targets: [edge.target] });
  }
  if (packed) {
    const order = packOrder(root.children!.map((child) => child.id), between.map((edge) => [topOf(edge.source), topOf(edge.target)]));
    root.children!.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  }

  const result = await within(elk.layout(root), deadline, () => new LayoutTimeout(elk, timeLimit), signal);

  const boxes = new Map<string, Box>();
  const walk = (node: ElkGraph) => {
    for (const child of node.children ?? []) {
      if (child.id !== looseId) boxes.set(child.id, { x: child.x ?? 0, y: child.y ?? 0, width: child.width ?? 0, height: child.height ?? 0 });
      walk(child);
    }
  };
  walk(result);
  const points = new Map<string, Point[]>();
  const collect = (node: ElkGraph) => {
    for (const edge of node.edges ?? []) {
      const section = edge.sections?.[0];
      if (section) points.set(edge.id, [section.startPoint, ...(section.bendPoints ?? []), section.endPoint].map(({ x, y }) => ({ x, y })));
    }
    node.children?.forEach(collect);
  };
  collect(result);

  if (between.length > 0) {
    // The routes inside the blocks stay, so the edges between the blocks keep off the sides they use.
    const kept = new Map(routable.filter((edge) => points.has(edge.id))
      .map((edge) => [edge.id, { points: points.get(edge.id)!, source: boxes.get(edge.source)!, target: boxes.get(edge.target)! }]));
    const shapes = nodes.map((node) => ({ id: node.id, ...boxes.get(node.id)!, kind: containers.has(node.id) || node.container ? 'cluster' as const : 'obstacle' as const }));
    const connectors = connectorsFor(between, routable, shapes, kept);
    const run = route({
      key: 'layout',
      shapes: [...shapes, ...nameAreas(shapes, padding.label ?? 0)],
      connectors,
      options: ROUTER_OPTIONS,
      crossable: crossableNames(connectors, shapes, (id) => parentOf.get(id)),
    });
    const late = () => new Error(`The edges between the blocks took longer than ${timeLimit! / 1000} s to route.`);
    const routes = await within(run.routes, deadline, late, signal)
      .catch((error: unknown) => {
        if (error instanceof LayoutCancelled) throw error;
        console.error('The edges between the blocks have no route:', error);
        return new Map<string, Point[]>();
      })
      .finally(run.cancel);
    for (const [id, routePoints] of routes) points.set(id, routePoints);
  }

  const routes = new Map<string, EdgeRoute>();
  for (const edge of edges) {
    const routePoints = points.get(edge.id);
    if (routePoints) routes.set(edge.id, { points: routePoints, source: boxes.get(edge.source)!, target: boxes.get(edge.target)! });
  }
  return { boxes, routes };
}
