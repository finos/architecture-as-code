import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalmService } from '../../service/calm-service.js';
import { LayoutService, LayoutResourceType } from '../../service/layout-service.js';
import { isSlug } from '../../model/calm.js';
import { CalmLayout, apiResponseToStoredPositions, storedPositionsToLayoutMap, layoutMapToStoredPositions, type LayoutMap } from '../../model/layout.js';
import { buildViewportKey, clearFolds, clearStoredNodePositions, StoredNodePosition } from '../../visualizer/services/node-position-service.js';

export type LayoutSource = 'document' | 'server' | 'auto';

export interface UseDefaultLayoutResult {
    /**
     * Namespace + calmType + resolved numeric id — the single key both the
     * localStorage scratch layer and the server layout are addressed by, so a
     * diagram reached via a slug route and via its numeric route share one
     * scratch entry and one server call. The calmType component exists
     * because architecture ids and pattern ids are allocated from independent
     * counters — an Architecture 7 and a Pattern 7 can coexist in the same
     * namespace, and without a type qualifier they would collide on one
     * scratch-position entry and one viewport entry. Built with
     * `buildViewportKey`, the single source of truth for this shape — shared
     * with `Drawer`'s own fallback key computation so the two can't drift
     * apart. Three states:
     *  - a string: the resolved key.
     *  - `undefined`: not applicable (a dropped file, or a calmType this hook
     *    doesn't support), or a slug that is still resolving — callers with a
     *    loading state to show key off this.
     *  - `null`: this *is* a supported type, but resolution finished without
     *    a numeric id (an unresolvable slug, or the mapping fetch failed).
     *    Never `undefined` here — a caller that fell back to some other key
     *    (e.g. the raw slug) in this state would reintroduce the exact split
     *    this key exists to prevent. See `Drawer`'s `viewportKeyOverride`
     *    handling.
     */
    viewportKey: string | null | undefined;
    /** undefined = loading, null = none stored, else the resolved default layout. */
    defaultLayout: StoredNodePosition[] | null | undefined;
    /** Bumped after a successful save or a reset, to force a clean re-apply. */
    layoutEpoch: number;
    /** False while a slug id hasn't resolved to a numeric id — Save stays disabled. */
    canSave: boolean;
    saving: boolean;
    saveError: string | null;
    save: (positions: StoredNodePosition[]) => Promise<void>;
    reset: () => void;
    /** Layout extracted from the architecture document's metadata._layout, if present. */
    documentLayout: StoredNodePosition[] | null;
    /** Which layout source is currently active. */
    layoutSource: LayoutSource;
    /** Switch between document and server layout sources. */
    setLayoutSource: (source: LayoutSource) => void;
    /** Whether both document and server layouts are available (show the toggle). */
    hasBothSources: boolean;
}

const LAYOUT_SOURCE_PREFIX = 'calm-hub:layout-source:';

function loadPreferredSource(viewportKey: string | null | undefined): LayoutSource | null {
    if (!viewportKey) return null;
    try {
        return localStorage.getItem(`${LAYOUT_SOURCE_PREFIX}${viewportKey}`) as LayoutSource | null;
    } catch { return null; }
}

function savePreferredSource(viewportKey: string | null | undefined, source: LayoutSource): void {
    if (!viewportKey) return;
    try {
        localStorage.setItem(`${LAYOUT_SOURCE_PREFIX}${viewportKey}`, source);
    } catch { /* ignore */ }
}

const SUPPORTED_TYPES: Partial<Record<string, LayoutResourceType>> = {
    Architectures: 'architectures',
    Patterns: 'patterns',
};

/**
 * Resolves and fetches the shared default layout for an architecture or a
 * pattern, and owns the save/reset actions. Returns an inert result (no
 * fetch, no key) for anything else — dropped files and any other calmType
 * are out of scope for server-side layouts.
 *
 * A layout saved on the server wins over `metadata._layout` in `architectureData`.
 * When both exist, the viewer can switch to the document layout.
 *
 * `storage` is where the viewer's drags and folds are kept, the same as `ArchitectureGraph`'s `layoutStorage`.
 * Defaults to `localStorage`.
 */
export function useDefaultLayout(
    namespace: string,
    id: string,
    calmType: string,
    architectureData?: Record<string, unknown>,
    storage?: Storage,
): UseDefaultLayoutResult {
    const calmService = useMemo(() => new CalmService(), []);
    const layoutService = useMemo(() => new LayoutService(), []);
    const urlType = SUPPORTED_TYPES[calmType];
    const isSupportedType = urlType !== undefined;

    // Async results are kept with the key they were fetched for, so a result for a
    // previous route is ignored and the loading states can be derived during render.
    const resolutionKey = `${namespace}|${calmType}|${id}`;
    const [resolution, setResolution] = useState<{ key: string; numericId: number | undefined } | null>(null);
    const [saving, setSaving] = useState(false);
    const [layoutEpoch, setLayoutEpoch] = useState(0);
    const [saveError, setSaveError] = useState<string | null>(null);

    // Extract layout from architecture document metadata._layout if present.
    const documentLayout = useMemo<StoredNodePosition[] | null>(() => {
        if (!isSupportedType || !architectureData) return null;
        // `metadata` is an object or an array of objects
        const layoutData = [architectureData.metadata].flat()
            .map((item) => (item as Record<string, unknown> | null | undefined)?._layout)
            .find((layout) => layout !== undefined);
        if (!layoutData || typeof layoutData !== 'object' || Array.isArray(layoutData)) return null;
        const positions = layoutMapToStoredPositions(layoutData as LayoutMap);
        return positions.length > 0 ? positions : null;
    }, [isSupportedType, architectureData]);

    const needsResolution = isSupportedType && isSlug(id);
    // Tracks slug→numeric resolution specifically, so a slug that fails to
    // resolve can settle `defaultLayout` to `null` (no default, save disabled)
    // instead of leaving the graph waiting on a fetch that will never start —
    // `resolvedId === undefined` alone can't distinguish "still resolving"
    // from "resolution finished but found no match".
    const resolvingId = needsResolution && resolution?.key !== resolutionKey;
    const resolvedId = !isSupportedType
        ? undefined
        : !needsResolution
          ? Number(id)
          : resolution?.key === resolutionKey
            ? resolution.numericId
            : undefined;

    // Resolve a slug id to its numeric id once per (namespace, id, calmType).
    useEffect(() => {
        if (!needsResolution) return;
        let cancelled = false;
        calmService
            .fetchMappings(namespace, calmType)
            .then((mappings) => {
                if (cancelled) return;
                const match = mappings.find((m) => m.customId === id);
                setResolution({ key: resolutionKey, numericId: match?.numericId });
            })
            .catch(() => {
                if (!cancelled) setResolution({ key: resolutionKey, numericId: undefined });
            });
        return () => {
            cancelled = true;
        };
    }, [calmService, namespace, id, calmType, needsResolution, resolutionKey]);

    // undefined only while genuinely inapplicable (an unsupported type) or
    // still resolving; once resolution for a supported type has settled
    // without a match, this is null — not undefined — so Drawer's fallback is
    // suppressed rather than silently keying off the raw slug (see
    // viewportKeyOverride's doc).
    const viewportKey =
        resolvedId !== undefined
            ? buildViewportKey(namespace, calmType, resolvedId)
            : isSupportedType && !resolvingId
              ? null
              : undefined;

    // Layout source selection — user can toggle between document and server layouts.
    const [layoutSource, setLayoutSourceState] = useState<LayoutSource>(
        () => loadPreferredSource(viewportKey) ?? 'auto'
    );
    const [layoutSourceKey, setLayoutSourceKey] = useState(viewportKey);
    if (layoutSourceKey !== viewportKey) {
        setLayoutSourceKey(viewportKey);
        setLayoutSourceState(loadPreferredSource(viewportKey) ?? 'auto');
    }

    const setLayoutSource = useCallback((source: LayoutSource) => {
        setLayoutSourceState(source);
        savePreferredSource(viewportKey, source);
        if (viewportKey) clearStoredNodePositions(viewportKey, storage);
        setLayoutEpoch((epoch) => epoch + 1);
    }, [viewportKey, storage]);

    const serverLayoutKey = resolvedId !== undefined ? `${namespace}|${urlType}|${resolvedId}` : null;
    const [fetchedLayout, setFetchedLayout] = useState<{ key: string; layout: StoredNodePosition[] | null } | null>(null);

    // The server-side layout fetched from the API.
    const serverLayout: StoredNodePosition[] | null | undefined = !isSupportedType
        ? null
        : resolvingId
          ? undefined
          : serverLayoutKey === null
            ? // Resolution finished but the slug didn't match anything — nothing
              // to fetch, and nothing to wait on. Never a silent stuck loading
              // state: settle to "no default" so Save disables with a reason.
              null
            : fetchedLayout?.key === serverLayoutKey
              ? fetchedLayout.layout
              : undefined;

    // Fetch the server default once the id is settled to a number.
    useEffect(() => {
        if (serverLayoutKey === null || resolvedId === undefined || urlType === undefined) return;
        let cancelled = false;
        layoutService
            .getDefaultLayout(namespace, resolvedId, urlType)
            .then((layout) => {
                if (cancelled) return;
                setFetchedLayout({
                    key: serverLayoutKey,
                    layout: layout ? apiResponseToStoredPositions(layout as unknown as Record<string, unknown>) : null,
                });
            })
            .catch(() => {
                if (!cancelled) setFetchedLayout({ key: serverLayoutKey, layout: null });
            });
        return () => {
            cancelled = true;
        };
    }, [layoutService, namespace, resolvedId, urlType, serverLayoutKey]);

    const save = useCallback(
        async (positions: StoredNodePosition[]) => {
            if (resolvedId === undefined || urlType === undefined) return;
            setSaving(true);
            setSaveError(null);
            try {
                const layout: CalmLayout = {
                    for: `/api/calm/namespaces/${namespace}/${urlType}/${resolvedId}`,
                    nodes: storedPositionsToLayoutMap(positions),
                };
                await layoutService.saveDefaultLayout(namespace, resolvedId, layout, urlType);
                if (viewportKey) clearStoredNodePositions(viewportKey, storage);
                if (serverLayoutKey !== null) setFetchedLayout({ key: serverLayoutKey, layout: positions });
                setLayoutSourceState('server');
                savePreferredSource(viewportKey, 'server');
                setLayoutEpoch((epoch) => epoch + 1);
            } catch (err) {
                setSaveError(err instanceof Error ? err.message : 'Failed to save default layout');
                throw err;
            } finally {
                setSaving(false);
            }
        },
        [resolvedId, urlType, namespace, layoutService, viewportKey, serverLayoutKey, storage]
    );

    const reset = useCallback(() => {
        if (viewportKey) {
            clearStoredNodePositions(viewportKey, storage);
            clearFolds(viewportKey, storage);
        }
        setSaveError(null);
        setLayoutEpoch((epoch) => epoch + 1);
    }, [viewportKey, storage]);

    const canSave = resolvedId !== undefined;

    const hasBothSources = documentLayout != null && serverLayout != null;

    // Resolve which layout to expose as `defaultLayout` based on user selection.
    const effectiveDefaultLayout = useMemo<StoredNodePosition[] | null | undefined>(() => {
        if (layoutSource === 'document' && documentLayout) return documentLayout;
        // A layout saved in the Hub wins. While it loads, do not draw the document layout first.
        if (serverLayout === undefined) return undefined;
        return serverLayout ?? documentLayout;
    }, [layoutSource, documentLayout, serverLayout]);

    // Memoised so consumers that key a useCallback/useMemo off the whole result
    // (e.g. DiagramSection's handleSaveLayout) get a stable reference instead of
    // a fresh object literal — and therefore a fresh dependency — every render.
    return useMemo(
        () => ({
            viewportKey,
            defaultLayout: effectiveDefaultLayout,
            layoutEpoch,
            canSave,
            saving,
            saveError,
            save,
            reset,
            documentLayout,
            layoutSource,
            setLayoutSource,
            hasBothSources,
        }),
        [viewportKey, effectiveDefaultLayout, layoutEpoch, canSave, saving, saveError, save, reset, documentLayout, layoutSource, setLayoutSource, hasBothSources]
    );
}
