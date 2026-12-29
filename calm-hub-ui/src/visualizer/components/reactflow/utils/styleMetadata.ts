/** Reads the styles that CALM tools keep under `_style` in `metadata` (#3194), and the older keys. */

type Item = Record<string, unknown>;

const OLD_RELATIONSHIP_KEYS = ['line-style', 'routing', 'source-handle', 'target-handle', 'direction'];

const isItem = (value: unknown): value is Item => !!value && typeof value === 'object' && !Array.isArray(value);

/** `metadata` is an object or an array of objects. */
function itemsOf(metadata: unknown): Item[] {
    return (Array.isArray(metadata) ? metadata : [metadata]).filter(isItem);
}

function styleKey(items: Item[]): Item | undefined {
    return items.map((item) => item._style).find(isItem);
}

export function relationshipStyle(metadata: unknown): Item {
    const items = itemsOf(metadata);
    // In an array, the older keys were in an item of their own. A key beside other data is the user's.
    const old = Array.isArray(metadata)
        ? items.filter((item) => Object.keys(item).every((key) => OLD_RELATIONSHIP_KEYS.includes(key)))
        : items;
    return Object.assign({}, ...old, styleKey(items));
}

export function nodeStyle(metadata: unknown): Item {
    const items = itemsOf(metadata);
    const old = items.map((item) => item['standard-node-style']).find(isItem);
    return { ...old, ...styleKey(items) };
}
