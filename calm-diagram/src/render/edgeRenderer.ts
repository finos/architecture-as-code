// SPDX-FileCopyrightText: 2024 CalmStudio contributors - see NOTICE file
//
// SPDX-License-Identifier: Apache-2.0

import { escapeAttr } from './flowOverlay.js';

// ---------------------------------------------------------------------------
// Edge stroke styles per CALM relationship type
// ---------------------------------------------------------------------------

const RELATIONSHIP_DASH: Record<string, string> = {
  connects: 'none',
  interacts: '6,3',
  'deployed-in': '2,3',
  'composed-of': '8,2,2,2',
  options: '4,4,1,4',
};

const DEFAULT_DASH = 'none';

/** The colour of the backward line of a two-way flow, as in CALM Hub. */
const BACKWARD_COLOR = '#a855f7';

/**
 * Returns SVG <defs> containing arrow markers for each relationship type.
 * @param idPrefix - Prefix for the marker ids, unique to this diagram on the page
 */
export function renderEdgeMarkers(idPrefix = 'calm'): string {
  const prefix = escapeAttr(idPrefix);
  return [
    '<defs>',
    // Single reusable arrow marker
    `<marker id="${prefix}-arrow" markerWidth="10" markerHeight="10" refX="9" refY="5" orient="auto-start-reverse">`,
    '  <path d="M 0 0 L 10 5 L 0 10 z" fill="#555"/>',
    '</marker>',
    // Dashed edge marker (same shape, different color for interacts)
    `<marker id="${prefix}-arrow-dashed" markerWidth="10" markerHeight="10" refX="9" refY="5" orient="auto-start-reverse">`,
    '  <path d="M 0 0 L 10 5 L 0 10 z" fill="#888"/>',
    '</marker>',
    `<marker id="${prefix}-arrow-backward" markerWidth="10" markerHeight="10" refX="9" refY="5" orient="auto-start-reverse">`,
    `  <path d="M 0 0 L 10 5 L 0 10 z" fill="${BACKWARD_COLOR}"/>`,
    '</marker>',
    '</defs>',
  ].join('\n');
}

export interface EdgePoint {
  x: number;
  y: number;
}

export interface RenderEdgeInput {
  id: string;
  points: EdgePoint[];
  relationshipType?: string | undefined;
  /** The backward line of a two-way flow: dashed, with its arrow at the source. */
  backward?: boolean | undefined;
}

/**
 * Build SVG for a single edge: polyline with arrow marker.
 * Stroke style varies by relationship type.
 */
export function renderEdgeSvg(edge: RenderEdgeInput, idPrefix = 'calm'): string {
  if (edge.points.length < 2) return '';

  const pointsStr = edge.points.map((p) => `${p.x},${p.y}`).join(' ');

  if (edge.backward) {
    const markerId = escapeAttr(`${idPrefix}-arrow-backward`);
    return `<polyline points="${pointsStr}" fill="none" stroke="${BACKWARD_COLOR}" stroke-width="1.5" stroke-dasharray="6,3" marker-start="url(#${markerId})"/>`;
  }

  const relType = edge.relationshipType ?? 'connects';
  const dashArray = RELATIONSHIP_DASH[relType] ?? DEFAULT_DASH;
  const strokeColor = relType === 'interacts' ? '#888' : '#555';
  const markerId = escapeAttr(`${idPrefix}-${relType === 'interacts' ? 'arrow-dashed' : 'arrow'}`);

  const dashAttr = dashArray !== 'none' ? ` stroke-dasharray="${dashArray}"` : '';

  return `<polyline points="${pointsStr}" fill="none" stroke="${strokeColor}" stroke-width="1.5"${dashAttr} marker-end="url(#${markerId})"/>`;
}
