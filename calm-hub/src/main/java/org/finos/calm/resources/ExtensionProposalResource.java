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
import org.finos.calm.domain.NumericResourceId;
import org.finos.calm.domain.ResourceMapping;
import org.finos.calm.domain.ResourceType;
import org.finos.calm.domain.ResourceVersion;
import org.finos.calm.domain.audit.AuditAction;
import org.finos.calm.domain.audit.AuditEntityType;
import org.finos.calm.domain.exception.ArchitectureNotFoundException;
import org.finos.calm.domain.exception.MappingNotFoundException;
import org.finos.calm.domain.exception.NamespaceNotFoundException;
import org.finos.calm.domain.metadata.ItemMetadata;
import org.finos.calm.extensions.ExtensionProposals;
import org.finos.calm.extensions.RegisteredExtension;
import org.finos.calm.extensions.ExtensionRegistry;
import org.finos.calm.security.AuditRequestFilter;
import org.finos.calm.security.CalmHubPermissionChecker;
import org.finos.calm.services.ArchitectureSchemaValidator;
import org.finos.calm.services.MappingControllerService;
import org.finos.calm.store.ResourceMappingStore;
import org.finos.calm.store.ResourceMetadataStore;
import org.finos.calm.store.util.CanonicalVersion;
import org.finos.calm.store.util.ProposalWrites;
import org.finos.calm.store.util.StampedFamily;

import java.net.URISyntaxException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Matcher;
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
    private static final Set<String> APPLY_FIELDS = Set.of("proposal", "conversation", "undo");
    private static final int APPLY_ATTEMPTS = 3;
    /** A chat conversation id, as {@code ExtensionChat} takes it. */
    private static final Pattern CONVERSATION = Pattern.compile("^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$");
    private static final Pattern MAJOR_MINOR = Pattern.compile("^(\\d+)\\.(\\d+)\\.");
    private static final ObjectMapper MAPPER = new ObjectMapper()
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);

    private final ExtensionRegistry registry;
    private final ArchitectureSchemaValidator validator;
    private final CalmHubPermissionChecker permissions;
    private final MappingControllerService mappings;
    private final ResourceMappingStore mappingStore;
    private final ResourceMetadataStore metadataStore;
    private final SecurityIdentity identity;

    @Inject
    public ExtensionProposalResource(ExtensionRegistry registry, ArchitectureSchemaValidator validator,
                                     CalmHubPermissionChecker permissions, MappingControllerService mappings,
                                     ResourceMappingStore mappingStore, ResourceMetadataStore metadataStore,
                                     SecurityIdentity identity) {
        this.registry = registry;
        this.validator = validator;
        this.permissions = permissions;
        this.mappings = mappings;
        this.mappingStore = mappingStore;
        this.metadataStore = metadataStore;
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

    @POST
    @Path("apply")
    @Operation(summary = "Apply a chat proposal as a snapshot version",
            description = "For the chat provider, when it has apply-proposals=snapshot, saves a chat proposal with the "
                    + "caller's WRITE grant, without a review, as a snapshot version of the architecture that target "
                    + "names. The caller also needs READ, because the reply has the stored document. "
                    + "A change whose baseVersion is a snapshot that the same conversation of this extension "
                    + "saved, and that nothing has written since, saves over it. Any other change saves the next minor "
                    + "snapshot of baseVersion whose release and snapshot do not exist. Never writes a release or over "
                    + "another snapshot. With undo=true, baseVersion must be such a snapshot of the conversation, else "
                    + "409. The reply has version, base and before, the document of base before the write, which Undo "
                    + "applies again. The version metadata has calm.proposal with conversation and applied.")
    public Response apply(@PathParam("id") String extensionId, String body) throws URISyntaxException {
        Optional<RegisteredExtension> extension = registry.find(extensionId);
        if (extension.isEmpty()) {
            return error(404, "There is no such extension");
        }
        // Only the chat that the operator chose, on a Hub that can write: the same rule as the UI's Apply changes.
        if (registry.chatProvider().filter(chat -> extensionId.equals(chat.extension())
                && "snapshot".equals(chat.applyProposals())).isEmpty()) {
            return error(403, "The operator has not let this extension apply changes");
        }
        JsonNode request = read(body);
        if (request == null || !only(request, APPLY_FIELDS)) {
            return error(400, "The request must be a JSON object with proposal and conversation");
        }
        JsonNode proposal = request.get("proposal");
        String problem = ExtensionProposals.problem(proposal);
        if (problem != null) {
            return error(400, problem);
        }
        String conversation = text(request, "conversation");
        if (conversation == null || !CONVERSATION.matcher(conversation).matches()) {
            return error(400, "The conversation must be the id of a chat conversation");
        }
        JsonNode undoField = request.get("undo");
        if (undoField != null && !undoField.isBoolean()) {
            return error(400, "undo must be true or false");
        }
        boolean undo = undoField != null && undoField.booleanValue();
        // Undo puts back a document that Hub itself returned, so the extension's size limit and the schema check
        // apply to a change only. Undo writes over the conversation's own snapshot only, which is checked below.
        if (!undo && tooLarge(body, extension.get())) {
            return error(413, "The proposal is larger than the extension can send");
        }
        JsonNode target = proposal.path("target");
        String namespace = target.path("namespace").asText(null);
        String id = target.path("id").asText(null);
        String base = target.path("baseVersion").asText(null);
        if (namespace == null || id == null || base == null || !ExtensionProposals.isVersion(base)) {
            return error(409, "The proposal does not name a version of an architecture, so review it");
        }

        AuditRequestFilter.stage(new AuditRequestFilter.AuditContext(AuditEntityType.ARCHITECTURE, AuditAction.CREATE,
                namespace, null, id, null));
        if (!permissions.canWrite(identity, namespace)) {
            return error(403, "You cannot write to " + STRICT_SANITIZATION_POLICY.sanitize(namespace));
        }
        // The reply has the stored document, and a WRITE grant on a parent namespace does not give READ.
        if (!permissions.canRead(identity, namespace)) {
            return error(403, "You cannot read " + STRICT_SANITIZATION_POLICY.sanitize(namespace));
        }
        if (!undo) {
            ArchitectureSchemaValidator.Result checked =
                    validator.validate(new JsonObject(proposal.get("document").toString()));
            if (!checked.valid()) {
                return Response.status(422).entity(result(checked)).build();
            }
        }

        int numericId;
        try {
            numericId = NUMERIC_ID.matcher(id).matches()
                    ? Integer.parseInt(id)
                    : mappingStore.getMapping(namespace, ResourceType.ARCHITECTURE, id).getNumericId();
        } catch (MappingNotFoundException e) {
            return error(404, "There is no architecture " + STRICT_SANITIZATION_POLICY.sanitize(id));
        } catch (NamespaceNotFoundException e) {
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        }

        ObjectNode stored = ((ObjectNode) proposal.get("document")).deepCopy();
        stored.remove("$id");
        String json = stored.toString();
        String canonicalBase = CanonicalVersion.of(base);
        NumericResourceId resourceId = new NumericResourceId(numericId);
        // A new snapshot is written only if it is still free, so a change made at the same time is never saved over.
        // A write that loses that race chooses again.
        for (int attempt = 1; ; attempt++) {
            String version;
            String before;
            MappingControllerService.Details details;
            boolean own;
            try {
                List<String> versions = mappings.getVersions(namespace, ResourceType.ARCHITECTURE, resourceId);
                if (!versions.contains(canonicalBase)) {
                    return error(409, "The architecture has no version " + STRICT_SANITIZATION_POLICY.sanitize(base)
                            + ", so review the proposal");
                }
                own = ResourceVersion.isSnapshot(canonicalBase)
                        && fromConversation(namespace, resourceId, canonicalBase, extensionId, conversation);
                if (undo && !own) {
                    return error(409, "The version has changed since this conversation saved it, so the change "
                            + "cannot be undone");
                }
                version = own ? canonicalBase : nextSnapshot(versions, canonicalBase);
                before = mappings.getResourceJson(namespace, ResourceType.ARCHITECTURE, resourceId, canonicalBase);
                details = mappings.architectureDetails(namespace, numericId);
            } catch (ArchitectureNotFoundException e) {
                return error(404, "There is no architecture " + STRICT_SANITIZATION_POLICY.sanitize(id));
            } catch (NamespaceNotFoundException e) {
                return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
            } catch (RuntimeException e) {
                throw e;
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
            if (details == null) {
                return error(404, "There is no architecture " + STRICT_SANITIZATION_POLICY.sanitize(id));
            }

            AuditRequestFilter.stage(new AuditRequestFilter.AuditContext(AuditEntityType.ARCHITECTURE,
                    AuditAction.CREATE, namespace, null, id, version));
            CalmDocumentParser.VersionSpec versionSpec = new CalmDocumentParser.VersionSpec(version, true);
            boolean mustBeNew = !own;
            Response written = ProposalWrites.run(new ProposalWrites.Proposal(extensionId, false, conversation), () -> {
                try {
                    return mappings.addArchitectureVersion(namespace, numericId, json, versionSpec, details, mustBeNew);
                } catch (URISyntaxException e) {
                    throw new IllegalStateException(e);
                }
            });
            if (written.getStatus() == 409 && mustBeNew && attempt < APPLY_ATTEMPTS) {
                continue;
            }
            if (written.getStatus() >= 300) {
                // The mapping service refuses in plain text, and the chat shows only an error field.
                return written.getEntity() instanceof String message && !message.isBlank()
                        ? error(written.getStatus(), message) : written;
            }
            ObjectNode entity = MAPPER.createObjectNode();
            entity.put("version", version);
            entity.put("base", canonicalBase);
            entity.set("before", readTree(before));
            return Response.ok(entity.toString(), MediaType.APPLICATION_JSON).build();
        }
    }

    /** The next minor snapshot of the base whose release and snapshot do not exist. Never one that exists. */
    static String nextSnapshot(List<String> versions, String base) {
        Matcher parts = MAJOR_MINOR.matcher(base);
        if (!parts.find()) {
            throw new IllegalStateException("Not a semantic version: " + base);
        }
        String major = parts.group(1);
        for (long minor = Long.parseLong(parts.group(2)) + 1; ; minor++) {
            String release = major + "." + minor + ".0";
            if (!versions.contains(release) && !versions.contains(release + "-SNAPSHOT")) {
                return release + "-SNAPSHOT";
            }
        }
    }

    /** Whether Hub applied this version for this extension's conversation, and nothing has written it since. */
    private boolean fromConversation(String namespace, NumericResourceId id, String version, String extensionId,
                                     String conversation) {
        ItemMetadata metadata = metadataStore.getVersionMetadata(StampedFamily.ARCHITECTURE, null, namespace, id, version);
        Map<String, Object> proposal = metadata == null ? null : metadata.proposal();
        return proposal != null && extensionId.equals(proposal.get("extension"))
                && Boolean.TRUE.equals(proposal.get("applied")) && conversation.equals(proposal.get("conversation"));
    }

    private static JsonNode readTree(String json) {
        try {
            return MAPPER.readTree(json);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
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
        return only(request, SAVE_FIELDS);
    }

    private static boolean only(JsonNode request, Set<String> fields) {
        for (var names = request.fieldNames(); names.hasNext(); ) {
            if (!fields.contains(names.next())) {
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
