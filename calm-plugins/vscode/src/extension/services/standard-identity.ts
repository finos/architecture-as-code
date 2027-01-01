import { metadataValue } from '../../webview/transforms/metadata-key';
import type { StandardIdentity } from '../types/messages';
import type { StandardNodeDef } from '../../core/asset-types';

/** Internal node metadata key that carries Hub identity across save and reopen. */
export const STANDARD_IDENTITY_METADATA_KEY = 'hub-identity';

/** Read the persisted identity from a parsed node's canvas data. */
export function persistedStandardIdentity(
    data: Record<string, unknown>
): StandardIdentity | undefined {
    const raw = metadataValue(data.metadata, STANDARD_IDENTITY_METADATA_KEY) as Partial<StandardIdentity> | undefined;
    if (!raw || typeof raw !== 'object' || typeof raw.hubId !== 'string') return undefined;
    return {
        hubId: raw.hubId,
        ...(typeof raw.path === 'string' ? { path: raw.path } : {}),
        ...(typeof raw.variant === 'string' ? { variant: raw.variant } : {}),
    };
}

/** Tagged Hub standards need an identity; local and untagged resources keep the bare stem. */
export function standardIdentity(
    node: Pick<StandardNodeDef, 'namespace' | 'hubId' | 'tags'>
): StandardIdentity | undefined {
    if (!node.namespace || !node.hubId || (!node.tags?.path && !node.tags?.variant)) return undefined;
    return { hubId: node.hubId, path: node.tags.path, variant: node.tags.variant };
}

/** Where a palette entry is from. A drag carries it, as other entries can have the same `id`. */
export function standardSource(node: Pick<StandardNodeDef, 'namespace' | 'hubId' | 'tags'>) {
    return { namespace: node.namespace, hubId: node.hubId, path: node.tags?.path, variant: node.tags?.variant };
}

/** The entry that a drag is of. No other entry takes its place. */
export function findDraggedStandardNode(
    nodes: readonly StandardNodeDef[],
    id: string,
    source: ReturnType<typeof standardSource>
): StandardNodeDef | undefined {
    return nodes.find((n) => n.id === id
        && n.namespace === source.namespace
        && n.hubId === source.hubId
        && n.tags?.path === source.path
        && n.tags?.variant === source.variant);
}

/** React key that keeps same-stem standards in different folders apart. */
export function standardKey(
    node: Pick<StandardNodeDef, 'namespace' | 'id' | 'hubId' | 'tags'>
): string {
    const identity = standardIdentity(node);
    return [node.namespace ?? '', node.id, identity?.hubId ?? '', identity?.path ?? '', identity?.variant ?? ''].join('~');
}

/** Pick the standard a drag or a versioned CURIE refers to when stems collide. */
export function findStandardNode(
    nodes: readonly StandardNodeDef[],
    id: string,
    identity?: Partial<StandardIdentity>,
    version?: string
): StandardNodeDef | undefined {
    const candidates = nodes.filter((n) => n.id === id);

    if (identity?.hubId) {
        const exact = candidates.find((n) =>
            n.hubId === identity.hubId
            && (n.tags?.path ?? '') === (identity.path ?? '')
            && (n.tags?.variant ?? '') === (identity.variant ?? ''));
        if (exact) return exact;
    } else if (identity?.path !== undefined || identity?.variant !== undefined) {
        return asOnHub(candidates.filter((n) =>
            (identity.path === undefined || (n.tags?.path ?? '') === identity.path)
            && (identity.variant === undefined || (n.tags?.variant ?? '') === identity.variant)), identity);
    }

    // A workspace entry comes first in the list, and one of its name stands before any on CALM Hub
    let pool = candidates.filter((n) => n.namespace === candidates[0]?.namespace);
    if (version) {
        const byVersion = pool.filter((n) =>
            n.versions ? n.versions.includes(version) : n.sha === version
        );
        if (byVersion.length > 0) pool = byVersion;
    }
    return asOnHub(pool);
}

/**
 * The one entry that CALM Hub would take: the only one, else the only one with no folder and no
 * variant where the reference names none. Several files that fit are ambiguous.
 */
function asOnHub(
    matches: readonly StandardNodeDef[],
    named?: Partial<StandardIdentity>
): StandardNodeDef | undefined {
    if (matches.length < 2) return matches[0];
    const plain = matches.filter((n) =>
        (named?.path !== undefined || !n.tags?.path) && (named?.variant !== undefined || !n.tags?.variant));
    return plain.length === 1 ? plain[0] : undefined;
}
