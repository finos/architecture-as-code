package org.finos.calm.model.canonical;

import com.fasterxml.jackson.annotation.JsonAnySetter;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.databind.JsonNode;
import org.finos.calm.model.CalmProtocol;

import java.util.HashMap;
import java.util.Map;

@JsonIgnoreProperties(ignoreUnknown = true)
public class CalmRelationshipSchema {
    @JsonProperty("unique-id") private String uniqueId;
    private String description;
    @JsonProperty("relationship-type") private CalmRelationshipTypeSchema relationshipType;
    private CalmProtocol protocol;
    private CalmControlsSchema controls;
    @JsonProperty("metadata") private JsonNode metadataRaw;
    private final Map<String, JsonNode> extensions = new HashMap<>();

    // Every value is also an extension, because the enum does not hold all that 1.4 allows.
    @JsonProperty("protocol")
    void setProtocol(JsonNode value) {
        if (value.isNull()) return;
        protocol = CalmProtocol.fromName(value.asText()).orElse(null);
        extensions.put("protocol", value);
    }

    @JsonAnySetter
    void setExtension(String key, JsonNode value) {
        extensions.put(key, value);
    }

    public String getUniqueId() { return uniqueId; }
    public String getDescription() { return description; }
    public CalmRelationshipTypeSchema getRelationshipType() { return relationshipType; }
    /** @deprecated schema 1.4 does not define {@code protocol}. Use {@link #getExtensions()}, which works for 1.0+. */
    @Deprecated
    public CalmProtocol getProtocol() { return protocol; }
    public CalmControlsSchema getControls() { return controls; }
    public JsonNode getMetadataRaw() { return metadataRaw; }
    public Map<String, JsonNode> getExtensions() { return extensions; }
}
