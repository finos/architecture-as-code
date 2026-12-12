package org.finos.calm.mcp.tools;

import io.quarkiverse.mcp.server.Tool;
import io.quarkiverse.mcp.server.ToolArg;
import io.quarkiverse.mcp.server.ToolResponse;
import io.quarkus.security.PermissionsAllowed;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.exception.InvalidResourceIdException;
import org.finos.calm.domain.exception.NamespaceNotFoundException;
import org.finos.calm.domain.exception.TimelineNotFoundException;
import org.finos.calm.domain.exception.TimelineVersionExistsException;
import org.finos.calm.domain.exception.TimelineVersionNotFoundException;
import org.finos.calm.domain.timeline.CreateTimelineRequest;
import org.finos.calm.domain.timeline.NamespaceTimelineSummary;
import org.finos.calm.domain.timeline.Timeline;
import org.finos.calm.security.CalmHubScopes;
import org.finos.calm.services.ResourceIdResolver;
import org.finos.calm.store.TimelineStore;
import org.finos.calm.resources.ArchivedItems;
import org.finos.calm.store.ResourceMetadataStore;
import org.finos.calm.store.WriteStampStore;
import org.finos.calm.store.util.StampedFamily;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.List;
import java.util.Optional;

/**
 * MCP tool provider for timeline resources. Exposes CRUD operations on
 * timelines within CalmHub namespaces via the Quarkiverse MCP server.
 */
@ApplicationScoped
@ReadOnlyHubGuard
public class TimelineTools {

    private static final Logger logger = LoggerFactory.getLogger(TimelineTools.class);

    @Inject
    WriteStampStore writeStamps;

    @Inject
    ResourceMetadataStore resourceMetadata;

    @Inject
    @ConfigProperty(name = "calm.mcp.enabled", defaultValue = "false")
    boolean mcpEnabled;

    @Inject
    @ConfigProperty(name = "allow.put.operations", defaultValue = "false")
    boolean allowPutOperations;

    @Inject
    TimelineStore timelineStore;

    @Inject
    ResourceIdResolver resourceIdResolver;

    @Tool(description = "List all timelines in a CalmHub namespace. Returns timeline IDs, names, and descriptions. Archived items are left out unless includeArchived is true.")
    @PermissionsAllowed(CalmHubScopes.READ)
    public ToolResponse listTimelines(
            @ToolArg(description = "The namespace to list timelines from (e.g. 'workshop', 'finos')") String namespace,
            @ToolArg(description = "Set to true to include archived items. Archived items are left out by default", required = false) Boolean includeArchived) {
        Optional<ToolResponse> err = McpValidationHelper.firstError(
                () -> McpValidationHelper.checkEnabled(mcpEnabled),
                () -> McpValidationHelper.validateNamespace(namespace));
        if (err.isPresent()) return err.get();

        try {
            List<NamespaceTimelineSummary> timelines = ArchivedItems.visible(timelineStore.getTimelinesForNamespace(namespace), NamespaceTimelineSummary::getId, Boolean.TRUE.equals(includeArchived),
                    () -> resourceMetadata.archivedDocumentIds(StampedFamily.TIMELINE, null, namespace));
            List<McpResponseFormatter.ResourceSummary> summaries = timelines.stream()
                    .map(t -> new McpResponseFormatter.ResourceSummary(t.getId(), t.getName(), t.getDescription(), t.getTags(), t.getStamps()))
                    .toList();
            return McpResponseFormatter.formatResourceList("timeline", namespace, summaries);
        } catch (NamespaceNotFoundException e) {
            logger.warn("Namespace not found [{}]", namespace, e);
            return McpResponseFormatter.namespaceNotFound(namespace);
        }
    }

    @Tool(description = "List available versions of a timeline in a CalmHub namespace. Archived items are left out unless includeArchived is true.")
    @PermissionsAllowed(CalmHubScopes.READ)
    public ToolResponse listTimelineVersions(
            @ToolArg(description = "The namespace containing the timeline") String namespace,
            @ToolArg(description = "The timeline ID (numeric in MongoDB/standalone, filename stem in GitHub mode)") String timelineId,
            @ToolArg(description = "Optional folder path for a GitHub id", required = false) String path,
            @ToolArg(description = "Optional variant for a GitHub id", required = false) String variant,
            @ToolArg(description = "Set to true to include archived items. Archived items are left out by default", required = false) Boolean includeArchived) {
        Optional<ToolResponse> err = McpValidationHelper.firstError(
                () -> McpValidationHelper.checkEnabled(mcpEnabled),
                () -> McpValidationHelper.validateNamespace(namespace),
                () -> McpValidationHelper.validateResourceId(timelineId, "Timeline ID"),
                () -> McpValidationHelper.validateOptionalPath(path),
                () -> McpValidationHelper.validateOptionalVariant(variant));
        if (err.isPresent()) return err.get();

        try {
            ResourceId resourceId = resolve(timelineId, path, variant);
            List<String> versions = ArchivedItems.visibleVersions(timelineStore.getTimelineVersions(namespace, resourceId), Boolean.TRUE.equals(includeArchived),
                    () -> resourceMetadata.hiddenVersions(StampedFamily.TIMELINE, null, namespace, resourceId));
            return McpResponseFormatter.formatVersionList("timeline", timelineId, "namespace", namespace, versions,
                    writeStamps.getVersionStamps(StampedFamily.TIMELINE, null, namespace, resourceId));
        } catch (InvalidResourceIdException e) {
            logger.warn("Invalid resource id: {}", e.getMessage());
            return ToolResponse.error("Error: " + e.getMessage());
        } catch (NamespaceNotFoundException e) {
            logger.warn("Namespace not found [{}]", namespace, e);
            return McpResponseFormatter.namespaceNotFound(namespace);
        } catch (TimelineNotFoundException e) {
            logger.warn("Timeline [{}] not found in namespace [{}]", timelineId, namespace, e);
            return McpResponseFormatter.entityNotFound("timeline", timelineId, namespace);
        }
    }

    @Tool(description = "Get the full JSON content of a specific timeline version.")
    @PermissionsAllowed(CalmHubScopes.READ)
    public ToolResponse getTimeline(
            @ToolArg(description = "The namespace containing the timeline") String namespace,
            @ToolArg(description = "The timeline ID (numeric in MongoDB/standalone, filename stem in GitHub mode)") String timelineId,
            @ToolArg(description = "Optional folder path for a GitHub id", required = false) String path,
            @ToolArg(description = "Optional variant for a GitHub id", required = false) String variant,
            @ToolArg(description = "The version string, as returned by the list versions tool (e.g. '1.0.0', or a commit SHA in GitHub mode)") String version) {
        Optional<ToolResponse> err = McpValidationHelper.firstError(
                () -> McpValidationHelper.checkEnabled(mcpEnabled),
                () -> McpValidationHelper.validateNamespace(namespace),
                () -> McpValidationHelper.validateResourceId(timelineId, "Timeline ID"),
                () -> McpValidationHelper.validateOptionalPath(path),
                () -> McpValidationHelper.validateOptionalVariant(variant),
                () -> McpValidationHelper.validateSnapshotVersionOrSha(version));
        if (err.isPresent()) return err.get();

        try {
            return ToolResponse.success(timelineStore.getTimelineForVersion(namespace,
                    resolve(timelineId, path, variant), version));
        } catch (InvalidResourceIdException e) {
            logger.warn("Invalid resource id: {}", e.getMessage());
            return ToolResponse.error("Error: " + e.getMessage());
        } catch (NamespaceNotFoundException e) {
            logger.warn("Namespace not found [{}]", namespace, e);
            return McpResponseFormatter.namespaceNotFound(namespace);
        } catch (TimelineNotFoundException e) {
            logger.warn("Timeline [{}] not found in namespace [{}]", timelineId, namespace, e);
            return McpResponseFormatter.entityNotFound("timeline", timelineId, namespace);
        } catch (TimelineVersionNotFoundException e) {
            logger.warn("Version [{}] not found for timeline [{}] in namespace [{}]", version, timelineId, namespace, e);
            return McpResponseFormatter.versionNotFound("timeline", timelineId, version);
        }
    }

    @Tool(description = "Create a new timeline in a namespace. Returns the allocated timeline ID and version.")
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public ToolResponse createTimeline(
            @ToolArg(description = "The namespace to create the timeline in") String namespace,
            @ToolArg(description = "The name of the timeline") String name,
            @ToolArg(description = "A description of the timeline") String description,
            @ToolArg(description = "The full CALM timeline JSON content") String timelineJson) {
        Optional<ToolResponse> err = McpValidationHelper.firstError(
                () -> McpValidationHelper.checkEnabled(mcpEnabled),
                () -> McpValidationHelper.validateNamespace(namespace),
                () -> McpValidationHelper.validateNotBlank(name, "Timeline name"),
                () -> McpValidationHelper.validateMaxLength(name, McpValidationHelper.MAX_NAME_LENGTH, "Timeline name"),
                () -> McpValidationHelper.validateDescriptionLength(description, "Timeline description"),
                () -> McpValidationHelper.validateNotBlank(timelineJson, "Timeline JSON"),
                () -> McpValidationHelper.validateMaxLength(timelineJson, McpValidationHelper.MAX_JSON_PAYLOAD_LENGTH, "Timeline JSON"),
                () -> McpValidationHelper.validateJson(timelineJson, "Timeline JSON"));
        if (err.isPresent()) return err.get();

        try {
            CreateTimelineRequest request = new CreateTimelineRequest(name, description, timelineJson);
            Timeline result = timelineStore.createTimelineForNamespace(request, namespace);
            logger.info("Timeline created with ID [{}] in namespace [{}]", result.getId(), namespace);
            return ToolResponse.success("Timeline created successfully with ID: " + result.getId() + " (version " + result.getDotVersion() + ") in namespace '" + namespace + "'.");
        } catch (NamespaceNotFoundException e) {
            logger.warn("Namespace not found [{}]", namespace, e);
            return McpResponseFormatter.namespaceNotFound(namespace);
        }
    }

    @Tool(description = "Publish a new version of an existing timeline. Use this to add a new semantic version (e.g. '1.1.0') against an existing timeline ID without allocating a new identity.")
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public ToolResponse createTimelineVersion(
            @ToolArg(description = "The namespace containing the timeline") String namespace,
            @ToolArg(description = "The timeline ID (numeric in MongoDB/standalone, filename stem in GitHub mode)") String timelineId,
            @ToolArg(description = "Optional folder path for a GitHub id", required = false) String path,
            @ToolArg(description = "Optional variant for a GitHub id", required = false) String variant,
            @ToolArg(description = "The new version string to publish (e.g. '1.1.0')") String version,
            @ToolArg(description = "The full CALM timeline JSON content for this version") String timelineJson) {
        Optional<ToolResponse> err = McpValidationHelper.firstError(
                () -> McpValidationHelper.checkEnabled(mcpEnabled),
                () -> McpValidationHelper.validateNamespace(namespace),
                () -> McpValidationHelper.validateResourceId(timelineId, "Timeline ID"),
                () -> McpValidationHelper.validateOptionalPath(path),
                () -> McpValidationHelper.validateOptionalVariant(variant),
                () -> McpValidationHelper.validateVersion(version),
                () -> McpValidationHelper.validateNotBlank(timelineJson, "Timeline JSON"),
                () -> McpValidationHelper.validateMaxLength(timelineJson, McpValidationHelper.MAX_JSON_PAYLOAD_LENGTH, "Timeline JSON"),
                () -> McpValidationHelper.validateJson(timelineJson, "Timeline JSON"));
        if (err.isPresent()) return err.get();

        try {
            Timeline timeline = new Timeline.TimelineBuilder()
                    .setNamespace(namespace)
                    .setId(resourceIdResolver.numericForWrite(resolve(timelineId, path, variant)))
                    .setVersion(version)
                    .setTimeline(timelineJson)
                    .build();
            timelineStore.createTimelineForVersion(timeline);
            logger.info("Timeline [{}] version [{}] created in namespace [{}]", timelineId, version, namespace);
            return ToolResponse.success("Timeline " + timelineId + " version '" + version + "' created successfully in namespace '" + namespace + "'.");
        } catch (InvalidResourceIdException e) {
            logger.warn("Invalid resource id: {}", e.getMessage());
            return ToolResponse.error("Error: " + e.getMessage());
        } catch (NamespaceNotFoundException e) {
            logger.warn("Namespace not found [{}]", namespace, e);
            return McpResponseFormatter.namespaceNotFound(namespace);
        } catch (TimelineNotFoundException e) {
            logger.warn("Timeline [{}] not found in namespace [{}]", timelineId, namespace, e);
            return McpResponseFormatter.entityNotFound("timeline", timelineId, namespace);
        } catch (TimelineVersionExistsException e) {
            logger.warn("Version [{}] already exists for timeline [{}] in namespace [{}]", version, timelineId, namespace, e);
            return ToolResponse.error("Error: Version '" + version + "' already exists for timeline " + timelineId + ".");
        }
    }

    @Tool(description = "Update the content of an existing timeline version. Requires PUT operations to be enabled on this CalmHub instance.")
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public ToolResponse updateTimeline(
            @ToolArg(description = "The namespace containing the timeline") String namespace,
            @ToolArg(description = "The timeline ID (numeric in MongoDB/standalone, filename stem in GitHub mode)") String timelineId,
            @ToolArg(description = "Optional folder path for a GitHub id", required = false) String path,
            @ToolArg(description = "Optional variant for a GitHub id", required = false) String variant,
            @ToolArg(description = "The version string to update (e.g. '1.0.0')") String version,
            @ToolArg(description = "The updated CALM timeline JSON content") String timelineJson) {
        Optional<ToolResponse> err = McpValidationHelper.firstError(
                () -> McpValidationHelper.checkEnabled(mcpEnabled),
                () -> McpValidationHelper.checkMutationAllowed(allowPutOperations),
                () -> McpValidationHelper.validateNamespace(namespace),
                () -> McpValidationHelper.validateResourceId(timelineId, "Timeline ID"),
                () -> McpValidationHelper.validateOptionalPath(path),
                () -> McpValidationHelper.validateOptionalVariant(variant),
                () -> McpValidationHelper.validateVersion(version),
                () -> McpValidationHelper.validateNotBlank(timelineJson, "Timeline JSON"),
                () -> McpValidationHelper.validateMaxLength(timelineJson, McpValidationHelper.MAX_JSON_PAYLOAD_LENGTH, "Timeline JSON"),
                () -> McpValidationHelper.validateJson(timelineJson, "Timeline JSON"));
        if (err.isPresent()) return err.get();

        try {
            Timeline timeline = new Timeline.TimelineBuilder()
                    .setNamespace(namespace)
                    .setId(resourceIdResolver.numericForWrite(resolve(timelineId, path, variant)))
                    .setVersion(version)
                    .setTimeline(timelineJson)
                    .build();
            timelineStore.updateTimelineForVersion(timeline);
            logger.info("Timeline [{}] version [{}] updated in namespace [{}]", timelineId, version, namespace);
            return ToolResponse.success("Timeline " + timelineId + " version '" + version + "' updated successfully in namespace '" + namespace + "'.");
        } catch (InvalidResourceIdException e) {
            logger.warn("Invalid resource id: {}", e.getMessage());
            return ToolResponse.error("Error: " + e.getMessage());
        } catch (NamespaceNotFoundException e) {
            logger.warn("Namespace not found [{}]", namespace, e);
            return McpResponseFormatter.namespaceNotFound(namespace);
        } catch (TimelineNotFoundException e) {
            logger.warn("Timeline [{}] not found in namespace [{}]", timelineId, namespace, e);
            return McpResponseFormatter.entityNotFound("timeline", timelineId, namespace);
        }
    }

    // Numeric-id overloads kept for callers that still have an int (not exposed as MCP tools).

    public ToolResponse listTimelineVersions(String namespace, int timelineId) {
        return listTimelineVersions(namespace, String.valueOf(timelineId), null, null, null);
    }

    public ToolResponse getTimeline(String namespace, int timelineId, String version) {
        return getTimeline(namespace, String.valueOf(timelineId), null, null, version);
    }

    public ToolResponse createTimelineVersion(String namespace, int timelineId, String version, String timelineJson) {
        return createTimelineVersion(namespace, String.valueOf(timelineId), null, null, version, timelineJson);
    }

    public ToolResponse updateTimeline(String namespace, int timelineId, String version, String timelineJson) {
        return updateTimeline(namespace, String.valueOf(timelineId), null, null, version, timelineJson);
    }

    private ResourceId resolve(String id, String path, String variant) {
        return resourceIdResolver.forStorage(id, path, variant);
    }
}
