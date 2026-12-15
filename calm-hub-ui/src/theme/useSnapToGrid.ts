import { useSyncExternalStore } from 'react';

/** Key under which the snap-to-grid choice is kept. Browser-local only. */
export const SNAP_TO_GRID_KEY = 'calmHub.snapToGrid';

/** The grid that a dragged node snaps to. It is the spacing of the background dots, so a node snaps onto the dots. */
export const GRID_SIZE = 16;

/** Screen pixels the pointer moves before a press on a node starts a drag. React Flow's default is 1. */
export const DRAG_THRESHOLD = 4;

export interface SnapToGridStore {
    getSnapshot: () => boolean;
    subscribe: (onChange: () => void) => () => void;
    toggle: () => void;
}

/** Reading the `localStorage` global itself throws when site data is blocked. */
function defaultStorage(): Storage | undefined {
    try {
        return localStorage;
    } catch {
        return undefined;
    }
}

function readStoredSnap(storage: Storage | undefined): boolean {
    try {
        return storage?.getItem(SNAP_TO_GRID_KEY) !== '0';
    } catch {
        return true;
    }
}

/**
 * Snaps a dragged node to the grid. On until the viewer turns it off. One store is shared by every diagram, so the
 * choice applies to all of them.
 *
 * @param storage Injected for tests; see the storage note in calm-hub-ui/AGENTS.md.
 */
export function createSnapToGridStore(storage: Storage | undefined = defaultStorage()): SnapToGridStore {
    const listeners = new Set<() => void>();
    let current = readStoredSnap(storage);

    return {
        getSnapshot: () => current,
        subscribe(onChange) {
            listeners.add(onChange);
            return () => listeners.delete(onChange);
        },
        toggle() {
            current = !current;
            try {
                storage?.setItem(SNAP_TO_GRID_KEY, current ? '1' : '0');
            } catch {
                // Storage unavailable: the choice is not kept.
            }
            listeners.forEach((listener) => listener());
        },
    };
}

let defaultStore: SnapToGridStore | undefined;

/** The app-wide store. Created on first use so tests can stub storage first. */
function getSnapToGridStore(): SnapToGridStore {
    defaultStore ??= createSnapToGridStore();
    return defaultStore;
}

export interface UseSnapToGridResult {
    snapToGrid: boolean;
    toggleSnapToGrid: () => void;
}

export function useSnapToGrid(store: SnapToGridStore = getSnapToGridStore()): UseSnapToGridResult {
    const snapToGrid = useSyncExternalStore(store.subscribe, store.getSnapshot, () => true);
    return { snapToGrid, toggleSnapToGrid: store.toggle };
}
