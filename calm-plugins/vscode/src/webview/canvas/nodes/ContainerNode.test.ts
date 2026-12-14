import { describe, expect, it } from 'vitest';
import { containerBorderWidth, containerMinSize, containerRoleStyle } from './ContainerNode';

describe('containerMinSize', () => {
    it('keeps the default minimum for an empty container', () => {
        expect(containerMinSize([])).toEqual({ minWidth: 180, minHeight: 120 });
    });

    it('keeps the default minimum when the children fit inside it', () => {
        expect(containerMinSize([{ position: { x: 10, y: 40 }, width: 100, height: 50 }])).toEqual({ minWidth: 180, minHeight: 120 });
    });

    it('grows to the right and bottom edges of the farthest children', () => {
        const children = [
            { position: { x: 50, y: 80 }, width: 160, height: 60 },
            { position: { x: 300, y: 80 }, width: 160, height: 60 },
            { position: { x: 50, y: 200 }, width: 160, height: 90 },
        ];
        expect(containerMinSize(children)).toEqual({ minWidth: 460, minHeight: 290 });
    });

    it('uses the position of a child that has not been measured yet', () => {
        expect(containerMinSize([{ position: { x: 250, y: 150 } }])).toEqual({ minWidth: 250, minHeight: 150 });
        expect(containerMinSize([{ position: { x: 250, y: 150 }, width: null, height: null }])).toEqual({ minWidth: 250, minHeight: 150 });
    });
});

describe('containerBorderWidth', () => {
    it('keeps the base width at normal zoom and when zoomed in', () => {
        expect(containerBorderWidth(1.5, 1)).toBe('1.5px');
        expect(containerBorderWidth(1.5, 2)).toBe('1.5px');
        expect(containerBorderWidth(3, 0.5)).toBe('3px');
    });

    it('keeps at least one screen pixel when zoomed out', () => {
        expect(containerBorderWidth(1.5, 0.5)).toBe('2px');
        expect(containerBorderWidth(1.5, 0.25)).toBe('4px');
    });

    it('keeps the base width for a zoom it cannot use', () => {
        expect(containerBorderWidth(1.5, 0)).toBe('1.5px');
    });
});

describe('containerRoleStyle', () => {
    it('sets the border colour and style for every role, so deselecting keeps the border', () => {
        for (const role of ['default', 'region-primary', 'region-secondary', 'cluster', 'az', 'solution', 'unknown']) {
            const style = containerRoleStyle(role);
            expect(style.borderColor, role).toBeTruthy();
            expect(style.borderStyle, role).toBeTruthy();
        }
    });
});
