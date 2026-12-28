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
/** Names that files have for the left and right connection points, from when each took one end of a line only. */
const OLD_HANDLES = new Map([['left-target', 'left'], ['right-source', 'right']]);

/** The panel does not take these as field names, as a value under one is not the user's to keep. */
export const RESERVED_EDGE_KEYS = [...OLD_KEYS, '_style'];

type Item = Record<string, unknown>;

const isItem = (value: unknown): value is Item => !!value && typeof value === 'object' && !Array.isArray(value);

/** The only values of `direction` that the canvas writes, and so the only ones that it reads. */
const CANVAS_DIRECTIONS: unknown[] = ['none', 'target-to-source'];

const canvasDirection = (value: unknown): string | undefined =>
    CANVAS_DIRECTIONS.includes(value) ? value as string : undefined;

// Another value under one of these keys is the user's data
const isToolValue = (key: string, value: unknown) => key === 'direction'
    ? CANVAS_DIRECTIONS.includes(value)
    : STYLE_KEYS.includes(key) && typeof value === 'string';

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

const handleName = (value: string) => OLD_HANDLES.get(value) ?? value;

const holdsDirection = (value: unknown): value is Item => isItem(value) && canvasDirection(value.direction) !== undefined;

// An item that was only for the canvas stays as an empty one, so that each item keeps its place
function withoutToolKeys(value: unknown): unknown {
    if (!isItem(value)) return value;
    const older = isStyleElement(value);
    return Object.fromEntries(Object.entries(value).filter(([k, v]) =>
        k !== '_style' && !((older || k === 'direction') && isToolValue(k, v))));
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
    const direction = canvasDirection(Array.isArray(metadata) ? metadata.find(holdsDirection)?.direction : old.direction);
    // One entry for each item of a list, so that a pattern that fixes their places still matches
    const edgeMetadata = Array.isArray(metadata)
        ? metadata.map(withoutToolKeys)
        : Object.fromEntries(Object.entries(old).filter(([k, v]) => k !== '_style' && !isToolValue(k, v)));
    return {
        lineStyle: typeof lineStyle === 'string' ? lineStyle : 'solid',
        routing: typeof routing === 'string' ? routing : 'bezier',
        ...(typeof sourceHandle === 'string' ? { sourceHandle: handleName(sourceHandle) } : {}),
        ...(typeof targetHandle === 'string' ? { targetHandle: handleName(targetHandle) } : {}),
        ...(direction ? { direction } : {}),
        edgeMetadata,
    };
}

/**
 * `drawn` with the items that an earlier write added to the list for a direction or style. The drawing
 * does not have them, and `original` can be the file of that write.
 */
function withAddedItems(drawn: Record<string, unknown> | unknown[], original: Record<string, unknown> | unknown[]) {
    if (!Array.isArray(drawn) || !Array.isArray(original)) return drawn;
    return [...drawn, ...original.slice(drawn.length).filter((item) => isItem(item) && Object.keys(item).length === 0)];
}

export function joinEdgeMetadata(
    fields: Partial<EdgeMetadataFields>,
    originalMetadata: unknown,
): Record<string, unknown> | unknown[] | undefined {
    const lineStyle = fields.lineStyle ?? 'solid';
    const routing = fields.routing ?? 'bezier';
    // If the canvas did not change the metadata, keep its original form (an array, {}, or explicit defaults)
    const parsed = splitEdgeMetadata(originalMetadata);
    const edgeMetadata = withAddedItems(fields.edgeMetadata ?? {}, parsed.edgeMetadata);
    if (lineStyle === parsed.lineStyle && routing === parsed.routing
        && fields.sourceHandle === parsed.sourceHandle && fields.targetHandle === parsed.targetHandle
        && canvasDirection(fields.direction) === canvasDirection(parsed.direction)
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
        const changed = canvasDirection(fields.direction) !== parsed.direction;
        return joinArrayMetadata(edgeMetadata, originalMetadata, style,
            changed ? { direction: canvasDirection(fields.direction) } : undefined);
    }
    const direction = canvasDirection(fields.direction);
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
            ...(!change && holdsDirection(item) ? { direction: item.direction } : {}),
        };
    });
    // The index of the first item that fits, or that of a new item
    const place = (...fits: ((element: Item, i: number) => boolean)[]) => {
        for (const fit of fits) {
            const at = elements.findIndex((element, i) => isItem(element) && fit(element, i));
            if (at >= 0) return at;
        }
        return elements.length;
    };
    const put = (at: number, key: Item) => { elements[at] = { ...(elements[at] as Item | undefined), ...key }; };

    if (change?.direction) {
        const held = items.findIndex(holdsDirection);
        put(place((_e, i) => i === held, (element) => !('direction' in element)), { direction: change.direction });
    }

    // Older style keys that are left alone in an item, as their neighbours went, must not start to count
    const uncovered = elements.flatMap((element, i) => (isStyleElement(element) && !isStyleElement(items[i])
        && Object.entries(element).some(([k, v]) => STYLE_KEYS.includes(k) && isToolValue(k, v)) ? [i] : []));
    const further = items.some((e, i) => i !== styled && isItem(e) && '_style' in e);
    if (Object.keys(style).length > 0 || further || uncovered.length > 0) {
        const older = (_e: Item, i: number) => isStyleElement(items[i]) && STYLE_KEYS.some((k) => k in (items[i] as Item));
        const chosen = styled >= 0 ? styled : place(older, (_e, i) => !isStyleElement(items[i]), () => true);
        // The canvas reads the first `_style`, so the style goes before each empty one
        put(Math.min(chosen, ...uncovered), { _style: style });
        uncovered.filter((i) => !('_style' in (elements[i] as Item))).forEach((i) => put(i, { _style: {} }));
    }
    return elements.length > 0 ? elements : undefined;
}
