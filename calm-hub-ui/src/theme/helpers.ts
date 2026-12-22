/**
 * Helper functions for accessing theme colors
 */

import { initAllPacks, nodeTypeStyle } from '@finos/calm-diagram/packs';
import { colors } from './colors.js';

// The node packs give each node type its icon and colour, in CALM Hub as in the docs diagrams.
initAllPacks();

/**
 * Get the color for a specific node type, from the node packs.
 */
export function getNodeTypeColor(nodeType: string): string {
    return nodeTypeStyle(nodeType).color;
}

/**
 * Get the color for a risk level
 */
export function getRiskLevelColor(riskLevel: string): string {
    const level = riskLevel.toLowerCase();
    return (
        colors.risk[level as keyof typeof colors.risk] || colors.text.secondary
    );
}

/**
 * Get the color for an ADR status
 */
export function getAdrStatusColor(status: string): string {
    const normalizedStatus = status.toLowerCase();
    return (
        colors.adrStatus[normalizedStatus as keyof typeof colors.adrStatus] ||
        colors.border.dark
    );
}
