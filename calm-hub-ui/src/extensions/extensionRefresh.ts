import { createContext, useContext, useMemo, useSyncExternalStore } from 'react';

/**
 * A revision number for each extension. A confirmed write raises the revision of its extension, and each block slot
 * and table of that extension then loads again, in place: the earlier reply and the filters stay on screen.
 */
export class ExtensionRefresh {
    private readonly revisions = new Map<string, number>();
    private readonly listeners = new Set<() => void>();

    /**
     * With a `parent`, the store is for one part of the page, such as the chat companion: its revisions are those of
     * the parent plus its own, so `raise` loads only the slots under it again. A `refresh` still goes to the parent.
     */
    constructor(private readonly parent?: ExtensionRefresh) {}

    revision(extensionId: string): number {
        return (this.parent?.revision(extensionId) ?? 0) + (this.revisions.get(extensionId) ?? 0);
    }

    /** Call only after a confirmed success (2xx). A failure or an unknown outcome changed nothing that Hub can show. */
    refresh(extensionId: string): void {
        if (this.parent) this.parent.refresh(extensionId);
        else this.raise(extensionId);
    }

    /** Loads the slots and tables of this store again, and not those of its parent. */
    raise(extensionId: string): void {
        this.revisions.set(extensionId, (this.revisions.get(extensionId) ?? 0) + 1);
        this.listeners.forEach((listener) => listener());
    }

    subscribe(listener: () => void): () => void {
        this.listeners.add(listener);
        const unsubscribe = this.parent?.subscribe(listener);
        return () => {
            this.listeners.delete(listener);
            unsubscribe?.();
        };
    }
}

export const ExtensionRefreshContext = createContext<ExtensionRefresh | null>(null);

/** The provider's store. Outside a provider, such as in a test, each component gets its own. */
export function useExtensionRefresh(): ExtensionRefresh {
    const shared = useContext(ExtensionRefreshContext);
    return useMemo(() => shared ?? new ExtensionRefresh(), [shared]);
}

export function useExtensionRevision(extensionId: string): number {
    const store = useExtensionRefresh();
    return useSyncExternalStore(
        (listener) => store.subscribe(listener),
        () => store.revision(extensionId)
    );
}
