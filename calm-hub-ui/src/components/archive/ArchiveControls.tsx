import { useMemo, useState } from 'react';
import { useUserAccess } from '../../admin/context/UserAccessContext.js';
import { ArchiveService } from '../../service/archive-service.js';
import { useCapabilities } from '../ui-config/useCapabilities.js';
import { ArchiveActions, type ArchiveLevel } from './ArchiveActions.js';
import { ArchiveBadges } from './ArchiveBadges.js';
import { useArchiveState } from './useArchiveState.js';

interface ArchiveControlsProps {
    namespace: string;
    /** The type segment of the route, such as `architectures`. */
    typeSegment: string;
    id: string;
    version: string;
    /** Injected for tests. */
    service?: ArchiveService;
}

/**
 * The archive state of the document and version on show, and the actions to change it (#2856). The badges show to
 * every reader. The actions show only to a user who can write the namespace, on a Hub that can archive.
 */
export function ArchiveControls({ namespace, typeSegment, id, version, service }: ArchiveControlsProps) {
    const { archive } = useCapabilities();
    const { canWriteNamespace } = useUserAccess();
    const svc = useMemo(() => service ?? new ArchiveService(), [service]);
    const state = useArchiveState(namespace, typeSegment, id, version, svc);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const canAct = archive && canWriteNamespace(namespace) && state.document !== undefined;

    const run = async (level: ArchiveLevel, change: 'archive' | 'unarchive') => {
        setBusy(true);
        setError(null);
        const target = level === 'document' ? { namespace, typeSegment, id } : { namespace, typeSegment, id, version };
        try {
            await (change === 'archive' ? svc.archive(target) : svc.unarchive(target));
            state.reload();
        } catch {
            setError(`The ${level} could not be ${change}d. Try again.`);
        } finally {
            setBusy(false);
        }
    };

    if (state.document === undefined && state.version === undefined) return null;
    return (
        <div className="px-4 sm:px-6 py-2 flex flex-col gap-2 border-b border-base-300">
            <ArchiveBadges document={state.document} version={state.version} />
            {canAct && (
                <ArchiveActions
                    document={state.document}
                    version={state.version}
                    busy={busy}
                    error={error}
                    onArchive={(level) => run(level, 'archive')}
                    onUnarchive={(level) => run(level, 'unarchive')}
                />
            )}
        </div>
    );
}
