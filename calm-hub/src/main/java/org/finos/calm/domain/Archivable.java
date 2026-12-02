package org.finos.calm.domain;

/** A list entry that says it is archived (#2856). The flag is absent from the JSON when the item is not archived. */
public interface Archivable {

    void markArchived();
}
