import React from 'react';
import { theme } from '../theme-colors';
import { useCanvasStore } from '../../stores/canvas-store';

/** The counts for a node. The messages show when the pointer is on a count. */
export function ValidationBadge({ nodeId }: { nodeId: string }) {
    // An id such as `constructor` must not read an object's prototype.
    const problems = useCanvasStore((state) =>
        state.problems && Object.prototype.hasOwnProperty.call(state.problems.nodes, nodeId)
            ? state.problems.nodes[nodeId]
            : undefined);
    if (!problems) return null;
    const { errors, warnings } = problems;

    return (
        <div style={badgeContainer}>
            {errors.length > 0 && (
                <span style={{ ...badge, background: theme.errorBg, color: theme.errorFg }} title={errors.join('\n')}>
                    {errors.length}
                </span>
            )}
            {warnings.length > 0 && (
                <span style={{ ...badge, background: theme.warningBg, color: theme.warningFg }} title={warnings.join('\n')}>
                    {warnings.length}
                </span>
            )}
        </div>
    );
}

const badgeContainer: React.CSSProperties = {
    position: 'absolute', top: '-6px', right: '-4px',
    display: 'flex', gap: '2px', zIndex: 10,
};

const badge: React.CSSProperties = {
    fontSize: '8px', fontWeight: 700, minWidth: '14px', height: '14px',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    borderRadius: '7px', padding: '0 3px',
};
