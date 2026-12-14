package org.finos.calm.resources;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.quarkus.security.Authenticated;
import io.quarkus.security.identity.SecurityIdentity;
import io.vertx.core.json.JsonObject;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.eclipse.microprofile.openapi.annotations.Operation;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import org.finos.calm.domain.ResourceMapping;
import org.finos.calm.domain.ResourceType;
import org.finos.calm.domain.audit.AuditAction;
import org.finos.calm.domain.audit.AuditEntityType;
import org.finos.calm.domain.exception.MappingNotFoundException;
import org.finos.calm.domain.exception.NamespaceNotFoundException;
import org.finos.calm.extensions.ExtensionProposals;
import org.finos.calm.extensions.RegisteredExtension;
import org.finos.calm.extensions.ExtensionRegistry;
import org.finos.calm.security.AuditRequestFilter;
import org.finos.calm.security.CalmHubPermissionChecker;
import org.finos.calm.services.ArchitectureSchemaValidator;
import org.finos.calm.services.MappingControllerService;
import org.finos.calm.store.ResourceMappingStore;
import org.finos.calm.store.util.ProposalWrites;

import java.net.URISyntaxException;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Pattern;

import static org.finos.calm.resources.ResourceValidationConstants.CUSTOM_ID_REGEX;
import static org.finos.calm.resources.ResourceValidationConstants.NAMESPACE_REGEX;
import static org.finos.calm.resources.ResourceValidationConstants.STRICT_SANITIZATION_POLICY;

/**
 * Checks and saves a CALM document that an extension proposed (#4048). The extension never writes: the UI sends the
 * document that the user reviewed, and Hub saves it with the caller's grant through the name-based write path, so the
 * scope, read-only, snapshot and audit rules of that path apply and {@code createdBy} is the caller. The version gets
 * {@code metadata.calm.proposal}: the extension id and whether the user changed the target that it proposed.
 */
@Tag(name = "Extensions", description = "Extensions that the operator enabled on this CALM Hub")
@Path("/api/calm/extensions/{id}/proposals")
@Authenticated
@Consumes(MediaType.APPLICATION_JSON)
@Produces(MediaType.APPLICATION_JSON)
public class ExtensionProposalResource {

    /**
     * The request beside the document: the save fields. The document came in a reply of the extension, so the largest
     * request is its max-response-bytes plus this.
     */
    static final int ENVELOPE_CHARS = 16 * 1024;
    private static final int MAX_DESCRIPTION_CHARS = 2000;
    private static final Set<String> SAVE_FIELDS = Set.of("namespace", "name", "version", "title", "description",
            "document", "proposedTarget");
    private static final Pattern NAMESPACE = Pattern.compile(NAMESPACE_REGEX);
    private static final Pattern NAME = Pattern.compile(CUSTOM_ID_REGEX);
    private static final Pattern NUMERIC_ID = Pattern.compile("^[1-9][0-9]{0,8}$");
    private static final Pattern CONTROL = Pattern.compile("\\p{Cc}");
    private static final ObjectMapper MAPPER = new ObjectMapper()
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);

    private final ExtensionRegistry registry;
    private final ArchitectureSchemaValidator validator;
    private final CalmHubPermissionChecker permissions;
    private final MappingControllerService mappings;
    private final ResourceMappingStore mappingStore;
    private final SecurityIdentity identity;

    @Inject
    public ExtensionProposalResource(ExtensionRegistry registry, ArchitectureSchemaValidator validator,
                                     CalmHubPermissionChecker permissions, MappingControllerService mappings,
                                     ResourceMappingStore mappingStore, SecurityIdentity identity) {
        this.registry = registry;
        this.validator = validator;
        this.permissions = permissions;
        this.mappings = mappings;
        this.mappingStore = mappingStore;
        this.identity = identity;
    }

    @POST
    @Path("check")
    @Operation(summary = "Check a proposed CALM document",
            description = "Checks the shape of a proposal and its document against the CALM meta-schema that the "
                    + "document's $schema names. Saves nothing. The reply has valid, errors (the first 20, each with a "
                    + "JSON Pointer location) and moreErrors.")
    public Response check(@PathParam("id") String extensionId, String body) {
        Optional<RegisteredExtension> extension = registry.find(extensionId);
        if (extension.isEmpty()) {
            return error(404, "There is no such extension");
        }
        if (tooLarge(body, extension.get())) {
            return error(413, "The proposal is larger than the extension can send");
        }
        JsonNode proposal = read(body);
        if (proposal == null) {
            return error(400, "The request must be a JSON object");
        }
        String problem = ExtensionProposals.problem(proposal);
        if (problem != null) {
            return error(400, problem);
        }
        return Response.ok(result(validator.validate(new JsonObject(proposal.get("document").toString())))).build();
    }

    @POST
    @Path("save")
    @Operation(summary = "Save a proposed CALM document",
            description = "Saves the document that the user reviewed as a version of an architecture, with the "
                    + "caller's WRITE grant on the namespace. A new name makes a new architecture at 1.0.0 or "
                    + "1.0.0-SNAPSHOT. A snapshot can be saved again; a release cannot be overwritten (409). A document "
                    + "that fails the schema check is refused (422). The version metadata records the extension under "
                    + "calm.proposal.")
    public Response save(@PathParam("id") String extensionId, String body) throws URISyntaxException {
        Optional<RegisteredExtension> extension = registry.find(extensionId);
        if (extension.isEmpty()) {
            return error(404, "There is no such extension");
        }
        if (tooLarge(body, extension.get())) {
            return error(413, "The proposal is larger than the extension can send");
        }
        JsonNode request = read(body);
        if (request == null || !only(request)) {
            return error(400, "The request must be a JSON object with namespace, name, version, title, description, "
                    + "document and proposedTarget");
        }
        String namespace = text(request, "namespace");
        String name = text(request, "name");
        String version = text(request, "version");
        String title = text(request, "title");
        String description = request.hasNonNull("description") ? text(request, "description") : "";
        JsonNode document = request.get("document");
        if (namespace == null || !NAMESPACE.matcher(namespace).matches()) {
            return error(400, "The namespace is not valid");
        }
        if (name == null || !(NAME.matcher(name).matches() || NUMERIC_ID.matcher(name).matches())) {
            return error(400, "The name must start with a letter and have only letters, digits and single dashes");
        }
        if (!ExtensionProposals.isVersion(version)) {
            return error(400, "The version must be a semantic version, such as 1.0.0 or 1.0.0-SNAPSHOT");
        }
        if (title == null || title.isBlank() || title.length() > ExtensionProposals.MAX_LABEL_CHARS
                || CONTROL.matcher(title).find()) {
            return error(400, "The title must be 1 to " + ExtensionProposals.MAX_LABEL_CHARS + " characters");
        }
        if (description == null || description.length() > MAX_DESCRIPTION_CHARS) {
            return error(400, "The description must be text of at most " + MAX_DESCRIPTION_CHARS + " characters");
        }
        if (document == null || !document.isObject()) {
            return error(400, "The document must be a JSON object");
        }
        JsonNode proposed = request.get("proposedTarget");
        if (proposed != null && !proposed.isNull() && !proposed.isObject()) {
            return error(400, "The proposedTarget must be the target of the proposal, or null");
        }

        // Staged before the permission check, so a refusal is audited with the resource that it names.
        AuditRequestFilter.stage(new AuditRequestFilter.AuditContext(AuditEntityType.ARCHITECTURE, AuditAction.CREATE,
                namespace, null, name, version));
        if (!permissions.canWrite(identity, namespace)) {
            return error(403, "You cannot write to namespace " + STRICT_SANITIZATION_POLICY.sanitize(namespace));
        }
        ArchitectureSchemaValidator.Result checked = validator.validate(new JsonObject(document.toString()));
        if (!checked.valid()) {
            return Response.status(422).entity(result(checked)).build();
        }
        // Compared with the proposed target as the user chose it, before a number becomes a name.
        boolean targetChanged = targetChanged(proposed, namespace, name);
        // A number that has no name: an architecture made through the numeric API, saved on its number (#4107).
        Integer unnamed = null;
        if (NUMERIC_ID.matcher(name).matches()) {
            // A target that names an architecture by its number: save on its name.
            try {
                ResourceMapping mapping = mappingStore.getMappingByNumericId(namespace, ResourceType.ARCHITECTURE,
                        Integer.parseInt(name));
                name = mapping.getCustomId();
            } catch (MappingNotFoundException e) {
                unnamed = Integer.parseInt(name);
            } catch (NamespaceNotFoundException e) {
                return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
            }
        }

        ObjectNode stored = ((ObjectNode) document).deepCopy();
        stored.remove("$id");
        String json = stored.toString();
        String savedName = name;
        Integer numericId = unnamed;
        CalmDocumentParser.VersionSpec versionSpec = new CalmDocumentParser.VersionSpec(version, true);
        MappingControllerService.Details details = new MappingControllerService.Details(title, description);
        return ProposalWrites.run(new ProposalWrites.Proposal(extensionId, targetChanged), () -> {
            try {
                return numericId != null
                        ? mappings.addArchitectureVersion(namespace, numericId, json, versionSpec, details)
                        : mappings.createOrAddVersion(namespace, ResourceType.ARCHITECTURE, savedName, json,
                                versionSpec, details);
            } catch (URISyntaxException e) {
                throw new IllegalStateException(e);
            }
        });
    }

    /** Whether the user saved somewhere other than the target that the extension proposed. */
    static boolean targetChanged(JsonNode proposed, String namespace, String name) {
        if (proposed == null || proposed.isNull()) {
            return false;
        }
        String proposedNamespace = proposed.path("namespace").asText(null);
        String proposedId = proposed.path("id").asText(null);
        return !namespace.equals(proposedNamespace) || (proposedId != null && !name.equals(proposedId));
    }

    private static Map<String, Object> result(ArchitectureSchemaValidator.Result checked) {
        Map<String, Object> entity = new LinkedHashMap<>();
        entity.put("valid", checked.valid());
        entity.put("errors", checked.errors());
        entity.put("moreErrors", checked.moreErrors());
        return entity;
    }

    private static boolean only(JsonNode request) {
        for (var names = request.fieldNames(); names.hasNext(); ) {
            if (!SAVE_FIELDS.contains(names.next())) {
                return false;
            }
        }
        return true;
    }

    private static String text(JsonNode node, String field) {
        JsonNode value = node.get(field);
        return value != null && value.isTextual() ? value.asText() : null;
    }

    private static boolean tooLarge(String body, RegisteredExtension extension) {
        return body != null && body.length() > (long) extension.limits().maxResponseBytes() + ENVELOPE_CHARS;
    }

    private static JsonNode read(String body) {
        if (body == null || body.isBlank()) {
            return null;
        }
        try {
            JsonNode json = MAPPER.readTree(body);
            return json != null && json.isObject() ? json : null;
        } catch (JsonProcessingException e) {
            return null;
        }
    }

    private static Response error(int status, String message) {
        return Response.status(status).type(MediaType.APPLICATION_JSON).entity(Map.of("error", message)).build();
    }
}
