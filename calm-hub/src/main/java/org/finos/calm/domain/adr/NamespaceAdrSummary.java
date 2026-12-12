package org.finos.calm.domain.adr;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonInclude;
import jakarta.json.bind.annotation.JsonbTransient;
import io.quarkus.runtime.annotations.RegisterForReflection;

import org.finos.calm.domain.Archivable;
import org.finos.calm.domain.WriteStamps;
import java.util.Objects;

@RegisterForReflection
public class NamespaceAdrSummary implements Archivable {
    private String title;
    private String status;
    private Integer id;
    private String slug;
    private WriteStamps stamps;
    private boolean archived;

    public NamespaceAdrSummary(String title, String status, Integer id) {
        this(title, status, id, null);
    }

    public NamespaceAdrSummary(String title, String status, Integer id, String slug) {
        this.title = title;
        this.status = status;
        this.id = id;
        this.slug = slug;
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

    public String getSlug() {
        return slug;
    }

    public void setSlug(String slug) {
        this.slug = slug;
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

    /** {@code true} for an archived item in a list that asked for them, and absent otherwise. */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public Boolean getArchived() {
        return archived ? Boolean.TRUE : null;
    }

    @Override
    public void markArchived() {
        this.archived = true;
    }

    @Override
    public boolean equals(Object o) {
        if (o == null || getClass() != o.getClass()) return false;
        NamespaceAdrSummary that = (NamespaceAdrSummary) o;
        return Objects.equals(title, that.title) && Objects.equals(status, that.status)
                && Objects.equals(id, that.id) && Objects.equals(slug, that.slug)
                && Objects.equals(stamps, that.stamps) && archived == that.archived;
    }

    @Override
    public int hashCode() {
        return Objects.hash(title, status, id, slug, stamps, archived);
    }

    @Override
    public String toString() {
        return "NamespaceAdrSummary[title=" + title + ", status=" + status + ", id=" + id + ", slug=" + slug + ']';
    }
}
