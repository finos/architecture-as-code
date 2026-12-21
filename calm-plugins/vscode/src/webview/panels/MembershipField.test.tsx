import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Node } from 'reactflow';
import { describe, expect, it, vi } from 'vitest';
import { MembershipField } from './MembershipField';

const node = (id: string, data: Record<string, unknown> = {}, parentId?: string): Node =>
    ({ id, position: { x: 0, y: 0 }, parentId, data: { calmId: id, label: id, ...data } });

describe('MembershipField', () => {
    const render = (child: Node) => renderToStaticMarkup(
        <MembershipField node={child} nodes={[node('cluster'), child]} readonly={false} onChange={vi.fn()} />);

    it('shows the type of the node in its container', () => {
        const html = render(node('a', { memberships: { cluster: 'composed-of' } }, 'cluster'));
        expect(html).toContain('In cluster');
        expect(html).toMatch(/value="composed-of" selected/);
        expect(html).not.toContain('value="both"');
    });

    it('shows that the file lists the node with both types', () => {
        expect(render(node('a', { memberships: { cluster: 'both' } }, 'cluster'))).toMatch(/value="both" disabled="" selected/);
    });

    it('is not shown for a node in no container', () => {
        expect(render(node('a'))).toBe('');
    });

    it('names a container whose label is not text by its id', () => {
        const container = node('cluster', { label: { toString: null } });
        const child = node('a', {}, 'cluster');

        const html = renderToStaticMarkup(<MembershipField node={child} nodes={[container, child]} readonly={false} onChange={vi.fn()} />);

        expect(html).toContain('In cluster');
    });
});
