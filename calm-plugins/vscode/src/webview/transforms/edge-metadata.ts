import { metadataValue } from './metadata-key';

export interface EdgeMetadataFields {
    lineStyle: string;
    routing: string;
    sourceHandle?: string;
    targetHandle?: string;
    direction?: string;
    /** A list when the relationship has list metadata. */
    edgeMetadata: Record<string, unknown> | unknown[];
}

/** Kept under `_style` (#3194). Older documents have them beside the other metadata. */
const STYLE_KEYS = ['line-style', 'routing', 'source-handle', 'target-handle'];
// `direction` says what the relationship means, so it stays outside `_style`
const OLD_KEYS = [...STYLE_KEYS, 'direction'];

/** The panel does not take these as field names, as a value under one is not the user's to keep. */
export const RESERVED_EDGE_KEYS = [...OLD_KEYS, '_style'];

type Item = Record<string, unknown>;

const isItem = (value: unknown): value is Item => !!value && typeof value === 'object' && !Array.isArray(value);

// The tools read and write text. Another value under one of their keys is the user's data.
const isToolValue = (key: string, value: unknown) => OLD_KEYS.includes(key) && typeof value === 'string';

// In array metadata, the older keys were in an element of their own
function isStyleElement(value: unknown): value is Item {
    if (!isItem(value)) return false;
    const keys = Object.keys(value);
    return keys.length > 0 && keys.every((k) => OLD_KEYS.includes(k));
}

function styleOf(metadata: unknown): Item {
    const style = metadataValue(metadata, '_style');
    return isItem(style) ? style : {};
}

function withoutStyle(value: unknown): unknown {
    if (!isItem(value)) return value;
    const { _style, ...rest } = value;
    return rest;
}

// Beside other data, only a direction that the canvas writes is its own. Another value is the user's.
const holdsDirection = (value: unknown): value is Item =>
    isItem(value) && (value.direction === 'none' || value.direction === 'target-to-source');

// A direction item can get the style, and it is then not a style element
const isDirectionItem = (value: unknown): value is Item => isItem(value) && typeof value.direction === 'string'
    && Object.keys(value).every((k) => k === 'direction' || k === '_style');

const isToolOnlyDirection = (value: unknown): value is Item =>
    (isStyleElement(value) && 'direction' in value) || isDirectionItem(value);

/** The place of the direction that the canvas draws, or -1. */
function directionAt(metadata: unknown[]): number {
    const older = metadata.map((e) => isStyleElement(e) && 'direction' in e).lastIndexOf(true);
    if (older >= 0 && (metadata[older] as Item).direction !== null) return older;
    const written = metadata.findIndex(holdsDirection);
    return written >= 0 ? written : metadata.findIndex(isDirectionItem);
}

const holdsCanvasDirection = (value: unknown): value is Item =>
    (isStyleElement(value) && typeof value.direction === 'string') || holdsDirection(value) || isDirectionItem(value);

// An item that was only for the canvas stays as an empty one, so that each item keeps its place
function withoutToolKeys(value: unknown): unknown {
    if (isStyleElement(value)) return Object.fromEntries(Object.entries(value).filter(([k, v]) => !isToolValue(k, v)));
    if (isDirectionItem(value)) return {};
    const rest = withoutStyle(value);
    if (!holdsDirection(rest)) return rest;
    const { direction: _direction, ...others } = rest;
    return others;
}

/** The canvas holds the style and direction apart from the other metadata of a relationship. */
export function splitEdgeMetadata(metadata: unknown): EdgeMetadataFields {
    const old: Item = Array.isArray(metadata)
        ? Object.assign({}, ...metadata.filter(isStyleElement))
        : (metadata ?? {}) as Item;
    const style = styleOf(metadata);
    const {
        'line-style': lineStyle, routing, 'source-handle': sourceHandle, 'target-handle': targetHandle,
    } = { ...old, ...style } as Item;
    const direction = old.direction
        ?? (Array.isArray(metadata) ? (metadata.find(holdsDirection) ?? metadata.find(isDirectionItem))?.direction : undefined);
    // One entry for each item of a list, so that a pattern that fixes their places still matches
    const edgeMetadata = Array.isArray(metadata)
        ? metadata.map(withoutToolKeys)
        : Object.fromEntries(Object.entries(old).filter(([k, v]) => k !== '_style' && !isToolValue(k, v)));
    return {
        lineStyle: typeof lineStyle === 'string' ? lineStyle : 'solid',
        routing: typeof routing === 'string' ? routing : 'bezier',
        ...(typeof sourceHandle === 'string' ? { sourceHandle } : {}),
        ...(typeof targetHandle === 'string' ? { targetHandle } : {}),
        ...(typeof direction === 'string' ? { direction } : {}),
        edgeMetadata,
    };
}

export function joinEdgeMetadata(
    fields: Partial<EdgeMetadataFields>,
    originalMetadata: unknown,
): Record<string, unknown> | unknown[] | undefined {
    const lineStyle = fields.lineStyle ?? 'solid';
    const routing = fields.routing ?? 'bezier';
    const edgeMetadata = fields.edgeMetadata ?? {};
    // If the canvas did not change the metadata, keep its original form (an array, {}, or explicit defaults)
    const parsed = splitEdgeMetadata(originalMetadata);
    // The default, and a pair of lines, have no key. A value that the canvas does not know stays as it is.
    const savedDirection = (direction: unknown) => typeof direction === 'string' && direction !== 'source-to-target' && direction !== 'bidirectional'
        ? direction
        : undefined;
    if (lineStyle === parsed.lineStyle && routing === parsed.routing
        && fields.sourceHandle === parsed.sourceHandle && fields.targetHandle === parsed.targetHandle
        && savedDirection(fields.direction) === savedDirection(parsed.direction)
        && JSON.stringify(edgeMetadata) === JSON.stringify(parsed.edgeMetadata)) {
        return originalMetadata as Record<string, unknown> | unknown[] | undefined;
    }
    // Keys of `_style` that the canvas does not edit stay
    const style: Item = Object.fromEntries(Object.entries(styleOf(originalMetadata)).filter(([k]) => !STYLE_KEYS.includes(k)));
    if (lineStyle && lineStyle !== 'solid') style['line-style'] = lineStyle;
    if (routing && routing !== 'bezier') style['routing'] = routing;
    if (fields.sourceHandle) style['source-handle'] = fields.sourceHandle;
    if (fields.targetHandle) style['target-handle'] = fields.targetHandle;
    if (Array.isArray(edgeMetadata)) {
        const change = savedDirection(fields.direction) !== savedDirection(parsed.direction)
            ? { direction: savedDirection(fields.direction) }
            : undefined;
        // What the saved metadata must read back as
        const drawsLine = (metadata: unknown) => {
            const read = splitEdgeMetadata(metadata);
            return read.lineStyle === lineStyle && read.routing === routing
                && read.sourceHandle === fields.sourceHandle && read.targetHandle === fields.targetHandle;
        };
        const drawsArrow = (metadata: unknown) => {
            const { direction } = splitEdgeMetadata(metadata);
            return change
                ? savedDirection(direction) === change.direction
                : (direction ?? 'source-to-target') === (parsed.direction ?? 'source-to-target');
        };
        return joinArrayMetadata(edgeMetadata, originalMetadata, style, change, drawsLine, drawsArrow);
    }
    const direction = savedDirection(fields.direction);
    const meta: Item = {
        ...edgeMetadata,
        ...(direction ? { direction } : {}),
        ...(Object.keys(style).length > 0 ? { _style: style } : {}),
    };
    if (Object.keys(meta).length === 0) return undefined;
    // Keep the keys where they were
    const originalKeys = Object.keys((originalMetadata ?? {}) as Item);
    return { ...Object.fromEntries(originalKeys.filter((k) => k in meta).map((k) => [k, meta[k]])), ...meta };
}

/** An empty `_style` on the items that `hides` picks stops the canvas reading their keys as older ones. */
function pinned(elements: unknown[], hides: (element: Item, i: number) => boolean): unknown[] {
    return elements.map((element, i) => (isStyleElement(element) && hides(element, i) ? { ...element, _style: {} } : element));
}

/**
 * A `direction` such as `bidirectional` counts only in an item that holds no other data, and there it
 * also comes before a later one. Fields that the user adds to such an item can go to another one.
 */
function separated(elements: unknown[], items: unknown[]): unknown[] {
    const result = [...elements];
    elements.forEach((element, i) => {
        const item = items[i];
        if (!isItem(element) || !isToolOnlyDirection(item) || holdsDirection(item)) return;
        const added = Object.entries(element).filter(([k]) => k !== '_style' && k !== 'direction' && !(k in item));
        if (added.length === 0) return;
        const rest = Object.fromEntries(Object.entries(element).filter(([k]) => !added.some(([name]) => name === k)));
        const other = result.findIndex((e, j) => j !== i && isItem(e) && !isToolOnlyDirection(items[j]));
        result[i] = rest;
        if (other >= 0) result[other] = { ...(result[other] as Item), ...Object.fromEntries(added) };
        else result.push(Object.fromEntries(added));
    });
    return result;
}

/**
 * Puts the tool keys back into `userMetadata`, which has one entry for each item of `original`.
 * An item is added only when no other place reads back as the canvas draws it.
 */
function joinArrayMetadata(
    userMetadata: unknown[],
    original: unknown,
    style: Item,
    change: { direction: string | undefined } | undefined,
    drawsLine: (metadata: unknown) => boolean,
    drawsArrow: (metadata: unknown) => boolean,
): unknown[] | undefined {
    const items: unknown[] = Array.isArray(original) ? original : [];
    const styled = items.findIndex((e) => isItem(e) && '_style' in e);
    const elements = userMetadata.map((element, i) => {
        const item = items[i];
        if (!isItem(item) || !isItem(element)) return element;
        return {
            ...element,
            // The canvas draws the first `_style`. A further one stays as it is.
            ...(i !== styled && '_style' in item ? { _style: item._style } : {}),
            ...(!change && holdsCanvasDirection(item) ? { direction: item.direction } : {}),
        };
    });
    // The places that fit, the best first
    const places = (list: unknown[], fits: ((i: number) => boolean)[]) =>
        [...new Set(fits.flatMap((fit) => list.flatMap((element, i) => (isItem(element) && fit(i) ? [i] : []))))];
    const put = (list: unknown[], at: number | undefined, key: Item) => (at === undefined
        ? [...list, key]
        : list.map((element, i) => (i === at ? { ...(element as Item), ...key } : element)));

    let directed = elements;
    if (change?.direction) {
        const counted = directionAt(items);
        // An item with a direction of the user cannot take the direction of the canvas
        const free = (i: number) => (elements[i] as Item).direction === undefined;
        const [at] = places(elements, [(i) => i === counted && free(i), (i) => !isStyleElement(items[i]) && free(i), free]);
        directed = put(elements, at, { direction: change.direction });
    }

    // An empty `_style` stays before a further one, which would else take its place
    const further = items.some((e, i) => i !== styled && isItem(e) && '_style' in e);
    let candidates = [directed];
    if (Object.keys(style).length > 0 || further) {
        const older = (i: number) => isStyleElement(items[i]) && STYLE_KEYS.some((k) => k in (items[i] as Item));
        const targets = places(directed, [(i) => i === styled, older, (i) => !isStyleElement(items[i]), () => true]);
        // Last, an item of its own
        candidates = [...targets, undefined].map((at) => put(directed, at, { _style: style }));
    }
    // The first that reads back as drawn. A direction of the user can leave no such one for the arrow.
    const isNew = (_element: Item, i: number) => !isStyleElement(items[i]);
    // Such a direction is not drawn, and it hides one that is
    const isNotText = (element: Item) => element.direction !== undefined && typeof element.direction !== 'string';
    const variants = candidates.flatMap((list) => [list, separated(list, items)].flatMap((laid) => [
        laid,
        pinned(laid, isNew),
        pinned(laid, isNotText),
        pinned(pinned(laid, isNew), isNotText),
    ]));
    const result = variants.find((list) => drawsLine(list) && drawsArrow(list))
        ?? variants.find(drawsLine)
        ?? variants[0]!;
    return result.length > 0 ? result : undefined;
}
