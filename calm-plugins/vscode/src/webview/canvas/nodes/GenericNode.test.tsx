import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { GenericNode } from './GenericNode';

// What the store holds for the node: what was measured, and the style, which has the size that the user set
let stored: { width: number; height: number; style?: Record<string, unknown> } = { width: 40, height: 40 };
vi.mock('reactflow', () => ({
    useStore: (selector: (state: unknown) => unknown) => selector({
        nodeInternals: new Map([['actor-1', stored]]),
    }),
    Handle: ({ type, position, id }: { type: string; position: string; id?: string }) => (
        React.createElement('mock-handle', { 'data-type': type, 'data-position': position, 'data-id': id ?? '' })
    ),
    NodeResizer: ({ isVisible, minWidth, minHeight }: { isVisible: boolean; minWidth: number; minHeight: number }) => (
        React.createElement('mock-node-resizer', {
            'data-visible': String(isVisible),
            'data-min-width': String(minWidth),
            'data-min-height': String(minHeight),
        })
    ),
    Position: {
        Top: 'top',
        Bottom: 'bottom',
        Left: 'left',
        Right: 'right',
    },
}));

const render = () => renderToStaticMarkup(
    <GenericNode
        {...({
            id: 'actor-1',
            selected: false,
            dragging: false,
            zIndex: 0,
            data: { calmType: 'actor', label: 'Actor', description: 'User-facing actor' },
            type: 'actor',
            isConnectable: true,
        } as any)}
    />
);

describe('GenericNode', () => {
    it('preserves the current generic node resize bounds', () => {
        stored = { width: 40, height: 40 };
        const html = render();

        expect(html).toContain('data-visible="false"');
        expect(html).toContain('data-min-width="40"');
        expect(html).toContain('data-min-height="40"');
    });

    it('shows the label of a node with no size of its own, even when it is measured small', () => {
        stored = { width: 40, height: 40 };

        expect(render()).toContain('>Actor</span>');
    });

    it('shows only the icon of a node that the user made small', () => {
        stored = { width: 40, height: 40, style: { width: 40, height: 40 } };

        expect(render()).not.toContain('>Actor</span>');
    });

    it('shows the label of a node that the user made large, and reads a size in pixels', () => {
        stored = { width: 200, height: 80, style: { width: '200px', height: 80 } };

        expect(render()).toContain('>Actor</span>');
    });
});