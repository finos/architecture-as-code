import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { NodeProps } from 'reactflow';
import { describe, expect, it, vi } from 'vitest';
import { ContainerNode } from './ContainerNode';

const child = { id: 'app', parentId: 'cluster', position: { x: 300, y: 200 }, width: 100, height: 50 };

vi.mock('reactflow', () => ({
    Handle: () => null,
    Position: {},
    NodeResizer: ({ minWidth, minHeight }: { minWidth: number; minHeight: number }) => <i>{`min ${minWidth}x${minHeight}`}</i>,
    useStore: (selector: (s: unknown) => unknown) =>
        selector({ transform: [0, 0, 1], nodeInternals: new Map([[child.id, child]]) }),
}));

describe('ContainerNode', () => {
    it('renders a container that has a child, and keeps it large enough for the child', () => {
        const props = { id: 'cluster', data: { label: 'Cluster' }, selected: true } as unknown as NodeProps;

        const html = renderToStaticMarkup(<ContainerNode {...props} />);

        expect(html).toContain('Cluster');
        expect(html).toContain('min 400x250');
    });
});
