import React from 'react';
import { internalsSymbol, useStore, type Node, type ReactFlowState } from 'reactflow';

/** `canvas.css` clips each line with the clip path of this id. */
const CLIP_ID = 'calm-handle-holes';

/** Everything, less a circle at each connection point of a container. In the coordinates of the canvas. */
export function holesPath(nodes: Iterable<Node>): string {
    let path = 'M-1000000,-1000000H1000000V1000000H-1000000Z';
    for (const node of nodes) {
        if (node.type !== 'container') continue;
        // React Flow sets both when it has measured the node
        const bounds = (node as Node & { [internalsSymbol]?: { handleBounds?: Record<string, { x: number; y: number; width: number; height: number }[] | null> } })[internalsSymbol]?.handleBounds;
        const at = node.positionAbsolute;
        if (!bounds || !at) continue;
        for (const handle of [...(bounds['source'] ?? []), ...(bounds['target'] ?? [])]) {
            const r = handle.width / 2;
            path += `M${at.x + handle.x},${at.y + handle.y + r}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0Z`;
        }
    }
    return path;
}

const selectPath = (state: ReactFlowState) => holesPath(state.nodeInternals.values());

/**
 * Lines are drawn above containers (`utils/stacking.ts`). This leaves them out at each connection point
 * of a container, so that a new connection can start there.
 */
export function ContainerHandleHoles() {
    const path = useStore(selectPath);
    return (
        <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden>
            <clipPath id={CLIP_ID} clipPathUnits="userSpaceOnUse">
                <path d={path} clipRule="evenodd" />
            </clipPath>
        </svg>
    );
}
