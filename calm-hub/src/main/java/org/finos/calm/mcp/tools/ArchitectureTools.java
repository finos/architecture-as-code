package org.finos.calm.mcp.tools;

import io.quarkiverse.mcp.server.Tool;
import io.quarkiverse.mcp.server.ToolArg;
import io.quarkiverse.mcp.server.ToolResponse;
import io.quarkus.security.PermissionsAllowed;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.Architecture;
import org.finos.calm.domain.namespaces.NamespaceResourceSummary;
import org.finos.calm.domain.exception.InvalidResourceIdException;
import org.finos.calm.domain.exception.ArchitectureNotFoundException;
import org.finos.calm.domain.exception.ArchitectureVersionExistsException;
import org.finos.calm.domain.exception.ArchitectureVersionNotFoundException;
import org.finos.calm.domain.exception.NamespaceNotFoundException;
import org.finos.calm.security.CalmHubScopes;
import org.finos.calm.services.ResourceIdResolver;
import org.finos.calm.store.ArchitectureStore;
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
 * MCP tool provider for architecture resources. Exposes CRUD operations on
 * architectures within CalmHub namespaces via the Quarkiverse MCP server.
 */
@ApplicationScoped
@ReadOnlyHubGuard
public class ArchitectureTools {

    private static final Logger logger = LoggerFactory.getLogger(ArchitectureTools.class);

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
    ArchitectureStore architectureStore;

    @Inject
    ResourceIdResolver resourceIdResolver;

    @Tool(description = "List all architectures in a CalmHub namespace. Returns architecture IDs, names, and descriptions. Archived items are left out unless includeArchived is true.")
    @PermissionsAllowed(CalmHubScopes.READ)
    public ToolResponse listArchitectures(
            @ToolArg(description = "The namespace to list architectures from (e.g. 'workshop', 'finos')") String namespace,
            @ToolArg(description = "Set to true to include archived items. Archived items are left out by default", required = false) Boolean includeArchived) {
        Optional<ToolResponse> err = McpValidationHelper.firstError(
                () -> McpValidationHelper.checkEnabled(mcpEnabled),
                () -> McpValidationHelper.validateNamespace(namespace));
        if (err.isPresent()) return err.get();

        try {
            List<NamespaceResourceSummary> architectures = ArchivedItems.visible(architectureStore.getArchitecturesForNamespace(namespace), NamespaceResourceSummary::getId, Boolean.TRUE.equals(includeArchived),
                    () -> resourceMetadata.archivedDocumentIds(StampedFamily.ARCHITECTURE, null, namespace));
            List<McpResponseFormatter.ResourceSummary> summaries = architectures.stream()
                    .map(a -> new McpResponseFormatter.ResourceSummary(a.getId(), a.getName(), a.getDescription(), a.getTags(), a.getStamps()))
                    .toList();
            return McpResponseFormatter.formatResourceList("architecture", namespace, summaries);
        } catch (NamespaceNotFoundException e) {
            logger.warn("Namespace not found [{}]", namespace, e);
            return McpResponseFormatter.namespaceNotFound(namespace);
        }
    }

    @Tool(description = "List available versions of an architecture in a CalmHub namespace. Archived items are left out unless includeArchived is true.")
    @PermissionsAllowed(CalmHubScopes.READ)
    public ToolResponse listArchitectureVersions(
            @ToolArg(description = "The namespace containing the architecture") String namespace,
            @ToolArg(description = "The architecture ID (numeric in MongoDB/standalone, filename stem in GitHub mode)") String architectureId,
            @ToolArg(description = "Optional folder path for a GitHub id", required = false) String path,
            @ToolArg(description = "Optional variant for a GitHub id", required = false) String variant,
            @ToolArg(description = "Set to true to include archived items. Archived items are left out by default", required = false) Boolean includeArchived) {
        Optional<ToolResponse> err = McpValidationHelper.firstError(
                () -> McpValidationHelper.checkEnabled(mcpEnabled),
                () -> McpValidationHelper.validateNamespace(namespace),
                () -> McpValidationHelper.validateResourceId(architectureId, "Architecture ID"),
                () -> McpValidationHelper.validateOptionalPath(path),
                () -> McpValidationHelper.validateOptionalVariant(variant));
        if (err.isPresent()) return err.get();

        try {
            ResourceId resourceId = resolve(architectureId, path, variant);
            List<String> versions = ArchivedItems.visibleVersions(architectureStore.getArchitectureVersions(namespace, resourceId), Boolean.TRUE.equals(includeArchived),
                    () -> resourceMetadata.hiddenVersions(StampedFamily.ARCHITECTURE, null, namespace, resourceId));
            return McpResponseFormatter.formatVersionList("architecture", architectureId, "namespace", namespace, versions,
                    writeStamps.getVersionStamps(StampedFamily.ARCHITECTURE, null, namespace, resourceId));
        } catch (InvalidResourceIdException e) {
            logger.warn("Invalid resource id: {}", e.getMessage());
            return ToolResponse.error("Error: " + e.getMessage());
        } catch (NamespaceNotFoundException e) {
            logger.warn("Namespace not found [{}]", namespace, e);
            return McpResponseFormatter.namespaceNotFound(namespace);
        } catch (ArchitectureNotFoundException e) {
            logger.warn("Architecture [{}] not found in namespace [{}]", architectureId, namespace, e);
            return McpResponseFormatter.entityNotFound("architecture", architectureId, namespace);
        }
    }

    @Tool(description = "Get the full JSON content of a specific architecture version. Use this to analyse architecture nodes, relationships, and controls.")
    @PermissionsAllowed(CalmHubScopes.READ)
    public ToolResponse getArchitecture(
            @ToolArg(description = "The namespace containing the architecture") String namespace,
            @ToolArg(description = "The architecture ID (numeric in MongoDB/standalone, filename stem in GitHub mode)") String architectureId,
            @ToolArg(description = "Optional folder path for a GitHub id", required = false) String path,
            @ToolArg(description = "Optional variant for a GitHub id", required = false) String variant,
            @ToolArg(description = "The version string, as returned by the list versions tool (e.g. '1.0.0', or a commit SHA in GitHub mode)") String version) {
        Optional<ToolResponse> err = McpValidationHelper.firstError(
                () -> McpValidationHelper.checkEnabled(mcpEnabled),
                () -> McpValidationHelper.validateNamespace(namespace),
                () -> McpValidationHelper.validateResourceId(architectureId, "Architecture ID"),
                () -> McpValidationHelper.validateOptionalPath(path),
                () -> McpValidationHelper.validateOptionalVariant(variant),
                () -> McpValidationHelper.validateSnapshotVersionOrSha(version));
        if (err.isPresent()) return err.get();

        try {
            return ToolResponse.success(architectureStore.getArchitectureForVersion(namespace,
                    resolve(architectureId, path, variant), version));
        } catch (InvalidResourceIdException e) {
            logger.warn("Invalid resource id: {}", e.getMessage());
            return ToolResponse.error("Error: " + e.getMessage());
        } catch (NamespaceNotFoundException e) {
            logger.warn("Namespace not found [{}]", namespace, e);
            return McpResponseFormatter.namespaceNotFound(namespace);
        } catch (ArchitectureNotFoundException e) {
            logger.warn("Architecture [{}] not found in namespace [{}]", architectureId, namespace, e);
            return McpResponseFormatter.entityNotFound("architecture", architectureId, namespace);
        } catch (ArchitectureVersionNotFoundException e) {
            logger.warn("Version [{}] not found for architecture [{}] in namespace [{}]", version, architectureId, namespace, e);
            return McpResponseFormatter.versionNotFound("architecture", architectureId, version);
        }
    }

    @Tool(description = "Publish a new version of an existing architecture. Use this to add a new semantic version (e.g. '1.1.0') against an existing architecture ID without allocating a new identity.")
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public ToolResponse createArchitectureVersion(
            @ToolArg(description = "The namespace containing the architecture") String namespace,
            @ToolArg(description = "The architecture ID (numeric in MongoDB/standalone, filename stem in GitHub mode)") String architectureId,
            @ToolArg(description = "Optional folder path for a GitHub id", required = false) String path,
            @ToolArg(description = "Optional variant for a GitHub id", required = false) String variant,
            @ToolArg(description = "The new version string to publish (e.g. '1.1.0')") String version,
            @ToolArg(description = "The full CALM architecture JSON content for this version") String architectureJson) {
        Optional<ToolResponse> err = McpValidationHelper.firstError(
                () -> McpValidationHelper.checkEnabled(mcpEnabled),
                () -> McpValidationHelper.validateNamespace(namespace),
                () -> McpValidationHelper.validateResourceId(architectureId, "Architecture ID"),
                () -> McpValidationHelper.validateOptionalPath(path),
                () -> McpValidationHelper.validateOptionalVariant(variant),
                () -> McpValidationHelper.validateVersion(version),
                () -> McpValidationHelper.validateNotBlank(architectureJson, "Architecture JSON"),
                () -> McpValidationHelper.validateMaxLength(architectureJson, McpValidationHelper.MAX_JSON_PAYLOAD_LENGTH, "Architecture JSON"),
                () -> McpValidationHelper.validateJson(architectureJson, "Architecture JSON"));
        if (err.isPresent()) return err.get();

        String resolvedName = null;
        String resolvedDescription = null;
        try {
            List<NamespaceResourceSummary> summaries = architectureStore.getArchitecturesForNamespace(namespace);
            for (NamespaceResourceSummary summary : summaries) {
                if (Objects.equals(summary.getId(), architectureId)) {
                    resolvedName = summary.getName();
                    resolvedDescription = summary.getDescription();
                    break;
                }
            }
        } catch (NamespaceNotFoundException e) {
            // will be surfaced below when createArchitectureForVersion is called
        }

        try {
            Architecture architecture = new Architecture.ArchitectureBuilder()
                    .setNamespace(namespace)
                    .setId(resourceIdResolver.numericForWrite(resolve(architectureId, path, variant)))
                    .setVersion(version)
                    .setName(resolvedName)
                    .setDescription(resolvedDescription)
                    .setArchitecture(architectureJson)
                    .build();
            architectureStore.createArchitectureForVersion(architecture);
            logger.info("Architecture [{}] version [{}] created in namespace [{}]", architectureId, version, namespace);
            return ToolResponse.success("Architecture " + architectureId + " version '" + version + "' created successfully in namespace '" + namespace + "'.");
        } catch (InvalidResourceIdException e) {
            logger.warn("Invalid resource id: {}", e.getMessage());
            return ToolResponse.error("Error: " + e.getMessage());
        } catch (NamespaceNotFoundException e) {
            logger.warn("Namespace not found [{}]", namespace, e);
            return McpResponseFormatter.namespaceNotFound(namespace);
        } catch (ArchitectureNotFoundException e) {
            logger.warn("Architecture [{}] not found in namespace [{}]", architectureId, namespace, e);
            return McpResponseFormatter.entityNotFound("architecture", architectureId, namespace);
        } catch (ArchitectureVersionExistsException e) {
            logger.warn("Version [{}] already exists for architecture [{}] in namespace [{}]", version, architectureId, namespace, e);
            return ToolResponse.error("Error: Version '" + version + "' already exists for architecture " + architectureId + ".");
        }
    }

    @Tool(description = "Update the content of an existing architecture version. Requires PUT operations to be enabled on this CalmHub instance.")
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public ToolResponse updateArchitecture(
            @ToolArg(description = "The namespace containing the architecture") String namespace,
            @ToolArg(description = "The architecture ID (numeric in MongoDB/standalone, filename stem in GitHub mode)") String architectureId,
            @ToolArg(description = "Optional folder path for a GitHub id", required = false) String path,
            @ToolArg(description = "Optional variant for a GitHub id", required = false) String variant,
            @ToolArg(description = "The version string to update (e.g. '1.0.0')") String version,
            @ToolArg(description = "The updated CALM architecture JSON content") String architectureJson,
            @ToolArg(description = "Optional new name for the architecture; omit to keep existing name", required = false) String name,
            @ToolArg(description = "Optional new description for the architecture; omit to keep existing description", required = false) String description) {
        Optional<ToolResponse> err = McpValidationHelper.firstError(
                () -> McpValidationHelper.checkEnabled(mcpEnabled),
                () -> McpValidationHelper.checkMutationAllowed(allowPutOperations),
                () -> McpValidationHelper.validateNamespace(namespace),
                () -> McpValidationHelper.validateResourceId(architectureId, "Architecture ID"),
                () -> McpValidationHelper.validateOptionalPath(path),
                () -> McpValidationHelper.validateOptionalVariant(variant),
                () -> McpValidationHelper.validateVersion(version),
                () -> McpValidationHelper.validateNotBlank(architectureJson, "Architecture JSON"),
                () -> McpValidationHelper.validateMaxLength(architectureJson, McpValidationHelper.MAX_JSON_PAYLOAD_LENGTH, "Architecture JSON"),
                () -> McpValidationHelper.validateMaxLength(name, McpValidationHelper.MAX_NAME_LENGTH, "Architecture name"),
                () -> McpValidationHelper.validateDescriptionLength(description, "Architecture description"),
                () -> McpValidationHelper.validateJson(architectureJson, "Architecture JSON"));
        if (err.isPresent()) return err.get();

        String resolvedName = name;
        String resolvedDescription = description;
        if (resolvedName == null || resolvedDescription == null) {
            try {
                List<NamespaceResourceSummary> summaries = architectureStore.getArchitecturesForNamespace(namespace);
                for (NamespaceResourceSummary summary : summaries) {
                    if (Objects.equals(summary.getId(), architectureId)) {
                        if (resolvedName == null) resolvedName = summary.getName();
                        if (resolvedDescription == null) resolvedDescription = summary.getDescription();
                        break;
                    }
                }
            } catch (NamespaceNotFoundException e) {
                // will be surfaced below when updateArchitectureForVersion is called
            }
        }

        try {
            Architecture architecture = new Architecture.ArchitectureBuilder()
                    .setNamespace(namespace)
                    .setId(resourceIdResolver.numericForWrite(resolve(architectureId, path, variant)))
                    .setVersion(version)
                    .setName(resolvedName)
                    .setDescription(resolvedDescription)
                    .setArchitecture(architectureJson)
                    .build();
            architectureStore.updateArchitectureForVersion(architecture);
            logger.info("Architecture [{}] updated with version [{}] in namespace [{}]", architectureId, version, namespace);
            return ToolResponse.success("Architecture " + architectureId + " updated successfully with version '" + version + "' in namespace '" + namespace + "'.");
        } catch (InvalidResourceIdException e) {
            logger.warn("Invalid resource id: {}", e.getMessage());
            return ToolResponse.error("Error: " + e.getMessage());
        } catch (NamespaceNotFoundException e) {
            logger.warn("Namespace not found [{}]", namespace, e);
            return McpResponseFormatter.namespaceNotFound(namespace);
        } catch (ArchitectureNotFoundException e) {
            logger.warn("Architecture [{}] not found in namespace [{}]", architectureId, namespace, e);
            return McpResponseFormatter.entityNotFound("architecture", architectureId, namespace);
        }
    }

    @Tool(description = "Create a new architecture in a namespace. Returns the allocated architecture ID and version.")
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public ToolResponse createArchitecture(
            @ToolArg(description = "The namespace to create the architecture in") String namespace,
            @ToolArg(description = "The name of the architecture") String name,
            @ToolArg(description = "A description of the architecture") String description,
            @ToolArg(description = "The full CALM architecture JSON content") String architectureJson) {
        Optional<ToolResponse> err = McpValidationHelper.firstError(
                () -> McpValidationHelper.checkEnabled(mcpEnabled),
                () -> McpValidationHelper.validateNamespace(namespace),
                () -> McpValidationHelper.validateMaxLength(name, McpValidationHelper.MAX_NAME_LENGTH, "Architecture name"),
                () -> McpValidationHelper.validateDescriptionLength(description, "Architecture description"),
                () -> McpValidationHelper.validateNotBlank(architectureJson, "Architecture JSON"),
                () -> McpValidationHelper.validateMaxLength(architectureJson, McpValidationHelper.MAX_JSON_PAYLOAD_LENGTH, "Architecture JSON"),
                () -> McpValidationHelper.validateJson(architectureJson, "Architecture JSON"));
        if (err.isPresent()) return err.get();

        try {
            Architecture architecture = new Architecture.ArchitectureBuilder()
                    .setNamespace(namespace)
                    .setName(name)
                    .setDescription(description)
                    .setArchitecture(architectureJson)
                    .build();
            Architecture result = architectureStore.createArchitectureForNamespace(architecture);
            logger.info("Architecture created with ID [{}] in namespace [{}]", result.getId(), namespace);
            return ToolResponse.success("Architecture created successfully with ID: " + result.getId() + " (version " + result.getDotVersion() + ") in namespace '" + namespace + "'.");
        } catch (NamespaceNotFoundException e) {
            logger.warn("Namespace not found [{}]", namespace, e);
            return McpResponseFormatter.namespaceNotFound(namespace);
        }
    }

    // Numeric-id overloads kept for callers that still have an int (not exposed as MCP tools).

    public ToolResponse listArchitectureVersions(String namespace, int architectureId) {
        return listArchitectureVersions(namespace, String.valueOf(architectureId), null, null, null);
    }

    public ToolResponse getArchitecture(String namespace, int architectureId, String version) {
        return getArchitecture(namespace, String.valueOf(architectureId), null, null, version);
    }

    public ToolResponse createArchitectureVersion(String namespace, int architectureId, String version, String architectureJson) {
        return createArchitectureVersion(namespace, String.valueOf(architectureId), null, null, version, architectureJson);
    }

    public ToolResponse updateArchitecture(String namespace, int architectureId, String version, String architectureJson, String name, String description) {
        return updateArchitecture(namespace, String.valueOf(architectureId), null, null, version, architectureJson, name, description);
    }

    private ResourceId resolve(String id, String path, String variant) {
        return resourceIdResolver.forStorage(id, path, variant);
    }
}
