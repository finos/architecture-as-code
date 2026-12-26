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

type Item = Record<string, unknown>;

const isItem = (value: unknown): value is Item => !!value && typeof value === 'object' && !Array.isArray(value);

interface CustomMetadataProps {
    /** An object or a list of objects. An edit gives back the same form. */
    metadata?: unknown;
    onUpdate: (metadata: unknown) => void;
    readonly?: boolean;
}

export function CustomMetadata({ metadata = {}, onUpdate, readonly = false }: CustomMetadataProps) {
    const timers = useRef<Record<string, () => void>>({});
    /** The values that wait for their timers. */
    const typed = useRef<Record<string, string>>({});
    // A delayed edit adds to the metadata as it is then, so that it keeps an edit made before it
    const latest = useRef<unknown>(metadata);
    useLayoutEffect(() => { latest.current = metadata; });
    const update = (next: unknown) => {
        latest.current = next;
        onUpdate(next);
    };
    const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : [value]);
    const items = listOf(metadata);
    const filtered = items.flatMap((item, at) => isItem(item)
        ? Object.entries(item).filter(([k]) => !INTERNAL_KEYS.has(k)).map(([key, value], row) => ({ at, row, key, value }))
        : []);

    const itemAt = (at: number) => listOf(latest.current)[at] as Item;
    const replace = (at: number, item: Item) => {
        const now = latest.current;
        update(Array.isArray(now) ? now.map((other, i) => (i === at ? item : other)) : item);
    };

    const handleValueChange = (at: number, key: string, value: string) => {
        const timer = `${at}:${key}`;
        timers.current[timer]?.();
        typed.current[timer] = value;
        timers.current[timer] = delayEdit(() => {
            delete typed.current[timer];
            const item = itemAt(at);
            if (isItem(item) && key in item) replace(at, { ...item, [key]: value });
        }, 300);
    };

    /** False when the item has the name, as the rename would drop one of the two values. */
    const handleRename = (at: number, key: string, name: string): boolean => {
        const item = itemAt(at);
        if (Object.prototype.hasOwnProperty.call(item, name)) return false;
        const timer = `${at}:${key}`;
        timers.current[timer]?.();
        const value = typed.current[timer] ?? item[key];
        delete typed.current[timer];
        // The field keeps its place, and so its row and the focus in it
        replace(at, Object.fromEntries(Object.entries(item).map(([k, v]) => (k === key ? [name, value] : [k, v]))));
        return true;
    };

    const handleDelete = (at: number, key: string) => {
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

    if (filtered.length === 0 && readonly) return null;

    return (
        <div style={sectionStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '8px' }}>
                <span style={labelStyle}>Metadata</span>
                {filtered.length > 0 && <span style={badgeStyle}>{filtered.length}</span>}
            </div>

            {filtered.map(({ at, row, key, value }) => (
                <div key={`${at}:${row}`} style={{ display: 'flex', gap: '4px', alignItems: 'center', marginBottom: '4px' }}>
                    <SyncedInput style={{ ...inputStyle, flex: '0 0 80px', fontSize: '10px' }} type="text" value={key} readOnly={readonly}
                        onBlur={(e) => {
                            if (e.target.value !== key && !handleRename(at, key, e.target.value)) e.target.value = key;
                        }} />
                    <SyncedInput style={{ ...inputStyle, flex: 1, fontSize: '10px' }} type="text" value={value as string} readOnly={readonly}
                        onChange={(e) => handleValueChange(at, key, e.target.value)} />
                    {!readonly && <button onClick={() => handleDelete(at, key)} style={deleteBtnStyle}>&times;</button>}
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
