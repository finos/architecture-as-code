/**
 * The identity of a node or relationship that has no `unique-id`, from its place in the file.
 * The parser and the writer must give the same one, or an edit adds a second item.
 */
export const fallbackNodeId = (index: number) => `node-${index}`;
export const fallbackRelationshipId = (index: number) => `edge-${index}`;
export const fallbackFlowId = (index: number) => `flow-${index}`;

/** The fallback ID for each place in `items`. It differs from each `unique-id` of the list. */
export function fallbackIds(items: unknown[], fallback: (index: number) => string): string[] {
    const used = new Set(items.map((item) => (item as { 'unique-id'?: unknown } | null)?.['unique-id']));
    return items.map((_, index) => {
        let id = fallback(index);
        for (let n = 2; used.has(id); n++) id = `${fallback(index)}-${n}`;
        return id;
    });
}
