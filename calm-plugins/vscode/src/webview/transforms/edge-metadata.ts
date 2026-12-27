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
    const entries = Object.entries(value);
    return entries.length > 0 && entries.every(([k, v]) => isToolValue(k, v));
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

const isToolOnlyDirection = (value: unknown) => isDirectionItem(value) || (isStyleElement(value) && 'direction' in value);

/**
 * The place of the direction that counts, or -1. The last item that is only for the canvas counts, and it
 * still does after its style moves to `_style`.
 */
function directionAt(metadata: unknown[]): number {
    let own = metadata.length - 1;
    while (own >= 0 && !isToolOnlyDirection(metadata[own])) own--;
    return own >= 0 ? own : metadata.findIndex(holdsDirection);
}

const holdsCanvasDirection = (value: unknown): boolean => isStyleElement(value) && 'direction' in value
    || holdsDirection(value) || isDirectionItem(value);

// An item that was only for the canvas stays as an empty one, so that each item keeps its place
function withoutToolKeys(value: unknown): unknown {
    if (isStyleElement(value) || isDirectionItem(value)) return {};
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
    const direction = Array.isArray(metadata)
        ? (metadata[directionAt(metadata)] as Item | undefined)?.direction
        : old.direction;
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
    const savedDirection = (direction: string | undefined) => direction === 'none' || direction === 'target-to-source' ? direction : undefined;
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
        const directionChanged = savedDirection(fields.direction) !== savedDirection(parsed.direction);
        return joinArrayMetadata(edgeMetadata, originalMetadata, style,
            directionChanged ? { direction: savedDirection(fields.direction) } : undefined);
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

/**
 * Puts the tool keys back into `userMetadata`, which has one entry for each item of `original`.
 * An item is added only when there is none to take a key.
 */
function joinArrayMetadata(
    userMetadata: unknown[],
    original: unknown,
    style: Item,
    change: { direction: string | undefined } | undefined,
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
    // The first item that fits gets the key
    const place = (fits: ((i: number) => boolean)[], key: Item) => {
        for (const fit of fits) {
            const at = elements.findIndex((element, i) => isItem(element) && fit(i));
            if (at >= 0) {
                elements[at] = { ...(elements[at] as Item), ...key };
                return;
            }
        }
        elements.push(key);
    };
    if (change?.direction) {
        const counted = directionAt(items);
        // An item with a direction of the user cannot take the direction of the canvas
        const free = (i: number) => (elements[i] as Item).direction === undefined;
        place([(i) => i === counted && free(i), (i) => !isStyleElement(items[i]) && free(i), free],
            { direction: change.direction });
    }
    // An empty `_style` stays before a further one, which would else take its place
    const further = items.some((e, i) => i !== styled && isItem(e) && '_style' in e);
    if (Object.keys(style).length > 0 || further) {
        const older = (i: number) => isStyleElement(items[i]) && STYLE_KEYS.some((k) => k in (items[i] as Item));
        place([(i) => i === styled, older, (i) => !isStyleElement(items[i]), () => true], { _style: style });
    }
    return elements.length > 0 ? elements : undefined;
}
