import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ValidationBadge } from './ValidationBadge';
import { ProblemSummary } from '../ProblemSummary';

const found = {
    nodes: { api: { errors: ['First', 'Second'], warnings: ['Third'] } },
    errors: 3,
    warnings: 1,
    checked: { nodes: 2, controls: 1 },
};
const state = vi.hoisted(() => ({ problems: null as unknown }));
vi.mock('../../stores/canvas-store', () => ({
    useCanvasStore: (select: (value: typeof state) => unknown) => select(state),
}));
vi.mock('../../stores/sync-bridge', () => ({ showProblems: vi.fn() }));

describe('problems on the canvas', () => {
    beforeEach(() => {
        state.problems = found;
    });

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
        expect(html).not.toContain('Valid');
    });

    it('says that a checked document with no problems is valid', () => {
        state.problems = { ...found, nodes: {}, errors: 0, warnings: 0 };

        const html = renderToStaticMarkup(<ProblemSummary />);

        expect(html).toContain('✓ Valid');
        expect(html).toContain('Checked 2 nodes and 1 control.');
    });

    it('shows nothing before a document is checked', () => {
        state.problems = null;

        expect(renderToStaticMarkup(<ProblemSummary />)).toBe('');
        expect(renderToStaticMarkup(<ValidationBadge nodeId="api" />)).toBe('');
    });
});
