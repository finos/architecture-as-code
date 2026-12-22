// SPDX-FileCopyrightText: 2024 CalmStudio contributors - see NOTICE file
//
// SPDX-License-Identifier: Apache-2.0

import { nodeTypeStyle } from '../packs/index.js';
import { CARD, estimateTextWidth, fitText, labelLines } from '../layout/index.js';

export type Theme = 'light' | 'dark';

// CALM Hub's light and dark theme colours, so that a card looks the same in both tools.
const PALETTE = {
  light: { card: '#ffffff', text: '#1e293b', muted: '#64748b', group: '#f8fafc', groupBorder: '#cbd5e1', background: 'transparent' },
  dark: { card: '#1e293b', text: '#e2e8f0', muted: '#94a3b8', group: '#1e293b', groupBorder: '#475569', background: '#0f172a' },
};

export function themeColors(theme: Theme) {
  return PALETTE[theme];
}

const FONT = 'ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
const NAME_ROOM = CARD.width - 2 * CARD.padding - CARD.border - CARD.icon - CARD.gap;
const LINE = CARD.text * CARD.lineHeight;
const TYPE_LINE = CARD.typeText * CARD.lineHeight;

/** The lines of a node's name on its card. */
export function nameLines(name: string): string[] {
  return labelLines(name, NAME_ROOM, (text) => estimateTextWidth(text, CARD.text));
}

/** The node type on one line, cut to fit. The full type is in the node's tooltip and in the title. */
function typeLine(nodeType: string, room: number, size: number = CARD.typeText): string {
  return fitText(nodeType, room, (text) => estimateTextWidth(text, size));
}

/** The size of a node's card: CALM Hub's, with the name and the node type under it. */
export function cardSize(name: string): { width: number; height: number } {
  return { width: CARD.width, height: 2 * CARD.padding + CARD.border + nameLines(name).length * LINE + TYPE_LINE + CARD.bottomGap };
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** The pack icon at `size` px, its top left at (x, y), in `color`. */
function iconSvg(icon: string, x: number, y: number, size: number, color: string): string {
  return icon.replace(/<svg([^>]*?)\swidth="[^"]*"\s+height="[^"]*"/, `<svg$1 x="${x}" y="${y}" width="${size}" height="${size}" style="color:${color}"`);
}

export interface RenderNodeInput {
  id: string;
  /** CALM unique-id, when `id` is the render id of a copy of a node drawn in several containers. */
  calmId?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  name: string;
  nodeType: string;
  description?: string;
  theme: Theme;
}

/**
 * A node as CALM Hub draws it: a card with a border in the colour of its type, the type's icon before the name, and
 * the node type under the name. data-node-id and data-description are for the tooltips.
 */
export function renderNodeSvg(node: RenderNodeInput): string {
  const { x, y, width, height, name, nodeType, description, theme } = node;
  const style = nodeTypeStyle(nodeType);
  const colors = themeColors(theme);
  const inner = CARD.border / 2;
  const textX = x + inner + CARD.padding + CARD.icon + CARD.gap;
  const top = y + inner + CARD.padding;
  return [
    `<g class="calm-node" data-node-id="${escapeXml(node.calmId ?? node.id)}" data-description="${escapeXml(description ?? '')}" style="cursor:pointer">`,
    `<rect x="${x + 1}" y="${y + 1}" width="${width - 2}" height="${height - 2}" rx="12" ry="12" fill="${colors.card}" stroke="${style.color}" stroke-width="2"/>`,
    iconSvg(style.icon, x + inner + CARD.padding, top + (LINE - CARD.icon) / 2, CARD.icon, style.color),
    ...nameLines(name).map((line, i) =>
      `<text x="${textX}" y="${top + i * LINE + LINE / 2}" dominant-baseline="central" font-family="${FONT}" font-size="${CARD.text}" font-weight="600" fill="${colors.text}">${escapeXml(line)}</text>`),
    `<text x="${textX}" y="${y + height - inner - CARD.padding - CARD.bottomGap - TYPE_LINE / 2}" dominant-baseline="central" font-family="${FONT}" font-size="${CARD.typeText}" fill="${colors.muted}"><title>${escapeXml(nodeType)}</title>${escapeXml(typeLine(nodeType, NAME_ROOM))}</text>`,
    `</g>`,
  ].join('\n');
}

export interface RenderContainerInput {
  id: string;
  /** CALM unique-id, when `id` is the render id of a copy of a node drawn in several containers. */
  calmId?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  name: string;
  nodeType: string;
  description: string;
  theme: Theme;
}

/**
 * A container (composed-of, deployed-in) as CALM Hub draws it, with its icon, name and node type at the top left. Its
 * members are drawn on top. data-container-id marks it as a container for tests and styling.
 */
export function renderContainerSvg(input: RenderContainerInput): string {
  const { id, calmId, x, y, width, height, name, nodeType, description, theme } = input;
  const style = nodeTypeStyle(nodeType);
  const colors = themeColors(theme);
  const bounds = `${x},${y},${width},${height}`;
  const room = Math.max(0, width - 38 - 12);
  return [
    `<g class="calm-container" data-container-id="${escapeXml(id)}" data-node-id="${escapeXml(calmId ?? id)}" data-description="${escapeXml(description)}" data-bounds="${bounds}">`,
    `  <rect x="${x}" y="${y}" width="${width}" height="${height}" rx="12" fill="${colors.group}" stroke="${colors.groupBorder}" stroke-width="1.5" stroke-dasharray="6 4"/>`,
    `  ${iconSvg(style.icon, x + 14, y + 12, CARD.icon, style.color)}`,
    `  <text x="${x + 38}" y="${y + 20}" dominant-baseline="central" font-family="${FONT}" font-size="${CARD.text}" font-weight="600" fill="${colors.text}"><title>${escapeXml(name)}</title>${escapeXml(fitText(name, room, (text) => estimateTextWidth(text, CARD.text)))}</text>`,
    `  <text x="${x + 38}" y="${y + 36}" dominant-baseline="central" font-family="${FONT}" font-size="${CARD.typeText - 1}" fill="${colors.muted}"><title>${escapeXml(nodeType)}</title>${escapeXml(typeLine(nodeType, room, CARD.typeText - 1))}</text>`,
    `</g>`,
  ].join('\n');
}
