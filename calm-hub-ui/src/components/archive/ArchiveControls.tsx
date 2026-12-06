import type { ArchiveService } from '../../service/archive-service.js';
import { ArchiveProvider } from './ArchiveContext.js';
import { useArchive } from './useArchive.js';
import { ArchiveBadges } from './ArchiveBadges.js';
import { ArchiveMenu } from './ArchiveMenu.js';

interface ArchiveControlsProps {
    namespace: string;
    /** The type segment of the route, such as `architectures`. */
    typeSegment: string;
    id: string;
    version: string;
    /** Injected for tests. */
    service?: ArchiveService;
}

function ArchiveBar() {
    const archive = useArchive();
    const archived = archive?.document?.status === 'ARCHIVED' || archive?.version?.status === 'ARCHIVED';
    if (!archive || (!archived && !archive.canAct)) return null;
    return (
        <div className="px-4 py-1 flex items-center gap-2 border-b border-base-300 shrink-0">
            <div className="min-w-0 flex-1">
                <ArchiveBadges document={archive.document} version={archive.version} />
            </div>
            <ArchiveMenu />
        </div>
    );
}

/**
 * One slim line for a page that has no title bar, such as the mobile diagram (#2856): the archive badges when
 * something is archived, and the "⋯" menu for a user who can archive. Nothing for an item that is not archived and
 * that the user cannot change.
 */
export function ArchiveControls({ namespace, typeSegment, id, version, service }: ArchiveControlsProps) {
    return (
        <ArchiveProvider namespace={namespace} typeSegment={typeSegment} id={id} version={version} service={service}>
            <ArchiveBar />
        </ArchiveProvider>
    );
}
