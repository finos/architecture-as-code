package org.finos.calm.domain.metadata;

import java.util.Map;

/**
 * What Hub stores in {@code metadata} for one document or version that a user or Hub writes (#2856). The archive
 * date and user exist only while the item is archived. {@code proposal} names the extension whose proposal set the
 * content of a version (#4048), and is {@code null} otherwise. Only a version write sets it.
 */
public record MetadataState(ArchiveStatus status, Map<String, Object> user, String archivedDateTime, String archivedBy,
                            Map<String, Object> proposal) {

    public static final MetadataState EMPTY = new MetadataState(ArchiveStatus.ACTIVE, Map.of(), null, null);

    public MetadataState(ArchiveStatus status, Map<String, Object> user, String archivedDateTime, String archivedBy) {
        this(status, user, archivedDateTime, archivedBy, null);
    }

    public MetadataState {
        status = status == null ? ArchiveStatus.ACTIVE : status;
        user = user == null ? Map.of() : user;
    }

    /**
     * @param now the time of the change, for a new archive
     * @param by  the caller, for a new archive
     * @return the state after the patch. Archiving an archived item keeps its first date and user, so the archive
     * date does not restart. Unarchiving removes both.
     */
    public MetadataState apply(MetadataPatch patch, String now, String by) {
        ArchiveStatus next = status;
        if (patch.statusPresent()) {
            next = patch.status() == null ? ArchiveStatus.ACTIVE : patch.status();
        }
        String at = null;
        String who = null;
        if (next == ArchiveStatus.ARCHIVED) {
            boolean alreadyArchived = status == ArchiveStatus.ARCHIVED && archivedDateTime != null;
            at = alreadyArchived ? archivedDateTime : now;
            who = alreadyArchived ? archivedBy : by;
        }
        Map<String, Object> nextUser = patch.userPresent() ? patch.mergeUser(user) : user;
        return new MetadataState(next, nextUser, at, who, proposal);
    }
}
