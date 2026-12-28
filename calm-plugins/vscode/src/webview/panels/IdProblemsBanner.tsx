import React from 'react';
import { useCanvasStore } from '../stores/canvas-store';

const SHOWN = 3;

/** Why the canvas is read-only, and the way out of it. */
export function IdProblemsBanner({ onAddIds }: { onAddIds: () => void }) {
    const problems = useCanvasStore((state) => state.idProblems);
    const drillReadonly = useCanvasStore((state) => state.drillReadonly);
    if (!problems || drillReadonly) return null;
    const { missing, invalid } = problems;
    return (
        <div role="alert" style={{ display: 'flex', gap: '8px', justifyContent: 'center', alignItems: 'center', background: 'var(--vscode-editorWarning-foreground, #fbbf24)', color: 'var(--calm-bg)', padding: '4px 12px', fontSize: '11px' }}>
            <strong>Read only.</strong>
            {missing > 0 && <span>{missing === 1 ? '1 item has no unique-id.' : `${missing} items have no unique-id.`}</span>}
            {invalid.length > 0 && (
                <span>
                    Correct these duplicate or invalid unique-ids in the text editor: {invalid.slice(0, SHOWN).join(', ')}
                    {invalid.length > SHOWN ? ` and ${invalid.length - SHOWN} more` : ''}. The diagram can be incomplete.
                </span>
            )}
            {missing > 0 && <button type="button" onClick={onAddIds}>Add IDs</button>}
        </div>
    );
}
