import { useEffect, useMemo, useState } from 'react';
import type { WriteStamps } from '../model/calm.js';
import { WriteStampService } from '../service/write-stamp-service.js';

const NO_STAMPS: Record<string, WriteStamps> = {};

/**
 * The stamps of each version of a resource. Empty while it loads and after a failure, so a page shows no stamps
 * rather than an error. It loads again when `reloadKey` changes, for example when a version is added.
 */
export function useVersionStamps(
    namespace: string | undefined,
    typeSegment: string | undefined,
    id: string | undefined,
    reloadKey?: unknown,
    service?: WriteStampService,
): Record<string, WriteStamps> {
    const stampService = useMemo(() => service ?? new WriteStampService(), [service]);
    const [loaded, setLoaded] = useState<{ key: string; stamps: Record<string, WriteStamps> } | null>(null);
    const key = namespace && typeSegment && id ? `${namespace}/${typeSegment}/${id}` : null;

    useEffect(() => {
        if (!namespace || !typeSegment || !id || !key) return;
        let cancelled = false;
        stampService
            .fetchVersionStamps(namespace, typeSegment, id)
            .then((stamps) => {
                if (!cancelled) setLoaded({ key, stamps });
            })
            .catch(() => {
                if (!cancelled) setLoaded({ key, stamps: NO_STAMPS });
            });
        return () => {
            cancelled = true;
        };
    }, [stampService, namespace, typeSegment, id, key, reloadKey]);

    return loaded && loaded.key === key ? loaded.stamps : NO_STAMPS;
}
