import { describe, expect, it } from 'vitest';
import { clampedLabelLeft, LABEL_WIDTH } from './labelPosition.js';

// jsdom cannot parse a clamp() that holds calc() with a percentage, so it drops the value from the
// inline style. The label position is therefore tested here, not through the rendered TimelineBar.
describe('clampedLabelLeft', () => {
    it('clamps a label from its own dot position, not only at the first and last dot', () => {
        // Dot 1 of 12 sits at 1/11 of the track: near enough to the edge that a centred label overflows.
        expect(clampedLabelLeft(100 / 11)).toBe('clamp(0px, calc(9.090909090909092% - 60px), calc(100% - 120px))');
    });

    it('keeps the label left edge between 0 and the track width less the label width', () => {
        expect(LABEL_WIDTH).toBe(120);
        expect(clampedLabelLeft(0)).toBe('clamp(0px, calc(0% - 60px), calc(100% - 120px))');
        expect(clampedLabelLeft(100)).toBe('clamp(0px, calc(100% - 60px), calc(100% - 120px))');
    });
});
