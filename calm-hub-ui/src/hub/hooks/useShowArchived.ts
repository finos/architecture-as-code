import { useCallback, useState } from 'react';

/** Shared by the namespace page and the search results, so the choice follows the user between them. */
export const SHOW_ARCHIVED_STORAGE_KEY = 'calmHub.showArchived';

/** Reading the `localStorage` global itself throws when site data is blocked. */
function defaultStorage(): Storage | undefined {
    try {
        return localStorage;
    } catch {
        return undefined;
    }
}

function readChoice(storage: Storage | undefined): boolean {
    try {
        return storage?.getItem(SHOW_ARCHIVED_STORAGE_KEY) === 'true';
    } catch {
        return false;
    }
}

/**
 * Whether lists include archived items (#2856). Off by default. The choice is kept in the browser; if storage is
 * unavailable the control still works, but the choice is not kept.
 */
export function useShowArchived(storage: Storage | undefined = defaultStorage()): [boolean, (show: boolean) => void] {
    const [show, setShowState] = useState<boolean>(() => readChoice(storage));

    const setShow = useCallback(
        (next: boolean) => {
            setShowState(next);
            try {
                storage?.setItem(SHOW_ARCHIVED_STORAGE_KEY, String(next));
            } catch {
                /* ignore unavailable storage */
            }
        },
        [storage]
    );

    return [show, setShow];
}
