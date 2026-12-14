import { useEffect, useState } from 'react';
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
 * architecture by its numeric id, also one that has no name (#4107).
 */
export function useExistingArchitecture(calmService: CalmService, namespace: string, name: string): ExistingArchitecture {
    const [found, setFound] = useState<{ key: string; value: ExistingArchitecture }>();
    const key = JSON.stringify([namespace, name]);

    useEffect(() => {
        if (!namespace || !name) return;
        let cancelled = false;
        const settle = (value: ExistingArchitecture) => !cancelled && setFound({ key, value });
        const byNumber = !NAME.test(name);
        calmService
            .fetchArchitectureSummaries(namespace)
            .then(async (summaries) => {
                const summary = summaries.find((s) => (byNumber ? String(s.id) === name : s.customId === name));
                if (!summary) return settle({ status: 'none' });
                const versions = byNumber
                    ? await calmService.fetchArchitectureVersions(namespace, name)
                    : await calmService.fetchVersionsByCustomId(namespace, name, 'Architectures');
                settle({ status: 'found', title: summary.name ?? '', description: summary.description ?? '', versions: versions ?? [] });
            })
            .catch(() => settle({ status: 'failed' }));
        return () => {
            cancelled = true;
        };
    }, [calmService, key, namespace, name]);

    if (!namespace || !name) return { status: 'none' };
    return found?.key === key ? found.value : { status: 'loading' };
}
