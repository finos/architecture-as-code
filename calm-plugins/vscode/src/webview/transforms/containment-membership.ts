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

const explicitType = (child: Node, containerId: string): Membership | undefined =>
    dataOf(child).membershipChoice?.[containerId] ?? dataOf(child).memberships?.[containerId];

/**
 * The type that a new member of a container takes: that of the first member that has one now, with the
 * user's choices applied. The file can be older than the canvas, so the file alone can name a type that
 * the container no longer uses.
 */
export function typeOfMembers(containerId: string, members: Node[]): ContainmentType | undefined {
    for (const member of members) {
        const type = explicitType(member, containerId);
        if (type && type !== 'both') return type;
    }
    return undefined;
}

/** How `child` is in `container`. `siblings` are the nodes drawn in the container. */
export function membershipOf(child: Node, container: Node, siblings: Node[] = []): Membership {
    const id = calmIdOf(container);
    return explicitType(child, id) ?? typeOfMembers(id, siblings) ?? dataOf(container).containmentType ?? 'deployed-in';
}

/** Marks each node that is part of its container, so that the canvas can show it. */
export function markComposed(nodes: Node[]): Node[] {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const childrenOf = new Map<string, Node[]>();
    for (const n of nodes) if (n.parentId) childrenOf.set(n.parentId, [...(childrenOf.get(n.parentId) ?? []), n]);
    return nodes.map((node) => {
        const container = node.parentId ? byId.get(node.parentId) : undefined;
        if (!container || membershipOf(node, container, childrenOf.get(container.id)) === 'deployed-in') return node;
        return { ...node, className: [node.className, 'calm-composed-member'].filter(Boolean).join(' ') };
    });
}
