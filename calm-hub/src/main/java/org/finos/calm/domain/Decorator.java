package org.finos.calm.domain;

import com.fasterxml.jackson.annotation.JsonInclude;
import io.quarkus.runtime.annotations.RegisterForReflection;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * Represents a decorator in the CALM system.
 * A decorator contains metadata and properties that can be applied to architectures or other elements.
 * {@code creationDateTime}, {@code createdBy}, {@code updateDateTime} and {@code updatedBy} are Hub-owned and stored
 * outside the decorator itself.
 *
 * <p>Immutable</p>
 */
@RegisterForReflection
public class Decorator {
    private final String schema;
    private final String uniqueId;
    private final String type;
    private final List<String> target;
    private final List<String> targetType;
    private final List<String> appliesTo;
    private final Object data;
    private final String creationDateTime;
    private final String createdBy;
    private final String updateDateTime;
    private final String updatedBy;

    private Decorator(DecoratorBuilder builder) {
        this.schema = builder.schema;
        this.uniqueId = builder.uniqueId;
        this.type = builder.type;
        this.target = builder.target;
        this.targetType = builder.targetType;
        this.appliesTo = builder.appliesTo;
        this.data = builder.data;
        this.creationDateTime = builder.creationDateTime;
        this.createdBy = builder.createdBy;
        this.updateDateTime = builder.updateDateTime;
        this.updatedBy = builder.updatedBy;
    }

    public String getSchema() {
        return schema;
    }

    public String getUniqueId() {
        return uniqueId;
    }

    public String getType() {
        return type;
    }

    public List<String> getTarget() {
        return target;
    }

    public List<String> getTargetType() {
        return targetType;
    }

    public List<String> getAppliesTo() {
        return appliesTo;
    }

    public Object getData() {
        return data;
    }

    // A decorator stored before Hub recorded times or writers has none.
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public String getCreationDateTime() {
        return creationDateTime;
    }

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public String getCreatedBy() {
        return createdBy;
    }

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public String getUpdateDateTime() {
        return updateDateTime;
    }

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public String getUpdatedBy() {
        return updatedBy;
    }

    public Decorator withStamps(String creationDateTime, String createdBy, String updateDateTime, String updatedBy) {
        return new DecoratorBuilder()
                .setSchema(schema)
                .setUniqueId(uniqueId)
                .setType(type)
                .setTarget(target)
                .setTargetType(targetType)
                .setAppliesTo(appliesTo)
                .setData(data)
                .setCreationDateTime(creationDateTime)
                .setCreatedBy(createdBy)
                .setUpdateDateTime(updateDateTime)
                .setUpdatedBy(updatedBy)
                .build();
    }

    @Override
    public boolean equals(Object o) {
        if (o == null || getClass() != o.getClass()) return false;
        Decorator that = (Decorator) o;
        return Objects.equals(schema, that.schema)
                && Objects.equals(uniqueId, that.uniqueId)
                && Objects.equals(type, that.type)
                && Objects.equals(target, that.target)
                && Objects.equals(targetType, that.targetType)
                && Objects.equals(appliesTo, that.appliesTo)
                && Objects.equals(data, that.data)
                && Objects.equals(creationDateTime, that.creationDateTime)
                && Objects.equals(createdBy, that.createdBy)
                && Objects.equals(updateDateTime, that.updateDateTime)
                && Objects.equals(updatedBy, that.updatedBy);
    }

    @Override
    public int hashCode() {
        return Objects.hash(schema, uniqueId, type, target, targetType, appliesTo, data, creationDateTime, createdBy,
                updateDateTime, updatedBy);
    }

    @Override
    public String toString() {
        return "Decorator{" +
                "schema='" + schema + '\'' +
                ", uniqueId='" + uniqueId + '\'' +
                ", type='" + type + '\'' +
                ", target=" + target +
                ", targetType=" + targetType +
                ", appliesTo=" + appliesTo +
                ", data=" + data +
                ", creationDateTime='" + creationDateTime + '\'' +
                ", createdBy='" + createdBy + '\'' +
                ", updateDateTime='" + updateDateTime + '\'' +
                ", updatedBy='" + updatedBy + '\'' +
                '}';
    }

    public static Decorator fromDocument(Map<String, Object> document) {
        if (document == null) {
            return null;
        }
        return new DecoratorBuilder()
                .setSchema(stringOrNull(document.get("$schema")))
                .setUniqueId(stringOrNull(document.get("unique-id")))
                .setType(stringOrNull(document.get("type")))
                .setTarget(stringListOrNull(document.get("target")))
                .setTargetType(stringListOrNull(document.get("target-type")))
                .setAppliesTo(stringListOrNull(document.get("applies-to")))
                .setData(document.get("data"))
                .build();
    }

    // Data stored before Hub checked the field types can hold other types: they decode as null.
    public static String stringOrNull(Object value) {
        return value instanceof String string ? string : null;
    }

    public static List<String> stringListOrNull(Object value) {
        if (!(value instanceof List<?> list)) {
            return null;
        }
        List<String> strings = new ArrayList<>(list.size());
        for (Object item : list) {
            if (!(item instanceof String string)) {
                return null;
            }
            strings.add(string);
        }
        return strings;
    }

    public static class DecoratorBuilder {
        private String schema;
        private String uniqueId;
        private String type;
        private List<String> target;
        private List<String> targetType;
        private List<String> appliesTo;
        private Object data;
        private String creationDateTime;
        private String createdBy;
        private String updateDateTime;
        private String updatedBy;

        public DecoratorBuilder setSchema(String schema) {
            this.schema = schema;
            return this;
        }

        public DecoratorBuilder setUniqueId(String uniqueId) {
            this.uniqueId = uniqueId;
            return this;
        }

        public DecoratorBuilder setType(String type) {
            this.type = type;
            return this;
        }

        public DecoratorBuilder setTarget(List<String> target) {
            this.target = target;
            return this;
        }

        public DecoratorBuilder setTargetType(List<String> targetType) {
            this.targetType = targetType;
            return this;
        }

        public DecoratorBuilder setAppliesTo(List<String> appliesTo) {
            this.appliesTo = appliesTo;
            return this;
        }

        public DecoratorBuilder setData(Object data) {
            this.data = data;
            return this;
        }

        public DecoratorBuilder setCreationDateTime(String creationDateTime) {
            this.creationDateTime = creationDateTime;
            return this;
        }

        public DecoratorBuilder setCreatedBy(String createdBy) {
            this.createdBy = createdBy;
            return this;
        }

        public DecoratorBuilder setUpdateDateTime(String updateDateTime) {
            this.updateDateTime = updateDateTime;
            return this;
        }

        public DecoratorBuilder setUpdatedBy(String updatedBy) {
            this.updatedBy = updatedBy;
            return this;
        }

        public Decorator build() {
            return new Decorator(this);
        }
    }
}
