import React, { useEffect } from 'react';
import type { FlowChange } from '../transforms/remove-references';
import { buttonStyle, modalStyle, overlayStyle, primaryStyle, textStyle } from './RelationshipPrompt';

interface DeleteFlowsPromptProps {
    flows: FlowChange[];
    onCancel: () => void;
    onConfirm: () => void;
}

/** Asks before a delete takes steps out of flows. The canvas does not show flows, so the user cannot see them. */
export function DeleteFlowsPrompt({ flows, onCancel, onConfirm }: DeleteFlowsPromptProps) {
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onCancel]);

    return (
        // `nokey`: Delete and Backspace in here are not for the canvas
        <div style={overlayStyle} className="nokey" role="alertdialog" aria-label="Delete flow steps?">
            <div style={modalStyle}>
                <h3 style={{ margin: '0 0 8px', fontSize: '14px' }}>Delete flow steps?</h3>
                <p style={textStyle}>Flows use what you are deleting. Their steps that use it are removed too.</p>
                <ul style={{ ...textStyle, paddingLeft: '18px' }}>
                    {flows.map((flow, i) => <li key={i}>{flow.name}{flow.removed && ' (no step is left, so the flow is removed)'}</li>)}
                </ul>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '12px' }}>
                    {/* The focus starts here, so that a stray Enter deletes nothing */}
                    <button autoFocus onClick={onCancel} style={buttonStyle}>Cancel</button>
                    <button onClick={onConfirm} style={primaryStyle}>Delete</button>
                </div>
            </div>
        </div>
    );
}
