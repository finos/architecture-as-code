package org.finos.calm.resources;

import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.namespaces.NamespaceResourceSummary;
import org.finos.calm.domain.WriteStamps;
import org.finos.calm.resources.params.PatternIdParam;
import org.finos.calm.services.ResourceIdResolver;

import io.quarkus.security.PermissionsAllowed;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.bson.json.JsonParseException;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.eclipse.microprofile.openapi.annotations.Operation;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import org.finos.calm.domain.Pattern;
import org.finos.calm.domain.ResourceType;
import org.finos.calm.domain.ValueWrapper;
import org.finos.calm.domain.exception.NamespaceNotFoundException;
import org.finos.calm.domain.exception.PatternNotFoundException;
import org.finos.calm.domain.exception.PatternVersionExistsException;
import org.finos.calm.domain.exception.PatternVersionNotFoundException;
import org.finos.calm.domain.pattern.CreatePatternRequest;
import org.finos.calm.security.CalmHubScopes;
import org.finos.calm.services.CustomIdEnrichmentService;
import org.finos.calm.store.PatternLayoutStore;
import org.finos.calm.store.PatternStore;
import org.finos.calm.store.ResourceMappingStore;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.net.URI;
import java.net.URISyntaxException;
import org.finos.calm.store.ResourceMetadataStore;
import org.finos.calm.store.WriteStampStore;
import org.finos.calm.store.util.StampedFamily;

import static org.finos.calm.resources.ResourceValidationConstants.NAMESPACE_MESSAGE;
import static org.finos.calm.resources.ResourceValidationConstants.NAMESPACE_REGEX;
import static org.finos.calm.resources.ResourceValidationConstants.STRICT_SANITIZATION_POLICY;
import static org.finos.calm.resources.ResourceValidationConstants.VERSION_MESSAGE;
import static org.finos.calm.resources.ResourceValidationConstants.SNAPSHOT_VERSION_OR_SHA_MESSAGE;
import static org.finos.calm.resources.ResourceValidationConstants.SNAPSHOT_VERSION_OR_SHA_REGEX;
import static org.finos.calm.resources.ResourceValidationConstants.VERSION_REGEX;

@Tag(name = "Storage API", description = "String-ID based CALM storage endpoints (numeric in MongoDB/standalone, composite in GitHub mode)")
@Path("/api/calm/namespaces")
public class PatternResource {

    @Inject
    ResourceIdResolver resourceIdResolver;

    @Inject
    WriteStampStore writeStamps;

    @Inject
    ResourceMetadataStore resourceMetadata;

    private final PatternStore store;
    private final CustomIdEnrichmentService customIds;
    private final ResourceMappingStore mappingStore;
    private final PatternLayoutStore patternLayoutStore;

    private final Logger logger = LoggerFactory.getLogger(PatternResource.class);

    @ConfigProperty(name = "allow.put.operations", defaultValue = "false")
    Boolean allowPutOperations;

    @Inject
    public PatternResource(PatternStore store, CustomIdEnrichmentService customIds,
                           ResourceMappingStore mappingStore, PatternLayoutStore patternLayoutStore) {
        this.store = store;
        this.customIds = customIds;
        this.mappingStore = mappingStore;
        this.patternLayoutStore = patternLayoutStore;
    }

    @GET
    @Path("{namespace}/patterns")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(
            summary = "Retrieve patterns in a given namespace",
            description = "Patterns stored in a given namespace. Optional limit/offset query "
                    + "parameters page the result; when omitted the full list is returned. Offset "
                    + "is only applied alongside a limit."
                    + ArchivedItems.DESCRIPTION
    )
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response getPatternsForNamespace(
            @PathParam("namespace") @jakarta.validation.constraints.Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam PaginationQueryParams page,
            @QueryParam("includeArchived") boolean includeArchived
    ) {
        try {
            return Response.ok(new ValueWrapper<>(customIds.enrich(namespace, ResourceType.PATTERN,
                    ArchivedItems.visiblePage(page.toPageRequest(), includeArchived,
                    () -> resourceMetadata.archivedDocumentIds(StampedFamily.PATTERN, null, namespace),
                    NamespaceResourceSummary::getId, request -> store.getPatternsForNamespace(namespace, request))))).build();
        } catch (NamespaceNotFoundException e) {
            logger.error("Invalid namespace [{}] when retrieving patterns", namespace, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        }
    }

    @POST
    @Path("{namespace}/patterns")
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(
            summary = "Create pattern for namespace",
            description = "Creates a pattern for a given namespace with an allocated ID and version 1.0.0"
    )
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public Response createPatternForNamespace(
            @PathParam("namespace") @jakarta.validation.constraints.Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @NotNull(message = "Request must not be null") CreatePatternRequest patternRequest
    ) throws URISyntaxException {
        try {
            return patternWithLocationResponse(store.createPatternForNamespace(patternRequest, namespace, "1.0.0"));
        } catch (NamespaceNotFoundException e) {
            logger.error("Invalid namespace [{}] when creating pattern", namespace, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        } catch (JsonParseException e) {
            logger.error("Cannot parse Pattern JSON for namespace [{}]. Pattern JSON : [{}]", namespace, STRICT_SANITIZATION_POLICY.sanitize(patternRequest.getPatternJson()), e);
            return CalmResourceErrorResponses.invalidJsonResponse("pattern");
        }
    }

    @GET
    @Path("{namespace}/patterns/{patternId}/versions")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(
            summary = "Retrieve a list of versions for a given pattern",
            description = "Pattern versions are not opinionated, outside of the first version created"
                    + ArchivedItems.DESCRIPTION
    )
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response getPatternVersions(
            @PathParam("namespace") @jakarta.validation.constraints.Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam PatternIdParam patternIdParam,
            @QueryParam("detail") boolean detail,
            @QueryParam("includeArchived") boolean includeArchived
    ) {
        ResourceId resourceId = patternIdParam.toResourceId(resourceIdResolver);
        int patternId = resourceIdResolver.numericForWrite(resourceId);
        Pattern pattern = new Pattern.PatternBuilder()
                .setNamespace(namespace)
                .setId(patternId)
                .build();

        try {
            return Response.ok(WriteStampResponses.versions(ArchivedItems.visibleVersions(
                    store.getPatternVersions(namespace, resourceId), includeArchived,
                    () -> resourceMetadata.hiddenVersions(StampedFamily.PATTERN, null, namespace, resourceId)), detail,
                    () -> writeStamps.getVersionStamps(StampedFamily.PATTERN, null, namespace, resourceId))).build();
        } catch (NamespaceNotFoundException e) {

            logger.error("Invalid namespace [{}] when getting versions of pattern", namespace, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        } catch (PatternNotFoundException e) {
            logger.error("Invalid pattern [{}] when getting versions of pattern", patternId, e);
            return invalidPatternResponse(patternId);
        }
    }

    @GET
    @Path("{namespace}/patterns/{patternId}/versions/{version}")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(
            summary = "Retrieve a specific pattern at a given version",
            description = "Retrieve patterns at a specific version"
    )
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response getPattern(
            @PathParam("namespace") @jakarta.validation.constraints.Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam PatternIdParam patternIdParam,
            @PathParam("version") @jakarta.validation.constraints.Pattern(regexp = SNAPSHOT_VERSION_OR_SHA_REGEX, message = SNAPSHOT_VERSION_OR_SHA_MESSAGE) String version
    ) {
        ResourceId resourceId = patternIdParam.toResourceId(resourceIdResolver);
        int patternId = resourceIdResolver.numericForWrite(resourceId);
        Pattern pattern = new Pattern.PatternBuilder()
                .setNamespace(namespace)
                .setId(patternId)
                .setVersion(version)
                .build();

        try {
            return WriteStampResponses.withLastModified(Response.ok(store.getPatternForVersion(namespace, resourceId, version)),
                    writeStamps.getCachedVersionStamps(StampedFamily.PATTERN, null, namespace, resourceId, version)).build();
        } catch (NamespaceNotFoundException e) {
            logger.error("Invalid namespace [{}] when getting a pattern", namespace, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        } catch (PatternNotFoundException e) {
            logger.error("Invalid pattern [{}] when getting a pattern", patternId, e);
            return invalidPatternResponse(patternId);
        } catch (PatternVersionNotFoundException e) {
            logger.error("Invalid version [{}] when getting a pattern", version, e);
            return invalidVersionResponse(version);
        }
    }

    @GET
    @Path("{namespace}/patterns/{patternId}/versions/{version}/metadata")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "Retrieve the Hub metadata of a pattern version", description = WriteStampResponses.METADATA_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response getPatternMetadata(
            @PathParam("namespace") @jakarta.validation.constraints.Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam PatternIdParam patternIdParam,
            @PathParam("version") @jakarta.validation.constraints.Pattern(regexp = SNAPSHOT_VERSION_OR_SHA_REGEX, message = SNAPSHOT_VERSION_OR_SHA_MESSAGE) String version
    ) {
        Response versionResponse = getPattern(namespace, patternIdParam, version);
        if (!WriteStampResponses.found(versionResponse)) {
            return versionResponse;
        }
        ResourceId resourceId = patternIdParam.toResourceId(resourceIdResolver);
        return MetadataResponses.metadata(
                resourceMetadata.getVersionMetadata(StampedFamily.PATTERN, null, namespace, resourceId, version),
                writeStamps.getVersionStamps(StampedFamily.PATTERN, null, namespace, resourceId, version));
    }

    @GET
    @Path("{namespace}/patterns/{patternId}/metadata")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "Retrieve the metadata of a pattern", description = MetadataResponses.METADATA_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response getPatternDocumentMetadata(
            @PathParam("namespace") @jakarta.validation.constraints.Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam PatternIdParam patternIdParam
    ) {
        Response exists = getPatternVersions(namespace, patternIdParam, false, true);
        if (!WriteStampResponses.found(exists)) {
            return exists;
        }
        return MetadataResponses.metadata(resourceMetadata.getDocumentMetadata(StampedFamily.PATTERN, null, namespace,
                patternIdParam.toResourceId(resourceIdResolver)), WriteStamps.NONE);
    }

    @PATCH
    @Path("{namespace}/patterns/{patternId}/metadata")
    @Consumes(MetadataResponses.MERGE_PATCH)
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "Patch the metadata of a pattern", description = MetadataResponses.PATCH_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public Response patchPatternDocumentMetadata(
            @PathParam("namespace") @jakarta.validation.constraints.Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam PatternIdParam patternIdParam,
            String body
    ) {
        Response exists = getPatternVersions(namespace, patternIdParam, false, true);
        if (!WriteStampResponses.found(exists)) {
            return exists;
        }
        ResourceId resourceId = patternIdParam.toResourceId(resourceIdResolver);
        return MetadataResponses.patch(body,
                patch -> resourceMetadata.patchDocumentMetadata(StampedFamily.PATTERN, null, namespace, resourceId, patch),
                () -> MetadataResponses.metadata(
                        resourceMetadata.getDocumentMetadata(StampedFamily.PATTERN, null, namespace, resourceId),
                        WriteStamps.NONE));
    }

    @PATCH
    @Path("{namespace}/patterns/{patternId}/versions/{version}/metadata")
    @Consumes(MetadataResponses.MERGE_PATCH)
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "Patch the metadata of a pattern version", description = MetadataResponses.PATCH_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public Response patchPatternMetadata(
            @PathParam("namespace") @jakarta.validation.constraints.Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam PatternIdParam patternIdParam,
            @PathParam("version") @jakarta.validation.constraints.Pattern(regexp = VERSION_REGEX, message = VERSION_MESSAGE) String version,
            String body
    ) {
        Response versionResponse = getPattern(namespace, patternIdParam, version);
        if (!WriteStampResponses.found(versionResponse)) {
            return versionResponse;
        }
        ResourceId resourceId = patternIdParam.toResourceId(resourceIdResolver);
        return MetadataResponses.patch(body,
                patch -> resourceMetadata.patchVersionMetadata(StampedFamily.PATTERN, null, namespace, resourceId, version, patch),
                () -> MetadataResponses.metadata(
                        resourceMetadata.getVersionMetadata(StampedFamily.PATTERN, null, namespace, resourceId, version),
                        writeStamps.getVersionStamps(StampedFamily.PATTERN, null, namespace, resourceId, version)));
    }

    @POST
    @Path("{namespace}/patterns/{patternId}/versions/{version}")
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(
            summary = "Create a new version of an existing pattern",
            description = "Stores a new version of the pattern under the supplied {version}. The request body is an envelope containing the wrapper-level `name`, optional `description`, and the inner CALM `patternJson` document; only the inner document is persisted as the version contents, and the wrapper-level name/description used by the pattern listing endpoint are taken directly from the envelope fields."
    )
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public Response createVersionedPattern(
            @PathParam("namespace") @jakarta.validation.constraints.Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam PatternIdParam patternIdParam,
            @PathParam("version") @jakarta.validation.constraints.Pattern(regexp = VERSION_REGEX, message = VERSION_MESSAGE) String version,
            @Valid @NotNull(message = "Request must not be null") CreatePatternRequest patternRequest
    ) throws URISyntaxException {
        ResourceId resourceId = patternIdParam.toResourceId(resourceIdResolver);
        int patternId = resourceIdResolver.numericForWrite(resourceId);
        Pattern pattern = new Pattern.PatternBuilder()
                .setNamespace(namespace)
                .setId(patternId)
                .setVersion(version)
                .setName(patternRequest.getName())
                .setDescription(patternRequest.getDescription())
                .setPattern(patternRequest.getPatternJson())
                .build();

        try {
            store.createPatternForVersion(pattern);
            return patternWithLocationResponse(pattern);
        } catch (PatternVersionExistsException e) {
            logger.error("Pattern version already exists [{}] when trying to create new pattern", pattern, e);
            return Response.status(Response.Status.CONFLICT).entity("Version already exists: " + version).build();
        } catch (PatternNotFoundException e) {
            logger.error("Invalid pattern [{}] when getting a pattern", pattern, e);
            return invalidPatternResponse(patternId);
        } catch (NamespaceNotFoundException e) {
            logger.error("Invalid namespace [{}] when getting a pattern", pattern, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        } catch (JsonParseException e) {
            logger.error("Cannot parse Pattern JSON for namespace [{}]. Pattern JSON : [{}]", namespace, STRICT_SANITIZATION_POLICY.sanitize(patternRequest.getPatternJson()), e);
            return CalmResourceErrorResponses.invalidJsonResponse("pattern");
        }
    }

    @PUT
    @Path("{namespace}/patterns/{patternId}/versions/{version}")
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(
            summary = "Updates a Pattern (if available)",
            description = "In mutable version stores pattern updates are supported by this endpoint, operation unavailable returned in repositories without configuration specified. The request body is the same envelope used by POST: only the inner `patternJson` is persisted as the new version contents, and the wrapper-level `name`/`description` shown by the listing endpoint are taken from the envelope fields."
    )
    @PermissionsAllowed({CalmHubScopes.WRITE})
    public Response updateVersionedPattern(
            @PathParam("namespace") @jakarta.validation.constraints.Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam PatternIdParam patternIdParam,
            @PathParam("version") @jakarta.validation.constraints.Pattern(regexp = VERSION_REGEX, message = VERSION_MESSAGE) String version,
            @Valid @NotNull(message = "Request must not be null") CreatePatternRequest patternRequest
    ) throws URISyntaxException {
        ResourceId resourceId = patternIdParam.toResourceId(resourceIdResolver);
        int patternId = resourceIdResolver.numericForWrite(resourceId);
        Pattern pattern = new Pattern.PatternBuilder()
                .setNamespace(namespace)
                .setId(patternId)
                .setVersion(version)
                .setName(patternRequest.getName())
                .setDescription(patternRequest.getDescription())
                .setPattern(patternRequest.getPatternJson())
                .build();

        if (!allowPutOperations) {
            return Response.status(Response.Status.FORBIDDEN).entity("This Calm Hub does not support PUT operations").build();
        }

        try {
            store.updatePatternForVersion(pattern);
            return patternWithLocationResponse(pattern);
        } catch (NamespaceNotFoundException e) {
            logger.error("Invalid namespace [{}] when trying to put pattern", pattern, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        } catch (PatternNotFoundException e) {
            logger.error("Invalid pattern [{}] when trying to put pattern", pattern, e);
            return invalidPatternResponse(patternId);
        } catch (JsonParseException e) {
            logger.error("Cannot parse Pattern JSON for namespace [{}]. Pattern JSON : [{}]", namespace, STRICT_SANITIZATION_POLICY.sanitize(patternRequest.getPatternJson()), e);
            return CalmResourceErrorResponses.invalidJsonResponse("pattern");
        }


    }

    @DELETE
    @Path("{namespace}/patterns/{patternId}")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(
            summary = "Delete a pattern",
            description = "Deletes a pattern and all of its versions from the given namespace. Requires global admin privilege."
    )
    @PermissionsAllowed(CalmHubScopes.GLOBAL_ADMIN)
    public Response deletePattern(
            @PathParam("namespace") @jakarta.validation.constraints.Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam PatternIdParam patternIdParam
    ) {
        ResourceId resourceId = patternIdParam.toResourceId(resourceIdResolver);
        int patternId = resourceIdResolver.numericForWrite(resourceId);
        try {
            store.deletePattern(namespace, patternId);
        } catch (NamespaceNotFoundException e) {
            logger.error("Invalid namespace [{}] when deleting pattern", namespace, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        } catch (PatternNotFoundException e) {
            logger.error("Invalid pattern [{}] when deleting pattern", patternId, e);
            return invalidPatternResponse(patternId);
        }
        MappingCleanup.deleteMapping(mappingStore, logger, namespace, ResourceType.PATTERN, patternId);
        LayoutCleanup.deleteLayout(patternLayoutStore, logger, namespace, patternId);
        return Response.noContent().build();
    }

    private Response patternWithLocationResponse(Pattern pattern) throws URISyntaxException {
        return Response.created(new URI("/api/calm/namespaces/" + pattern.getNamespace() + "/patterns/" + pattern.getId() + "/versions/" + pattern.getDotVersion())).build();
    }
    private Response invalidPatternResponse(int patternId) {
        return Response.status(Response.Status.NOT_FOUND).entity("Invalid pattern provided: " + patternId).build();
    }

    private Response invalidVersionResponse(String version) {
        return Response.status(Response.Status.NOT_FOUND).entity("Invalid version provided: " + version).build();
    }
}
