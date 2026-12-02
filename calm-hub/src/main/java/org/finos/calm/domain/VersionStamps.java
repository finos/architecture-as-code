package org.finos.calm.domain;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonInclude;
import jakarta.json.bind.annotation.JsonbTransient;
import io.quarkus.runtime.annotations.RegisterForReflection;

/**
 * One entry of a version list with {@code ?detail=true}: the version and its write stamps (#3912). The version keeps
 * the type of the plain list, so an ADR revision stays a number.
 */
@RegisterForReflection
public class VersionStamps {

    private final Object version;
    private final WriteStamps stamps;
    private final boolean archived;

    public VersionStamps(Object version, WriteStamps stamps) {
        this(version, stamps, false);
    }

    public VersionStamps(Object version, WriteStamps stamps, boolean archived) {
        this.version = version;
        this.stamps = stamps;
        this.archived = archived;
    }

    /** {@code true} for a version that is archived, itself or through its document, and absent otherwise. */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public Boolean getArchived() {
        return archived ? Boolean.TRUE : null;
    }

    public Object getVersion() {
        return version;
    }

    // JSON-B has no unwrapping, so the stamp fields are getters of their own.
    @JsonbTransient
    @JsonIgnore
    public WriteStamps getStamps() {
        return stamps;
    }

    public String getCreationDateTime() {
        return stamps == null ? null : stamps.creationDateTime();
    }

    public String getCreatedBy() {
        return stamps == null ? null : stamps.createdBy();
    }

    public String getUpdateDateTime() {
        return stamps == null ? null : stamps.updateDateTime();
    }

    public String getUpdatedBy() {
        return stamps == null ? null : stamps.updatedBy();
    }
}
