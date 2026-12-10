import { useEffect, useMemo, useState } from 'react';
import { useUserAccess } from '../../admin/context/UserAccessContext.js';
import { usePersonalNamespace } from '../../hub/hooks/usePersonalNamespace.js';
import { CalmService } from '../../service/calm-service.js';

/**
 * The namespaces to offer for a save: the user's personal namespace first, when they own it, then each namespace that a
 * write or admin grant names, in order. A global admin, also every caller when auth is off, gets all namespaces. It only
 * offers choices: Hub checks the grant when the user saves.
 */
export function useWritableNamespaces(calmService?: CalmService): { namespaces: string[]; canWrite: (namespace: string) => boolean } {
    const { grants, isGlobalAdmin, canWriteNamespace } = useUserAccess();
    const { state } = usePersonalNamespace();
    const personal = state.status === 'owned' ? state.name : undefined;
    const [all, setAll] = useState<string[]>([]);

    useEffect(() => {
        if (!isGlobalAdmin) return;
        let cancelled = false;
        (calmService ?? new CalmService())
            .fetchNamespaces()
            .then((names) => !cancelled && setAll(names))
            .catch(() => undefined);
        return () => {
            cancelled = true;
        };
    }, [isGlobalAdmin, calmService]);

    const namespaces = useMemo(() => {
        const granted = grants
            .filter((g) => (g.permission === 'write' || g.permission === 'admin') && g.namespace && g.namespace !== 'GLOBAL')
            .map((g) => g.namespace as string);
        return [...new Set([...(personal ? [personal] : []), ...granted, ...(isGlobalAdmin ? all : [])])];
    }, [grants, personal, isGlobalAdmin, all]);
    return { namespaces, canWrite: canWriteNamespace };
}
