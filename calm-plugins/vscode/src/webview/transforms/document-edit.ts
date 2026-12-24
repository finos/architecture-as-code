import { fallbackNodeId } from './fallback-ids';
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
            return mergeById(original, before, after, traitsOf[name ?? '']);
        }
    }
    return after;
}

type Item = Record<string, unknown>;

/**
 * What an item with no `unique-id` is matched by, best match first. Its place in the file cannot
 * identify it: the canvas keeps its temporary ID when a deletion moves the item up.
 */
type Traits = (item: Item) => unknown[];

const nodeTraits: Traits = (node) => {
    const same = [node.name, node['node-type'] ?? 'system'];
    return [[...same, node.description ?? ''], same];
};

const relationshipTraits: Traits = (rel) => {
    type Body = { container?: unknown; actor?: unknown; nodes?: unknown; source?: { node?: unknown }; destination?: { node?: unknown } };
    const [variant, body] = Object.entries((rel['relationship-type'] ?? {}) as Record<string, Body>)[0] ?? [];
    // What it connects. The members of a containment can change, so only its container counts.
    const ends = [variant, body?.container, body?.source?.node, body?.destination?.node, body?.actor,
        variant === 'interacts' ? body?.nodes : undefined];
    const labelled = [...ends, rel.protocol ?? '', rel.description ?? ''];
    return [[...labelled, rel.metadata ?? {}], labelled, ends];
};

const traitsOf: Record<string, Traits | undefined> = { nodes: nodeTraits, relationships: relationshipTraits };

/** Keys for items by `unique-id`. A second item with an ID gets its own key, so none is lost. */
function keyed(items: unknown[], traits: Traits | undefined): Map<string, unknown> {
    const seen = new Map<string, number>();
    return new Map(items.map((value, i) => {
        const item = value as Item;
        const id = JSON.stringify(item['unique-id'] ?? (traits ? traits(item).slice(-1)[0] : fallbackNodeId(i)));
        const count = seen.get(id) ?? 0;
        seen.set(id, count + 1);
        return [JSON.stringify([id, count]), value];
    }));
}

/** The file's items, each under the key of the item that the canvas had for it. */
function keyedOriginal(original: unknown[], was: Map<string, unknown>, traits: Traits | undefined): [string, unknown][] {
    const entries = [...keyed(original, traits)];
    if (!traits) return entries;
    const unnamed = entries.filter(([, item]) => (item as Item)['unique-id'] === undefined);
    const free = new Map(was);
    for (const [key, item] of entries) if ((item as Item)['unique-id'] !== undefined) free.delete(key);
    const matched = new Map<unknown, string>();
    for (let tier = 0; tier < traits({}).length; tier++) {
        for (const [, item] of unnamed) {
            if (matched.has(item)) continue;
            const match = [...free].find(([, other]) => {
                // The canvas gives a node with no name its temporary ID as the name
                const named = { ...(item as Item), name: (item as Item).name ?? (other as Item)['unique-id'] };
                return sameJson(traits(named)[tier], traits(other as Item)[tier]);
            });
            if (!match) continue;
            matched.set(item, match[0]);
            free.delete(match[0]);
        }
    }
    return entries.map(([key, item]) => {
        if ((item as Item)['unique-id'] !== undefined) return [key, item];
        // With no match, the canvas does not have it: a key of its own keeps it as it is
        return [matched.get(item) ?? `unmatched ${key}`, item];
    });
}

function mergeById(original: unknown[], before: unknown[], after: unknown[], traits: Traits | undefined): unknown[] {
    const was = keyed(before, traits);
    const is = keyed(after, traits);
    const result: [string, unknown][] = [];
    for (const [key, item] of keyedOriginal(original, was, traits)) {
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
