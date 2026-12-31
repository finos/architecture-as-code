import type { SvgNode } from './types';

/**
 * The ID of a shape only joins the lines and members of one import to it. A file can give one twice, so a
 * later shape takes another one, and a reference goes to the first.
 */
export function makeIdsUnique(nodes: SvgNode[]): void {
    const used = new Set<string>();
    const next = new Map<string, number>();
    for (const node of nodes) {
        const written = node.id;
        for (let n = next.get(written) ?? 2; used.has(node.id); n++) {
            node.id = `${written}~${n}`;
            next.set(written, n + 1);
        }
        used.add(node.id);
    }
}
