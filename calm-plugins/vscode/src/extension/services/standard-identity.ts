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
    // The query of a reference names one folder and variant, so no other file stands in for it
    if (!identity?.hubId && (identity?.path || identity?.variant)) {
        return candidates.find((n) =>
            (n.tags?.path ?? '') === (identity.path ?? '') && (n.tags?.variant ?? '') === (identity.variant ?? ''));
    }
    if (candidates.length < 2) return candidates[0];

    if (identity?.hubId) {
        const exact = candidates.find((n) =>
            n.hubId === identity.hubId
            && (n.tags?.path ?? '') === (identity.path ?? '')
            && (n.tags?.variant ?? '') === (identity.variant ?? ''));
        if (exact) return exact;
    }

    if (version) {
        const byVersion = candidates.filter((n) =>
            n.versions ? n.versions.includes(version) : n.sha === version
        );
        if (byVersion.length > 0) return byVersion.find(untagged) ?? byVersion[0];
    }

    return candidates.find(untagged) ?? candidates[0];
}

/** A missing tag means the unqualified file, as it does on the Hub. */
function untagged(node: StandardNodeDef): boolean {
    return !node.tags?.path && !node.tags?.variant;
}
