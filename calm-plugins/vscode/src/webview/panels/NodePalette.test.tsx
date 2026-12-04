// @vitest-environment jsdom
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StandardsControlsPaletteView } from '../features/standards-controls/StandardsControlsPaletteSurface';

const standard = (hubId: string, path: string) => ({
    id: 'api',
    name: 'Api',
    behaviour: 'create-node',
    nodeType: 'service',
    namespace: 'finos',
    sha: 'sha',
    hubId,
    tags: { path },
});

describe('StandardsControlsPaletteView', () => {
    it('shows same-stem Hub standards with their folder paths', () => {
        const html = renderToStaticMarkup(<StandardsControlsPaletteView standardNodes={[
            standard('standards/api', 'standards'),
            standard('standards/team/api', 'standards/team'),
        ]} hubLoading={false} searchQuery="" />);

        expect(html).toContain('Api (standards)');
        expect(html).toContain('Api (standards/team)');
    });
});
