import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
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
    /** The edits that wait for their timers, by row. */
    const pending = useRef(new Map<number, { value: string; cancel: () => void; run: () => void }>());
    // A delayed edit adds to the metadata as it is then, so that it keeps an edit made before it
    const latest = useRef<unknown>(metadata);
    useLayoutEffect(() => { latest.current = metadata; });
    // The panel closes when another element is chosen. A microtask, as the update cannot draw while React unmounts.
    useEffect(() => {
        const edits = pending.current;
        return () => queueMicrotask(() => [...edits.values()].forEach((edit) => edit.run()));
    }, []);
    const update = (next: unknown) => {
        latest.current = next;
        onUpdate(next);
    };
    const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : [value]);
    const fields = listOf(metadata).flatMap((item, at) => isItem(item)
        ? Object.entries(item).filter(([k]) => !INTERNAL_KEYS.has(k)).map(([key, value]) => ({ at, key, value }))
        : []);
    // `Object.entries` puts a name that is a number first, so the rows keep their own order
    const [rows, setRows] = useState<Row[]>([]);
    const ordered = keepOrder(rows, fields);
    if (ordered.length !== rows.length || ordered.some((row, i) => row !== rows[i])) setRows(ordered);

    const itemAt = (at: number) => listOf(latest.current)[at] as Item;
    const replace = (at: number, item: Item) => {
        const now = latest.current;
        update(Array.isArray(now) ? now.map((other, i) => (i === at ? item : other)) : item);
    };

    const cancelEdit = (id: number) => {
        pending.current.get(id)?.cancel();
        pending.current.delete(id);
    };

    const handleValueChange = ({ id, at, key }: Row, value: string) => {
        cancelEdit(id);
        const edit = () => {
            cancelEdit(id);
            const item = itemAt(at);
            if (isItem(item) && key in item) replace(at, { ...item, [key]: value });
        };
        const cancel = delayEdit(edit, 300);
        pending.current.set(id, { value, cancel, run: edit });
    };

    /** False when the name is taken, as the rename would drop one of the two values. */
    const handleRename = ({ id, at, key }: Row, name: string): boolean => {
        const item = itemAt(at);
        if (reserved.includes(name) || Object.prototype.hasOwnProperty.call(item, name)) return false;
        const value = pending.current.get(id)?.value ?? item[key];
        cancelEdit(id);
        setRows(ordered.map((row) => (row.id === id ? { id, at, key: name } : row)));
        replace(at, Object.fromEntries(Object.entries(item).map(([k, v]) => (k === key ? [name, value] : [k, v]))));
        return true;
    };

    const handleDelete = ({ id, at, key }: Row) => {
        cancelEdit(id);
        const updated = { ...itemAt(at) };
        delete updated[key];
        replace(at, updated);
    };

    // The field goes into the first item: a pattern can fix the number of items
    const handleAdd = () => {
        const field = { [newKey()]: '' };
        const now = latest.current;
        const at = listOf(now).findIndex(isItem);
        if (at >= 0) replace(at, { ...itemAt(at), ...field });
        else if (now === undefined) update(field);
        else if (Array.isArray(now) && now.length === 0) update([field]);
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
                        <SyncedInput style={{ ...inputStyle, flex: 1, minWidth: 0, fontSize: '10px' }} type="text" value={field.value as string} readOnly={readonly}
                            onChange={(e) => handleValueChange(row, e.target.value)} />
                        {!readonly && <button onClick={() => handleDelete(row)} style={deleteBtnStyle}>&times;</button>}
                    </div>
                );
            })}

            {!readonly && <button onClick={handleAdd} style={addBtnStyle}>+ Add Field</button>}
        </div>
    );
}

const sectionStyle: React.CSSProperties = { padding: '10px 14px', borderTop: '1px solid var(--calm-border)' };
const labelStyle: React.CSSProperties = { fontSize: '10px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.3px', color: 'var(--calm-fg-muted)' };
const badgeStyle: React.CSSProperties = { minWidth: '18px', height: '18px', padding: '0 5px', borderRadius: '9px', fontSize: '10px', fontWeight: 600, background: 'var(--calm-badge-bg)', color: 'var(--calm-badge-fg)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' };
const inputStyle: React.CSSProperties = { padding: '4px 6px', fontSize: '11px', color: 'var(--calm-fg)', background: 'var(--calm-bg-input)', border: '1px solid var(--calm-border-input)', borderRadius: '3px', outline: 'none' };
const deleteBtnStyle: React.CSSProperties = { flexShrink: 0, padding: 0, width: '16px', height: '20px', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--calm-fg-muted)', fontSize: '14px' };
const addBtnStyle: React.CSSProperties = { fontSize: '10px', fontWeight: 500, color: 'var(--calm-link)', background: 'none', border: 'none', cursor: 'pointer', padding: '2px 0' };
