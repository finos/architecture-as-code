import React, { useState } from 'react';
import { SyncedInput } from './SyncedField';
import { ValueField } from './ValueField';
import { AddField } from './AddField';
import { STANDARD_IDENTITY_METADATA_KEY } from '../../extension/services/standard-identity';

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

type Item = Record<string, unknown>;

const isItem = (value: unknown): value is Item => !!value && typeof value === 'object' && !Array.isArray(value);

interface CustomMetadataProps {
    /** An object or a list of objects. An edit gives back the same form. */
    metadata?: unknown;
    onUpdate: (metadata: unknown) => void;
    readonly?: boolean;
    /** Names that a field cannot take, beside those that the item has. */
    reserved?: string[];
}

/** One row of the panel. `id` stays with the field when its name changes. */
interface Row { id: number; at: number; key: string }

/** The rows of `fields` in the order that they have now, with new ones at the end. */
function keepOrder(rows: Row[], fields: { at: number; key: string }[]): Row[] {
    const same = (a: { at: number; key: string }) => (b: { at: number; key: string }) => a.at === b.at && a.key === b.key;
    const kept = rows.filter((row) => fields.some(same(row)));
    let id = Math.max(0, ...rows.map((row) => row.id));
    const added = fields.filter((field) => !kept.some(same(field))).map(({ at, key }) => ({ id: ++id, at, key }));
    return [...kept, ...added];
}

export function CustomMetadata({ metadata = {}, onUpdate, readonly = false, reserved = [] }: CustomMetadataProps) {
    const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : [value]);
    const fields = listOf(metadata).flatMap((item, at) => isItem(item)
        ? Object.entries(item).filter(([k]) => !INTERNAL_KEYS.has(k)).map(([key, value]) => ({ at, key, value }))
        : []);
    // `Object.entries` puts a name that is a number first, so the rows keep their own order
    const [rows, setRows] = useState<Row[]>([]);
    const ordered = keepOrder(rows, fields);
    if (ordered.length !== rows.length || ordered.some((row, i) => row !== rows[i])) setRows(ordered);

    const itemAt = (at: number) => listOf(metadata)[at] as Item;
    const replace = (at: number, item: Item) =>
        onUpdate(Array.isArray(metadata) ? metadata.map((other, i) => (i === at ? item : other)) : item);

    const handleValueChange = ({ at, key }: Row, value: unknown) => replace(at, { ...itemAt(at), [key]: value });

    /** False when the name is taken, as the rename would drop one of the two values. */
    const handleRename = ({ id, at, key }: Row, name: string): boolean => {
        const item = itemAt(at);
        if (reserved.includes(name) || Object.prototype.hasOwnProperty.call(item, name)) return false;
        setRows(ordered.map((row) => (row.id === id ? { id, at, key: name } : row)));
        replace(at, Object.fromEntries(Object.entries(item).map(([k, v]) => [k === key ? name : k, v])));
        return true;
    };

    const handleDelete = ({ at, key }: Row) => {
        const updated = { ...itemAt(at) };
        delete updated[key];
        replace(at, updated);
    };

    // The field goes into the first item: a pattern can fix the number of items
    const handleAdd = (value: unknown) => {
        const field = { [newKey()]: value };
        const at = listOf(metadata).findIndex(isItem);
        if (at >= 0) replace(at, { ...itemAt(at), ...field });
        else if (metadata === undefined) onUpdate(field);
        else if (Array.isArray(metadata) && metadata.length === 0) onUpdate([field]);
    };

    if (fields.length === 0 && readonly) return null;

    return (
        <div style={sectionStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '8px' }}>
                <span style={labelStyle}>Metadata</span>
                {fields.length > 0 && <span style={badgeStyle}>{fields.length}</span>}
            </div>

            {ordered.map((row) => {
                const field = fields.find((f) => f.at === row.at && f.key === row.key);
                if (!field) return null;
                return (
                    <div key={row.id} style={{ display: 'flex', gap: '4px', alignItems: 'center', marginBottom: '4px' }}>
                        <SyncedInput style={{ ...inputStyle, flex: '0 0 30%', minWidth: 0, boxSizing: 'border-box', fontSize: '10px' }} type="text" value={row.key} readOnly={readonly}
                            onBlur={(e) => {
                                if (e.target.value !== row.key && !handleRename(row, e.target.value)) e.target.value = row.key;
                            }} />
                        <ValueField style={{ ...inputStyle, flex: 1, minWidth: 0, fontSize: '10px' }} value={field.value} readOnly={readonly}
                            onChange={(value) => handleValueChange(row, value)} />
                        {!readonly && <button onClick={() => handleDelete(row)} style={deleteBtnStyle}>&times;</button>}
                    </div>
                );
            })}

            {!readonly && <AddField label="+ Add Field" onAdd={handleAdd} buttonStyle={addBtnStyle} />}
        </div>
    );
}

const sectionStyle: React.CSSProperties = { padding: '10px 14px', borderTop: '1px solid var(--calm-border)' };
const labelStyle: React.CSSProperties = { fontSize: '10px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.3px', color: 'var(--calm-fg-muted)' };
const badgeStyle: React.CSSProperties = { minWidth: '18px', height: '18px', padding: '0 5px', borderRadius: '9px', fontSize: '10px', fontWeight: 600, background: 'var(--calm-badge-bg)', color: 'var(--calm-badge-fg)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' };
const inputStyle: React.CSSProperties = { padding: '4px 6px', fontSize: '11px', color: 'var(--calm-fg)', background: 'var(--calm-bg-input)', border: '1px solid var(--calm-border-input)', borderRadius: '3px', outline: 'none' };
const deleteBtnStyle: React.CSSProperties = { flexShrink: 0, padding: 0, width: '16px', height: '20px', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--calm-fg-muted)', fontSize: '14px' };
const addBtnStyle: React.CSSProperties = { fontSize: '10px', fontWeight: 500, color: 'var(--calm-link)', background: 'none', border: 'none', cursor: 'pointer', padding: '2px 0' };
