// SPDX-FileCopyrightText: 2024 CalmStudio contributors - see NOTICE file
//
// SPDX-License-Identifier: Apache-2.0

import { getReferencedNodeIds } from '../helpers.js';
import type { CalmArchitecture, CalmFlow, CalmRelationship } from '../types.js';

// ---------------------------------------------------------------------------
// Internal types
// ---------------------------------------------------------------------------

export interface EdgeLayout {
  id: string;
  points: Array<{ x: number; y: number }>;
  /** The second line of a relationship that a flow uses in both directions. It carries the destination-to-source steps. */
  backward?: boolean;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Render flow overlay SVG elements (animated dots + sequence badges) for a given flow.
 * Returns SVG string to be appended AFTER edge and node layers so animated dots are
 * always on top and not subject to edge/node dimming.
 *
 * A relationship that fans out to multiple render edges (multi-node interacts /
 * composed-of / deployed-in) contributes one animated dot per edge, but a single
 * sequence badge (placed on its first edge).
 *
 * A destination-to-source step uses the backward line of its relationship when it
 * has one. Each badge sits along the length of its line, spaced evenly when the
 * line carries more than one step, so that no badge covers another.
 *
 * @param flow - The active CalmFlow to render
 * @param edgeLayoutsByRelationship - Map from relationship-unique-id to the EdgeLayouts
 *   of every render edge expanded from that relationship
 * @param idPrefix - Prefix for the path ids, unique to this diagram on the page
 * @returns SVG group string containing animated dots and sequence badge circles
 */
export function renderFlowOverlay(
  flow: CalmFlow,
  edgeLayoutsByRelationship: Map<string, EdgeLayout[]>,
  idPrefix = 'calm'
): string {
  const parts: string[] = ['<g class="flow-overlay">'];
  const badges: string[] = [];
  // Ids are numbered, so that no text from the architecture reaches an id or href.
  let pathIndex = 0;

  const linesFor = (transition: CalmFlow['transitions'][number]): EdgeLayout[] => {
    const layouts = (edgeLayoutsByRelationship.get(transition['relationship-unique-id']) ?? []).filter(
      (l) => l.points.length >= 2
    );
    const backward = transition.direction === 'destination-to-source' && layouts.some((l) => l.backward);
    return layouts.filter((l) => !!l.backward === backward);
  };

  // The steps whose badges share a line, in sequence order
  const stepsOnLine = new Map<EdgeLayout, Array<CalmFlow['transitions'][number]>>();
  for (const transition of flow.transitions) {
    const line = linesFor(transition)[0];
    if (line === undefined) continue;
    stepsOnLine.set(line, [...(stepsOnLine.get(line) ?? []), transition]);
  }
  for (const steps of stepsOnLine.values()) {
    steps.sort((a, b) => a['sequence-number'] - b['sequence-number']);
  }

  for (const transition of flow.transitions) {
    const layouts = linesFor(transition);
    const badgeEdge = layouts[0];
    if (badgeEdge === undefined) continue;

    const direction = transition.direction ?? 'source-to-destination';
    const keyPoints = direction === 'destination-to-source' ? '1;0' : '0;1';

    for (const edge of layouts) {
      const pathId = escapeAttr(`${idPrefix}-flow-path-${pathIndex++}`);

      // Build SVG path from edge points (M x,y L x,y L x,y ...)
      const pathD = edge.points
        .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x},${p.y}`)
        .join(' ');

      // Hidden path for animateMotion reference
      parts.push(
        `<path id="${pathId}" d="${pathD}" fill="none" stroke="none"/>`
      );

      // Animated dot travelling along the edge path
      parts.push(
        `<circle r="5" fill="#3b82f6" stroke="#fff" stroke-width="1.5">`,
        `  <animateMotion dur="1.8s" repeatCount="indefinite" keyPoints="${keyPoints}" keyTimes="0;1" calcMode="linear">`,
        `    <mpath href="#${pathId}"/>`,
        `  </animateMotion>`,
        `</circle>`
      );
    }

    // One sequence badge per transition, on the first edge of its line. The two lines of a two-way relationship can
    // run close together, so their badges move apart along them, half a gap each.
    const steps = stepsOnLine.get(badgeEdge) ?? [transition];
    const twoWay = (edgeLayoutsByRelationship.get(transition['relationship-unique-id']) ?? []).some((l) => l.backward);
    const { x: midX, y: midY } = badgePoint(
      badgeEdge.points,
      steps.indexOf(transition),
      steps.length,
      direction === 'destination-to-source',
      twoWay ? (badgeEdge.backward ? 1 : -1) * MIN_BADGE_GAP / 2 : 0
    );

    badges.push(
      `<g class="flow-badge" data-description="${escapeAttr(transition.description)}">`,
      `  <circle cx="${midX}" cy="${midY}" r="10" fill="#3b82f6"/>`,
      `  <text x="${midX}" y="${midY}" fill="white" font-size="9" font-weight="bold" text-anchor="middle" dominant-baseline="central">${escapeAttr(String(transition['sequence-number']))}</text>`,
      `  <title>${escapeAttr(transition.description)}</title>`,
      `</g>`
    );
  }

  // Badges go above every dot, so that a dot of a later step does not cover a number
  parts.push(...badges, '</g>');
  return parts.join('\n');
}

/** Centre to centre, a little more than the diameter of a badge. */
const MIN_BADGE_GAP = 22;

/**
 * The centre of badge `index` of `count` on a line. The badges spread evenly along
 * the line, at least MIN_BADGE_GAP apart, in the order the line's arrow meets them,
 * around a point `shift` from the middle towards the end of the line.
 */
function badgePoint(
  points: Array<{ x: number; y: number }>,
  index: number,
  count: number,
  reverse: boolean,
  shift = 0
): { x: number; y: number } {
  const length = points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y), 0);
  if (length === 0) return points[0]!;
  const gap = Math.max(length / (count + 1), MIN_BADGE_GAP);
  const fraction = Math.min(1, Math.max(0, (length / 2 + (index - (count - 1) / 2) * gap) / length));
  const { x, y } = alongPath(points, Math.min(1, Math.max(0, (reverse ? 1 - fraction : fraction) + shift / length)));
  return { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 };
}

/**
 * The relationships that a flow uses in both directions. Each gets a second line,
 * so that the steps of each direction have their own line, as in CALM Hub.
 */
export function twoWayRelationshipIds(flows: CalmFlow[]): Set<string> {
  const directions = new Map<string, Set<string>>();
  for (const flow of flows) {
    for (const transition of flow.transitions ?? []) {
      const id = transition['relationship-unique-id'];
      directions.set(id, (directions.get(id) ?? new Set()).add(transition.direction ?? 'source-to-destination'));
    }
  }
  return new Set([...directions].filter(([, seen]) => seen.size > 1).map(([id]) => id));
}

/** The point at a fraction of the length of a polyline. */
export function alongPath(points: Array<{ x: number; y: number }>, fraction: number): { x: number; y: number } {
  const lengths = points.slice(1).map((point, i) => Math.hypot(point.x - points[i]!.x, point.y - points[i]!.y));
  let rest = lengths.reduce((sum, length) => sum + length, 0) * fraction;
  for (let i = 0; i < lengths.length; i++) {
    const length = lengths[i]!;
    if (rest <= length && length > 0) {
      const t = rest / length;
      const [from, to] = [points[i]!, points[i + 1]!];
      return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
    }
    rest -= length;
  }
  return points[points.length - 1]!;
}

/**
 * Returns opacity value ("1" or "0.3") for an edge or node based on whether it is
 * part of the active flow. When no flow is active (empty set), all elements are full opacity.
 *
 * @param elementId - The unique-id of the edge or node
 * @param activeFlowEdgeIds - Set of relationship-unique-ids that belong to the active flow
 * @param isEdge - true for edges (can be dimmed), false for nodes (always full opacity)
 * @returns opacity string suitable for SVG opacity attribute
 */
export function applyFlowDimming(
  elementId: string,
  activeFlowEdgeIds: Set<string>,
  isEdge: boolean
): string {
  if (activeFlowEdgeIds.size === 0) return '1';
  if (isEdge) {
    return activeFlowEdgeIds.has(elementId) ? '1' : '0.3';
  }
  // Nodes are always rendered at full opacity; callers can apply node-level dimming
  // independently via getFlowNodeIds if desired.
  return '1';
}

/**
 * Determine which node IDs are connected by at least one flow transition edge.
 * Useful for node-level dimming: nodes NOT in this set can be dimmed.
 *
 * @param arch - The CALM architecture (used for relationship source/destination lookup)
 * @param flow - The active flow
 * @returns Set of node unique-ids that are endpoints of flow transition edges
 */
export function getFlowNodeIds(
  arch: CalmArchitecture,
  flow: CalmFlow
): Set<string> {
  const nodeIds = new Set<string>();
  const flowEdgeIds = new Set(flow.transitions.map((t) => t['relationship-unique-id']));
  for (const rel of arch.relationships ?? []) {
    if (flowEdgeIds.has(rel['unique-id'])) {
      for (const nodeId of getReferencedNodeIdsWithFlatFallback(rel)) {
        nodeIds.add(nodeId);
      }
    }
  }
  return nodeIds;
}

/**
 * Resolve the node ids referenced by a relationship, supporting both the
 * canonical nested `relationship-type` object and the legacy flat
 * CalmStudio shape (`relationship-type` as a string plus sibling
 * `source`/`destination` strings) as a fallback.
 */
function getReferencedNodeIdsWithFlatFallback(rel: CalmRelationship): string[] {
  const raw = rel as unknown as Record<string, unknown>;
  if (typeof raw['relationship-type'] === 'string') {
    const out: string[] = [];
    if (typeof raw.source === 'string') out.push(raw.source);
    if (typeof raw.destination === 'string') out.push(raw.destination);
    return out;
  }
  return getReferencedNodeIds(rel);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function escapeAttr(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
