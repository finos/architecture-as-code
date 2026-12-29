/**
 * The `unique-id`s of a document. As in `calm validate`, nodes, interfaces and relationships share one
 * namespace. Flows have their own.
 */
export type IdKind = 'node' | 'interface' | 'relationship' | 'flow';

export interface IdItem {
    kind: IdKind;
    /** `unique-id` as the file has it, which can be anything. */
    id: unknown;
    path: (string | number)[];
}

export interface IdProblems {
    /** How many items have no `unique-id`. */
    missing: number;
    /** The IDs that more than one item has, and those that are not text. */
    invalid: string[];
}

type Item = Record<string, unknown>;

const isItem = (value: unknown): value is Item => !!value && typeof value === 'object' && !Array.isArray(value);

const listAt = (value: unknown, path: (string | number)[]) => (Array.isArray(value)
    ? value.flatMap((item, i) => (isItem(item) ? [{ item, path: [...path, i] }] : []))
    : []);

export function idItems(document: unknown): IdItem[] {
    const root = isItem(document) ? document : {};
    const toIdItem = (kind: IdKind) => ({ item, path }: { item: Item; path: (string | number)[] }): IdItem =>
        ({ kind, id: item['unique-id'], path });
    const nodes = listAt(root.nodes, ['nodes']);
    return [
        ...nodes.map(toIdItem('node')),
        ...nodes.flatMap(({ item, path }) => listAt(item.interfaces, [...path, 'interfaces'])).map(toIdItem('interface')),
        ...listAt(root.relationships, ['relationships']).map(toIdItem('relationship')),
        ...listAt(root.flows, ['flows']).map(toIdItem('flow')),
    ];
}

/** Every ID of the document, so that a new one can differ from each. */
export function idsIn(document: unknown): Set<string> {
    return new Set(idItems(document).flatMap(({ id }) => (typeof id === 'string' && id ? [id] : [])));
}

export const isMissingId = (id: unknown) => id === undefined || id === null || id === '';

/** The items that have the ID of an earlier one, with that earlier one. */
export function duplicateIds(document: unknown): { item: IdItem; first: IdItem }[] {
    const namespaces = { entity: new Map<unknown, IdItem>(), flow: new Map<unknown, IdItem>() };
    return idItems(document).flatMap((item) => {
        if (isMissingId(item.id)) return [];
        const seen = namespaces[item.kind === 'flow' ? 'flow' : 'entity'];
        const first = seen.get(item.id);
        if (first) return [{ item, first }];
        seen.set(item.id, item);
        return [];
    });
}

/** Why the canvas cannot edit the document, or null when each item has its own ID. */
export function findIdProblems(document: unknown): IdProblems | null {
    const items = idItems(document);
    const missing = items.filter(({ id }) => isMissingId(id)).length;
    const notText = items.map(({ id }) => id).filter((id) => !isMissingId(id) && typeof id !== 'string');
    const invalid = [...new Set([...duplicateIds(document).map(({ item }) => item.id), ...notText]
        .map((id) => (typeof id === 'string' ? id : JSON.stringify(id))))];
    return missing || invalid.length ? { missing, invalid } : null;
}
