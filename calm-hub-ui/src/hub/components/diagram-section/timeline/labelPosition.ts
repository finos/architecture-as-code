/** Label box width; labels are clamped to the track so this can never leave the card (#2728). */
export const LABEL_WIDTH = 120;

/**
 * Centres a label on its dot, but keeps the label's left edge within [0, trackWidth - LABEL_WIDTH],
 * so a label near either edge is not cut by the card's overflow-hidden (#2728).
 */
export function clampedLabelLeft(dotPct: number): string {
    return `clamp(0px, calc(${dotPct}% - ${LABEL_WIDTH / 2}px), calc(100% - ${LABEL_WIDTH}px))`;
}
