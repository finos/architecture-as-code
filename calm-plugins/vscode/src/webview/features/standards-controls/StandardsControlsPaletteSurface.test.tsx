import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StandardsControlsPaletteView } from './StandardsControlsPaletteSurface';

describe('StandardsControlsPaletteSurface', () => {
    it('renders feature-owned local and Hub assets', () => {
        const html = renderToStaticMarkup(
            <StandardsControlsPaletteView
                standardNodes={[
                { id: 'local', name: 'Service', nodeType: 'service' },
                { id: 'remote', name: 'Gateway', nodeType: 'service', namespace: 'fae-calm' },
                ]}
                hubLoading={false}
                searchQuery=""
            />,
        );

        expect(html).toContain('NODES (1)');
        expect(html).toContain('Fae Calm — Node Standards (1)');
        expect(html).toContain('Gateway');
    });

    it('shows Hub loading inside the feature palette', () => {
        const html = renderToStaticMarkup(
            <StandardsControlsPaletteView standardNodes={[]} hubLoading searchQuery="" />,
        );

        expect(html).toContain('Loading node Standards from Hub...');
        expect(html).not.toContain('No node Standards found.');
    });

    it('marks a node whose file takes the place of another', () => {
        const html = renderToStaticMarkup(
            <StandardsControlsPaletteView
                standardNodes={[{ id: 'a', name: 'A', controls: {}, hides: ['standard-nodes/a.calm.json'] }]}
                hubLoading={false}
                searchQuery="a"
            />,
        );

        expect(html).toContain('A ⚠');
        expect(html).toContain('Other files of this name are not used: standard-nodes/a.calm.json');
    });

    it('guides users when the workspace and Hub have no node assets', () => {
        const html = renderToStaticMarkup(
            <StandardsControlsPaletteView standardNodes={[]} hubLoading={false} searchQuery="" />,
        );

        expect(html).toContain('No node Standards found.');
        expect(html).toContain('standards/');
        expect(html).toContain('.json');
    });

    it('does not show the empty state while searching', () => {
        const html = renderToStaticMarkup(
            <StandardsControlsPaletteView standardNodes={[]} hubLoading={false} searchQuery="missing" />,
        );

        expect(html).not.toContain('No node Standards found.');
    });
});