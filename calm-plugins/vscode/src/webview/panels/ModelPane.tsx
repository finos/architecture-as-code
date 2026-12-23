import React, { useMemo, useState } from 'react';
import { getCanvasNodeIconMarkup } from '../canvas/nodes/CanvasNodeIcon';
import { buildModelTree, filterModelTree } from './model-tree';

export function ModelPane({ documentText }: { documentText: string }) {
    const [query, setQuery] = useState('');
    const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

    const tree = useMemo(() => buildModelTree(documentText), [documentText]);
    const shown = filterModelTree(tree, query);
    const isSearching = query.trim().length > 0;

    return (
        <>
            <div style={{ padding: '0 8px 8px' }}>
                <input
                    type="search"
                    aria-label="Search model"
                    placeholder="Search model..."
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    style={searchInputStyle}
                />
            </div>

            {shown.length === 0 && <div role="status" style={emptyStyle}>No matches.</div>}

            {shown.map((group) => {
                const open = isSearching || !collapsed[group.id];
                return (
                    <div key={group.id}>
                        <button
                            aria-expanded={open}
                            onClick={() => setCollapsed((c) => ({ ...c, [group.id]: open }))}
                            disabled={isSearching}
                            style={groupStyle}
                        >
                            <span aria-hidden="true" style={{ display: 'inline-block', transform: open ? 'none' : 'rotate(-90deg)' }}>▾</span>
                            {group.title} ({group.items.length})
                        </button>
                        {open && (
                            <ul style={listStyle}>
                                {group.items.map((item, index) => {
                                    const icon = item.nodeType ? getCanvasNodeIconMarkup(item.nodeType, 12) : null;
                                    return (
                                        // A document that is being edited can repeat an id
                                        <li key={`${item.id}-${index}`} title={item.title} style={itemStyle}>
                                            {icon && <span aria-hidden="true" style={iconStyle} dangerouslySetInnerHTML={{ __html: icon }} />}
                                            <span style={labelStyle}>{item.label}</span>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </div>
                );
            })}
        </>
    );
}

const searchInputStyle: React.CSSProperties = { boxSizing: 'border-box', width: '100%', height: '28px', padding: '0 8px', fontSize: '11px', color: 'var(--calm-fg)', background: 'var(--calm-bg-input)', border: '1px solid var(--calm-border-input)', borderRadius: '4px', outline: 'none' };
const emptyStyle: React.CSSProperties = { padding: '0 12px', fontSize: '11px', color: 'var(--calm-fg-muted)' };
const groupStyle: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: '6px', width: '100%', padding: '3px 12px', fontSize: '11px', fontWeight: 600, color: 'var(--calm-fg-muted)', background: 'none', border: 'none', textAlign: 'left', cursor: 'pointer' };
const listStyle: React.CSSProperties = { margin: 0, padding: 0, listStyle: 'none' };
const itemStyle: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: '6px', padding: '2px 8px 2px 28px', fontSize: '12px', color: 'var(--calm-fg)' };
const iconStyle: React.CSSProperties = { display: 'flex', flexShrink: 0 };
const labelStyle: React.CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
