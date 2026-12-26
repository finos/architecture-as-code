import React from 'react';
import { useCanvasStore } from '../stores/canvas-store';

const SHOWN = 3;

export function RejectedEditNotice() {
    const errors = useCanvasStore((state) => state.rejectedEdit);
    const layoutNotSaved = useCanvasStore((state) => state.layoutNotSaved);
    if (!errors && !layoutNotSaved) return null;
    return (
        <div role="alert" style={{ display: 'flex', gap: '8px', justifyContent: 'center', background: 'var(--vscode-editorWarning-foreground, #fbbf24)', color: 'var(--calm-bg)', padding: '4px 12px', fontSize: '11px' }}>
            {errors ? (
                <span>
                    <strong>Change not made.</strong> The document would fail the CALM schema: {errors.slice(0, SHOWN).join('; ')}
                    {errors.length > SHOWN ? ` and ${errors.length - SHOWN} more` : ''}
                </span>
            ) : (
                <span><strong>Layout not saved.</strong> The schema or pattern of this document may not allow it.</span>
            )}
            <button type="button" onClick={() => useCanvasStore.setState({ rejectedEdit: null, layoutNotSaved: false })} style={{ border: 'none', background: 'transparent', color: 'inherit', cursor: 'pointer' }} title="Dismiss">&times;</button>
        </div>
    );
}
