import { useEffect, useMemo, useState } from 'react';
import { ArchiveService } from '../../service/archive-service.js';
import { CalmService } from '../../service/calm-service.js';
import { NAME } from './proposal.js';

export type ExistingArchitecture =
    | { status: 'loading' }
    | { status: 'none' }
    | { status: 'failed' }
    | { status: 'found'; title: string; description: string; versions: string[] };

/**
 * The architecture that a save to this namespace and name adds a version to, if any: its title and description, which
 * the save writes again, and its versions, so the form can say when a version would be replaced. A number finds an
 * architecture by its numeric id, also one that has no name (#4107). Archived ones count, because a save writes to them.
 */
export function useExistingArchitecture(calmService: CalmService, namespace: string, name: string): ExistingArchitecture {
    const archiveService = useMemo(() => new ArchiveService(), []);
    const [found, setFound] = useState<{ key: string; value: ExistingArchitecture }>();
    const key = JSON.stringify([namespace, name]);

    useEffect(() => {
        if (!namespace || !name) return;
        let cancelled = false;
        const settle = (value: ExistingArchitecture) => !cancelled && setFound({ key, value });
        const byNumber = !NAME.test(name);
        calmService
            .fetchArchitectureSummaries(namespace, undefined, undefined, true)
            .then(async (summaries) => {
                const summary = summaries.find((s) => (byNumber ? String(s.id) === name : s.customId === name));
                if (!summary) return settle({ status: 'none' });
                const versions = await archiveService.fetchAllVersions(namespace, 'architectures', name);
                settle({ status: 'found', title: summary.name ?? '', description: summary.description ?? '', versions });
            })
            .catch(() => settle({ status: 'failed' }));
        return () => {
            cancelled = true;
        };
    }, [calmService, archiveService, key, namespace, name]);

    if (!namespace || !name) return { status: 'none' };
    return found?.key === key ? found.value : { status: 'loading' };
}
