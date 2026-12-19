// SPDX-FileCopyrightText: 2024 CalmStudio contributors - see NOTICE file
//
// SPDX-License-Identifier: Apache-2.0

// elkjs/lib/elk.bundled.js is CJS, so the default export can be nested.
import ELKImport from 'elkjs/lib/elk.bundled.js';
const ELK = (ELKImport as unknown as { default?: new () => ElkLike }).default ?? (ELKImport as unknown as new () => ElkLike);

import type { CalmArchitecture } from '../types.js';
import { renderNodeSvg, renderContainerSvg } from './nodeRenderer.js';
import { renderEdgeSvg, renderEdgeMarkers } from './edgeRenderer.js';
import { renderFlowOverlay, applyFlowDimming, getFlowNodeIds, twoWayRelationshipIds, type EdgeLayout } from './flowOverlay.js';
import { relationshipToEdges, expandEdgesToInstances, freeId, withBackwardEdges, type DiagramEdge } from './relationshipEdges.js';
import { routeConnectors, type Connector, type Shape } from 'orthogonal-router';
import { layoutGraph, ROUTER_OPTIONS, type ElkLike, type LayoutNode, type Point } from '../layout/index.js';
import { planContainment, emptyContainmentPlan, isNestedContainment, type ContainmentPlan } from './containment.js';

// ---------------------------------------------------------------------------
// Render options
// ---------------------------------------------------------------------------

export interface RenderOptions {
  theme?: 'light' | 'dark';
  direction?: 'DOWN' | 'RIGHT';
  flow?: string;
  containers?: 'nested' | 'edges';
  /** Prefix for element ids, so that several diagrams can share one page. */
  idPrefix?: string;
}

/** A line inside a container must be long enough to show a flow badge, and badges on parallel lines must not overlap. */
const SPACING = {
  'elk.layered.spacing.nodeNodeBetweenLayers': '80',
  'elk.spacing.nodeNode': '60',
  'elk.spacing.edgeEdge': '22',
};

/** The height of a container's name and type, above its nodes. */
const LABEL_STRIP = 44;

/** Room above the nodes of a container for its label and a line to a node in it, and on its other sides. */
const CONTAINER_PADDING = { top: LABEL_STRIP + 24, side: 24, label: LABEL_STRIP };

/** Extra drawings, or extra edges to them, above which each node is nested under its first claim only. */
const MAX_COPIES = 1000;

/** Number of extra drawings when every node is drawn once in each container that claims it. */
function countCopies(plan: ContainmentPlan): number {
  const counts = new Map<string, number>();
  const count = (id: string): number => {
    const known = counts.get(id);
    if (known !== undefined) return known;
    const parents = plan.parentsOf.get(id) ?? [];
    const result = parents.length === 0 ? 1 : parents.reduce((sum, p) => sum + count(p), 0);
    counts.set(id, result);
    return result;
  };
  return [...plan.parentsOf.keys()].reduce((sum, id) => sum + count(id) - 1, 0);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Render a CalmArchitecture to an interactive SVG string using ELK layout.
 * Supports pack-aware node coloring and icons for all registered packs.
 *
 * @param arch - The CALM architecture to render
 * @param options - Optional render options (theme, direction)
 * @returns Promise resolving to an SVG string
 */
export async function renderELKDiagram(
  arch: CalmArchitecture,
  options: RenderOptions = {}
): Promise<string> {
  const { theme = 'light', direction = 'DOWN', flow: flowId, containers = 'nested', idPrefix = 'calm' } = options;

  // CALM's meta-schema requires no top-level properties, so `nodes` and
  // `relationships` may both be absent on a valid architecture document.
  // Normalize once and use these locals throughout.
  const nodes = arch.nodes ?? [];
  const relationships = arch.relationships ?? [];

  // Handle empty architecture
  if (nodes.length === 0) {
    const bgColor = theme === 'dark' ? '#1e1e1e' : '#f5f5f5';
    const textColor = theme === 'dark' ? '#ccc' : '#999';
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="150" style="background:${bgColor}">` +
      `<text x="150" y="75" text-anchor="middle" font-family="sans-serif" font-size="14" fill="${textColor}">No nodes</text>` +
      `</svg>`
    );
  }

  const knownNodeIds = new Set(nodes.map((n) => n['unique-id']));
  // The 'nested' | 'edges' union is not enforced at the DOM-attribute boundary
  // (the custom element passes attributes through as strings), so normalize
  // once: anything that is not exactly 'edges' renders nested. Both the plan
  // and the edge filter below must agree, or containment silently vanishes.
  const containersMode: 'nested' | 'edges' = containers === 'edges' ? 'edges' : 'nested';
  let plan = containersMode === 'nested'
    ? planContainment(relationships, knownNodeIds)
    : emptyContainmentPlan();
  // Copies multiply with each level of shared containers. Past the limit, nest
  // each node under its first claim only and draw the other claims as edges.
  let copiesLimited = countCopies(plan) > MAX_COPIES;
  if (copiesLimited) {
    plan = planContainment(relationships, knownNodeIds, { sharedMembers: false });
  }

  // Expand relationships into renderable edges. In nested mode, containment
  // relationships are represented by the plan (nesting + fallback edges) and
  // must not also expand into fan-out edges.
  const relationshipEdges = relationships
    .filter((r) => containersMode === 'edges' || !isNestedContainment(r))
    .flatMap((r) => relationshipToEdges(r));
  const twoWayIds = twoWayRelationshipIds(arch.flows ?? []);

  // Build ELK graph
  const NODE_WIDTH = 180;
  const NODE_HEIGHT = 70;

  const nodeNameMap = new Map(nodes.map((n) => [n['unique-id'], n.name] as const));

  // A node nested in several containers is drawn once in each, with everything
  // nested in it. The drawing in its first claim keeps the CALM id, as when only
  // that claim nested; each other drawing gets its own render id, mapped back
  // through calmIdOf.
  function draw(plan: ContainmentPlan) {
    const calmIdOf = new Map<string, string>();
    const instancesOf = new Map<string, string[]>();
    const ancestorsOf = new Map<string, string[]>();
    const takenIds = new Set<string>(knownNodeIds);
    function renderIdFor(id: string, parentRenderId: string | undefined): string {
      if (parentRenderId === plan.parentsOf.get(id)?.[0]) return id;
      return freeId(`${id}__in__${parentRenderId}`, takenIds);
    }

    const layoutNodes: LayoutNode[] = [];
    const labelOf = new Map<string, string>();
    const depthOf = new Map<string, number>();
    function addNode(id: string, parentRenderId?: string, ancestors: string[] = []): void {
      const renderId = renderIdFor(id, parentRenderId);
      calmIdOf.set(renderId, id);
      instancesOf.set(id, [...(instancesOf.get(id) ?? []), renderId]);
      ancestorsOf.set(renderId, ancestors);
      labelOf.set(renderId, nodeNameMap.get(id) ?? id);
      depthOf.set(renderId, ancestors.length);
      layoutNodes.push({ id: renderId, parentId: parentRenderId, width: NODE_WIDTH, height: NODE_HEIGHT });
      for (const member of plan.childrenOf.get(id) ?? []) addNode(member, renderId, [...ancestors, renderId]);
    }

    [...new Set(nodes.map((n) => n['unique-id']))]
      .filter((id) => !plan.parentsOf.has(id))
      .forEach((id) => addNode(id));
    const diagramEdges: DiagramEdge[] = withBackwardEdges([...relationshipEdges, ...plan.fallbackEdges], twoWayIds);
    const renderEdges = expandEdgesToInstances(diagramEdges, instancesOf, ancestorsOf);
    return { calmIdOf, layoutNodes, labelOf, depthOf, diagramEdges, renderEdges, ancestorsOf };
  }

  let drawn = draw(plan);
  // Each copy of a node also gets the node's edges
  if (drawn.renderEdges.length - drawn.diagramEdges.length > MAX_COPIES) {
    plan = planContainment(relationships, knownNodeIds, { sharedMembers: false });
    copiesLimited = true;
    drawn = draw(plan);
  }
  if (copiesLimited) {
    console.warn('The diagram is too large to draw a node in each of its containers. Each node is drawn in one container only.');
  }
  const { calmIdOf, layoutNodes, labelOf, depthOf, renderEdges, ancestorsOf } = drawn;

  // ELK used to refuse an edge to a node that is not in the architecture, which failed the docs build. Keep that.
  const layoutIds = new Set(layoutNodes.map((n) => n.id));
  for (const e of renderEdges) {
    const missing = [e.source, e.target].find((id) => !layoutIds.has(id));
    if (missing) throw new Error(`Relationship "${e.relationshipId}" refers to "${calmIdOf.get(missing) ?? missing}", which is not a node in the architecture.`);
  }

  const { boxes, routes } = await layoutGraph(layoutNodes, renderEdges, {
    elk: new ELK(),
    padding: CONTAINER_PADDING,
    direction,
    spacing: SPACING,
  });

  // Build lookup maps
  const nodeTypeMap = new Map<string, string>();
  const nodeDescMap = new Map<string, string>();
  for (const n of nodes) {
    nodeTypeMap.set(n['unique-id'], n['node-type']);
    nodeDescMap.set(n['unique-id'], n.description ?? '');
  }

  const relTypeMap = new Map<string, string>();
  const relIdByRenderId = new Map<string, string>();
  const backwardRenderIds = new Set<string>();
  for (const e of renderEdges) {
    relTypeMap.set(e.id, e.variant);
    relIdByRenderId.set(e.id, e.relationshipId);
    if (e.backward) backwardRenderIds.add(e.id);
  }

  const containerIds = new Set(layoutNodes.map((n) => n.parentId).filter((id): id is string => id !== undefined));
  const placed = layoutNodes.map((n) => ({
    id: n.id,
    ...boxes.get(n.id)!,
    label: labelOf.get(n.id) ?? n.id,
    depth: depthOf.get(n.id) ?? 0,
    isContainer: containerIds.has(n.id),
  }));

  const linePoints = new Map<string, Point[]>([...routes].map(([id, route]) => [id, route.points]));

  // The layout routes no loop. Draw each as a loop out of the right side of its card, the next one wider.
  const loopsAt = new Map<string, number>();
  const loopAreas: Shape[] = [];
  for (const e of renderEdges.filter((edge) => edge.source === edge.target)) {
    const b = boxes.get(e.source)!;
    const k = loopsAt.get(e.source) ?? 0;
    loopsAt.set(e.source, k + 1);
    const [right, out, top, bottom] = [b.x + b.width, b.x + b.width + 16 + 14 * k, b.y + b.height * 0.3, b.y + b.height * 0.7];
    linePoints.set(e.id, [{ x: right, y: top }, { x: out, y: top }, { x: out, y: bottom }, { x: right, y: bottom }]);
    loopAreas.push({ id: `${e.id}\u0000loop`, x: right, y: top, width: out - right, height: bottom - top });
  }

  // The layout routes no edge between a container and a node in it. Route each from the middle of the container's
  // label strip to the node, around the other cards, so that the two lines of a two-way flow and the lines to the
  // nodes of one container each get a route of their own.
  const outerOf = (e: { source: string; target: string }) =>
    (ancestorsOf.get(e.target) ?? []).includes(e.source) ? e.source : (ancestorsOf.get(e.source) ?? []).includes(e.target) ? e.target : undefined;
  const nested = renderEdges.filter((e) => !linePoints.has(e.id) && outerOf(e));
  if (nested.length > 0) {
    const label = (id: string) => `${id}\u0000label`;
    const outers = new Set(nested.map((e) => outerOf(e)!));
    const shapes: Shape[] = [
      ...layoutNodes.map((n) => ({ id: n.id, ...boxes.get(n.id)!, kind: containerIds.has(n.id) ? 'cluster' as const : 'obstacle' as const })),
      ...loopAreas,
      ...[...outers].map((id) => {
        const o = boxes.get(id)!;
        return { id: label(id), x: o.x + 1, y: o.y + 1, width: o.width - 2, height: LABEL_STRIP - 1 };
      }),
    ];
    const connectors: Connector[] = nested.map((e) => {
      const outer = outerOf(e)!;
      return { id: e.id, source: { shape: label(outer), sides: ['bottom'] }, target: { shape: outer === e.source ? e.target : e.source } };
    });
    const nestedRoutes = routeConnectors(shapes, connectors, ROUTER_OPTIONS).routes;
    for (const e of nested) {
      const outer = outerOf(e)!;
      const o = boxes.get(outer)!;
      const i = boxes.get(outer === e.source ? e.target : e.source)!;
      const x = i.x + i.width / 2;
      const points = nestedRoutes.get(e.id) ?? [{ x, y: o.y + LABEL_STRIP }, { x, y: i.y }];
      linePoints.set(e.id, outer === e.source ? points : [...points].reverse());
    }
  }

  // Compute canvas dimensions from top-level placed nodes
  // A routed line can run outside the boxes, also left of or above them, so the canvas holds every point.
  const PADDING = 40;
  const MARGIN = 12;
  const allPoints = [...linePoints.values()].flat();
  const minX = Math.min(0, ...allPoints.map((p) => p.x - MARGIN));
  const minY = Math.min(0, ...allPoints.map((p) => p.y - MARGIN));
  const svgWidth = Math.max(400, ...placed.map((p) => p.x + p.width + PADDING), ...allPoints.map((p) => p.x + PADDING)) - minX;
  const svgHeight = Math.max(200, ...placed.map((p) => p.y + p.height + PADDING), ...allPoints.map((p) => p.y + PADDING)) - minY;

  const bgColor = theme === 'dark' ? '#1e1e1e' : 'transparent';

  // Build SVG
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${svgWidth}" height="${svgHeight}" viewBox="${minX} ${minY} ${svgWidth} ${svgHeight}" style="background:${bgColor}">`,
  ];

  // CSS custom properties for theming
  const edgeColor = theme === 'dark' ? '#aaa' : '#555';
  parts.push(
    `<style>`,
    `.calm-node { transition: opacity 0.15s; }`,
    `.calm-node:hover { opacity: 0.85; }`,
    `</style>`,
  );

  // Arrow markers
  parts.push(renderEdgeMarkers(idPrefix));

  // Resolve active flow (if any) and build edge layout map for overlay
  const activeFlow = flowId
    ? (arch.flows ?? []).find((f) => f['unique-id'] === flowId) ?? null
    : null;

  const activeFlowEdgeIds = new Set<string>(
    activeFlow ? activeFlow.transitions.map((t) => t['relationship-unique-id']) : []
  );

  // For a relationship drawn as two lines, the directions in which the active flow uses it
  const activeDirections = new Map<string, Set<boolean>>();
  for (const t of activeFlow?.transitions ?? []) {
    const id = t['relationship-unique-id'];
    activeDirections.set(id, (activeDirections.get(id) ?? new Set()).add(t.direction === 'destination-to-source'));
  }

  const activeFlowNodeIds = activeFlow
    ? getFlowNodeIds(arch, activeFlow)
    : new Set<string>();

  // Edge layouts grouped by source relationship id, so the flow overlay can
  // animate every render edge a fanned-out relationship expands into.
  const edgeLayoutsByRelationship = new Map<string, EdgeLayout[]>();

  // Draw container boxes first, outermost (lowest depth) first, so children paint on top
  for (const p of placed.filter((n) => n.isContainer).sort((a, b) => a.depth - b.depth)) {
    const calmId = calmIdOf.get(p.id) ?? p.id;
    const nodeType = nodeTypeMap.get(calmId) ?? 'system';
    const description = nodeDescMap.get(calmId) ?? '';
    const nodeOpacity =
      activeFlow && activeFlowNodeIds.size > 0 && !activeFlowNodeIds.has(calmId) ? '0.3' : '1';
    const containerSvg = renderContainerSvg({
      id: p.id,
      calmId,
      x: p.x,
      y: p.y,
      width: p.width,
      height: p.height,
      name: p.label,
      nodeType,
      description,
      theme,
    });
    parts.push(nodeOpacity !== '1' ? `<g opacity="${nodeOpacity}">${containerSvg}</g>` : containerSvg);
  }

  // Draw edges above container boxes, below leaf nodes
  for (const edge of renderEdges) {
    {
      const points = linePoints.get(edge.id) ?? [];
      if (points.length >= 2) {
        // Store layout for flow overlay before rendering edge
        const relationshipId = relIdByRenderId.get(edge.id) ?? edge.id;
        const layouts = edgeLayoutsByRelationship.get(relationshipId) ?? [];
        const backward = backwardRenderIds.has(edge.id);
        layouts.push({ id: edge.id, points, backward });
        edgeLayoutsByRelationship.set(relationshipId, layouts);

        const relType = relTypeMap.get(edge.id);
        // Flows reference the relationship's unique-id — match on that, not the
        // render id, so fan-out edges (`uid__N`) dim and animate correctly.
        // Of the two lines of a two-way relationship, dim the one whose direction the active flow does not use
        const unusedLine = twoWayIds.has(relationshipId) && activeDirections.get(relationshipId)?.has(backward) === false;
        const edgeOpacity = unusedLine ? '0.3' : applyFlowDimming(relationshipId, activeFlowEdgeIds, true);
        const edgeSvg = renderEdgeSvg({
          id: edge.id,
          points,
          relationshipType: relType,
          backward,
        }, idPrefix)
          .replace('stroke="#555"', `stroke="${edgeColor}"`)
          .replace('stroke="#888"', `stroke="${edgeColor}"`);

        // Wrap in opacity group when flow is active
        if (activeFlow) {
          parts.push(`<g opacity="${edgeOpacity}">${edgeSvg}</g>`);
        } else {
          parts.push(edgeSvg);
        }
      }
    }
  }

  // Draw leaf nodes on top of containers and edges
  for (const p of placed.filter((n) => !n.isContainer)) {
    const calmId = calmIdOf.get(p.id) ?? p.id;
    const nodeType = nodeTypeMap.get(calmId) ?? 'system';
    const description = nodeDescMap.get(calmId) ?? '';

    // Dim nodes not connected to the active flow
    const nodeOpacity =
      activeFlow && activeFlowNodeIds.size > 0 && !activeFlowNodeIds.has(calmId)
        ? '0.3'
        : '1';

    const nodeSvg = renderNodeSvg({
      id: p.id,
      calmId,
      x: p.x,
      y: p.y,
      width: p.width,
      height: p.height,
      name: p.label,
      nodeType,
      description,
    });

    if (activeFlow && nodeOpacity !== '1') {
      parts.push(`<g opacity="${nodeOpacity}">${nodeSvg}</g>`);
    } else {
      parts.push(nodeSvg);
    }
  }

  // Append flow overlay ABOVE edges and nodes so animated dots are not dimmed
  if (activeFlow) {
    parts.push(renderFlowOverlay(activeFlow, edgeLayoutsByRelationship, idPrefix));
  }

  parts.push('</svg>');
  return parts.join('\n');
}
