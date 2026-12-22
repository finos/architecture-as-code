import { fallbackNodeId, fallbackRelationshipId } from './fallback-ids';
import { isObject, patchJsonText, sameJson } from './json-text';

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

    // The canvas reads and writes its layout only in an object. Do not replace metadata of another form.
    if (original.metadata !== undefined && !isObject(original.metadata)) {
        result.metadata = original.metadata;
    } else {
        // Once a node moves, record them all: the automatic layout would move the others on the next load
        const layout = layoutOf(after);
        if (layout && !sameJson(layoutOf(before), layout)) {
            result.metadata = {
                ...(result.metadata as object | undefined),
                _layout: { ...layout, ...layoutOf(result) },
            };
        }
    }
    return sameJson(original, result) ? text : patchJsonText(text, result);
}

function layoutOf(doc: Record<string, unknown>): Record<string, unknown> | undefined {
    const layout = isObject(doc.metadata) ? doc.metadata._layout : undefined;
    return isObject(layout) ? layout : undefined;
}

/** `original` with the changes from `before` to `after`. `name` is the key that holds them. */
function merge(original: unknown, before: unknown, after: unknown, name?: string): unknown {
    if (sameJson(before, after)) return original;
    if (isObject(original) && isObject(before) && isObject(after)) {
        const result: Record<string, unknown> = { ...original };
        for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
            if (sameJson(before[key], after[key])) continue;
            if (after[key] === undefined) delete result[key];
            else result[key] = merge(original[key], before[key], after[key], key);
        }
        return result;
    }
    if (Array.isArray(original) && Array.isArray(before) && Array.isArray(after)) {
        if ([original, before, after].every((list) => list.every(isObject))) {
            return mergeById(original, before, after, name === 'relationships' ? relationshipIdentity : nodeIdentity);
        }
    }
    return after;
}

type Identity = (item: Record<string, unknown>, index: number) => unknown;

const nodeIdentity: Identity = (item, i) => item['unique-id'] ?? fallbackNodeId(i);

/** The canvas writes a containment with no ID back without one, and can move it. Its container finds it. */
const relationshipIdentity: Identity = (item, i) => {
    if (item['unique-id'] !== undefined) return item['unique-id'];
    const type = item['relationship-type'] as Record<string, { container?: unknown } | undefined> | undefined;
    const variant = ['deployed-in', 'composed-of'].find((v) => type?.[v]);
    return variant ? [variant, type![variant]!.container] : fallbackRelationshipId(i);
};

/** Items by identity. A second item with an ID is matched with the second one, so none is lost. */
function keyed(items: unknown[], identity: Identity): Map<string, unknown> {
    const seen = new Map<string, number>();
    return new Map(items.map((item, i) => {
        const id = JSON.stringify(identity(item as Record<string, unknown>, i));
        const count = seen.get(id) ?? 0;
        seen.set(id, count + 1);
        return [JSON.stringify([id, count]), item];
    }));
}

function mergeById(original: unknown[], before: unknown[], after: unknown[], identity: Identity): unknown[] {
    const was = keyed(before, identity);
    const is = keyed(after, identity);
    const result: [string, unknown][] = [];
    for (const [key, item] of keyed(original, identity)) {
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
