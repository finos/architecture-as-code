/**
 * The layout and styles that CALM tools keep in `metadata` (#3552, #3194). They change how a diagram
 * is drawn and not the model, so the architecture diff reports them apart.
 */

type Item = Record<string, unknown>;

const OLD_RELATIONSHIP_STYLE_KEYS = ['line-style', 'routing', 'source-handle', 'target-handle'];
const DEFAULTS: Item = { 'line-style': 'solid', routing: 'bezier' };

const isItem = (value: unknown): value is Item => !!value && typeof value === 'object' && !Array.isArray(value);

const itemsOf = (metadata: unknown): Item[] => [metadata].flat().filter(isItem);

const valueOf = (metadata: unknown, key: string): Item => {
    const value = itemsOf(metadata).map((item) => item[key]).find(isItem);
    return value ?? {};
};

/** In array metadata the older relationship keys are style only in an element of their own. */
function holdsOldStyle(item: Item, inArray: boolean): boolean {
    return !inArray || Object.keys(item).every((k) => k === 'direction' || OLD_RELATIONSHIP_STYLE_KEYS.includes(k));
}

const isEmpty = (value: unknown): boolean => !!value && typeof value === 'object' && Object.keys(value).length === 0;

/**
 * `item` with `metadata` less `drop`. Empty elements and empty metadata are removed, also where there is
 * nothing to drop, so that both sides of a comparison lose them.
 */
function withoutKeys<T>(item: T, drop: (element: Item) => string[]): T {
    const { metadata, ...rest } = item as Item;
    if (metadata === undefined) return item;
    const strip = (element: unknown) => isItem(element)
        ? Object.fromEntries(Object.entries(element).filter(([k]) => !drop(element).includes(k)))
        : element;
    const stripped = Array.isArray(metadata) ? metadata.map(strip).filter((element) => !isEmpty(element)) : strip(metadata);
    return (isEmpty(stripped) ? rest : { ...rest, metadata: stripped }) as T;
}

export const nodeModel = <T>(node: T): T => withoutKeys(node, () => ['_style', 'standard-node-style']);

export function relationshipModel<T>(relationship: T): T {
    const inArray = Array.isArray((relationship as Item).metadata);
    return withoutKeys(relationship, (element) =>
        holdsOldStyle(element, inArray) ? ['_style', ...OLD_RELATIONSHIP_STYLE_KEYS] : ['_style']);
}

export const architectureModel = <T>(architecture: T): T => withoutKeys(architecture, () => ['_layout']);

export function nodeStyle(node: unknown): Item {
    const metadata = (node as Item).metadata;
    return { ...valueOf(metadata, 'standard-node-style'), ...valueOf(metadata, '_style') };
}

/** The same style in the old keys and in `_style` compares equal, so a migration is not a change. */
export function relationshipStyle(relationship: unknown): Item {
    const metadata = (relationship as Item).metadata;
    const inArray = Array.isArray(metadata);
    const old = itemsOf(metadata)
        .filter((item) => holdsOldStyle(item, inArray))
        .flatMap((item) => Object.entries(item).filter(([k]) => OLD_RELATIONSHIP_STYLE_KEYS.includes(k)));
    const style = { ...Object.fromEntries(old), ...valueOf(metadata, '_style') };
    return Object.fromEntries(Object.entries(style).filter(([k, v]) => DEFAULTS[k] !== v));
}

export const layoutOf = (architecture: unknown): Item => valueOf((architecture as Item).metadata, '_layout');
