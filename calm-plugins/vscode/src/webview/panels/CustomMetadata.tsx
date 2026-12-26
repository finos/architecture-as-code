import React, { useLayoutEffect, useRef } from 'react';
import { SyncedInput } from './SyncedField';
import { STANDARD_IDENTITY_METADATA_KEY } from '../../extension/services/standard-identity';
import { delayEdit } from '../utils/delayed-edits';

const INTERNAL_KEYS = new Set([
    'source-standard-node',
    'standard-node-type',
    'standard-node-behaviour',
    'standard-node-style',
    '_style',
    STANDARD_IDENTITY_METADATA_KEY,
]);

// Outside the component, as the lint rule takes a clock read in it for one during render
const newKey = () => `custom-${Date.now()}`;

interface CustomMetadataProps {
    metadata: Record<string, string>;
    onUpdate: (metadata: Record<string, string>) => void;
    readonly?: boolean;
}

export function CustomMetadata({ metadata = {}, onUpdate, readonly = false }: CustomMetadataProps) {
    const timers = useRef<Record<string, () => void>>({});
    // A delayed edit adds to the metadata as it is then, so that it keeps an edit made before it
    const latest = useRef(metadata);
    useLayoutEffect(() => { latest.current = metadata; });
    const update = (next: Record<string, string>) => {
        latest.current = next;
        onUpdate(next);
    };
    const filtered = Object.entries(metadata).filter(([k]) => !INTERNAL_KEYS.has(k));

    const handleValueChange = (key: string, value: string) => {
        timers.current[key]?.();
        timers.current[key] = delayEdit(() => {
            if (key in latest.current) update({ ...latest.current, [key]: value });
        }, 300);
    };

    const handleDelete = (key: string) => {
        const updated = { ...latest.current };
        delete updated[key];
        update(updated);
    };

    const handleAdd = () => {
        const key = newKey();
        update({ ...latest.current, [key]: '' });
    };

    if (filtered.length === 0 && readonly) return null;

    return (
        <div style={sectionStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '8px' }}>
                <span style={labelStyle}>Metadata</span>
                {filtered.length > 0 && <span style={badgeStyle}>{filtered.length}</span>}
            </div>

            {filtered.map(([key, value]) => (
                <div key={key} style={{ display: 'flex', gap: '4px', alignItems: 'center', marginBottom: '4px' }}>
                    <SyncedInput style={{ ...inputStyle, flex: '0 0 80px', fontSize: '10px' }} type="text" value={key} readOnly={readonly}
                        onBlur={(e) => {
                            if (e.target.value !== key) {
                                const updated = { ...latest.current };
                                delete updated[key];
                                updated[e.target.value] = value;
                                update(updated);
                            }
                        }} />
                    <SyncedInput style={{ ...inputStyle, flex: 1, fontSize: '10px' }} type="text" value={value} readOnly={readonly}
                        onChange={(e) => handleValueChange(key, e.target.value)} />
                    {!readonly && <button onClick={() => handleDelete(key)} style={deleteBtnStyle}>&times;</button>}
                </div>
            ))}

            {!readonly && <button onClick={handleAdd} style={addBtnStyle}>+ Add Field</button>}
        </div>
    );
}

const sectionStyle: React.CSSProperties = { padding: '10px 14px', borderTop: '1px solid var(--calm-border)' };
const labelStyle: React.CSSProperties = { fontSize: '10px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.3px', color: 'var(--calm-fg-muted)' };
const badgeStyle: React.CSSProperties = { minWidth: '18px', height: '18px', padding: '0 5px', borderRadius: '9px', fontSize: '10px', fontWeight: 600, background: 'var(--calm-badge-bg)', color: 'var(--calm-badge-fg)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' };
const inputStyle: React.CSSProperties = { padding: '4px 6px', fontSize: '11px', color: 'var(--calm-fg)', background: 'var(--calm-bg-input)', border: '1px solid var(--calm-border-input)', borderRadius: '3px', outline: 'none' };
const deleteBtnStyle: React.CSSProperties = { width: '20px', height: '20px', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--calm-fg-muted)', fontSize: '14px' };
const addBtnStyle: React.CSSProperties = { fontSize: '10px', fontWeight: 500, color: 'var(--calm-link)', background: 'none', border: 'none', cursor: 'pointer', padding: '2px 0' };
