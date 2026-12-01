package org.finos.calm.domain;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonInclude;
import io.quarkus.runtime.annotations.RegisterForReflection;

import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.Date;
import java.util.Optional;

/**
 * Who created and last changed a stored record, and when (#3912). Hub sets them outside the CALM document. A field is
 * {@code null} for a record stored before Hub recorded it.
 */
@RegisterForReflection
@JsonInclude(JsonInclude.Include.NON_NULL)
public record WriteStamps(String creationDateTime, String createdBy, String updateDateTime, String updatedBy) {

    public static final WriteStamps NONE = new WriteStamps(null, null, null, null);

    /** {@code null} when no field is set, so that a summary of an old record leaves the fields out. */
    public static WriteStamps ofNullable(String creationDateTime, String createdBy, String updateDateTime,
                                         String updatedBy) {
        WriteStamps stamps = new WriteStamps(creationDateTime, createdBy, updateDateTime, updatedBy);
        return stamps.equals(NONE) ? null : stamps;
    }

    /** The update time as an HTTP {@code Last-Modified} value, if it is set and valid. */
    @JsonIgnore
    public Optional<Date> lastModified() {
        if (updateDateTime == null) {
            return Optional.empty();
        }
        try {
            return Optional.of(Date.from(Instant.parse(updateDateTime)));
        } catch (DateTimeParseException e) {
            return Optional.empty();
        }
    }
}
