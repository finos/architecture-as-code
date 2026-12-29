import React, { useState } from 'react';

/** The value that a new field starts with, which is what gives it its type. */
const INITIAL = { text: '', number: 0, boolean: false };

interface AddFieldProps {
    label: string;
    onAdd: (value: unknown) => void;
    buttonStyle: React.CSSProperties;
}

export function AddField({ label, onAdd, buttonStyle }: AddFieldProps) {
    const [type, setType] = useState<keyof typeof INITIAL>('text');
    return (
        <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
            <select aria-label="Type of the new field" value={type} onChange={(e) => setType(e.target.value as keyof typeof INITIAL)} style={selectStyle}>
                <option value="text">Text</option>
                <option value="number">Number</option>
                <option value="boolean">True/false</option>
            </select>
            <button type="button" onClick={() => onAdd(INITIAL[type])} style={buttonStyle}>{label}</button>
        </div>
    );
}

const selectStyle: React.CSSProperties = { fontSize: '10px', color: 'var(--calm-fg)', background: 'var(--calm-bg-input)', border: '1px solid var(--calm-border-input)', borderRadius: '3px' };
