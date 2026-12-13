package org.finos.calm.model.canonical;

import com.fasterxml.jackson.annotation.JsonAnySetter;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.databind.JsonNode;

import java.util.HashMap;
import java.util.Map;

@JsonIgnoreProperties(ignoreUnknown = true)
public class CalmRelationshipSchema {
    @JsonProperty("unique-id") private String uniqueId;
    private String description;
    @JsonProperty("relationship-type") private CalmRelationshipTypeSchema relationshipType;
    private String protocol;
    private CalmControlsSchema controls;
    @JsonProperty("metadata") private JsonNode metadataRaw;
    private final Map<String, JsonNode> extensions = new HashMap<>();

    // Schema 1.4 does not check the type, so keep a value that is not a string as an extension.
    @JsonProperty("protocol")
    void setProtocol(JsonNode value) {
        if (value.isTextual()) {
            protocol = value.asText();
        } else if (!value.isNull()) {
            extensions.put("protocol", value);
        }
    }

    @JsonAnySetter
    void setExtension(String key, JsonNode value) {
        extensions.put(key, value);
    }

    public String getUniqueId() { return uniqueId; }
    public String getDescription() { return description; }
    public CalmRelationshipTypeSchema getRelationshipType() { return relationshipType; }
    public String getProtocol() { return protocol; }
    public CalmControlsSchema getControls() { return controls; }
    public JsonNode getMetadataRaw() { return metadataRaw; }
    public Map<String, JsonNode> getExtensions() { return extensions; }
}
