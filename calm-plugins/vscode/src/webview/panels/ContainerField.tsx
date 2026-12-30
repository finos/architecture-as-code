import type { Node } from 'reactflow';
import { calmIdOf, occupiedContainerIds } from '../transforms/node-instances';

/** Turns a node into an empty container and back. A container with members stays one. */
export function ContainerField({ node, nodes, readonly, onChange }: {
    node: Node;
    nodes: Node[];
    readonly: boolean;
    onChange: (container: boolean) => void;
}) {
    const checked = node.type === 'container';
    const reason = occupiedContainerIds(nodes).has(calmIdOf(node)) ? 'Remove its members first'
        : !checked && (node.data as { calmType?: string }).calmType === 'actor' ? 'An actor cannot be a container'
            : undefined;
    return (
        <label title={reason} style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '0 12px 8px', fontSize: '12px', color: 'var(--calm-fg)' }}>
            <input type="checkbox" checked={checked} disabled={readonly || reason !== undefined} onChange={(e) => onChange(e.target.checked)} />
            Container
        </label>
    );
}
