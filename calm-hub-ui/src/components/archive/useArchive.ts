import { createContext, useContext } from 'react';
import type { ItemMetadata } from '../../model/archive.js';
import type { ArchiveLevel } from './ArchiveActions.js';

export interface ArchiveContextValue {
    /** Absent while loading and when the read failed. */
    document?: ItemMetadata;
    version?: ItemMetadata;
    /** True for a user who can write the namespace, on a Hub that can archive. */
    canAct: boolean;
    busy: boolean;
    error: string | null;
    /** @returns true when the change was made */
    run: (level: ArchiveLevel, change: 'archive' | 'unarchive') => Promise<boolean>;
}

export const ArchiveContext = createContext<ArchiveContextValue | null>(null);

/** The shared archive state, or null outside an `ArchiveProvider`: a page for a type that cannot be archived. */
export function useArchive(): ArchiveContextValue | null {
    return useContext(ArchiveContext);
}
