import React from 'react';
import { useCanvasStore } from '../stores/canvas-store';
import { COMPLEX_HINT } from '../transforms/value-text';
import { SyncedInput } from './SyncedField';

/** A number as JSON writes it. `Number()` alone also takes `0x10`, `1.` and a blank. */
const NUMBER = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/;

const numberOf = (text: string) => (NUMBER.test(text) && Number.isFinite(Number(text)) ? Number(text) : undefined);

interface ValueFieldProps {
    value: unknown;
    readOnly: boolean;
    onChange: (value: unknown) => void;
    style: React.CSSProperties;
}

/** A field for one value of the file, which writes back the type that the value has. */
export function ValueField({ value, readOnly, onChange, style }: ValueFieldProps) {
    if (typeof value === 'boolean') {
        return (
            <select value={String(value)} disabled={readOnly} onChange={(e) => onChange(e.target.value === 'true')} style={style}>
                <option value="true">true</option>
                <option value="false">false</option>
            </select>
        );
    }
    if (value === null) {
        return <input type="text" value="null" readOnly title={COMPLEX_HINT} style={style} />;
    }
    if (typeof value === 'number') {
        // On blur: while it is typed, the text can be a number that the user does not mean.
        // Not `type="number"`, which changes the value when the pointer scrolls over it.
        return (
            <SyncedInput key="number" type="text" inputMode="decimal" value={value} readOnly={readOnly} style={style}
                onBlur={(e) => {
                    const next = numberOf(e.target.value);
                    if (readOnly || next === value) return;
                    if (next === undefined) useCanvasStore.setState({ rejectedEdit: [`"${e.target.value}" is not a number`] });
                    else onChange(next);
                    e.target.value = String(next ?? value);
                }} />
        );
    }
    return <SyncedInput key="text" type="text" value={value} readOnly={readOnly} style={style} onChange={(e) => onChange(e.target.value)} />;
}
