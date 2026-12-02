package org.finos.calm.mcp.tools;

import io.quarkiverse.mcp.server.Tool;
import io.quarkiverse.mcp.server.ToolArg;
import io.quarkiverse.mcp.server.ToolResponse;
import io.quarkus.security.PermissionsAllowed;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.Standard;
import org.finos.calm.domain.exception.InvalidResourceIdException;
import org.finos.calm.domain.exception.NamespaceNotFoundException;
import org.finos.calm.domain.exception.StandardNotFoundException;
import org.finos.calm.domain.exception.StandardVersionExistsException;
import org.finos.calm.domain.exception.StandardVersionNotFoundException;
import org.finos.calm.domain.standards.CreateStandardRequest;
import org.finos.calm.domain.namespaces.NamespaceResourceSummary;
import org.finos.calm.security.CalmHubScopes;
import org.finos.calm.services.ResourceIdResolver;
import org.finos.calm.store.StandardStore;
import org.finos.calm.resources.ArchivedItems;
import org.finos.calm.store.ResourceMetadataStore;
import org.finos.calm.store.WriteStampStore;
import org.finos.calm.store.util.StampedFamily;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.List;
import java.util.Objects;
import java.util.Optional;

/**
 * MCP tool provider for standard resources. Exposes CRUD operations on
 * standards within CalmHub namespaces via the Quarkiverse MCP server.
 */
@ApplicationScoped
@ReadOnlyHubGuard
public class StandardTools {

    private static final Logger logger = LoggerFactory.getLogger(StandardTools.class);

    @Inject
    WriteStampStore writeStamps;

    @Inject
    ResourceMetadataStore resourceMetadata;

    @Inject
    @ConfigProperty(name = "calm.mcp.enabled", defaultValue = "false")
    boolean mcpEnabled;

    @Inject
    StandardStore standardStore;

    @Inject
    ResourceIdResolver resourceIdResolver;

    @Tool(description = "List all standards in a CalmHub namespace. Returns standard IDs, names, and descriptions. Archived items are left out unless includeArchived is true.")
    @PermissionsAllowed(CalmHubScopes.READ)
    public ToolResponse listStandards(
            @ToolArg(description = "The namespace to list standards from (e.g. 'workshop', 'finos')") String namespace,
            @ToolArg(description = "Set to true to include archived items. Archived items are left out by default", required = false) Boolean includeArchived) {
        Optional<ToolResponse> err = McpValidationHelper.firstError(
                () -> McpValidationHelper.checkEnabled(mcpEnabled),
                () -> McpValidationHelper.validateNamespace(namespace));
        if (err.isPresent()) return err.get();

        try {
            List<NamespaceResourceSummary> standards = ArchivedItems.visible(standardStore.getStandardsForNamespace(namespace), NamespaceResourceSummary::getId, Boolean.TRUE.equals(includeArchived),
                    () -> resourceMetadata.archivedDocumentIds(StampedFamily.STANDARD, null, namespace));
            List<McpResponseFormatter.ResourceSummary> summaries = standards.stream()
                    .map(s -> new McpResponseFormatter.ResourceSummary(s.getId(), s.getName(), s.getDescription(), s.getTags(), s.getStamps()))
                    .toList();
            return McpResponseFormatter.formatResourceList("standard", namespace, summaries);
        } catch (NamespaceNotFoundException e) {
            logger.warn("Namespace not found [{}]", namespace, e);
            return McpResponseFormatter.namespaceNotFound(namespace);
        }
    }

    @Tool(description = "List available versions of a standard in a CalmHub namespace. Archived items are left out unless includeArchived is true.")
    @PermissionsAllowed(CalmHubScopes.READ)
    public ToolResponse listStandardVersions(
            @ToolArg(description = "The namespace containing the standard") String namespace,
            @ToolArg(description = "The standard ID (numeric in MongoDB/standalone, filename stem in GitHub mode)") String standardId,
            @ToolArg(description = "Optional folder path for a GitHub id", required = false) String path,
            @ToolArg(description = "Optional variant for a GitHub id", required = false) String variant,
            @ToolArg(description = "Set to true to include archived items. Archived items are left out by default", required = false) Boolean includeArchived) {
        Optional<ToolResponse> err = McpValidationHelper.firstError(
                () -> McpValidationHelper.checkEnabled(mcpEnabled),
                () -> McpValidationHelper.validateNamespace(namespace),
                () -> McpValidationHelper.validateResourceId(standardId, "Standard ID"),
                () -> McpValidationHelper.validateOptionalPath(path),
                () -> McpValidationHelper.validateOptionalVariant(variant));
        if (err.isPresent()) return err.get();

        try {
            ResourceId resourceId = resolve(standardId, path, variant);
            List<String> versions = ArchivedItems.visibleVersions(standardStore.getStandardVersions(namespace, resourceId), Boolean.TRUE.equals(includeArchived),
                    () -> resourceMetadata.hiddenVersions(StampedFamily.STANDARD, null, namespace, resourceId));
            return McpResponseFormatter.formatVersionList("standard", standardId, "namespace", namespace, versions,
                    writeStamps.getVersionStamps(StampedFamily.STANDARD, null, namespace, resourceId));
        } catch (InvalidResourceIdException e) {
            logger.warn("Invalid resource id: {}", e.getMessage());
            return ToolResponse.error("Error: " + e.getMessage());
        } catch (NamespaceNotFoundException e) {
            logger.warn("Namespace not found [{}]", namespace, e);
            return McpResponseFormatter.namespaceNotFound(namespace);
        } catch (StandardNotFoundException e) {
            logger.warn("Standard [{}] not found in namespace [{}]", standardId, namespace, e);
            return McpResponseFormatter.entityNotFound("standard", standardId, namespace);
        }
    }

    @Tool(description = "Get the full JSON content of a specific standard version.")
    @PermissionsAllowed(CalmHubScopes.READ)
    public ToolResponse getStandard(
            @ToolArg(description = "The namespace containing the standard") String namespace,
            @ToolArg(description = "The standard ID (numeric in MongoDB/standalone, filename stem in GitHub mode)") String standardId,
            @ToolArg(description = "Optional folder path for a GitHub id", required = false) String path,
            @ToolArg(description = "Optional variant for a GitHub id", required = false) String variant,
            @ToolArg(description = "The version string, as returned by the list versions tool (e.g. '1.0.0', or a commit SHA in GitHub mode)") String version) {
        Optional<ToolResponse> err = McpValidationHelper.firstError(
                () -> McpValidationHelper.checkEnabled(mcpEnabled),
                () -> McpValidationHelper.validateNamespace(namespace),
                () -> McpValidationHelper.validateResourceId(standardId, "Standard ID"),
                () -> McpValidationHelper.validateOptionalPath(path),
                () -> McpValidationHelper.validateOptionalVariant(variant),
                () -> McpValidationHelper.validateSnapshotVersionOrSha(version));
        if (err.isPresent()) return err.get();

        try {
            return ToolResponse.success(standardStore.getStandardForVersion(namespace, resolve(standardId, path, variant), version));
        } catch (InvalidResourceIdException e) {
            logger.warn("Invalid resource id: {}", e.getMessage());
            return ToolResponse.error("Error: " + e.getMessage());
        } catch (NamespaceNotFoundException e) {
            logger.warn("Namespace not found [{}]", namespace, e);
            return McpResponseFormatter.namespaceNotFound(namespace);
        } catch (StandardNotFoundException e) {
            logger.warn("Standard [{}] not found in namespace [{}]", standardId, namespace, e);
            return McpResponseFormatter.entityNotFound("standard", standardId, namespace);
        } catch (StandardVersionNotFoundException e) {
            logger.warn("Version [{}] not found for standard [{}] in namespace [{}]", version, standardId, namespace, e);
            return McpResponseFormatter.versionNotFound("standard", standardId, version);
        }
    }

    @Tool(description = "Create a new standard in a namespace. Returns the allocated standard ID and version.")
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public ToolResponse createStandard(
            @ToolArg(description = "The namespace to create the standard in") String namespace,
            @ToolArg(description = "The name of the standard") String name,
            @ToolArg(description = "A description of the standard") String description,
            @ToolArg(description = "The full CALM standard JSON content") String standardJson) {
        Optional<ToolResponse> err = McpValidationHelper.firstError(
                () -> McpValidationHelper.checkEnabled(mcpEnabled),
                () -> McpValidationHelper.validateNamespace(namespace),
                () -> McpValidationHelper.validateMaxLength(name, McpValidationHelper.MAX_NAME_LENGTH, "Standard name"),
                () -> McpValidationHelper.validateDescriptionLength(description, "Standard description"),
                () -> McpValidationHelper.validateNotBlank(standardJson, "Standard JSON"),
                () -> McpValidationHelper.validateMaxLength(standardJson, McpValidationHelper.MAX_JSON_PAYLOAD_LENGTH, "Standard JSON"),
                () -> McpValidationHelper.validateJson(standardJson, "Standard JSON"));
        if (err.isPresent()) return err.get();

        try {
            CreateStandardRequest request = new CreateStandardRequest(name, description, standardJson);
            Standard result = standardStore.createStandardForNamespace(request, namespace, "1.0.0");
            logger.info("Standard created with ID [{}] in namespace [{}]", result.getId(), namespace);
            return ToolResponse.success("Standard created successfully with ID: " + result.getId() + " (version " + result.getVersion() + ") in namespace '" + namespace + "'.");
        } catch (NamespaceNotFoundException e) {
            logger.warn("Namespace not found [{}]", namespace, e);
            return McpResponseFormatter.namespaceNotFound(namespace);
        }
    }

    @Tool(description = "Publish a new version of an existing standard. Use this to add a new semantic version (e.g. '1.1.0') without allocating a new identity.")
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public ToolResponse createStandardVersion(
            @ToolArg(description = "The namespace containing the standard") String namespace,
            @ToolArg(description = "The standard ID (numeric in MongoDB/standalone, filename stem in GitHub mode)") String standardId,
            @ToolArg(description = "Optional folder path for a GitHub id", required = false) String path,
            @ToolArg(description = "Optional variant for a GitHub id", required = false) String variant,
            @ToolArg(description = "The new version string to publish (e.g. '1.1.0')") String version,
            @ToolArg(description = "The full CALM standard JSON content for this version") String standardJson) {
        Optional<ToolResponse> err = McpValidationHelper.firstError(
                () -> McpValidationHelper.checkEnabled(mcpEnabled),
                () -> McpValidationHelper.validateNamespace(namespace),
                () -> McpValidationHelper.validateResourceId(standardId, "Standard ID"),
                () -> McpValidationHelper.validateOptionalPath(path),
                () -> McpValidationHelper.validateOptionalVariant(variant),
                () -> McpValidationHelper.validateVersion(version),
                () -> McpValidationHelper.validateNotBlank(standardJson, "Standard JSON"),
                () -> McpValidationHelper.validateMaxLength(standardJson, McpValidationHelper.MAX_JSON_PAYLOAD_LENGTH, "Standard JSON"),
                () -> McpValidationHelper.validateJson(standardJson, "Standard JSON"));
        if (err.isPresent()) return err.get();

        try {
            List<NamespaceResourceSummary> standards = standardStore.getStandardsForNamespace(namespace);
            String existingName = null;
            String existingDescription = null;
            boolean standardFound = false;
            for (NamespaceResourceSummary s : standards) {
                if (Objects.equals(s.getId(), standardId)) {
                    existingName = s.getName();
                    existingDescription = s.getDescription();
                    standardFound = true;
                    break;
                }
            }
            if (!standardFound) {
                logger.warn("Standard [{}] not found in namespace [{}] while preparing version creation", standardId, namespace);
                return McpResponseFormatter.entityNotFound("standard", standardId, namespace);
            }
            CreateStandardRequest request = new CreateStandardRequest(existingName, existingDescription, standardJson);
            standardStore.createStandardForVersion(request, namespace, numericId(standardId, path, variant), version);
            logger.info("Standard [{}] version [{}] created in namespace [{}]", standardId, version, namespace);
            return ToolResponse.success("Standard " + standardId + " version '" + version + "' created successfully in namespace '" + namespace + "'.");
        } catch (InvalidResourceIdException e) {
            logger.warn("Invalid resource id: {}", e.getMessage());
            return ToolResponse.error("Error: " + e.getMessage());
        } catch (NamespaceNotFoundException e) {
            logger.warn("Namespace not found [{}]", namespace, e);
            return McpResponseFormatter.namespaceNotFound(namespace);
        } catch (StandardNotFoundException e) {
            logger.warn("Standard [{}] not found in namespace [{}]", standardId, namespace, e);
            return McpResponseFormatter.entityNotFound("standard", standardId, namespace);
        } catch (StandardVersionExistsException e) {
            logger.warn("Version [{}] already exists for standard [{}] in namespace [{}]", version, standardId, namespace, e);
            return ToolResponse.error("Error: Version '" + version + "' already exists for standard " + standardId + ".");
        }
    }

    private ResourceId resolve(String id, String path, String variant) {
        return resourceIdResolver.forStorage(id, path, variant);
    }

    private int numericId(String id, String path, String variant) {
        return resourceIdResolver.numericForWrite(resolve(id, path, variant));
    }

    // Numeric-id overloads kept for callers that still have an int (not exposed as MCP tools).

    public ToolResponse listStandardVersions(String namespace, int standardId) {
        return listStandardVersions(namespace, String.valueOf(standardId), null, null, null);
    }

    public ToolResponse getStandard(String namespace, int standardId, String version) {
        return getStandard(namespace, String.valueOf(standardId), null, null, version);
    }

    public ToolResponse createStandardVersion(String namespace, int standardId, String version, String standardJson) {
        return createStandardVersion(namespace, String.valueOf(standardId), null, null, version, standardJson);
    }
}
