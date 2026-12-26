/**
 * The layout and styles that CALM tools keep in `metadata` (#3552, #3194). They change how a diagram
 * is drawn and not the model, so the architecture diff reports them apart.
 *
 * A key counts only when its value has the type that the tools read. Any other value is data of the
 * user, and stays in the model.
 */

type Item = Record<string, unknown>;

const OLD_RELATIONSHIP_STYLE_KEYS = ['line-style', 'routing', 'source-handle', 'target-handle'];
const DEFAULTS: Item = { 'line-style': 'solid', routing: 'bezier' };

const isItem = (value: unknown): value is Item => !!value && typeof value === 'object' && !Array.isArray(value);

const isEmpty = (value: unknown): boolean => !!value && typeof value === 'object' && Object.keys(value).length === 0;

const itemsOf = (metadata: unknown): Item[] => [metadata].flat().filter(isItem);

/** The objects under `key`. The tools read the first; a change to another one is a change too. */
const valuesOf = (metadata: unknown, key: string): Item[] => itemsOf(metadata).map((item) => item[key]).filter(isItem);

const isPresentation = (key: string, value: unknown): boolean =>
    OLD_RELATIONSHIP_STYLE_KEYS.includes(key) ? typeof value === 'string' : isItem(value);

/** In array metadata the older relationship keys are style only in an element of their own. */
function holdsOldStyle(item: Item, inArray: boolean): boolean {
    return !inArray || Object.keys(item).every((k) => k === 'direction' || OLD_RELATIONSHIP_STYLE_KEYS.includes(k));
}

function withoutEmptyEnd(elements: unknown[]): unknown[] {
    let end = elements.length;
    while (end > 0 && isEmpty(elements[end - 1])) end--;
    return elements.slice(0, end);
}

/**
 * `item` with `metadata` less `drop`. A pattern matches the elements of a list by position, so each
 * one keeps its place. Only empty elements at the end of a list, and empty metadata, are removed,
 * also where there is nothing to drop, so that both sides of a comparison lose them.
 */
function withoutKeys<T>(item: T, drop: (element: Item) => string[]): T {
    const { metadata, ...rest } = item as Item;
    if (metadata === undefined) return item;
    const strip = (element: unknown) => {
        if (!isItem(element)) return element;
        const keys = drop(element);
        return Object.fromEntries(Object.entries(element).filter(([k, v]) => !(keys.includes(k) && isPresentation(k, v))));
    };
    const stripped = Array.isArray(metadata) ? withoutEmptyEnd(metadata.map(strip)) : strip(metadata);
    return (isEmpty(stripped) ? rest : { ...rest, metadata: stripped }) as T;
}

export const nodeModel = <T>(node: T): T => withoutKeys(node, () => ['_style', 'standard-node-style']);

export function relationshipModel<T>(relationship: T): T {
    const inArray = Array.isArray((relationship as Item).metadata);
    return withoutKeys(relationship, (element) =>
        holdsOldStyle(element, inArray) ? ['_style', ...OLD_RELATIONSHIP_STYLE_KEYS] : ['_style']);
}

export const architectureModel = <T>(architecture: T): T => withoutKeys(architecture, () => ['_layout']);

/** The first object under `key`, which the tools read, with any further one apart so that it still compares. */
function drawn(metadata: unknown, key: string): Item {
    const [first, ...more] = valuesOf(metadata, key);
    return { ...first, ...(more.length > 0 && { [`more ${key}`]: more }) };
}

export function nodeStyle(node: unknown): Item {
    const metadata = (node as Item).metadata;
    return { ...drawn(metadata, 'standard-node-style'), ...drawn(metadata, '_style') };
}

/** The same style in the old keys and in `_style` compares equal, so a migration is not a change. */
export function relationshipStyle(relationship: unknown): Item {
    const metadata = (relationship as Item).metadata;
    const inArray = Array.isArray(metadata);
    const older = itemsOf(metadata)
        .filter((item) => holdsOldStyle(item, inArray))
        .flatMap((item) => Object.entries(item).filter(([k, v]) => OLD_RELATIONSHIP_STYLE_KEYS.includes(k) && isPresentation(k, v)));
    const style = { ...Object.fromEntries(older), ...drawn(metadata, '_style') };
    return Object.fromEntries(Object.entries(style).filter(([k, v]) => DEFAULTS[k] !== v));
}

export const layoutsOf = (architecture: unknown): Item[] => valuesOf((architecture as Item).metadata, '_layout');
