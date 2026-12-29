import { metadataValue, withMetadataKey } from '../../transforms/metadata-key';

type Doc = Record<string, unknown>;
type Items = Array<Record<string, unknown>>;

/** The document with the patterns it applied, plus `patternId`. */
export function withPattern(doc: Doc, patternId: string): Doc {
    const value = metadataValue(doc.metadata, 'patterns');
    const recorded: unknown = value === undefined ? [] : value;
    // Another form is the user's own data, and the pattern is then not recorded
    if (!Array.isArray(recorded) || !recorded.every((id) => typeof id === 'string')) return doc;
    const applied = recorded as string[];
    const patterns = applied.includes(patternId) ? applied : [...applied, patternId];
    return { ...doc, metadata: withMetadataKey(doc.metadata, 'patterns', patterns) };
}

/**
 * The document with the nodes, relationships and flows of the pattern that it does not have yet, by ID.
 * Nothing in the arguments changes: `current` can hold arrays of the canvas store, and the guard that
 * judges the result compares it with the document as it was.
 */
export function applyPatternTo(current: Doc, pattern: Doc, patternId: string): Doc {
    const merged: Doc = { ...current };
    for (const key of ['nodes', 'relationships', 'flows'] as const) {
        const existing = (current[key] as Items | undefined) ?? [];
        const ids = new Set(existing.map((item) => item['unique-id']));
        const added = ((pattern[key] as Items | undefined) ?? []).filter((item) => !ids.has(item['unique-id']));
        if (key !== 'flows' || existing.length + added.length > 0 || key in current) merged[key] = [...existing, ...added];
    }
    return withPattern(merged, patternId);
}
