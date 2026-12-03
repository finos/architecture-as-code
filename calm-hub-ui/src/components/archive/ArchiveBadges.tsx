import type { ArchiveFields, ItemMetadata } from '../../model/archive.js';
import { formatStampTime } from '../write-stamps/stampText.js';
import { ArchivedBadge } from './ArchivedBadge.js';

interface ArchiveBadgesProps {
    document?: ItemMetadata;
    version?: ItemMetadata;
}

/** Who archived an item and when: the time in the reader's zone, with the stored UTC time as its tooltip. */
function ArchiveDetail({ calm }: { calm: ArchiveFields }) {
    if (!calm.archivedDateTime && !calm.archivedBy) return null;
    return (
        <span className="text-xs text-base-content/60">
            {calm.archivedDateTime && (
                <time dateTime={calm.archivedDateTime} title={calm.archivedDateTime}>
                    {formatStampTime(calm.archivedDateTime)}
                </time>
            )}
            {calm.archivedBy && ` by ${calm.archivedBy}`}
        </span>
    );
}

/**
 * The archive state of a document and of the version on show (#2856). A version that is archived only through its
 * document says so and has no time of its own: the document's time is the one that counts.
 */
export function ArchiveBadges({ document, version }: ArchiveBadgesProps) {
    const documentArchived = document?.status === 'ARCHIVED';
    const versionArchived = version?.status === 'ARCHIVED';
    const versionOnlyThroughDocument = documentArchived && !versionArchived;
    if (!documentArchived && !versionArchived) return null;

    return (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="archive-status">
            {documentArchived && document && (
                <span className="flex items-center gap-2">
                    <ArchivedBadge label="Document archived" />
                    <ArchiveDetail calm={document.calm} />
                </span>
            )}
            {versionArchived && version && (
                <span className="flex items-center gap-2">
                    <ArchivedBadge label="Version archived" />
                    {/* The earlier time wins in the response: it is this version's own time only if it names the version. */}
                    {version.calm.archivedVia === 'version' && <ArchiveDetail calm={version.calm} />}
                </span>
            )}
            {versionOnlyThroughDocument && <ArchivedBadge label="Archived with its document" />}
        </div>
    );
}
