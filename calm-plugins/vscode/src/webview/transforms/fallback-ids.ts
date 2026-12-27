/**
 * The identity of a node or relationship that has no `unique-id`, from its place in the file.
 * The parser and the writer must give the same one, or an edit adds a second item.
 */
export const fallbackNodeId = (index: number) => `node-${index}`;
export const fallbackRelationshipId = (index: number) => `edge-${index}`;
export const fallbackFlowId = (index: number) => `flow-${index}`;

/** An `interacts` relationship has a line to each target. */
export const interactsLineId = (relationshipId: string, target: string) => `${relationshipId}#${target}`;

/**
 * The fallback ID for each place in `items`. No `unique-id` of the list is that ID, or starts as one of
 * its line IDs does. Only the `unique-id`s count, so that the targets of an interaction can change.
 */
export function fallbackIds(items: unknown[], fallback: (index: number) => string): string[] {
    const used = new Set(items.flatMap((item) => {
        const id = (item as { 'unique-id'?: unknown } | null)?.['unique-id'];
        return typeof id === 'string' ? [id, id.split('#')[0]] : [];
    }));
    return items.map((_, index) => {
        let id = fallback(index);
        for (let n = 2; used.has(id); n++) id = `${fallback(index)}-${n}`;
        return id;
    });
}
