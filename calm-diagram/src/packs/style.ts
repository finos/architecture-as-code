// SPDX-License-Identifier: Apache-2.0

import { corePack } from './definitions/core.js';
import { resolvePackNode } from './registry.js';
import type { NodeTypeEntry } from './types.js';

/** How a node of one type is drawn, in every tool. */
export interface NodeTypeStyle {
  /** The colour of the card's border and icon. */
  color: string;
  /** Inline SVG that draws with `currentColor`. */
  icon: string;
  label: string;
  /** False for a type that no pack defines, which gets the fallback style. */
  known: boolean;
}

const FALLBACK_COLOR = '#64748b';

// Types that CALM Hub drew in their own colour before it used the packs. They are not CALM core node types, so they
// stay out of the core pack and the VS Code palette.
const OTHER_TYPES: NodeTypeEntry[] = [
  {
    typeId: 'interface',
    label: 'Interface',
    icon: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="6" cy="12" r="3"/><circle cx="18" cy="12" r="3"/><path d="M9 12h6" stroke-linecap="round"/></svg>`,
    color: { bg: '#fdf4ff', border: '#d946ef', stroke: '#d946ef' },
  },
  {
    typeId: 'external-service',
    label: 'External Service',
    icon: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="11" cy="13" r="8"/><path d="M3 13h16M11 5c2.5 2.5 2.5 13.5 0 16M11 5c-2.5 2.5-2.5 13.5 0 16" stroke-linecap="round"/><path d="M16 3h5v5M21 3l-6 6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    color: { bg: '#fdf2f8', border: '#ec4899', stroke: '#ec4899' },
  },
];

const ALIASES: Record<string, string> = { datastore: 'database', 'data-store': 'database' };

const byType = new Map([...corePack.nodes, ...OTHER_TYPES].map((entry) => [entry.typeId, entry]));
const fallbackIcon = byType.get('system')!.icon;

/**
 * The icon, colour and label of a node type: a core type from the core pack, a colon-prefixed type such as
 * `aws:lambda` from its pack, which must be registered (`initAllPacks`), and any other type a grey fallback.
 */
export function nodeTypeStyle(nodeType: string): NodeTypeStyle {
  const type = nodeType.toLowerCase();
  const entry = byType.get(ALIASES[type] ?? type) ?? resolvePackNode(nodeType);
  if (!entry) return { color: FALLBACK_COLOR, icon: fallbackIcon, label: nodeType, known: false };
  return { color: entry.color.border, icon: entry.icon, label: entry.label, known: true };
}
