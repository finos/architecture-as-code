package org.finos.calm.domain.metadata;

import java.util.Map;

/**
 * The metadata of one document or version as a caller reads it (#2856).
 *
 * <p>{@code status} is the item's own stored value. For a version, the archive date and user are the earlier of its
 * own and its document's, and {@code archivedVia} says which one: {@code document} or {@code version}. A document has
 * no {@code archivedVia}. {@code proposal} is the version's own (#4048); a document has none.</p>
 */
public record ItemMetadata(ArchiveStatus status, Map<String, Object> user, String archivedDateTime, String archivedBy,
                           String archivedVia, Map<String, Object> proposal) {

    public ItemMetadata(ArchiveStatus status, Map<String, Object> user, String archivedDateTime, String archivedBy,
                        String archivedVia) {
        this(status, user, archivedDateTime, archivedBy, archivedVia, null);
    }

    public static final String VIA_DOCUMENT = "document";
    public static final String VIA_VERSION = "version";

    public static ItemMetadata ofDocument(MetadataState state) {
        return new ItemMetadata(state.status(), state.user(), state.archivedDateTime(), state.archivedBy(), null);
    }

    /** A version whose own state is {@code version}, inside a document with state {@code document}. */
    public static ItemMetadata ofVersion(MetadataState version, MetadataState document) {
        boolean documentArchived = document.archivedDateTime() != null;
        boolean versionArchived = version.archivedDateTime() != null;
        if (!documentArchived && !versionArchived) {
            return new ItemMetadata(version.status(), version.user(), null, null, null, version.proposal());
        }
        // The earlier time wins, so a retention period runs from the first archive that covered the version. A tie goes
        // to the document, because the document archive covers every version.
        boolean fromDocument = documentArchived
                && (!versionArchived || document.archivedDateTime().compareTo(version.archivedDateTime()) <= 0);
        MetadataState source = fromDocument ? document : version;
        return new ItemMetadata(version.status(), version.user(), source.archivedDateTime(), source.archivedBy(),
                fromDocument ? VIA_DOCUMENT : VIA_VERSION, version.proposal());
    }
}
