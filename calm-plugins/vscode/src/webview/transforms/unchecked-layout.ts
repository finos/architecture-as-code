import { namesPattern } from '../../core/calm-schemas';
import { isObject, patchJsonText, sameJson } from './json-text';
import { metadataValue } from './metadata-key';

/**
 * `after` without a `_layout` that it adds to list metadata, in a document that names a pattern. The
 * canvas does not check the constraints of a pattern (#4234), and the pattern can forbid the key.
 * Returns `before` when the layout was the only difference.
 */
export function withoutUncheckedLayout(before: string | null, after: string): string {
    if (!before?.trim()) return after;
    const original = JSON.parse(before) as Record<string, unknown>;
    const edited = JSON.parse(after) as Record<string, unknown>;
    const { metadata } = original;
    if (!namesPattern(original.$schema) || !Array.isArray(metadata) || metadataValue(metadata, '_layout') !== undefined) return after;
    if (!Array.isArray(edited.metadata) || metadataValue(edited.metadata, '_layout') === undefined) return after;

    const items = edited.metadata.map((item: unknown) => {
        if (!isObject(item)) return item;
        const { _layout, ...rest } = item as Record<string, unknown>;
        return rest;
    });
    // An item was added for the key only when the list was empty
    const kept = metadata.length === 0 ? items.filter((item) => !sameJson(item, {})) : items;
    const result = { ...edited, metadata: kept };
    return sameJson(original, result) ? before : patchJsonText(after, result);
}
