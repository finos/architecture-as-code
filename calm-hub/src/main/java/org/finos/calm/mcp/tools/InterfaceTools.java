package org.finos.calm.mcp.tools;

import io.quarkiverse.mcp.server.Tool;
import io.quarkiverse.mcp.server.ToolArg;
import io.quarkiverse.mcp.server.ToolResponse;
import io.quarkus.security.PermissionsAllowed;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.CalmInterface;
import org.finos.calm.domain.exception.InvalidResourceIdException;
import org.finos.calm.domain.exception.InterfaceNotFoundException;
import org.finos.calm.domain.exception.InterfaceVersionExistsException;
import org.finos.calm.domain.exception.InterfaceVersionNotFoundException;
import org.finos.calm.domain.exception.NamespaceNotFoundException;
import org.finos.calm.domain.interfaces.CreateInterfaceRequest;
import org.finos.calm.domain.interfaces.NamespaceInterfaceSummary;
import org.finos.calm.security.CalmHubScopes;
import org.finos.calm.services.ResourceIdResolver;
import org.finos.calm.store.InterfaceStore;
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
 * MCP tool provider for interface resources. Exposes read and create operations on
 * interfaces within CalmHub namespaces via the Quarkiverse MCP server.
 */
@ApplicationScoped
@ReadOnlyHubGuard
public class InterfaceTools {

    private static final Logger logger = LoggerFactory.getLogger(InterfaceTools.class);

    @Inject
    WriteStampStore writeStamps;

    @Inject
    ResourceMetadataStore resourceMetadata;

    @Inject
    @ConfigProperty(name = "calm.mcp.enabled", defaultValue = "false")
    boolean mcpEnabled;

    @Inject
    InterfaceStore interfaceStore;

    @Inject
    ResourceIdResolver resourceIdResolver;

    @Tool(description = "List all interfaces in a CalmHub namespace. Returns interface IDs, names, and descriptions. Archived items are left out unless includeArchived is true.")
    @PermissionsAllowed(CalmHubScopes.READ)
    public ToolResponse listInterfaces(
            @ToolArg(description = "The namespace to list interfaces from (e.g. 'workshop', 'finos')") String namespace,
            @ToolArg(description = "Set to true to include archived items. Archived items are left out by default", required = false) Boolean includeArchived) {
        Optional<ToolResponse> err = McpValidationHelper.firstError(
                () -> McpValidationHelper.checkEnabled(mcpEnabled),
                () -> McpValidationHelper.validateNamespace(namespace));
        if (err.isPresent()) return err.get();

        try {
            List<NamespaceInterfaceSummary> interfaces = ArchivedItems.visible(interfaceStore.getInterfacesForNamespace(namespace), NamespaceInterfaceSummary::getId, Boolean.TRUE.equals(includeArchived),
                    () -> resourceMetadata.archivedDocumentIds(StampedFamily.INTERFACE, null, namespace));
            List<McpResponseFormatter.ResourceSummary> summaries = interfaces.stream()
                    .map(i -> new McpResponseFormatter.ResourceSummary(i.getId(), i.getName(), i.getDescription(), i.getTags(), i.getStamps()))
                    .toList();
            return McpResponseFormatter.formatResourceList("interface", namespace, summaries);
        } catch (NamespaceNotFoundException e) {
            logger.warn("Namespace not found [{}]", namespace, e);
            return McpResponseFormatter.namespaceNotFound(namespace);
        }
    }

    @Tool(description = "List available versions of an interface in a CalmHub namespace. Archived items are left out unless includeArchived is true.")
    @PermissionsAllowed(CalmHubScopes.READ)
    public ToolResponse listInterfaceVersions(
            @ToolArg(description = "The namespace containing the interface") String namespace,
            @ToolArg(description = "The interface ID (numeric in MongoDB/standalone, filename stem in GitHub mode)") String interfaceId,
            @ToolArg(description = "Optional folder path for a GitHub id", required = false) String path,
            @ToolArg(description = "Optional variant for a GitHub id", required = false) String variant,
            @ToolArg(description = "Set to true to include archived items. Archived items are left out by default", required = false) Boolean includeArchived) {
        Optional<ToolResponse> err = McpValidationHelper.firstError(
                () -> McpValidationHelper.checkEnabled(mcpEnabled),
                () -> McpValidationHelper.validateNamespace(namespace),
                () -> McpValidationHelper.validateResourceId(interfaceId, "Interface ID"),
                () -> McpValidationHelper.validateOptionalPath(path),
                () -> McpValidationHelper.validateOptionalVariant(variant));
        if (err.isPresent()) return err.get();

        try {
            ResourceId resourceId = resolve(interfaceId, path, variant);
            List<String> versions = ArchivedItems.visibleVersions(interfaceStore.getInterfaceVersions(namespace, resourceId), Boolean.TRUE.equals(includeArchived),
                    () -> resourceMetadata.hiddenVersions(StampedFamily.INTERFACE, null, namespace, resourceId));
            return McpResponseFormatter.formatVersionList("interface", interfaceId, "namespace", namespace, versions,
                    writeStamps.getVersionStamps(StampedFamily.INTERFACE, null, namespace, resourceId));
        } catch (InvalidResourceIdException e) {
            logger.warn("Invalid resource id: {}", e.getMessage());
            return ToolResponse.error("Error: " + e.getMessage());
        } catch (NamespaceNotFoundException e) {
            logger.warn("Namespace not found [{}]", namespace, e);
            return McpResponseFormatter.namespaceNotFound(namespace);
        } catch (InterfaceNotFoundException e) {
            logger.warn("Interface [{}] not found in namespace [{}]", interfaceId, namespace, e);
            return McpResponseFormatter.entityNotFound("interface", interfaceId, namespace);
        }
    }

    @Tool(description = "Get the full JSON content of a specific interface version.")
    @PermissionsAllowed(CalmHubScopes.READ)
    public ToolResponse getInterface(
            @ToolArg(description = "The namespace containing the interface") String namespace,
            @ToolArg(description = "The interface ID (numeric in MongoDB/standalone, filename stem in GitHub mode)") String interfaceId,
            @ToolArg(description = "Optional folder path for a GitHub id", required = false) String path,
            @ToolArg(description = "Optional variant for a GitHub id", required = false) String variant,
            @ToolArg(description = "The version string, as returned by the list versions tool (e.g. '1.0.0', or a commit SHA in GitHub mode)") String version) {
        Optional<ToolResponse> err = McpValidationHelper.firstError(
                () -> McpValidationHelper.checkEnabled(mcpEnabled),
                () -> McpValidationHelper.validateNamespace(namespace),
                () -> McpValidationHelper.validateResourceId(interfaceId, "Interface ID"),
                () -> McpValidationHelper.validateOptionalPath(path),
                () -> McpValidationHelper.validateOptionalVariant(variant),
                () -> McpValidationHelper.validateSnapshotVersionOrSha(version));
        if (err.isPresent()) return err.get();

        try {
            return ToolResponse.success(interfaceStore.getInterfaceForVersion(namespace, resolve(interfaceId, path, variant), version));
        } catch (InvalidResourceIdException e) {
            logger.warn("Invalid resource id: {}", e.getMessage());
            return ToolResponse.error("Error: " + e.getMessage());
        } catch (NamespaceNotFoundException e) {
            logger.warn("Namespace not found [{}]", namespace, e);
            return McpResponseFormatter.namespaceNotFound(namespace);
        } catch (InterfaceNotFoundException e) {
            logger.warn("Interface [{}] not found in namespace [{}]", interfaceId, namespace, e);
            return McpResponseFormatter.entityNotFound("interface", interfaceId, namespace);
        } catch (InterfaceVersionNotFoundException e) {
            logger.warn("Version [{}] not found for interface [{}] in namespace [{}]", version, interfaceId, namespace, e);
            return McpResponseFormatter.versionNotFound("interface", interfaceId, version);
        }
    }

    @Tool(description = "Create a new interface in a namespace. Returns the allocated interface ID and version.")
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public ToolResponse createInterface(
            @ToolArg(description = "The namespace to create the interface in") String namespace,
            @ToolArg(description = "The name of the interface") String name,
            @ToolArg(description = "A description of the interface") String description,
            @ToolArg(description = "The full CALM interface JSON content") String interfaceJson) {
        Optional<ToolResponse> err = McpValidationHelper.firstError(
                () -> McpValidationHelper.checkEnabled(mcpEnabled),
                () -> McpValidationHelper.validateNamespace(namespace),
                () -> McpValidationHelper.validateNotBlank(name, "Interface name"),
                () -> McpValidationHelper.validateMaxLength(name, McpValidationHelper.MAX_NAME_LENGTH, "Interface name"),
                () -> McpValidationHelper.validateDescriptionLength(description, "Interface description"),
                () -> McpValidationHelper.validateNotBlank(interfaceJson, "Interface JSON"),
                () -> McpValidationHelper.validateMaxLength(interfaceJson, McpValidationHelper.MAX_JSON_PAYLOAD_LENGTH, "Interface JSON"),
                () -> McpValidationHelper.validateJson(interfaceJson, "Interface JSON"));
        if (err.isPresent()) return err.get();

        try {
            CreateInterfaceRequest request = new CreateInterfaceRequest(name, description, interfaceJson);
            CalmInterface result = interfaceStore.createInterfaceForNamespace(request, namespace, "1.0.0");
            logger.info("Interface created with ID [{}] in namespace [{}]", result.getId(), namespace);
            return ToolResponse.success("Interface created successfully with ID: " + result.getId() + " (version " + result.getVersion() + ") in namespace '" + namespace + "'.");
        } catch (NamespaceNotFoundException e) {
            logger.warn("Namespace not found [{}]", namespace, e);
            return McpResponseFormatter.namespaceNotFound(namespace);
        }
    }

    @Tool(description = "Publish a new version of an existing interface. Use this to add a new semantic version (e.g. '1.1.0') without allocating a new identity.")
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public ToolResponse createInterfaceVersion(
            @ToolArg(description = "The namespace containing the interface") String namespace,
            @ToolArg(description = "The interface ID (numeric in MongoDB/standalone, filename stem in GitHub mode)") String interfaceId,
            @ToolArg(description = "Optional folder path for a GitHub id", required = false) String path,
            @ToolArg(description = "Optional variant for a GitHub id", required = false) String variant,
            @ToolArg(description = "The new version string to publish (e.g. '1.1.0')") String version,
            @ToolArg(description = "The full CALM interface JSON content for this version") String interfaceJson) {
        Optional<ToolResponse> err = McpValidationHelper.firstError(
                () -> McpValidationHelper.checkEnabled(mcpEnabled),
                () -> McpValidationHelper.validateNamespace(namespace),
                () -> McpValidationHelper.validateResourceId(interfaceId, "Interface ID"),
                () -> McpValidationHelper.validateOptionalPath(path),
                () -> McpValidationHelper.validateOptionalVariant(variant),
                () -> McpValidationHelper.validateVersion(version),
                () -> McpValidationHelper.validateNotBlank(interfaceJson, "Interface JSON"),
                () -> McpValidationHelper.validateMaxLength(interfaceJson, McpValidationHelper.MAX_JSON_PAYLOAD_LENGTH, "Interface JSON"),
                () -> McpValidationHelper.validateJson(interfaceJson, "Interface JSON"));
        if (err.isPresent()) return err.get();

        try {
            List<NamespaceInterfaceSummary> interfaces = interfaceStore.getInterfacesForNamespace(namespace);
            String existingName = null;
            String existingDescription = null;
            boolean interfaceFound = false;
            for (NamespaceInterfaceSummary s : interfaces) {
                if (Objects.equals(s.getId(), interfaceId)) {
                    existingName = s.getName();
                    existingDescription = s.getDescription();
                    interfaceFound = true;
                    break;
                }
            }
            if (!interfaceFound) {
                logger.warn("Interface [{}] not found in namespace summary for [{}]", interfaceId, namespace);
                return McpResponseFormatter.entityNotFound("interface", interfaceId, namespace);
            }
            CreateInterfaceRequest request = new CreateInterfaceRequest(existingName, existingDescription, interfaceJson);
            interfaceStore.createInterfaceForVersion(request, namespace, numericId(interfaceId, path, variant), version);
            logger.info("Interface [{}] version [{}] created in namespace [{}]", interfaceId, version, namespace);
            return ToolResponse.success("Interface " + interfaceId + " version '" + version + "' created successfully in namespace '" + namespace + "'.");
        } catch (InvalidResourceIdException e) {
            logger.warn("Invalid resource id: {}", e.getMessage());
            return ToolResponse.error("Error: " + e.getMessage());
        } catch (NamespaceNotFoundException e) {
            logger.warn("Namespace not found [{}]", namespace, e);
            return McpResponseFormatter.namespaceNotFound(namespace);
        } catch (InterfaceNotFoundException e) {
            logger.warn("Interface [{}] not found in namespace [{}]", interfaceId, namespace, e);
            return McpResponseFormatter.entityNotFound("interface", interfaceId, namespace);
        } catch (InterfaceVersionExistsException e) {
            logger.warn("Version [{}] already exists for interface [{}] in namespace [{}]", version, interfaceId, namespace, e);
            return ToolResponse.error("Error: Version '" + version + "' already exists for interface " + interfaceId + ".");
        }
    }

    private ResourceId resolve(String id, String path, String variant) {
        return resourceIdResolver.forStorage(id, path, variant);
    }

    private int numericId(String id, String path, String variant) {
        return resourceIdResolver.numericForWrite(resolve(id, path, variant));
    }

    // Numeric-id overloads kept for callers that still have an int (not exposed as MCP tools).

    public ToolResponse listInterfaceVersions(String namespace, int interfaceId) {
        return listInterfaceVersions(namespace, String.valueOf(interfaceId), null, null, null);
    }

    public ToolResponse getInterface(String namespace, int interfaceId, String version) {
        return getInterface(namespace, String.valueOf(interfaceId), null, null, version);
    }

    public ToolResponse createInterfaceVersion(String namespace, int interfaceId, String version, String interfaceJson) {
        return createInterfaceVersion(namespace, String.valueOf(interfaceId), null, null, version, interfaceJson);
    }
}
