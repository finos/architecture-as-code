package org.finos.calm.store.github.registry;

import io.quarkus.arc.lookup.LookupIfProperty;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.json.Json;
import jakarta.json.JsonObject;
import jakarta.json.JsonReader;

import java.io.StringReader;
import java.nio.file.Path;
import java.util.Optional;

/**
 * Detects CALM resource types from JSON content and file path conventions.
 * Ported from the VSCode plugin's self-discovery logic: uses a combination of
 * JSON structure signals (nodes[], relationships[], moments[]) and parent
 * directory naming conventions (architectures/, patterns/, etc.).
 *
 * <p>{@code standard-nodes/} is an alias for {@link RegistryResourceType#STANDARD}, so that
 * repositories that use the VS Code plugin's folder layout keep working.</p>
 */
@LookupIfProperty(name = "calm.database.mode", stringValue = "github")
@ApplicationScoped
public class CalmContentDetector {

    public Optional<RegistryResourceType> detect(String jsonContent, Path filePath) {
        if (jsonContent == null || jsonContent.isBlank()) {
            return Optional.empty();
        }

        JsonObject json;
        try (JsonReader reader = Json.createReader(new StringReader(jsonContent))) {
            json = reader.readObject();
        } catch (Exception e) {
            return Optional.empty();
        }

        // Before the content checks: a convention type's schema URL can contain a keyword such as "flow".
        if (filePath != null && ConventionFiles.conventionType(filePath).isPresent()) {
            return Optional.of(RegistryResourceType.CONVENTION);
        }

        String parentDir = getParentDirectoryName(filePath);

        if (isTimeline(json)) {
            return Optional.of(RegistryResourceType.TIMELINE);
        }

        if (hasNodesOrRelationships(json)) {
            return detectByDirectoryHint(parentDir);
        }

        if (hasSchemaMatching(json, "flow")) {
            return Optional.of(RegistryResourceType.FLOW);
        }

        if (hasSchemaMatching(json, "interface")) {
            return Optional.of(RegistryResourceType.INTERFACE);
        }

        if (hasSchemaMatching(json, "control")) {
            return Optional.of(RegistryResourceType.CONTROL);
        }

        if (hasSchemaMatching(json, "decorator")) {
            return Optional.of(RegistryResourceType.DECORATOR);
        }

        return detectByDirectoryOnly(parentDir);
    }

    private boolean isTimeline(JsonObject json) {
        boolean hasMoments = json.containsKey("moments");
        boolean hasTimelineSchema = hasSchemaMatching(json, "timeline");
        return hasMoments || hasTimelineSchema;
    }

    private boolean hasNodesOrRelationships(JsonObject json) {
        return json.containsKey("nodes") || json.containsKey("relationships");
    }

    private boolean hasSchemaMatching(JsonObject json, String keyword) {
        if (!json.containsKey("$schema")) {
            return false;
        }
        String schema = json.getString("$schema", "");
        return schema.toLowerCase().contains(keyword);
    }

    private Optional<RegistryResourceType> detectByDirectoryHint(String parentDir) {
        if (parentDir == null) return Optional.empty();
        return switch (parentDir.toLowerCase()) {
            case "patterns" -> Optional.of(RegistryResourceType.PATTERN);
            case "architectures" -> Optional.of(RegistryResourceType.ARCHITECTURE);
            case "standards", "standard-nodes" -> Optional.of(RegistryResourceType.STANDARD);
            case "flows" -> Optional.of(RegistryResourceType.FLOW);
            case "interfaces" -> Optional.of(RegistryResourceType.INTERFACE);
            case "adrs" -> Optional.of(RegistryResourceType.ADR);
            case "decorators" -> Optional.of(RegistryResourceType.DECORATOR);
            default -> Optional.empty();
        };
    }

    private Optional<RegistryResourceType> detectByDirectoryOnly(String parentDir) {
        if (parentDir == null) return Optional.empty();
        return switch (parentDir.toLowerCase()) {
            case "architectures" -> Optional.of(RegistryResourceType.ARCHITECTURE);
            case "patterns" -> Optional.of(RegistryResourceType.PATTERN);
            case "standards", "standard-nodes" -> Optional.of(RegistryResourceType.STANDARD);
            case "controls" -> Optional.of(RegistryResourceType.CONTROL);
            case "adrs" -> Optional.of(RegistryResourceType.ADR);
            case "flows" -> Optional.of(RegistryResourceType.FLOW);
            case "interfaces" -> Optional.of(RegistryResourceType.INTERFACE);
            case "timelines" -> Optional.of(RegistryResourceType.TIMELINE);
            case "decorators" -> Optional.of(RegistryResourceType.DECORATOR);
            default -> Optional.empty();
        };
    }

    private String getParentDirectoryName(Path filePath) {
        return ResourcePathHelper.typeRoot(filePath);
    }
}
