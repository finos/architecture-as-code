import React from 'react';
import { useCanvasStore } from '../stores/canvas-store';
import { requestValidation } from '../stores/sync-bridge';
import { theme } from './theme-colors';

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

/** The totals of the Problems panel, so that a problem with no node still shows on the canvas. */
export function ProblemSummary() {
    const errors = useCanvasStore((state) => state.problems.errors);
    const warnings = useCanvasStore((state) => state.problems.warnings);
    if (errors === 0 && warnings === 0) return null;

    return (
        <button type="button" onClick={requestValidation} style={summaryStyle} title="Open the Problems panel">
            {errors > 0 && <span style={{ ...pill, background: theme.errorBg, color: theme.errorFg }}>{count(errors, 'error')}</span>}
            {warnings > 0 && <span style={{ ...pill, background: theme.warningBg, color: theme.warningFg }}>{count(warnings, 'warning')}</span>}
        </button>
    );
}

const summaryStyle: React.CSSProperties = { display: 'flex', gap: '4px', padding: 0, border: 'none', background: 'transparent', cursor: 'pointer' };
const pill: React.CSSProperties = { fontSize: '11px', fontWeight: 600, padding: '2px 8px', borderRadius: '10px' };
