import type { Node } from 'reactflow';
import type { ContainmentType } from './calm-editor-transformer';
import { calmIdOf } from './node-instances';

/** `both`: the file lists the node in a relationship of each type of one container. */
export type Membership = ContainmentType | 'both';

interface MembershipData {
    /** What the file says, per container CALM id. */
    memberships?: Record<string, Membership>;
    /** What the user chose, per container CALM id. */
    membershipChoice?: Record<string, ContainmentType>;
    containmentType?: ContainmentType;
}

const dataOf = (node: Node) => (node.data ?? {}) as MembershipData;

/** How `child` is in `container`. A node that the file does not list yet takes the container's type. */
export function membershipOf(child: Node, container: Node): Membership {
    const id = calmIdOf(container);
    return dataOf(child).membershipChoice?.[id] ?? dataOf(child).memberships?.[id]
        ?? dataOf(container).containmentType ?? 'deployed-in';
}

/** Marks each node that is part of its container, so that the canvas can show it. */
export function markComposed(nodes: Node[]): Node[] {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    return nodes.map((node) => {
        const container = node.parentId ? byId.get(node.parentId) : undefined;
        if (!container || membershipOf(node, container) === 'deployed-in') return node;
        return { ...node, className: [node.className, 'calm-composed-member'].filter(Boolean).join(' ') };
    });
}
