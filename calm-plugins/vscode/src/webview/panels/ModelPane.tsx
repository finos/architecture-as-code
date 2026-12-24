import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getCanvasNodeIconMarkup } from '../canvas/nodes/CanvasNodeIcon';
import { modelKey } from './model-selection';
import { buildModelTree, filterModelTree, type ModelGroup, type ModelItem } from './model-tree';

interface ModelPaneProps {
    documentText: string;
    /** The `modelKey`s of the rows to mark. */
    selected: string[];
    onSelect: (group: ModelGroup['id'], item: ModelItem) => void;
}

export function ModelPane({ documentText, selected, onSelect }: ModelPaneProps) {
    const selectedRow = useRef<HTMLButtonElement>(null);
    const [query, setQuery] = useState('');
    const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

    const tree = useMemo(() => buildModelTree(documentText), [documentText]);
    const shown = filterModelTree(tree, query);
    const isSearching = query.trim().length > 0;
    const first = selected[0];

    const firstGroup = first?.slice(0, first.indexOf(':'));

    // A new selection opens its group. Set during render, so that the row exists for the scroll.
    const [revealed, setRevealed] = useState<string>();
    if (first !== revealed) {
        setRevealed(first);
        if (firstGroup) setCollapsed((c) => ({ ...c, [firstGroup]: false }));
    }
    useEffect(() => {
        selectedRow.current?.scrollIntoView?.({ block: 'nearest' });
    }, [first]);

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
                const groupOpen = isSearching || !collapsed[group.id];
                return (
                    <div key={group.id}>
                        <button
                            aria-expanded={groupOpen}
                            onClick={() => setCollapsed((c) => ({ ...c, [group.id]: groupOpen }))}
                            disabled={isSearching}
                            style={groupStyle}
                        >
                            <span aria-hidden="true" style={{ display: 'inline-block', transform: groupOpen ? 'none' : 'rotate(-90deg)' }}>▾</span>
                            {group.title} ({group.items.length})
                        </button>
                        {groupOpen && (
                            <ul style={listStyle}>
                                {group.items.map((item, index) => {
                                    const icon = item.nodeType ? getCanvasNodeIconMarkup(item.nodeType, 12) : null;
                                    const key = modelKey(group.id, item.id);
                                    const isSelected = selected.includes(key);
                                    return (
                                        // A document that is being edited can repeat an id
                                        <li key={`${item.id}-${index}`}>
                                            <button
                                                ref={key === first ? selectedRow : undefined}
                                                title={item.title}
                                                aria-current={isSelected || undefined}
                                                onClick={() => onSelect(group.id, item)}
                                                style={isSelected ? selectedItemStyle : itemStyle}
                                            >
                                                {icon && <span aria-hidden="true" style={iconStyle} dangerouslySetInnerHTML={{ __html: icon }} />}
                                                <span style={labelStyle}>{item.label}</span>
                                            </button>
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
const itemStyle: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: '6px', padding: '2px 8px 2px 28px', width: '100%', fontSize: '12px', color: 'var(--calm-fg)', background: 'none', border: 'none', textAlign: 'left', cursor: 'pointer' };
const selectedItemStyle: React.CSSProperties = { ...itemStyle, background: 'var(--vscode-list-activeSelectionBackground, #04395e)', color: 'var(--vscode-list-activeSelectionForeground, #ffffff)' };
const iconStyle: React.CSSProperties = { display: 'flex', flexShrink: 0 };
const labelStyle: React.CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
