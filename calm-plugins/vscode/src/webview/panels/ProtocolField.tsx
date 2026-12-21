import React from 'react';

interface ProtocolFieldProps {
    value: string;
    /** The values that the release allows, empty for any value, undefined when it has no protocol. */
    values: string[] | undefined;
    release: string;
    relationshipType: string;
    readonly: boolean;
    onChange: (value: string) => void;
    style: React.CSSProperties;
}

/** A stored protocol as text. The file can hold any JSON value, and `String()` throws for some objects. */
export function protocolText(value: unknown): string {
    if (value === undefined || value === null) return '';
    return typeof value === 'string' ? value : JSON.stringify(value);
}

/** An existing value is always shown, also one that the release does not allow or define. */
export function ProtocolField({ value, values, release, relationshipType, readonly, onChange, style }: ProtocolFieldProps) {
    if (readonly) return <span style={{ fontSize: '12px' }}>{value || '—'}</span>;

    if (!values) {
        return (
            <>
                {value && (
                    <div style={{ display: 'flex', gap: '6px', alignItems: 'center', fontSize: '12px' }}>
                        <span>{value}</span>
                        <button type="button" onClick={() => onChange('')} style={removeStyle}>Remove</button>
                    </div>
                )}
                <div style={hintStyle}>
                    CALM {release} has no protocol on a relationship. Put it {relationshipType === 'interacts'
                        ? 'in the description' : 'on an interface of the node'}.
                </div>
            </>
        );
    }

    if (values.length === 0) {
        return <input type="text" key={value} defaultValue={value} onBlur={(e) => { if (e.target.value !== value) onChange(e.target.value); }} style={style} />;
    }

    const allowed = !value || values.includes(value);
    return (
        <>
            <select value={value} onChange={(e) => onChange(e.target.value)} style={style}>
                <option value="">— None —</option>
                {!allowed && <option value={value}>{value}</option>}
                {values.map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
            {!allowed && <div style={hintStyle}>CALM {release} does not allow this value.</div>}
        </>
    );
}

const hintStyle: React.CSSProperties = { fontSize: '11px', color: 'var(--calm-fg-muted)', marginTop: '4px' };
const removeStyle: React.CSSProperties = { border: 'none', background: 'transparent', color: 'var(--calm-fg-muted)', cursor: 'pointer', fontSize: '11px', textDecoration: 'underline' };
