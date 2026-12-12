package org.finos.calm.store.util;

/**
 * Who wrote a stored record and when (#3912). Hub sets these fields next to the content, never inside the CALM
 * document, and a client cannot set them.
 */
public record WriteStamp(String dateTime, String by) {

    public static final String CREATION_DATE_TIME_FIELD = "creationDateTime";
    public static final String CREATED_BY_FIELD = "createdBy";
    public static final String UPDATE_DATE_TIME_FIELD = "updateDateTime";
    public static final String UPDATED_BY_FIELD = "updatedBy";

    /** The writer of in-process work that no caller started, such as migrations and the demo seeder. */
    public static final String SYSTEM = "system";
}
