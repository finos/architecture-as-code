import React, { useState, type ReactNode } from 'react';

export interface SidebarPane {
    id: string;
    title: string;
    content: ReactNode;
}

/** Stacked, collapsible panes. Open panes share the height and each one scrolls. */
export function Sidebar({ panes }: { panes: SidebarPane[] }) {
    const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

    if (panes.length === 0) return null;

    return (
        <aside style={sidebarStyle}>
            {panes.map(({ id, title, content }) => {
                const open = !collapsed[id];
                return (
                    <section key={id} style={{ ...paneStyle, flex: open ? '1 1 0' : '0 0 auto' }}>
                        <button
                            aria-expanded={open}
                            aria-controls={`calm-pane-${id}`}
                            onClick={() => setCollapsed((c) => ({ ...c, [id]: open }))}
                            style={headerStyle}
                        >
                            <span aria-hidden="true" style={{ display: 'inline-block', transform: open ? 'none' : 'rotate(-90deg)' }}>▾</span>
                            {title}
                        </button>
                        {/* Hidden, not unmounted, so a pane keeps its search text and open groups. */}
                        <div id={`calm-pane-${id}`} hidden={!open} style={bodyStyle}>{content}</div>
                    </section>
                );
            })}
        </aside>
    );
}

const sidebarStyle: React.CSSProperties = { display: 'flex', flexDirection: 'column', width: '180px', minWidth: '180px', height: '100%', overflow: 'hidden', borderRight: '1px solid var(--calm-border)', background: 'var(--calm-bg)' };
const paneStyle: React.CSSProperties = { display: 'flex', flexDirection: 'column', minHeight: 0, borderBottom: '1px solid var(--calm-border)' };
const headerStyle: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0, width: '100%', padding: '6px 8px', fontSize: '11px', fontWeight: 700, letterSpacing: '0.5px', textTransform: 'uppercase', textAlign: 'left', color: 'var(--calm-fg)', background: 'none', border: 'none', cursor: 'pointer' };
const bodyStyle: React.CSSProperties = { flex: 1, minHeight: 0, overflowY: 'auto', paddingBottom: '8px' };
