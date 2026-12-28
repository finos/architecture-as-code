import { has, isObject, patchJsonText, sameButId, sameJson } from './json-text';
import { metadataValue, withMetadataKey } from './metadata-key';

/**
 * The document after a canvas edit. `before` and `after` are the documents that the canvas builds
 * from its drawing without and with the edit. Only their differences go into `text`: what the canvas
 * cannot draw, or writes differently, is the same in both and so stays as the file has it.
 */
export function applyCanvasEdit(text: string, before: unknown, after: unknown): string {
    if (sameJson(before, after)) return text;
    const original: unknown = text.trim() ? JSON.parse(text) : undefined;
    if (!isObject(original) || !isObject(before) || !isObject(after)) return patchJsonText(text, after);

    const result = merge(original, before, after) as Record<string, unknown>;

    // Once a node moves, record them all: the automatic layout would move the others on the next load
    const layout = layoutOf(after);
    if (layout && !sameJson(layoutOf(before), layout)) {
        result.metadata = withMetadataKey(result.metadata, '_layout', { ...layout, ...layoutOf(result) });
    }
    return sameJson(original, result) ? text : patchJsonText(text, result);
}

function layoutOf(doc: Record<string, unknown>): Record<string, unknown> | undefined {
    const layout = metadataValue(doc.metadata, '_layout');
    return isObject(layout) ? layout : undefined;
}

/** `original` with the changes from `before` to `after`. */
function merge(original: unknown, before: unknown, after: unknown): unknown {
    if (sameJson(before, after)) return original;
    if (isObject(original) && isObject(before) && isObject(after)) {
        const result: Record<string, unknown> = { ...original };
        for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
            if (sameJson(before[key], after[key])) continue;
            if (after[key] === undefined) {
                delete result[key];
                continue;
            }
            const old = has(before, key) || has(original, key) ? undefined : renamedFrom(original, before, after, key);
            result[key] = old === undefined ? merge(original[key], before[key], after[key]) : original[old];
        }
        return result;
    }
    if (Array.isArray(original) && Array.isArray(before) && Array.isArray(after)) {
        if ([original, before, after].every((list) => list.every(isObject))) {
            return mergeById(original, before, after);
        }
    }
    return after;
}

type Item = Record<string, unknown>;

/** The name that the entry `key` had: one that is gone, and that had the same value. */
function renamedFrom(original: Item, before: Item, after: Item, key: string): string | undefined {
    return Object.keys(before).find((old) => !has(after, old) && has(original, old) && sameJson(before[old], after[key]));
}

/**
 * Keys for items by `unique-id`, or by place in a list whose items have none, such as transitions.
 * A second item with an ID gets its own key, so none is lost.
 */
function keyed(items: unknown[]): Map<string, unknown> {
    const seen = new Map<string, number>();
    return new Map(items.map((value, i) => {
        const id = JSON.stringify((value as Item)['unique-id'] ?? i);
        const count = seen.get(id) ?? 0;
        seen.set(id, count + 1);
        return [JSON.stringify([id, count]), value];
    }));
}

function mergeById(original: unknown[], before: unknown[], after: unknown[]): unknown[] {
    const was = keyed(before);
    const is = keyed(after);
    // A renamed item goes under its old key, so that it keeps its place and the rest of its text
    for (const [key, item] of [...is]) {
        const old = was.has(key) ? undefined : [...was].find(([k, v]) => !is.has(k) && sameButId(v, item))?.[0];
        if (old === undefined) continue;
        is.delete(key);
        is.set(old, item);
    }
    const result: [string, unknown][] = [];
    for (const [key, item] of keyed(original)) {
        if (!was.has(key)) result.push([key, item]);
        else if (is.has(key)) result.push([key, merge(item, was.get(key), is.get(key))]);
    }
    // New items, and changed items that the file does not have, go after the item they follow
    let previous: string | undefined;
    for (const [key, item] of is) {
        if (!result.some(([k]) => k === key) && !(was.has(key) && sameJson(was.get(key), item))) {
            const at = result.findIndex(([k]) => k === previous);
            result.splice(at < 0 ? result.length : at + 1, 0, [key, item]);
        }
        previous = key;
    }
    return result.map(([, item]) => item);
}
