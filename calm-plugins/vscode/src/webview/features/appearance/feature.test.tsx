import { describe, expect, it, vi } from 'vitest';
import type { Node } from 'reactflow';
import { AppearancePropertiesSurface } from './AppearancePropertiesSurface';
import { appearanceFeature } from './feature';
import { NodeAppearance } from './NodeAppearance';
import { resolveEnabledFeatures } from '../registry';
import type { CanvasFeatureRuntime } from '../types';

function runtimeFor(node: Node | null, readonlyMode = false) {
    const updateNode = vi.fn();
    const runtime = { selectedNode: node, readonlyMode, updateNode } as unknown as CanvasFeatureRuntime;
    return { runtime, updateNode };
}

function renderedAppearance(runtime: CanvasFeatureRuntime) {
    const element = AppearancePropertiesSurface({ runtime });
    expect(element?.type).toBe(NodeAppearance);
    return element!.props as React.ComponentProps<typeof NodeAppearance>;
}

const node = (metadata?: Record<string, unknown>): Node => ({
    id: 'n1',
    type: 'service',
    position: { x: 0, y: 0 },
    data: { calmId: 'n1', metadata },
});

describe('appearance feature', () => {
    it('is enabled by default and can be switched off with enabledFeatures', () => {
        expect(resolveEnabledFeatures(undefined, [appearanceFeature]).has('appearance')).toBe(true);
        expect(resolveEnabledFeatures([], [appearanceFeature]).has('appearance')).toBe(false);
    });

    it('shows nothing when no node is selected', () => {
        expect(AppearancePropertiesSurface({ runtime: runtimeFor(null).runtime })).toBeNull();
    });

    it('passes the saved style of the selected node to the editor', () => {
        const { runtime } = runtimeFor(node({ 'standard-node-style': { background: '#112233' } }));
        expect(renderedAppearance(runtime).style).toEqual({ background: '#112233' });
    });

    it('saves a new style in the node metadata and keeps the other keys', () => {
        const { runtime, updateNode } = runtimeFor(node({ owner: 'team' }));
        renderedAppearance(runtime).onUpdate({ background: '#abcdef' });
        expect(updateNode).toHaveBeenCalledWith('n1', 'metadata', {
            owner: 'team',
            'standard-node-style': { background: '#abcdef' },
        });
    });

    it('removes the style key when the editor resets it', () => {
        const { runtime, updateNode } = runtimeFor(node({ owner: 'team', 'standard-node-style': { background: '#abcdef' } }));
        renderedAppearance(runtime).onUpdate(undefined);
        expect(updateNode).toHaveBeenCalledWith('n1', 'metadata', { owner: 'team' });
    });

    it('is read-only when the canvas is read-only', () => {
        expect(renderedAppearance(runtimeFor(node(), true).runtime).readonly).toBe(true);
    });
});
