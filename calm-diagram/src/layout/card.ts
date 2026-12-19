// SPDX-License-Identifier: Apache-2.0

/** The card that CALM Hub and the docs draw for a node, in px at text scale 1. */
export const CARD = {
  width: 220,
  padding: 16,
  /** Both borders, 2px each. */
  border: 4,
  text: 14,
  typeText: 12,
  icon: 16,
  /** Between the icon and the name. */
  gap: 8,
  lineHeight: 1.5,
} as const;

/**
 * The lines a label wraps to in `room` px: at spaces, and a word too long for a line is broken where it reaches the
 * end. `measure` gives the width of a text, which only the caller knows, as it knows the font.
 */
export function labelLines(text: string, room: number, measure: (text: string) => number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const candidate = line ? `${line} ${word}` : word;
    if (measure(candidate) <= room) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    line = '';
    for (const char of word) {
      if (line && measure(line + char) > room) {
        lines.push(line);
        line = '';
      }
      line += char;
    }
  }
  return [...lines, line];
}

/** A width for text in a sans-serif font, a little wide, for where nothing can measure it, as in Node. */
export function estimateTextWidth(text: string, size: number): number {
  return text.length * size * 0.6;
}
