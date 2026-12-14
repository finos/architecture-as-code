import { ArchiveBadges } from './ArchiveBadges.js';
import { useArchive } from './useArchive.js';

/** A row under the title that says what is archived. Nothing at all for an item that is not archived (#2856). */
export function ArchiveStatusRow() {
    const archive = useArchive();
    const archived = archive?.document?.status === 'ARCHIVED' || archive?.version?.status === 'ARCHIVED';
    if (!archive || !archived) return null;
    return (
        <div className="px-4 sm:px-6 py-2 border-b border-base-300">
            <ArchiveBadges document={archive.document} version={archive.version} />
        </div>
    );
}
