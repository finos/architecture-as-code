import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Edge } from 'reactflow';
import { describe, expect, it } from 'vitest';
import { EdgeProperties } from './EdgeProperties';

const edge = (id: string, source: string, target: string, data: Record<string, unknown> = {}): Edge =>
    ({ id, source, target, data: { calmVariant: 'connects', calmRelId: id, ...data } });

describe('EdgeProperties', () => {
    const render = (e: Edge) => renderToStaticMarkup(<EdgeProperties edge={e} />);

    it('offers each direction that one relationship can have', () => {
        const values = [...render(edge('r1', 'a', 'b')).matchAll(/value="(source-to-target|target-to-source|bidirectional|none)"/g)];
        expect(values.map((match) => match[1])).toEqual(['source-to-target', 'target-to-source', 'none']);
    });

    it('shows a relationship whose protocol is not text', () => {
        expect(render(edge('r1', 'a', 'b', { protocol: { toString: null } }))).toContain('Protocol');
    });

    it('offers no type that the canvas writes invalidly', () => {
        const html = render(edge('r1', 'a', 'b'));
        expect(html).not.toContain('value="options"');
        expect(html).not.toContain('value="deployed-in"');
        expect(html).not.toContain('value="composed-of"');
        expect(html).not.toContain('Custom...');
    });

    it('keeps an existing type that it does not offer', () => {
        expect(render(edge('r1', 'a', 'b', { calmVariant: 'bespoke' }))).toContain('value="bespoke"');
    });
});
