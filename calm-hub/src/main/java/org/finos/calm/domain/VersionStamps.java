package org.finos.calm.domain;

import com.fasterxml.jackson.annotation.JsonIgnore;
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

    public VersionStamps(Object version, WriteStamps stamps) {
        this.version = version;
        this.stamps = stamps;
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
