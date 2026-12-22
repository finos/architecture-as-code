import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ValidationBadge } from './ValidationBadge';
import { ProblemSummary } from '../ProblemSummary';

const state = vi.hoisted(() => ({
    problems: { nodes: { api: { errors: ['First', 'Second'], warnings: ['Third'] } }, errors: 3, warnings: 1 },
}));
vi.mock('../../stores/canvas-store', () => ({
    useCanvasStore: (select: (value: typeof state) => unknown) => select(state),
}));
vi.mock('../../stores/sync-bridge', () => ({ requestValidation: vi.fn() }));

describe('problems on the canvas', () => {
    it('shows the counts of a node, with its messages', () => {
        const html = renderToStaticMarkup(<ValidationBadge nodeId="api" />);

        expect(html).toContain('title="First\nSecond"');
        expect(html).toContain('title="Third"');
        expect(renderToStaticMarkup(<ValidationBadge nodeId="db" />)).toBe('');
        expect(renderToStaticMarkup(<ValidationBadge nodeId="constructor" />)).toBe('');
    });

    it('shows the totals of the document', () => {
        const html = renderToStaticMarkup(<ProblemSummary />);

        expect(html).toContain('3 errors');
        expect(html).toContain('1 warning<');
    });
});
