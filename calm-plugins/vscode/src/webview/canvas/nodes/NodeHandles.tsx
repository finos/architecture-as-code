import React from 'react';
import { Handle, Position } from 'reactflow';
import { HANDLES } from '../../utils/line-ends';

/** Each is a `source`, so that a line can start at any of them and goes the way it was drawn. */
export function NodeHandles() {
    return (
        <>
            <Handle type="source" position={Position.Top} id={HANDLES.top} />
            <Handle type="source" position={Position.Bottom} id={HANDLES.bottom} />
            <Handle type="source" position={Position.Left} id={HANDLES.left} />
            <Handle type="source" position={Position.Right} id={HANDLES.right} />
        </>
    );
}
