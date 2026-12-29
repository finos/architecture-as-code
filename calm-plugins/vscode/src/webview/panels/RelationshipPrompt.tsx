import React, { useEffect, useState } from 'react';
import type { CombineCandidate } from '../transforms/relationship-type';

/**
 * `join`: a new `interacts` line can join a relationship of its actor.
 * `offer`: a new `connects` line to an actor can be an `interacts`.
 * `change`: a change to `interacts` needs an answer first.
 */
export type PromptKind = 'join' | 'offer' | 'change';

export interface PromptChoice {
    swap: boolean;
    joinRelId?: string;
}

interface RelationshipPromptProps {
    kind: PromptKind;
    /** The target of the line, when it is an actor and the source is not. */
    actor?: string;
    sourceInterfaces: string[];
    destinationInterfaces: string[];
    candidates: (swap: boolean) => CombineCandidate[];
    onCancel: () => void;
    onConfirm: (choice: PromptChoice) => void;
}

const TITLES: Record<PromptKind, string> = {
    join: 'Combine relationships?',
    offer: 'Make this an interacts relationship?',
    change: 'Change to interacts',
};

export function RelationshipPrompt({ kind, actor, sourceInterfaces, destinationInterfaces, candidates, onCancel, onConfirm }: RelationshipPromptProps) {
    const [swapChosen, setSwapChosen] = useState(true);
    const [joinRelId, setJoinRelId] = useState('');
    const swap = actor !== undefined && swapChosen;
    const options = candidates(swap);
    const chosen = options.find((o) => o.relId === joinRelId);
    const hasInterfaces = sourceInterfaces.length > 0 || destinationInterfaces.length > 0;

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onCancel]);

    return (
        <div style={overlayStyle} role="dialog" aria-label={TITLES[kind]}>
            <div style={modalStyle}>
                <h3 style={{ margin: '0 0 8px', fontSize: '14px' }}>{TITLES[kind]}</h3>
                {hasInterfaces && (
                    <div>
                        <p style={textStyle}>An interacts relationship cannot hold interfaces. These are removed from the relationship:</p>
                        {sourceInterfaces.length > 0 && <p style={textStyle}>Source: {sourceInterfaces.join(', ')}</p>}
                        {destinationInterfaces.length > 0 && <p style={textStyle}>Destination: {destinationInterfaces.join(', ')}</p>}
                    </div>
                )}
                {actor !== undefined && (kind === 'offer'
                    ? <p style={textStyle}>{actor} is an actor. The ends are swapped, so that {actor} is the actor.</p>
                    : (
                        <label style={choiceStyle}>
                            <input type="checkbox" checked={swapChosen} onChange={(e) => setSwapChosen(e.target.checked)} />
                            Swap the ends, so that {actor} is the actor
                        </label>
                    ))}
                {options.length > 0 && (
                    <fieldset style={{ border: 'none', padding: 0, margin: '8px 0' }}>
                        <legend style={textStyle}>This actor already has an interacts relationship.</legend>
                        {[{ relId: '', label: '' }, ...options].map((o) => (
                            <label key={o.relId} style={choiceStyle}>
                                <input type="radio" name="join" checked={(chosen?.relId ?? '') === o.relId} onChange={() => setJoinRelId(o.relId)} />
                                {o.relId ? `Add to ${o.label}` : 'Keep separate'}
                            </label>
                        ))}
                        {chosen && chosen.lost.length > 0 && (
                            <p style={textStyle}>The values of {chosen.label} are kept. This line loses its {chosen.lost.join(', ')}.</p>
                        )}
                    </fieldset>
                )}
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '12px' }}>
                    <button onClick={onCancel} style={buttonStyle}>{kind === 'offer' ? 'Keep connects' : 'Cancel'}</button>
                    <button onClick={() => onConfirm({ swap, joinRelId: chosen?.relId })} style={primaryStyle}>
                        {kind === 'join' ? 'OK' : kind === 'offer' ? 'Make interacts' : hasInterfaces ? 'Remove and change' : 'Change'}
                    </button>
                </div>
            </div>
        </div>
    );
}

export const overlayStyle: React.CSSProperties = { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 };
export const modalStyle: React.CSSProperties = { width: '380px', maxWidth: '90vw', padding: '16px', color: 'var(--calm-fg)', background: 'var(--calm-bg)', border: '1px solid var(--calm-border-heavy)', borderRadius: '8px', boxShadow: '0 8px 32px rgba(0,0,0,0.3)' };
export const textStyle: React.CSSProperties = { fontSize: '12px', margin: '0 0 6px' };
const choiceStyle: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', marginBottom: '4px' };
export const buttonStyle: React.CSSProperties = { fontSize: '12px', padding: '6px 14px', cursor: 'pointer', background: 'var(--calm-bg-secondary)', color: 'var(--calm-fg)', border: '1px solid var(--calm-border)', borderRadius: '4px' };
export const primaryStyle: React.CSSProperties = { ...buttonStyle, fontWeight: 600, background: 'var(--vscode-button-background, #0e639c)', color: 'var(--vscode-button-foreground, #fff)', border: 'none' };
