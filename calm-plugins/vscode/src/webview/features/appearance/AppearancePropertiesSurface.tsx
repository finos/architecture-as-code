import React from 'react';
import type { CanvasFeatureRuntime } from '../types';
import { NodeAppearance } from './NodeAppearance';
import { defaultNodeColours } from '../../canvas/node-colours';
import { getNodeStyleOverride } from '../../utils/standard-node-style';

export function AppearancePropertiesSurface({ runtime }: { runtime: CanvasFeatureRuntime }) {
    const node = runtime.selectedNode;
    if (!node) return null;
    const data = node.data as Record<string, unknown>;

    return (
        <NodeAppearance
            key={`${node.id}-appearance`}
            style={getNodeStyleOverride(data)}
            defaults={defaultNodeColours(node.type)}
            onUpdate={(style) => {
                const metadata = { ...((data.metadata as Record<string, unknown>) ?? {}) };
                if (style) {
                    metadata['standard-node-style'] = style;
                } else {
                    delete metadata['standard-node-style'];
                }
                runtime.updateNode(node.id, 'metadata', metadata);
            }}
            readonly={runtime.readonlyMode}
        />
    );
}
