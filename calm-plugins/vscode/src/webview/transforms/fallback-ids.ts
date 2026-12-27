/**
 * The identity of a node or relationship that has no `unique-id`, from its place in the file.
 * The parser and the writer must give the same one, or an edit adds a second item.
 */
export const fallbackNodeId = (index: number) => `node-${index}`;
export const fallbackRelationshipId = (index: number) => `edge-${index}`;
export const fallbackFlowId = (index: number) => `flow-${index}`;

/** An `interacts` relationship has a line to each target. */
export const interactsLineId = (relationshipId: string, target: string) => `${relationshipId}#${target}`;

type Listed = { 'unique-id'?: unknown; 'relationship-type'?: { connects?: unknown; interacts?: { nodes?: unknown } } } | null;

/** The line IDs that an item would give with `id`. */
function lineIds(item: Listed, id: string): string[] {
    const type = item?.['relationship-type'];
    const targets = type?.connects ? undefined : type?.interacts?.nodes;
    return Array.isArray(targets) ? targets.map((target) => interactsLineId(id, String(target))) : [];
}

/** The fallback ID for each place in `items`. Neither it nor its line IDs are a `unique-id` of the list. */
export function fallbackIds(items: unknown[], fallback: (index: number) => string): string[] {
    const used = new Set(items.map((item) => (item as Listed)?.['unique-id']));
    return items.map((item, index) => {
        let id = fallback(index);
        for (let n = 2; [id, ...lineIds(item as Listed, id)].some((taken) => used.has(taken)); n++) {
            id = `${fallback(index)}-${n}`;
        }
        return id;
    });
}
