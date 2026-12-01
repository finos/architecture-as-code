package org.finos.calm.domain.adr;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.json.bind.annotation.JsonbTransient;
import io.quarkus.runtime.annotations.RegisterForReflection;

import org.finos.calm.domain.WriteStamps;
import java.util.Objects;

@RegisterForReflection
public class NamespaceAdrSummary {
    private String title;
    private String status;
    private Integer id;
    private WriteStamps stamps;

    public NamespaceAdrSummary(String title, String status, Integer id) {
        this.title = title;
        this.status = status;
        this.id = id;
    }

    public String getTitle() {
        return title;
    }

    public void setTitle(String title) {
        this.title = title;
    }

    public String getStatus() {
        return status;
    }

    public void setStatus(String status) {
        this.status = status;
    }

    public Integer getId() {
        return id;
    }

    public void setId(Integer id) {
        this.id = id;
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
        NamespaceAdrSummary that = (NamespaceAdrSummary) o;
        return Objects.equals(title, that.title) && Objects.equals(status, that.status) && Objects.equals(id, that.id) && Objects.equals(stamps, that.stamps);
    }

    @Override
    public int hashCode() {
        return Objects.hash(title, status, id, stamps);
    }
}
