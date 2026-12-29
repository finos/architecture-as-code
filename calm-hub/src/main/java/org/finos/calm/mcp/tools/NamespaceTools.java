package org.finos.calm.mcp.tools;

import io.quarkiverse.mcp.server.Tool;
import io.quarkiverse.mcp.server.ToolArg;
import io.quarkiverse.mcp.server.ToolResponse;
import io.quarkus.security.Authenticated;
import io.quarkus.security.PermissionsAllowed;
import io.quarkus.security.identity.SecurityIdentity;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.inject.Instance;
import jakarta.inject.Inject;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.finos.calm.domain.exception.NamespaceAlreadyExistsException;
import org.finos.calm.domain.namespaces.NamespaceInfo;
import org.finos.calm.resources.ReadableScope;
import org.finos.calm.security.CalmHubScopes;
import org.finos.calm.security.UserAccessValidator;
import org.finos.calm.services.PersonalNamespaceService;
import org.finos.calm.store.NamespaceStore;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.List;
import java.util.Optional;
import java.util.Set;

/**
 * MCP tool provider for namespace resources. Exposes listing and
 * creation of namespaces via the Quarkiverse MCP server. The list shows
 * only the namespaces the caller can read, as the REST endpoint does.
 */
@ApplicationScoped
@ReadOnlyHubGuard
public class NamespaceTools {

    private static final Logger logger = LoggerFactory.getLogger(NamespaceTools.class);

    @Inject
    @ConfigProperty(name = "calm.mcp.enabled", defaultValue = "false")
    boolean mcpEnabled;

    @Inject
    @ConfigProperty(name = "calm.auth.enabled", defaultValue = "false")
    boolean authEnabled;

    @Inject
    NamespaceStore namespaceStore;

    @Inject
    PersonalNamespaceService personalNamespaceService;

    @Inject
    Instance<UserAccessValidator> userAccessValidatorInstance;

    @Inject
    SecurityIdentity identity;

    @Authenticated
    @Tool(description = "List the namespaces in CalmHub that you can read. Returns namespace names and descriptions.")
    public ToolResponse listNamespaces() {
        Optional<ToolResponse> err = McpValidationHelper.firstError(
                () -> McpValidationHelper.checkEnabled(mcpEnabled));
        if (err.isPresent()) return err.get();
        Optional<Set<String>> readable = ReadableScope.resolve(authEnabled, userAccessValidatorInstance, identity,
                UserAccessValidator::getReadableNamespaces);
        List<NamespaceInfo> namespaces = namespaceStore.getNamespaces().stream()
                .filter(ns -> readable.isEmpty() || readable.get().contains(ns.getName()))
                .toList();
        if (namespaces.isEmpty()) {
            return ToolResponse.success("No namespaces found.");
        }
        StringBuilder sb = new StringBuilder("Namespaces:\n");
        for (NamespaceInfo ns : namespaces) {
            sb.append("- ").append(ns.getName());
            if (ns.getDescription() != null && !ns.getDescription().isEmpty()) {
                sb.append(": ").append(ns.getDescription());
            }
            sb.append("\n");
        }
        return ToolResponse.success(sb.toString());
    }

    @PermissionsAllowed(CalmHubScopes.GLOBAL_ADMIN)
    @Tool(description = "Create a new namespace in CalmHub.")
    public ToolResponse createNamespace(
            @ToolArg(description = "Name for the new namespace (alphanumeric with optional hyphens and dotted segments, case-sensitive, e.g. 'my-org.team1')") String name,
            @ToolArg(description = "Optional description of the namespace", required = false) String description) {
        Optional<ToolResponse> err = McpValidationHelper.firstError(
                () -> McpValidationHelper.checkEnabled(mcpEnabled),
                () -> McpValidationHelper.validateNamespace(name),
                () -> McpValidationHelper.validateDescriptionLength(description, "Description"));
        if (err.isPresent()) return err.get();
        if (personalNamespaceService.isReserved(name)) {
            return ToolResponse.error("Error: Personal namespaces are created only through /api/calm/me/namespace.");
        }

        try {
            namespaceStore.createNamespace(name, description);
            logger.info("Namespace created [{}]", name);
            return ToolResponse.success("Namespace '" + name + "' created successfully.");
        } catch (NamespaceAlreadyExistsException e) {
            logger.warn("Namespace already exists [{}]", name, e);
            return ToolResponse.error("Error: Namespace '" + name + "' already exists.");
        }
    }

}
