import React, { useState, useRef, useMemo } from 'react';
import type { Edge } from 'reactflow';
import type { EdgeDirection, EdgeLineStyle, EdgeRouting } from '../canvas/edges/TooltipEdge';
import { CustomMetadata } from './CustomMetadata';
import { RESERVED_EDGE_KEYS } from '../transforms/edge-metadata';
import { ProtocolField, protocolText } from './ProtocolField';
import { useCanvasStore } from '../stores/canvas-store';
import { delayEdit } from '../utils/delayed-edits';

/**
 * The types that are drawn as a line. The canvas draws `deployed-in` and `composed-of` as one node
 * inside another, and drops a line of those types. It cannot edit the decisions of `options`.
 */
const RELATIONSHIP_TYPES: string[] = ['connects', 'interacts'];
const PROTOCOL_TYPES = ['connects', 'interacts'];
const DIRECTION_OPTIONS: { value: EdgeDirection; label: string }[] = [
    { value: 'source-to-target', label: 'Source → Target' },
    { value: 'target-to-source', label: 'Target → Source' },
    { value: 'none', label: 'No Arrows' },
];

const LINE_STYLE_OPTIONS: { value: EdgeLineStyle; label: string }[] = [
    { value: 'solid', label: 'Solid ———' },
    { value: 'dashed', label: 'Dashed - - -' },
    { value: 'dotted', label: 'Dotted · · ·' },
];

const ROUTING_OPTIONS: { value: EdgeRouting; label: string }[] = [
    { value: 'bezier', label: 'Curve' },
    { value: 'smoothstep', label: 'Elbow' },
    { value: 'straight', label: 'Straight' },
];

interface EdgePropertiesProps {
    edge: Edge;
    readonlyMode?: boolean;
    onEdgeUpdate?: (edgeId: string, field: string, value: unknown) => void;
    sourceIsActor?: boolean;
    /** Both ends are one node, which cannot interact with itself. */
    selfLine?: boolean;
    /** The two ends of a `connects`. */
    ends?: EdgeEnd[];
}

export interface EdgeEnd {
    end: 'source' | 'destination';
    node: string;
    /** The interfaces of the node. */
    available: string[];
    used: string[];
}

export function EdgeProperties({ edge, readonlyMode = false, onEdgeUpdate, sourceIsActor = false, ends = [], selfLine = false }: EdgePropertiesProps) {
    const data = useMemo(() => (edge.data ?? {}) as Record<string, unknown>, [edge.data]);
    const relType = (data.calmVariant as string) ?? 'connects';
    // An existing value of another type stays selected.
    const relTypes = RELATIONSHIP_TYPES.includes(relType) ? RELATIONSHIP_TYPES : [...RELATIONSHIP_TYPES, relType];
    const showProtocol = PROTOCOL_TYPES.includes(relType);
    const protocols = useCanvasStore((state) => state.protocols);

    const [localDesc, setLocalDesc] = useState(String(data.description ?? ''));
    const descTimer = useRef<(() => void) | undefined>(undefined);

    const direction = (data.direction as EdgeDirection) ?? 'source-to-target';
    const lineStyle = (data.lineStyle as EdgeLineStyle) ?? 'solid';
    const routing = (data.routing as EdgeRouting) ?? 'bezier';

    const description = String(data.description ?? '');
    const [shown, setShown] = useState({ id: edge.id, description });
    if (shown.id !== edge.id || shown.description !== description) {
        setShown({ id: edge.id, description });
        setLocalDesc(description);
    }

    return (
        <div style={{ padding: '12px' }}>
            <Field label="Edge ID"><span style={monoStyle}>{data.calmRelId as string ?? edge.id}</span></Field>
            <Field label="Source → Target"><span style={{ fontSize: '11px', color: 'var(--calm-fg)' }}>{edge.source} → {edge.target}</span></Field>

            <Field label="Relationship Type">
                {readonlyMode ? <span style={{ fontSize: '12px' }}>{relType}</span> : (
                    <select value={relType} onChange={(e) => onEdgeUpdate?.(edge.id, 'calmVariant', e.target.value)} style={selectStyle}>
                        {relTypes.map((t) => <option key={t} value={t} disabled={t === 'interacts' && selfLine && relType !== t}>{t.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')}{t === 'interacts' && sourceIsActor && !selfLine ? ' (recommended)' : ''}</option>)}
                    </select>
                )}
            </Field>

            {relType === 'connects' && ends.map((end) => (
                <InterfacePicker
                    key={end.end}
                    {...end}
                    readonly={readonlyMode}
                    onChange={(interfaces) => onEdgeUpdate?.(edge.id, `${end.end}End`,
                        interfaces.length > 0 ? { node: end.node, interfaces } : undefined)}
                />
            ))}

            <Field label="Direction">
                {readonlyMode ? <span style={{ fontSize: '12px' }}>{DIRECTION_OPTIONS.find(o => o.value === direction)?.label}</span> : (
                    <select value={direction} onChange={(e) => onEdgeUpdate?.(edge.id, 'direction', e.target.value)} style={selectStyle}>
                        {DIRECTION_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                )}
            </Field>

            <Field label="Line Style">
                {readonlyMode ? <span style={{ fontSize: '12px' }}>{LINE_STYLE_OPTIONS.find(o => o.value === lineStyle)?.label}</span> : (
                    <select value={lineStyle} onChange={(e) => onEdgeUpdate?.(edge.id, 'lineStyle', e.target.value)} style={selectStyle}>
                        {LINE_STYLE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                )}
            </Field>

            <Field label="Routing">
                {readonlyMode ? <span style={{ fontSize: '12px' }}>{ROUTING_OPTIONS.find(o => o.value === routing)?.label}</span> : (
                    <select value={routing} onChange={(e) => onEdgeUpdate?.(edge.id, 'routing', e.target.value)} style={selectStyle}>
                        {ROUTING_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                )}
            </Field>

            {showProtocol && (
                <Field label="Protocol">
                    <ProtocolField
                        value={protocolText(data.protocol)}
                        values={protocols.values}
                        release={protocols.release}
                        relationshipType={relType}
                        readonly={readonlyMode}
                        onChange={(value) => onEdgeUpdate?.(edge.id, 'protocol', value)}
                        style={selectStyle}
                    />
                </Field>
            )}

            <Field label="Description">
                {readonlyMode ? <span style={{ fontSize: '12px' }}>{localDesc || '—'}</span> : (
                    <textarea value={localDesc} onChange={(e) => {
                        setLocalDesc(e.target.value);
                        descTimer.current?.();
                        descTimer.current = delayEdit(() => onEdgeUpdate?.(edge.id, 'description', e.target.value), 300);
                    }} rows={2} placeholder="Edge description" style={{ ...inputStyle, resize: 'vertical', minHeight: '44px' }} />
                )}
            </Field>

            {/* The section has its own side padding */}
            <div style={{ margin: '0 -12px' }}>
                <CustomMetadata
                    // A delayed edit of one element must not build on another's metadata
                    key={edge.id}
                    metadata={data.edgeMetadata}
                    onUpdate={(meta) => onEdgeUpdate?.(edge.id, 'edgeMetadata', meta)}
                    readonly={readonlyMode}
                    reserved={RESERVED_EDGE_KEYS}
                />
            </div>
        </div>
    );
}

function InterfacePicker({ end, available, used, readonly, onChange }: EdgeEnd & { readonly: boolean; onChange: (interfaces: string[]) => void }) {
    const label = `${end === 'source' ? 'Source' : 'Destination'} interfaces`;
    // An ID that the node does not have stays in the list, so that it can be removed
    const ids = [...new Set([...available, ...used])];
    return (
        <Field label={label}>
            {ids.length === 0 ? <span style={hintStyle}>The node has no interfaces</span> : (
                <div role="group" aria-label={label}>
                    {ids.map((id) => (
                        <label key={id} style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}>
                            <input
                                type="checkbox"
                                checked={used.includes(id)}
                                disabled={readonly}
                                onChange={(e) => onChange(e.target.checked ? [...used, id] : used.filter((u) => u !== id))}
                            />
                            <span style={monoStyle}>{id}</span>
                            {!available.includes(id) && <span style={hintStyle}>(missing)</span>}
                        </label>
                    ))}
                </div>
            )}
        </Field>
    );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
    return <div style={{ marginBottom: '12px' }}><div style={{ fontSize: '10px', fontWeight: 600, textTransform: 'uppercase', color: 'var(--calm-fg-muted)', marginBottom: '4px' }}>{label}</div>{children}</div>;
}

const hintStyle: React.CSSProperties = { fontSize: '11px', color: 'var(--calm-fg-muted)', fontStyle: 'italic' };
const monoStyle: React.CSSProperties = { fontFamily: 'monospace', fontSize: '11px', opacity: 0.8 };
const inputStyle: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '5px 8px', fontSize: '12px', color: 'var(--calm-fg)', background: 'var(--calm-bg-input)', border: '1px solid var(--calm-border-input)', borderRadius: '3px', outline: 'none' };
const selectStyle: React.CSSProperties = { ...inputStyle, cursor: 'pointer' };
