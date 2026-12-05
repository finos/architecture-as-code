import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ItemMetadata } from '../../model/archive.js';
import { ArchiveService } from '../../service/archive-service.js';

export interface ArchiveState {
    /** Absent while loading and when the read failed: the page then shows no archive state. */
    document?: ItemMetadata;
    version?: ItemMetadata;
    reload: () => void;
}

interface Loaded {
    key: string;
    document?: ItemMetadata;
    version?: ItemMetadata;
}

/**
 * The archive state of a document and one of its versions (#2856). A failed read leaves the state out, so the
 * page works as it did before: the archive state is extra information.
 */
export function useArchiveState(
    namespace: string,
    typeSegment: string,
    id: string,
    version: string,
    service?: ArchiveService
): ArchiveState {
    const svc = useMemo(() => service ?? new ArchiveService(), [service]);
    const [loaded, setLoaded] = useState<Loaded | null>(null);
    const [revision, setRevision] = useState(0);
    const key = [namespace, typeSegment, id, version].join('\u0000');

    useEffect(() => {
        let cancelled = false;
        Promise.allSettled([
            svc.fetchMetadata({ namespace, typeSegment, id }),
            svc.fetchMetadata({ namespace, typeSegment, id, version }),
        ]).then(([document, versionResult]) => {
            if (cancelled) return;
            setLoaded({
                key,
                document: document.status === 'fulfilled' ? document.value : undefined,
                version: versionResult.status === 'fulfilled' ? versionResult.value : undefined,
            });
        });
        return () => {
            cancelled = true;
        };
    }, [svc, namespace, typeSegment, id, version, key, revision]);

    const reload = useCallback(() => setRevision((current) => current + 1), []);
    // A state that was loaded for another item is not shown for this one.
    const current = loaded?.key === key ? loaded : null;
    return { document: current?.document, version: current?.version, reload };
}
