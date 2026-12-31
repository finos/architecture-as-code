// @vitest-environment jsdom
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { StandardsControlsPaletteView } from './StandardsControlsPaletteSurface';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('a drag from the palette', () => {
    it('carries the source of each entry, so that two of one file name differ', () => {
        const host = document.body.appendChild(document.createElement('div'));
        const root = createRoot(host);
        act(() => root.render(
            <StandardsControlsPaletteView
                standardNodes={[
                    { id: 'api', name: 'Local api', controls: {} },
                    { id: 'api', name: 'Hub api', controls: {}, namespace: 'team-a', hubId: '1' },
                ]}
                hubLoading={false}
                searchQuery="api"
            />,
        ));

        const sources = [...host.querySelectorAll('[draggable="true"]')].map((item) => {
            const sent: Record<string, string> = {};
            const drag = new Event('dragstart', { bubbles: true });
            Object.assign(drag, { dataTransfer: { setData: (type: string, value: string) => { sent[type] = value; } } });
            act(() => { item.dispatchEvent(drag); });
            return JSON.parse(sent['application/standard-node-source']!);
        });

        expect(sources).toEqual([{}, { namespace: 'team-a', hubId: '1' }]);
        act(() => root.unmount());
        host.remove();
    });
});
