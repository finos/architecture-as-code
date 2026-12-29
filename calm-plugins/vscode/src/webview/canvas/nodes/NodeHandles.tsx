import React from 'react';
import { Handle, Position } from 'reactflow';

/** Each is a `source`, so that a line can start at any of them and goes the way it was drawn. */
export function NodeHandles() {
    return (
        <>
            <Handle type="source" position={Position.Top} id="top" />
            <Handle type="source" position={Position.Bottom} id="bottom" />
            <Handle type="source" position={Position.Left} id="left" />
            <Handle type="source" position={Position.Right} id="right" />
        </>
    );
}
