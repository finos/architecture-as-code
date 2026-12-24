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

type Item = Record<string, unknown>;

const isItem = (value: unknown): value is Item => !!value && typeof value === 'object' && !Array.isArray(value);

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

const userElements = (metadata: unknown[]) => metadata.filter((e) => !isStyleElement(e));

// Beside other data, only a direction that the canvas writes is its own. Another value is the user's.
const holdsDirection = (value: unknown): value is Item =>
    isItem(value) && (value.direction === 'none' || value.direction === 'target-to-source');

// A direction item can get the style, and it is then not a style element
const isDirectionItem = (value: unknown): value is Item => isItem(value) && typeof value.direction === 'string'
    && Object.keys(value).every((k) => k === 'direction' || k === '_style');

function withoutToolKeys(value: unknown): unknown {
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
    const edgeMetadata = Array.isArray(metadata)
        ? userElements(metadata).map(withoutToolKeys)
        : Object.fromEntries(Object.entries(old).filter(([k]) => k !== '_style' && !OLD_KEYS.includes(k)));
    return {
        lineStyle: (lineStyle as string | undefined) ?? 'solid',
        routing: (routing as string | undefined) ?? 'bezier',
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
    // A direction that the user did not change stays in its item
    const unchanged = Array.isArray(originalMetadata) && savedDirection(fields.direction) === savedDirection(parsed.direction);
    const direction = unchanged ? undefined : savedDirection(fields.direction);
    const tool: Item = {
        ...(direction ? { direction } : {}),
        ...(Object.keys(style).length > 0 ? { _style: style } : {}),
    };
    if (Array.isArray(edgeMetadata)) return joinArrayMetadata(edgeMetadata, tool, originalMetadata, unchanged);
    const meta: Item = { ...edgeMetadata, ...tool };
    if (Object.keys(meta).length === 0) return undefined;
    // Keep the keys where they were
    const originalKeys = Object.keys((originalMetadata ?? {}) as Item);
    return { ...Object.fromEntries(originalKeys.filter((k) => k in meta).map((k) => [k, meta[k]])), ...meta };
}

function joinArrayMetadata(userMetadata: unknown[], tool: Item, original: unknown, keepDirections: boolean): unknown[] | undefined {
    const elements = [...userMetadata];
    const originalItems: unknown[] = Array.isArray(original) ? original : [];
    if (keepDirections) {
        userElements(originalItems).forEach((item, i) => {
            const element = elements[i];
            if ((holdsDirection(item) || isDirectionItem(item)) && isItem(element)) elements[i] = { ...element, direction: item['direction'] };
        });
    }
    // A direction that had an item to itself gets it back
    const own = keepDirections
        ? originalItems.flatMap((e, at) => (isStyleElement(e) && typeof e['direction'] === 'string' ? [{ at, item: { direction: e['direction'] } }] : []))
        : [];
    // With no other item, one of these takes the style
    const onlyOwn = elements.length === 0;
    if (onlyOwn) elements.push(...own.map(({ item }) => item));
    // A pattern can fix the number of elements, so add one only when there is none
    if (Object.keys(tool).length > 0) {
        const styled = Array.isArray(original) ? Math.max(0, userElements(original).findIndex((e) => isItem(e) && '_style' in e)) : 0;
        // An item with a direction of the user cannot take the direction of the canvas
        const free = (e: unknown): e is Item => isItem(e) && (!('direction' in tool) || e.direction === undefined);
        const at = free(elements[styled]) ? styled : elements.findIndex(free);
        const element = elements[at];
        if (isItem(element)) elements[at] = { ...element, ...tool };
        else elements.push(tool);
    }
    // Apart from the style, so that the direction that counts stays the same
    if (!onlyOwn) own.forEach(({ at, item }) => elements.splice(at, 0, item));
    return elements.length > 0 ? elements : undefined;
}
