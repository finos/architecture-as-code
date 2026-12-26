/** `metadata` is an object or an array of objects. A tool key lives in the item that has it, else the first. */

type Item = Record<string, unknown>;

const isItem = (value: unknown): value is Item => !!value && typeof value === 'object' && !Array.isArray(value);

export function metadataValue(metadata: unknown, key: string): unknown {
    return [metadata].flat().filter(isItem).find((item) => key in item)?.[key];
}

/** `metadata` with `key` set. An item is added only to an empty array, as a pattern can fix the count. */
export function withMetadataKey(metadata: unknown, key: string, value: unknown): unknown {
    if (metadata === undefined) return { [key]: value };
    if (isItem(metadata)) return { ...metadata, [key]: value };
    if (!Array.isArray(metadata)) return metadata;
    if (metadata.length === 0) return [{ [key]: value }];
    const holder = metadata.findIndex((item) => isItem(item) && key in item);
    const at = holder >= 0 ? holder : metadata.findIndex(isItem);
    return at < 0 ? metadata : metadata.map((item, i) => (i === at ? { ...item, [key]: value } : item));
}
