package org.finos.calm.domain.controls;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.json.bind.annotation.JsonbTransient;
import io.quarkus.runtime.annotations.RegisterForReflection;

import org.finos.calm.domain.WriteStamps;
import java.util.Objects;

/**
 * Lightweight projection returned by the User Facing API that pairs a configuration's
 * resource id with its human-readable name slug.
 */
@RegisterForReflection
public class ControlConfigDetail {

    private String id;
    private String name;
    private String title;
    private WriteStamps stamps;

    public ControlConfigDetail() {}

    public ControlConfigDetail(Integer id, String name) {
        this(id == null ? null : String.valueOf(id), name, null);
    }

    public ControlConfigDetail(String id, String name) {
        this(id, name, null);
    }

    public ControlConfigDetail(Integer id, String name, String title) {
        this(id == null ? null : String.valueOf(id), name, title);
    }

    public ControlConfigDetail(String id, String name, String title) {
        this.id = id;
        this.name = name;
        this.title = title;
    }

    public String getId() {
        return id;
    }

    public void setId(String id) {
        this.id = id;
    }

    public void setId(Integer id) {
        this.id = id == null ? null : String.valueOf(id);
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public String getTitle() {
        return title;
    }

    public void setTitle(String title) {
        this.title = title;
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

    public void setStamps(WriteStamps stamps) {
        this.stamps = stamps;
    }

    @Override
    public boolean equals(Object o) {
        if (o == null || getClass() != o.getClass()) return false;
        ControlConfigDetail that = (ControlConfigDetail) o;
        return Objects.equals(id, that.id) && Objects.equals(name, that.name) && Objects.equals(title, that.title) && Objects.equals(stamps, that.stamps);
    }

    @Override
    public int hashCode() {
        return Objects.hash(id, name, title, stamps);
    }
}
