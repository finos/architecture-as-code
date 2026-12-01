package org.finos.calm.domain.metadata;

/** Whether a document or a version is archived (#2856). A missing stored status is {@link #ACTIVE}. */
public enum ArchiveStatus {
    ACTIVE,
    ARCHIVED;

    public static ArchiveStatus ofStored(String stored) {
        return ARCHIVED.name().equals(stored) ? ARCHIVED : ACTIVE;
    }
}
