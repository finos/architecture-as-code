import React, { useRef, useState, type ReactNode } from 'react';

export interface SidebarPane {
    id: string;
    title: string;
    content: ReactNode;
}

const MIN_PANE_HEIGHT = 60;
const KEY_STEP = 20;

/** Stacked, collapsible panes. Open panes share the height, each one scrolls, and the line between two can be dragged. */
export function Sidebar({ panes }: { panes: SidebarPane[] }) {
    const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
    /** Relative heights. A pane with none has an equal share. */
    const [weights, setWeights] = useState<Record<string, number>>({});
    const sections = useRef<Record<string, HTMLElement | null>>({});
    const drag = useRef<{ y: number; heights: Record<string, number> } | null>(null);

    if (panes.length === 0) return null;

    const openIds = panes.filter((pane) => !collapsed[pane.id]).map((pane) => pane.id);
    const measure = () => Object.fromEntries(openIds.map((id) => [id, sections.current[id]?.offsetHeight ?? 0]));

    /** Moves height from the pane below to the pane above, or back. All open panes get pixel weights, so none jumps. */
    const resize = (above: string, below: string, delta: number, heights: Record<string, number>) => {
        const total = heights[above] + heights[below];
        if (total < MIN_PANE_HEIGHT * 2) return;
        const height = Math.min(total - MIN_PANE_HEIGHT, Math.max(MIN_PANE_HEIGHT, heights[above] + delta));
        setWeights((w) => ({ ...w, ...heights, [above]: height, [below]: total - height }));
    };

    return (
        <aside style={sidebarStyle}>
            {panes.map(({ id, title, content }) => {
                const open = !collapsed[id];
                const above = open ? openIds[openIds.indexOf(id) - 1] : undefined;
                return (
                    <React.Fragment key={id}>
                        {above !== undefined && (
                            <div
                                role="separator"
                                aria-orientation="horizontal"
                                aria-label={`Resize ${title}`}
                                tabIndex={0}
                                style={sashStyle}
                                onPointerDown={(e) => {
                                    e.preventDefault();
                                    e.currentTarget.setPointerCapture?.(e.pointerId);
                                    drag.current = { y: e.clientY, heights: measure() };
                                }}
                                onPointerMove={(e) => {
                                    if (drag.current) resize(above, id, e.clientY - drag.current.y, drag.current.heights);
                                }}
                                onLostPointerCapture={() => { drag.current = null; }}
                                onPointerUp={() => { drag.current = null; }}
                                onKeyDown={(e) => {
                                    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                                    e.preventDefault();
                                    // The canvas has its own arrow key actions
                                    e.stopPropagation();
                                    resize(above, id, e.key === 'ArrowUp' ? -KEY_STEP : KEY_STEP, measure());
                                }}
                            />
                        )}
                        <section
                            ref={(element) => { sections.current[id] = element; }}
                            style={{ ...paneStyle, flex: open ? `${weights[id] ?? 1} 1 0` : '0 0 auto' }}
                        >
                            <button
                                aria-expanded={open}
                                aria-controls={`calm-pane-${id}`}
                                onClick={() => {
                                    // Pixel weights of some panes do not compare with the share of the others
                                    setWeights({});
                                    setCollapsed((c) => ({ ...c, [id]: open }));
                                }}
                                style={headerStyle}
                            >
                                <span aria-hidden="true" style={{ display: 'inline-block', transform: open ? 'none' : 'rotate(-90deg)' }}>▾</span>
                                {title}
                            </button>
                            {/* Hidden, not unmounted, so a pane keeps its search text and open groups. */}
                            <div id={`calm-pane-${id}`} hidden={!open} style={bodyStyle}>{content}</div>
                        </section>
                    </React.Fragment>
                );
            })}
        </aside>
    );
}

const sidebarStyle: React.CSSProperties = { display: 'flex', flexDirection: 'column', width: '180px', minWidth: '180px', height: '100%', overflow: 'hidden', borderRight: '1px solid var(--calm-border)', background: 'var(--calm-bg)' };
const paneStyle: React.CSSProperties = { display: 'flex', flexDirection: 'column', minHeight: 0, borderBottom: '1px solid var(--calm-border)' };
const sashStyle: React.CSSProperties = { flexShrink: 0, height: '4px', marginTop: '-2px', marginBottom: '-2px', cursor: 'ns-resize', touchAction: 'none', zIndex: 1 };
const headerStyle: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0, width: '100%', padding: '6px 8px', fontSize: '11px', fontWeight: 700, letterSpacing: '0.5px', textTransform: 'uppercase', textAlign: 'left', color: 'var(--calm-fg)', background: 'none', border: 'none', cursor: 'pointer' };
const bodyStyle: React.CSSProperties = { flex: 1, minHeight: 0, overflowY: 'auto', paddingBottom: '8px' };
