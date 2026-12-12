import { useMemo, useState, type ReactNode } from 'react';
import { useUserAccess } from '../../admin/context/UserAccessContext.js';
import { ArchiveService } from '../../service/archive-service.js';
import { useCapabilities } from '../ui-config/useCapabilities.js';
import type { ArchiveLevel } from './ArchiveActions.js';
import { ArchiveContext, type ArchiveContextValue } from './useArchive.js';
import { useArchiveState } from './useArchiveState.js';

interface ArchiveProviderProps {
    namespace: string;
    /** The type segment of the route, such as `architectures`. */
    typeSegment: string;
    id: string;
    version: string;
    /** Injected for tests. */
    service?: ArchiveService;
    children: ReactNode;
}

/**
 * The archive state of the document and version on show, shared by the parts of a page that show it or change it
 * (#2856): the badges and the menu are in different places, but they read the same state.
 */
export function ArchiveProvider({ namespace, typeSegment, id, version, service, children }: ArchiveProviderProps) {
    const { archive } = useCapabilities();
    const { canWriteNamespace } = useUserAccess();
    const svc = useMemo(() => service ?? new ArchiveService(), [service]);
    const state = useArchiveState(namespace, typeSegment, id, version, svc);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const canAct = archive && canWriteNamespace(namespace) && state.document !== undefined;
    const { reload } = state;

    const run = async (level: ArchiveLevel, change: 'archive' | 'unarchive'): Promise<boolean> => {
        setBusy(true);
        setError(null);
        const target = level === 'document' ? { namespace, typeSegment, id } : { namespace, typeSegment, id, version };
        try {
            await (change === 'archive' ? svc.archive(target) : svc.unarchive(target));
            reload();
            return true;
        } catch {
            setError(`The ${level} could not be ${change}d. Try again.`);
            return false;
        } finally {
            setBusy(false);
        }
    };

    const value: ArchiveContextValue = { document: state.document, version: state.version, canAct, busy, error, run };
    return <ArchiveContext.Provider value={value}>{children}</ArchiveContext.Provider>;
}
