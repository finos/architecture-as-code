import React from 'react';
import { Handle, Position, NodeResizer, useStore, type NodeProps } from 'reactflow';
import { isStandardNode, getNodeStyleOverride } from '../../utils/standard-node-style';
import { theme, blockBorder, readableTextOn } from '../theme-colors';
import { ValidationBadge } from './ValidationBadge';

export function GenericNode({ id, data, selected }: NodeProps) {
    // Only a size that the user set makes a node small. The measured size would hide the label of a node that
    // fits its label, and the node would then never grow back.
    const sized = useStore((state) => state.nodeInternals.get(id)?.style);
    const iconOnly = Number.parseFloat(String(sized?.width)) <= 48 || Number.parseFloat(String(sized?.height)) <= 48;
    const isBlock = isStandardNode(data as Record<string, unknown>);
    const override = getNodeStyleOverride(data as Record<string, unknown>);
    const text = override.text ?? readableTextOn(override.background);
    const errorCount = (data as any).validationErrors ?? 0;
    const warnCount = (data as any).validationWarnings ?? 0;

    return (
        <>
            <Handle type="target" position={Position.Top} />
            <Handle type="source" position={Position.Bottom} />
            <Handle type="target" position={Position.Left} id="left-target" />
            <Handle type="source" position={Position.Right} id="right-source" />

            <NodeResizer isVisible={selected} minWidth={40} minHeight={40} lineStyle={{ borderColor: theme.focus }} />
            <div style={{
                ...baseStyle,
                ...(isBlock ? standardNodeStyle : {}),
                ...(selected ? selectedStyle : {}),
                ...(override.background ? { background: override.background } : {}),
            }}>
                <ValidationBadge errorCount={errorCount} warnCount={warnCount} nodeId={(data as any).calmId ?? id} />
                <div style={iconStyle}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={text ?? (isBlock ? theme.badgeFg : theme.fgMuted)} strokeWidth="1.5">
                        <rect x="3" y="3" width="18" height="18" rx="3" />
                    </svg>
                </div>
                {!iconOnly && <span style={{ ...labelStyle, ...(isBlock ? labelBlockStyle : {}), ...(text ? { color: text } : {}) }}>
                    {(data as any).label ?? (data as any).calmId}
                </span>}
            </div>
        </>
    );
}

const baseStyle: React.CSSProperties = {
    position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px',
    width: '100%', height: '100%', minWidth: '40px', minHeight: '40px', padding: '4px', boxSizing: 'border-box',
    background: theme.bgWidget, border: `1.5px solid ${theme.borderWidget}`, borderRadius: '10px',
    cursor: 'default', userSelect: 'none',
};
const standardNodeStyle: React.CSSProperties = {
    background: theme.badgeBg, borderColor: blockBorder, borderWidth: '2px', borderRadius: '6px',
};
const selectedStyle: React.CSSProperties = {
    borderColor: theme.focus, boxShadow: `0 0 0 1.5px ${theme.focus}`,
};
const iconStyle: React.CSSProperties = { display: 'flex', alignItems: 'center', flexShrink: 0 };
const labelStyle: React.CSSProperties = {
    minWidth: 0, flex: '0 1 auto', fontSize: '10px', fontWeight: 600, color: theme.text,
    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
};
const labelBlockStyle: React.CSSProperties = { color: theme.badgeFg };
