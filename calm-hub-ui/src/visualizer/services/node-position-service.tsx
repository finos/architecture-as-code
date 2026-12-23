import type { Node } from '@xyflow/react';
import {
    getNodeHeight,
    getNodeWidth,
    reflowContainersToFitChildren,
    sortContainersDeepestFirst,
} from '../components/reactflow/utils/layoutUtils.js';
import { GRAPH_LAYOUT } from '../components/reactflow/utils/constants.js';
import { foldedOf } from '../components/reactflow/utils/fold.js';

export interface StoredNodePosition {
    id: string;
    position: { x: number; y: number };
    width?: number;
    height?: number;
}

/**
 * Remembers a custom node layout (positions the user dragged nodes to) so it is
 * restored when they navigate away and back to the same diagram, instead of
 * resetting to the auto-generated layout.
 *
 * Keyed by the diagram key (namespace/id, see `viewportKey`) rather than the
 * diagram title, so distinct architectures that happen to share a title do not
 * collide. This is a personal, unsaved scratch layer: it holds only what *this*
 * user has dragged and never synced to the server. The shared, saved default
 * layout is fetched separately (see `layout-service.ts`) and takes lower
 * precedence than this scratch layer, so a user's in-progress drag is never
 * silently discarded — see `useDefaultLayout`.
 */
const STORAGE_PREFIX = 'calm-hub:node-positions:';

const storageKeyFor = (key: string) => `${STORAGE_PREFIX}${key}`;

/**
 * A diagram key has exactly this many `/`-separated segments — see
 * `buildViewportKey`. Exported so `legacyStorageKeyFor` and any other code
 * that needs to recognise the shape (rather than build it) shares the same
 * constant instead of a bare `3` magic number.
 */
export const VIEWPORT_KEY_SEGMENTS = 3;

/**
 * Builds the diagram key identifying a resource's viewport/scratch-position/
 * default-layout storage, independent of the version being viewed:
 * `namespace/calmType/id`. The single source of truth for this shape — call
 * this rather than hand-building the template, so a future change to the key
 * (e.g. adding a version component) can't update one call site and silently
 * drift from another, reintroducing the architecture/pattern id collision
 * this key shape was introduced to close (an Architecture 7 and a Pattern 7
 * can coexist in one namespace, since the two ids are drawn from independent
 * counters).
 */
export function buildViewportKey(namespace: string, calmType: string, id: string | number): string {
    return `${namespace}/${calmType}/${id}`;
}

/**
 * Derives the pre-calmType-qualified key (`namespace/id`) a diagram key
 * (`namespace/calmType/id`) would have been stored under before the calmType
 * component was added to prevent an architecture and a pattern with the same
 * numeric id from colliding. Used only as a one-time read fallback in
 * `loadStoredNodePositions`, so a user's already-dragged-but-unsaved layout
 * from before that change isn't silently discarded. `undefined` for any key
 * not in the `buildViewportKey` shape (e.g. a dropped file has no key at all).
 */
function legacyStorageKeyFor(key: string): string | undefined {
    const parts = key.split('/');
    return parts.length === VIEWPORT_KEY_SEGMENTS ? `${parts[0]}/${parts[2]}` : undefined;
}

/** Reduce a diagram's nodes to id, position, and measured dimensions worth persisting. */
export function toStoredPositions(nodes: Node[]): StoredNodePosition[] {
    return nodes.map((node) => {
        const n = node as Node & { width?: number; height?: number; measured?: { width?: number; height?: number } };
        const w = n.width ?? n.measured?.width;
        const h = n.height ?? n.measured?.height;
        // A folded container's size is not its size when open, so it stores its position only.
        if (foldedOf(node)) return { id: node.id, position: { x: node.position.x, y: node.position.y } };
        return {
            id: node.id,
            position: { x: node.position.x, y: node.position.y },
            ...(w != null && h != null ? { width: w, height: h } : {}),
        };
    });
}

/** Reading the `localStorage` global itself throws when site data is blocked. */
function defaultStorage(): Storage | undefined {
    try {
        return localStorage;
    } catch {
        return undefined;
    }
}

/** Persist the current positions of every node for the given diagram key. */
export function saveNodePositions(key: string, nodes: Node[], storage = defaultStorage()) {
    saveStoredPositions(key, toStoredPositions(nodes), storage);
}

/** Persist the given positions for the given diagram key. */
export function saveStoredPositions(key: string, positions: StoredNodePosition[], storage = defaultStorage()) {
    try {
        storage?.setItem(storageKeyFor(key), JSON.stringify(positions));
    } catch (err) {
        console.error('Failed to save node positions:', err);
    }
}

/** Remove any stored positions for the given diagram key. */
export function clearStoredNodePositions(key: string, storage = defaultStorage()) {
    try {
        storage?.removeItem(storageKeyFor(key));
    } catch (err) {
        console.error('Failed to clear node positions:', err);
    }
}

const FOLDS_PREFIX = 'calm-hub:folded:';

/** Remembers which containers the user folded, so that a refresh shows the diagram as they left it. */
export function saveFolds(key: string, folded: ReadonlySet<string>, storage = defaultStorage()) {
    try {
        storage?.setItem(`${FOLDS_PREFIX}${key}`, JSON.stringify([...folded]));
    } catch (err) {
        console.error('Failed to save folded containers:', err);
    }
}

/** The containers the user folded for a diagram key, or null when they have not folded or opened any. */
export function loadFolds(key: string, storage = defaultStorage()): Set<string> | null {
    try {
        const parsed = JSON.parse(storage?.getItem(`${FOLDS_PREFIX}${key}`) ?? 'null');
        return Array.isArray(parsed) ? new Set(parsed.filter((id): id is string => typeof id === 'string')) : null;
    } catch (err) {
        console.error('Failed to load folded containers:', err);
        return null;
    }
}

/** Forgets the folds for a diagram key, so that the diagram folds by its default rule again. */
export function clearFolds(key: string, storage = defaultStorage()) {
    try {
        storage?.removeItem(`${FOLDS_PREFIX}${key}`);
    } catch (err) {
        console.error('Failed to clear folded containers:', err);
    }
}

/**
 * The stored positions for a diagram key, or null when none/unreadable. Falls
 * back to the pre-calmType-qualified key (see `legacyStorageKeyFor`) when
 * nothing is stored under the current key, migrating any match forward (and
 * removing the legacy entry) so it is found directly next time and an
 * architecture/pattern id collision under the old key can't resurface it for
 * the wrong diagram later.
 */
export function loadStoredNodePositions(key: string, storage = defaultStorage()): StoredNodePosition[] | null {
    try {
        if (!storage) return null;
        const data = storage.getItem(storageKeyFor(key));
        if (data) return parseStoredPositions(data);

        const legacyKey = legacyStorageKeyFor(key);
        if (!legacyKey) return null;
        const legacyData = storage.getItem(storageKeyFor(legacyKey));
        if (!legacyData) return null;

        const positions = parseStoredPositions(legacyData);
        if (!positions) return null;

        storage.setItem(storageKeyFor(key), legacyData);
        storage.removeItem(storageKeyFor(legacyKey));
        return positions;
    } catch (err) {
        console.error('Failed to load node positions:', err);
        return null;
    }
}

/** Guards against valid JSON of an unexpected shape (e.g. tampered storage): only an array is usable downstream. */
function parseStoredPositions(data: string): StoredNodePosition[] | null {
    const parsed = JSON.parse(data);
    return Array.isArray(parsed) ? (parsed as StoredNodePosition[]) : null;
}

/**
 * Merge a set of positions (and optional dimensions) onto freshly parsed nodes,
 * matching by id. When all container nodes have explicit width/height in the
 * stored positions data, reflow is skipped — the layout is fully deterministic.
 * Otherwise, containers are reflowed to fit their children (backward compat with
 * position-only data). Returns the nodes unchanged when there is nothing to
 * apply, so callers fall back to the auto-layout.
 */
export function applyPositions(nodes: Node[], positions: StoredNodePosition[] | null): Node[] {
    if (!positions || positions.length === 0) return nodes;

    const positionsById = new Map(positions.map((p) => [p.id, p]));
    const merged = nodes.map((node) => {
        const stored = positionsById.get(node.id);
        if (!stored) return node;
        const updated = { ...node, position: { ...stored.position } } as Node & { width?: number; height?: number };
        // In React Flow 12, width and height are inputs. Cards size themselves to
        // their text, which the diagram text size and presentation mode change.
        // Fixing a card at the stored size would leave a stale, overflowing box.
        // A folded container keeps its folded size.
        if (stored.width != null && stored.height != null && node.type !== 'custom' && !foldedOf(node)) {
            updated.width = stored.width;
            updated.height = stored.height;
            updated.style = { ...updated.style, width: stored.width, height: stored.height };
        }
        return updated;
    });

    // Only skip reflow when every container's dimensions came from the stored
    // positions (not from the node's own pre-existing width/height). This ensures
    // position-only restores (legacy data, localStorage scratch) still reflow.
    // A nested container with nothing stored is new, e.g. a copy, and is placed like any new child.
    const parentOf = new Map(merged.map((n) => [n.id, n.parentId]));
    const containerIds = new Set(
        merged.filter((n) => n.parentId).map((n) => n.parentId!)
    );
    const allContainersDimensioned = containerIds.size === 0 ||
        [...containerIds].every((id) => {
            const stored = positionsById.get(id);
            return stored ? stored.width != null && stored.height != null : !!parentOf.get(id);
        });

    const placed = allContainersDimensioned ? placeNewChildren(merged, positionsById) : reflowContainersToFitChildren(merged);
    return placeNewTopLevel(placed, positionsById);
}

/**
 * Places each top-level node with no stored position, such as one that a chat change adds, in a column to the right
 * of the stored nodes, in model order. Its auto-layout place ignores the stored places, so it could cover a stored
 * node, and it moves each time the model changes.
 */
function placeNewTopLevel(nodes: Node[], positionsById: Map<string, StoredNodePosition>): Node[] {
    const topLevel = nodes.filter((n) => !n.parentId);
    const stored = topLevel.filter((n) => positionsById.has(n.id));
    const added = topLevel.filter((n) => !positionsById.has(n.id));
    if (stored.length === 0 || added.length === 0) return nodes;
    const right = Math.max(...stored.map((n) => n.position.x + getNodeWidth(n)));
    let y = Math.min(...stored.map((n) => n.position.y));
    const moved = new Map<string, Node>();
    for (const node of added) {
        moved.set(node.id, { ...node, position: { x: right + GRAPH_LAYOUT.RANK_SEPARATION / 2, y } });
        y += getNodeHeight(node) + GRAPH_LAYOUT.NODE_SEPARATION;
    }
    return nodes.map((n) => moved.get(n.id) ?? n);
}

/**
 * Places each child with no stored position, e.g. a new copy of a node in several containers,
 * below its siblings, and grows its container and the containers around it to hold it.
 * Every other node keeps its stored position and size.
 */
function placeNewChildren(nodes: Node[], positionsById: Map<string, StoredNodePosition>): Node[] {
    const working = nodes.map((n) => ({ ...n, position: { ...n.position }, style: { ...n.style } }));
    const byId = new Map(working.map((n) => [n.id, n]));
    const affected = new Map<string, Node>();
    for (const n of working) {
        if (!n.parentId || positionsById.has(n.id)) continue;
        for (let id: string | undefined = n.parentId; id && byId.has(id) && !affected.has(id); id = byId.get(id)!.parentId) {
            affected.set(id, byId.get(id)!);
        }
    }

    if (affected.size === 0) return nodes;

    const top = GRAPH_LAYOUT.SYSTEM_NODE_PADDING;
    const side = GRAPH_LAYOUT.SYSTEM_NODE_SIDE_PADDING;
    const placed = new Set(positionsById.keys());
    // Cards no longer get stored size applied in applyPositions, so a placed
    // sibling's width/height come from positionsById. Prefer a size already on
    // the node, including a container just grown in an earlier pass.
    const widthOf = (n: Node) =>
        n.width ?? n.measured?.width ?? (n.style?.width as number | undefined) ?? positionsById.get(n.id)?.width ?? getNodeWidth(n);
    const heightOf = (n: Node) =>
        n.height ?? n.measured?.height ?? (n.style?.height as number | undefined) ?? positionsById.get(n.id)?.height ?? getNodeHeight(n);
    for (const container of sortContainersDeepestFirst([...affected.values()])) {
        const children = working.filter((n) => n.parentId === container.id);
        for (const child of children.filter((n) => !placed.has(n.id))) {
            const below = children.filter((n) => placed.has(n.id))
                .reduce((y, n) => Math.max(y, n.position.y + heightOf(n)), 0);
            child.position = { x: side, y: below + (below ? side : top) };
            placed.add(child.id);
        }
        const width = Math.max(widthOf(container), ...children.map((n) => n.position.x + widthOf(n) + side));
        const height = Math.max(heightOf(container), ...children.map((n) => n.position.y + heightOf(n) + side));
        Object.assign(container, { width, height, style: { ...container.style, width, height } });
    }
    return working;
}

/**
 * Merge any locally-stored positions onto freshly parsed nodes. Returns the
 * nodes unchanged when nothing is stored, so callers fall back to the
 * auto-layout.
 */
export function applyStoredPositions(key: string, nodes: Node[], storage = defaultStorage()): Node[] {
    return applyPositions(nodes, loadStoredNodePositions(key, storage));
}
