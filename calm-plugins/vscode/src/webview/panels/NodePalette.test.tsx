// @vitest-environment jsdom
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { NodePalette } from './NodePalette';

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

describe('NodePalette', () => {
    it('shows same-stem Hub standards with their folder paths', () => {
        const html = renderToStaticMarkup(<NodePalette standardNodes={[
            standard('standards/api', 'standards'),
            standard('standards/team/api', 'standards/team'),
        ]} />);

        expect(html).toContain('Api (standards)');
        expect(html).toContain('Api (standards/team)');
    });
});
