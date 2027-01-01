import React, { useRef, useState } from 'react';
import type { StandardNodeDef } from '../../core/asset-types';
import { useCanvasStore } from '../stores/canvas-store';
import { instantiateFromPattern, UnreadStandardError, type PatternStandard } from './pattern-instantiation';
import { patternStandardRefs } from '../../core/pattern-standards';
import { refuseEdit } from '../stores/canvas-store';
import { requestStandards } from '../stores/sync-bridge';

interface PatternEntry { id: string; name: string; description: string; category: string; schema: unknown }

interface PatternPickerProps {
    visible: boolean;
    mode?: 'new' | 'apply';
    patterns: PatternEntry[];
    onApply: (arch: any, patternId: string) => void;
    onClose: () => void;
    holdDocument: () => () => boolean;
}

export function PatternPicker({ visible, mode = 'apply', patterns, onApply, onClose, holdDocument }: PatternPickerProps) {
    const [search, setSearch] = useState('');
    // The picker stays open, and blocks the canvas, while the host reads the Standards
    const [reading, setReading] = useState(false);
    const pick = useRef(0);
    if (!visible) return null;

    const filtered = patterns.filter((p) =>
        p.name.toLowerCase().includes(search.toLowerCase()) ||
        p.description.toLowerCase().includes(search.toLowerCase())
    );

    const categoryGroups = new Map<string, PatternEntry[]>();
    for (const p of filtered) {
        const cat = p.category || 'General';
        if (!categoryGroups.has(cat)) categoryGroups.set(cat, []);
        categoryGroups.get(cat)!.push(p);
    }

    const close = () => {
        pick.current++;
        setReading(false);
        onClose();
    };

    const build = (entry: PatternEntry, standards?: Map<string, PatternStandard>) => {
        const { standardNodes, documentText } = useCanvasStore.getState();
        let document: { nodes?: unknown } | undefined;
        try {
            if (mode === 'apply' && documentText.trim()) document = JSON.parse(documentText);
        } catch { /* a file that is not JSON has no nodes */ }
        let arch;
        try {
            arch = instantiateFromPattern(entry.schema, standardNodes as StandardNodeDef[], entry.id, { standards, document });
        } catch (err) {
            if (!(err instanceof UnreadStandardError)) throw err;
            refuseEdit('a Standard that the pattern names could not be read. Connect to the CALM Hub that has it');
            return;
        }
        onApply(arch, entry.id);
    };

    const handleApply = (entry: PatternEntry) => {
        const urls = patternStandardRefs(entry.schema);
        if (urls.length === 0) {
            build(entry);
            close();
            return;
        }
        const stillShown = holdDocument();
        const chosen = ++pick.current;
        setReading(true);
        void requestStandards(urls).then((standards) => {
            if (chosen !== pick.current) return;
            close();
            if (stillShown()) build(entry, standards);
            else refuseEdit('the document changed while the canvas read a Standard, so apply the pattern again');
        });
    };

    return (
        <div style={overlayStyle} role="dialog" aria-label={mode === 'new' ? 'New from Pattern' : 'Apply Pattern'}>
            <div style={modalStyle}>
                <div style={headerStyle}>
                    <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 600 }}>{mode === 'new' ? 'New from Pattern' : 'Apply Pattern'}</h3>
                    <button onClick={close} style={closeBtnStyle}>&times;</button>
                </div>
                {reading && <div role="status" style={{ padding: '12px 16px 0', fontSize: '12px' }}>Reading the Standards…</div>}
                <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search patterns..." style={searchStyle} />
                <div style={{ flex: 1, overflowY: 'auto', padding: '12px' }}>
                    {[...categoryGroups.entries()].map(([cat, items]) => (
                        <div key={cat} style={{ marginBottom: '16px' }}>
                            <div style={{ fontSize: '10px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--calm-fg-muted)', marginBottom: '8px' }}>{cat}</div>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '8px' }}>
                                {items.map((p) => (
                                    <button key={p.id} onClick={() => handleApply(p)} disabled={reading} style={cardStyle}>
                                        <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--calm-fg)' }}>{p.name}</div>
                                        <div style={{ fontSize: '10px', color: 'var(--calm-fg-muted)', marginTop: '4px', lineHeight: 1.3 }}>{p.description}</div>
                                    </button>
                                ))}
                            </div>
                        </div>
                    ))}
                    {filtered.length === 0 && <div style={{ textAlign: 'center', color: 'var(--calm-fg-muted)', fontSize: '12px', padding: '40px' }}>No patterns found</div>}
                </div>
            </div>
        </div>
    );
}

const overlayStyle: React.CSSProperties = { position: 'fixed', inset: 0, background: 'var(--calm-overlay)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 };
const modalStyle: React.CSSProperties = { width: '600px', maxWidth: '90vw', maxHeight: '80vh', background: 'var(--calm-bg)', borderRadius: '12px', border: '1px solid var(--calm-border-heavy)', display: 'flex', flexDirection: 'column', overflow: 'hidden' };
const headerStyle: React.CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 16px', borderBottom: '1px solid var(--calm-border)' };
const closeBtnStyle: React.CSSProperties = { border: 'none', background: 'transparent', color: 'var(--calm-fg)', cursor: 'pointer', fontSize: '18px' };
const searchStyle: React.CSSProperties = { margin: '12px 16px 0', padding: '8px 12px', fontSize: '12px', color: 'var(--calm-fg)', background: 'var(--calm-bg-input)', border: '1px solid var(--calm-border-input)', borderRadius: '6px', outline: 'none' };
const cardStyle: React.CSSProperties = { padding: '12px', background: 'var(--calm-bg-secondary)', border: '1px solid var(--calm-border)', borderRadius: '8px', cursor: 'pointer', textAlign: 'left' };
