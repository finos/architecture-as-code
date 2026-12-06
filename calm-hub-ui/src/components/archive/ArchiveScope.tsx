import type { ReactNode } from 'react';
import { ArchiveProvider } from './ArchiveContext.js';

interface ArchiveScopeProps {
    /** False for a type that has no metadata routes: the page then has no archive state at all. */
    enabled: boolean;
    namespace: string;
    typeSegment: string;
    id: string;
    version: string;
    children: ReactNode;
}

/** Gives the parts of a page that show or change the archive state one shared state, when the type has one (#2856). */
export function ArchiveScope({ enabled, children, ...target }: ArchiveScopeProps) {
    return enabled ? <ArchiveProvider {...target}>{children}</ArchiveProvider> : <>{children}</>;
}
