import React from 'react';
import type { Node } from 'reactflow';
import type { ContainmentType } from '../transforms/calm-editor-transformer';
import { membershipOf } from '../transforms/containment-membership';
import { calmIdOf } from '../transforms/node-instances';

interface MembershipFieldProps {
    node: Node;
    nodes: Node[];
    readonly: boolean;
    onChange: (choice: Record<string, ContainmentType>) => void;
}

/** For a node in a container: whether it is part of the container or deployed in it. */
export function MembershipField({ node, nodes, readonly, onChange }: MembershipFieldProps) {
    const container = nodes.find((n) => n.id === node.parentId);
    if (!container) return null;
    const value = membershipOf(node, container, nodes.filter((n) => n.parentId === container.id));
    // The label comes from the file, where it can be any value. String() throws for some objects.
    const label = (container.data as { label?: unknown }).label;
    const name = typeof label === 'string' ? label : calmIdOf(container);

    return (
        <label style={{ display: 'block', marginBottom: '12px', fontSize: '11px' }}>
            <span style={{ display: 'block', fontSize: '10px', fontWeight: 600, textTransform: 'uppercase', color: 'var(--calm-fg-muted)', marginBottom: '4px' }}>In {name}</span>
            <select
                value={value}
                disabled={readonly}
                onChange={(e) => onChange({ [calmIdOf(container)]: e.target.value as ContainmentType })}
                style={{ width: '100%', boxSizing: 'border-box', padding: '5px 8px', fontSize: '12px', color: 'var(--calm-fg)', background: 'var(--calm-bg-input)', border: '1px solid var(--calm-border-input)', borderRadius: '3px' }}
            >
                <option value="deployed-in">Deployed in it</option>
                <option value="composed-of">Part of it (composed-of)</option>
                {value === 'both' && <option value="both" disabled>Both</option>}
            </select>
        </label>
    );
}
