package org.finos.calm.resources;

import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.namespaces.NamespaceResourceSummary;
import org.finos.calm.domain.WriteStamps;
import org.finos.calm.resources.params.ArchitectureIdParam;
import org.finos.calm.services.ResourceIdResolver;

import io.quarkus.security.Authenticated;
import io.quarkus.security.PermissionsAllowed;
import com.fasterxml.jackson.core.JsonProcessingException;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Pattern;
import jakarta.ws.rs.BeanParam;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.PATCH;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.bson.json.JsonParseException;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.eclipse.microprofile.openapi.annotations.Operation;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import org.finos.calm.domain.Architecture;
import org.finos.calm.domain.ResourceType;
import org.finos.calm.domain.ValueWrapper;
import org.finos.calm.domain.architecture.ArchitectureRequest;
import org.finos.calm.domain.exception.ArchitectureNotFoundException;
import org.finos.calm.domain.exception.ArchitectureVersionExistsException;
import org.finos.calm.domain.exception.ArchitectureVersionNotFoundException;
import org.finos.calm.domain.exception.NamespaceNotFoundException;
import org.finos.calm.security.CalmHubScopes;
import org.finos.calm.services.ArchitectureTimelineService;
import org.finos.calm.services.CustomIdEnrichmentService;
import org.finos.calm.store.ArchitectureStore;
import org.finos.calm.store.LayoutStore;
import org.finos.calm.store.ResourceMetadataStore;
import org.finos.calm.store.WriteStampStore;
import org.finos.calm.store.util.StampedFamily;
import org.finos.calm.store.ResourceMappingStore;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.Set;
import java.net.URI;
import java.net.URISyntaxException;

import static org.finos.calm.resources.ResourceValidationConstants.NAMESPACE_MESSAGE;
import static org.finos.calm.resources.ResourceValidationConstants.NAMESPACE_REGEX;
import static org.finos.calm.resources.ResourceValidationConstants.STRICT_SANITIZATION_POLICY;
import static org.finos.calm.resources.ResourceValidationConstants.VERSION_MESSAGE;
import static org.finos.calm.resources.ResourceValidationConstants.SNAPSHOT_VERSION_OR_SHA_MESSAGE;
import static org.finos.calm.resources.ResourceValidationConstants.SNAPSHOT_VERSION_OR_SHA_REGEX;
import static org.finos.calm.resources.ResourceValidationConstants.VERSION_REGEX;


/**
 * Resource for managing architectures in a given namespace
 */
@Tag(name = "Storage API", description = "String-ID based CALM storage endpoints (numeric in MongoDB/standalone, composite in GitHub mode)")
@Path("/api/calm/namespaces")
@Authenticated
public class ArchitectureResource {

    @Inject
    ResourceIdResolver resourceIdResolver;

    @Inject
    WriteStampStore writeStamps;

    @Inject
    ResourceMetadataStore resourceMetadata;

    private final ArchitectureStore store;
    private final ArchitectureTimelineService timelineService;
    private final CustomIdEnrichmentService customIds;
    private final ResourceMappingStore mappingStore;
    private final LayoutStore layoutStore;

    private final Logger logger = LoggerFactory.getLogger(ArchitectureResource.class);

    @ConfigProperty(name = "allow.put.operations", defaultValue = "false")
    Boolean allowPutOperations;

    @Inject
    public ArchitectureResource(ArchitectureStore store, ArchitectureTimelineService timelineService,
                                CustomIdEnrichmentService customIds, ResourceMappingStore mappingStore,
                                LayoutStore layoutStore) {
        this.store = store;
        this.timelineService = timelineService;
        this.customIds = customIds;
        this.mappingStore = mappingStore;
        this.layoutStore = layoutStore;
    }

    /**
     * Retrieve a list of architectures in a given namespace
     *
     * @param namespace the namespace to retrieve architectures for
     * @return a list of architectures in the given namespace
     */
    @GET
    @Path("{namespace}/architectures")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(
            summary = "Retrieve architectures in a given namespace",
            description = "Architecture stored in a given namespace. Optional limit/offset query "
                    + "parameters page the result; when omitted the full list is returned. Offset "
                    + "is only applied alongside a limit."
                    + ArchivedItems.DESCRIPTION
    )
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response getArchitecturesForNamespace(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam PaginationQueryParams page,
            @QueryParam("includeArchived") boolean includeArchived
    ) {
        try {
            return Response.ok(new ValueWrapper<>(customIds.enrich(namespace, ResourceType.ARCHITECTURE,
                    ArchivedItems.visiblePage(page.toPageRequest(), includeArchived,
                    () -> resourceMetadata.archivedDocumentIds(StampedFamily.ARCHITECTURE, null, namespace),
                    NamespaceResourceSummary::getId, request -> store.getArchitecturesForNamespace(namespace, request))))).build();
        } catch (NamespaceNotFoundException e) {
            logger.error("Invalid namespace [{}] when retrieving architectures", namespace, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        }
    }

    @POST
    @Path("{namespace}/architectures")
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(
            summary = "Create architecture for namespace",
            description = "Creates a architecture for a given namespace with an allocated ID and version 1.0.0"
    )
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public Response createArchitectureForNamespace(
            @PathParam("namespace")
            @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            ArchitectureRequest architectureRequest
    ) throws URISyntaxException {
        Architecture architecture = new Architecture.ArchitectureBuilder()
                .setNamespace(namespace)
                .setDescription(architectureRequest.getDescription())
                .setName(architectureRequest.getName())
                .setArchitecture(architectureRequest.getArchitectureJson())
                .build();

        try {
            return architectureWithLocationResponse(store.createArchitectureForNamespace(architecture));
        } catch (NamespaceNotFoundException e) {
            logger.error("Invalid namespace [{}] when creating architecture", namespace, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        } catch (JsonParseException e) {
            logger.error("Cannot parse Architecture JSON for namespace [{}]. Architecture JSON : [{}]", namespace, STRICT_SANITIZATION_POLICY.sanitize(architectureRequest.getArchitectureJson()), e);
            return CalmResourceErrorResponses.invalidJsonResponse("architecture");
        }
    }

    @GET
    @Path("{namespace}/architectures/{architectureId}/versions")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(
            summary = "Retrieve a list of versions for a given architecture",
            description = "Architecture versions are not opinionated, outside of the first version created. With "
                    + "detail=true, each entry is an object with the version and who created and updated it, and when"
                    + ArchivedItems.DESCRIPTION
    )
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response getArchitectureVersions(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam ArchitectureIdParam architectureIdParam,
            @QueryParam("detail") boolean detail,
            @QueryParam("includeArchived") boolean includeArchived
    ) {
        ResourceId resourceId = architectureIdParam.toResourceId(resourceIdResolver);
        int architectureId = resourceIdResolver.numericForWrite(resourceId);
        Architecture architecture = new Architecture.ArchitectureBuilder()
                .setNamespace(namespace)
                .setId(architectureId)
                .build();

        try {
            return Response.ok(WriteStampResponses.versions(ArchivedItems.visibleVersions(
                    store.getArchitectureVersions(namespace, resourceId), includeArchived,
                    () -> resourceMetadata.hiddenVersions(StampedFamily.ARCHITECTURE, null, namespace, resourceId)), detail,
                    () -> writeStamps.getVersionStamps(StampedFamily.ARCHITECTURE, null, namespace, resourceId))).build();
        } catch (NamespaceNotFoundException e) {
            logger.error("Invalid namespace [{}] when getting versions of architecture", architecture, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        } catch (ArchitectureNotFoundException e) {
            logger.error("Invalid architecture [{}] when getting versions of architecture", architecture, e);
            return invalidArchitectureResponse(architectureId);
        }
    }

    @GET
    @Path("{namespace}/architectures/{architectureId}/versions/{version}")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(
            summary = "Retrieve a specific architecture at a given version",
            description = "Retrieve architectures at a specific version"
    )
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response getArchitecture(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam ArchitectureIdParam architectureIdParam,
            @PathParam("version") @Pattern(regexp = SNAPSHOT_VERSION_OR_SHA_REGEX, message = SNAPSHOT_VERSION_OR_SHA_MESSAGE) String version) {
        ResourceId resourceId = architectureIdParam.toResourceId(resourceIdResolver);
        int architectureId = resourceIdResolver.numericForWrite(resourceId);
        Architecture architecture = new Architecture.ArchitectureBuilder()
                .setNamespace(namespace)
                .setId(architectureId)
                .setVersion(version)
                .build();

        try {
            String content = store.getArchitectureForVersion(namespace, resourceId, version);
            return WriteStampResponses.withLastModified(Response.ok(content),
                    writeStamps.getCachedVersionStamps(StampedFamily.ARCHITECTURE, null, namespace, resourceId, version)).build();
        } catch (NamespaceNotFoundException e) {
            logger.error("Invalid namespace [{}] when getting an architecture", architecture, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        } catch (ArchitectureNotFoundException e) {
            logger.error("Invalid architecture [{}] when getting an architecture", architecture, e);
            return invalidArchitectureResponse(architectureId);
        } catch (ArchitectureVersionNotFoundException e) {
            logger.error("Invalid version [{}] when getting an architecture", architecture, e);
            return invalidVersionResponse(version);
        }
    }

    @GET
    @Path("{namespace}/architectures/{architectureId}/versions/{version}/metadata")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "Retrieve the Hub metadata of an architecture version", description = WriteStampResponses.METADATA_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response getArchitectureMetadata(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam ArchitectureIdParam architectureIdParam,
            @PathParam("version") @Pattern(regexp = SNAPSHOT_VERSION_OR_SHA_REGEX, message = SNAPSHOT_VERSION_OR_SHA_MESSAGE) String version) {
        Response versionResponse = getArchitecture(namespace, architectureIdParam, version);
        if (!WriteStampResponses.found(versionResponse)) {
            return versionResponse;
        }
        ResourceId resourceId = architectureIdParam.toResourceId(resourceIdResolver);
        return MetadataResponses.metadata(
                resourceMetadata.getVersionMetadata(StampedFamily.ARCHITECTURE, null, namespace, resourceId, version),
                writeStamps.getVersionStamps(StampedFamily.ARCHITECTURE, null, namespace, resourceId, version));
    }

    @GET
    @Path("{namespace}/architectures/{architectureId}/metadata")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "Retrieve the metadata of an architecture", description = MetadataResponses.METADATA_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response getArchitectureDocumentMetadata(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam ArchitectureIdParam architectureIdParam
    ) {
        Response exists = getArchitectureVersions(namespace, architectureIdParam, false, true);
        if (!WriteStampResponses.found(exists)) {
            return exists;
        }
        return MetadataResponses.metadata(resourceMetadata.getDocumentMetadata(StampedFamily.ARCHITECTURE, null, namespace,
                architectureIdParam.toResourceId(resourceIdResolver)), WriteStamps.NONE);
    }

    @PATCH
    @Path("{namespace}/architectures/{architectureId}/metadata")
    @Consumes(MetadataResponses.MERGE_PATCH)
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "Patch the metadata of an architecture", description = MetadataResponses.PATCH_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public Response patchArchitectureDocumentMetadata(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam ArchitectureIdParam architectureIdParam,
            String body
    ) {
        Response exists = getArchitectureVersions(namespace, architectureIdParam, false, true);
        if (!WriteStampResponses.found(exists)) {
            return exists;
        }
        ResourceId resourceId = architectureIdParam.toResourceId(resourceIdResolver);
        return MetadataResponses.patch(body,
                patch -> resourceMetadata.patchDocumentMetadata(StampedFamily.ARCHITECTURE, null, namespace, resourceId, patch),
                () -> MetadataResponses.metadata(
                        resourceMetadata.getDocumentMetadata(StampedFamily.ARCHITECTURE, null, namespace, resourceId),
                        WriteStamps.NONE));
    }

    @PATCH
    @Path("{namespace}/architectures/{architectureId}/versions/{version}/metadata")
    @Consumes(MetadataResponses.MERGE_PATCH)
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "Patch the metadata of an architecture version", description = MetadataResponses.PATCH_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public Response patchArchitectureMetadata(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam ArchitectureIdParam architectureIdParam,
            @PathParam("version") @Pattern(regexp = VERSION_REGEX, message = VERSION_MESSAGE) String version,
            String body
    ) {
        Response versionResponse = getArchitecture(namespace, architectureIdParam, version);
        if (!WriteStampResponses.found(versionResponse)) {
            return versionResponse;
        }
        ResourceId resourceId = architectureIdParam.toResourceId(resourceIdResolver);
        return MetadataResponses.patch(body,
                patch -> resourceMetadata.patchVersionMetadata(StampedFamily.ARCHITECTURE, null, namespace, resourceId, version, patch),
                () -> MetadataResponses.metadata(
                        resourceMetadata.getVersionMetadata(StampedFamily.ARCHITECTURE, null, namespace, resourceId, version),
                        writeStamps.getVersionStamps(StampedFamily.ARCHITECTURE, null, namespace, resourceId, version)));
    }

    @POST
    @Path("{namespace}/architectures/{architectureId}/versions/{version}")
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public Response createVersionedArchitecture(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam ArchitectureIdParam architectureIdParam,
            @PathParam("version") @Pattern(regexp = VERSION_REGEX, message = VERSION_MESSAGE) String version,
            ArchitectureRequest architectureRequest
    ) throws URISyntaxException {
        ResourceId resourceId = architectureIdParam.toResourceId(resourceIdResolver);
        int architectureId = resourceIdResolver.numericForWrite(resourceId);
        Architecture architecture = new Architecture.ArchitectureBuilder()
                .setNamespace(namespace)
                .setId(architectureId)
                .setVersion(version)
                .setName(architectureRequest.getName())
                .setDescription(architectureRequest.getDescription())
                .setArchitecture(architectureRequest.getArchitectureJson())
                .build();

        try {
            store.createArchitectureForVersion(architecture);
            return architectureWithLocationResponse(architecture);
        } catch (ArchitectureVersionExistsException e) {
            logger.error("Architecture version already exists [{}] when trying to create new architecture", architecture, e);
            return Response.status(Response.Status.CONFLICT).entity("Version already exists: " + version).build();
        } catch (ArchitectureNotFoundException e) {
            logger.error("Invalid architecture [{}] when getting an architecture", architecture, e);
            return invalidArchitectureResponse(architectureId);
        } catch (NamespaceNotFoundException e) {
            logger.error("Invalid namespace [{}] when getting an architecture", architecture, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        } catch (JsonParseException e) {
            logger.error("Cannot parse Architecture JSON for namespace [{}]. Architecture JSON : [{}]", namespace, STRICT_SANITIZATION_POLICY.sanitize(architectureRequest.getArchitectureJson()), e);
            return CalmResourceErrorResponses.invalidJsonResponse("architecture");
        }
    }

    @PUT
    @Path("{namespace}/architectures/{architectureId}/versions/{version}")
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(
            summary = "Updates an architecture (if available)",
            description = "In mutable version stores architecture updates are supported by this endpoint, operation unavailable returned in repositories without configuration specified"
    )
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public Response updateVersionedArchitecture(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam ArchitectureIdParam architectureIdParam,
            @PathParam("version") @Pattern(regexp = VERSION_REGEX, message = VERSION_MESSAGE) String version,
            ArchitectureRequest architectureRequest) throws URISyntaxException {
        ResourceId resourceId = architectureIdParam.toResourceId(resourceIdResolver);
        int architectureId = resourceIdResolver.numericForWrite(resourceId);
        Architecture architecture = new Architecture.ArchitectureBuilder()
                .setNamespace(namespace)
                .setId(architectureId)
                .setVersion(version)
                .setName(architectureRequest.getName())
                .setDescription(architectureRequest.getDescription())
                .setArchitecture(architectureRequest.getArchitectureJson())
                .build();

        if (!allowPutOperations) {
            return Response.status(Response.Status.FORBIDDEN).entity("This Calm Hub does not support PUT operations on architectures").build();
        }

        try {
            store.updateArchitectureForVersion(architecture);
            return architectureWithLocationResponse(architecture);
        } catch (NamespaceNotFoundException e) {
            logger.error("Invalid namespace [{}] when trying to put architecture", architecture, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        } catch (ArchitectureNotFoundException e) {
            logger.error("Invalid architecture [{}] when trying to put architecture", architecture, e);
            return invalidArchitectureResponse(architectureId);
        } catch (JsonParseException e) {
            logger.error("Cannot parse Architecture JSON for namespace [{}]. Architecture JSON : [{}]", namespace, STRICT_SANITIZATION_POLICY.sanitize(architectureRequest.getArchitectureJson()), e);
            return CalmResourceErrorResponses.invalidJsonResponse("architecture");
        }


    }

    @GET
    @Path("{namespace}/architectures/{architectureId}/timeline")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(
            summary = "Retrieve a timeline for a given architecture",
            description = "Returns the CALM timeline for an architecture. If an explicit timeline is linked to the "
                    + "architecture it is returned; otherwise an implied timeline projecting the architecture's "
                    + "version history is returned. An implied timeline leaves out archived versions unless "
                    + "includeArchived=true, or the document has no other version."
    )
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response getArchitectureTimeline(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam ArchitectureIdParam architectureIdParam,
            @QueryParam("includeArchived") boolean includeArchived
    ) {
        ResourceId resourceId = architectureIdParam.toResourceId(resourceIdResolver);
        try {
            return Response.ok(timelineService.getTimelineForArchitecture(namespace, resourceId, () -> includeArchived
                    ? Set.of()
                    : resourceMetadata.hiddenVersions(StampedFamily.ARCHITECTURE, null, namespace, resourceId))).build();
        } catch (NamespaceNotFoundException e) {
            logger.error("Invalid namespace [{}] when retrieving architecture timeline", namespace, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        } catch (ArchitectureNotFoundException e) {
            logger.error("Invalid architecture [{}] when retrieving architecture timeline",
                    STRICT_SANITIZATION_POLICY.sanitize(architectureIdParam.rawId()), e);
            return invalidArchitectureResponse(architectureIdParam.rawId());
        } catch (JsonProcessingException e) {
            logger.error("Failed to serialise timeline for architecture [{}] in namespace [{}]",
                    STRICT_SANITIZATION_POLICY.sanitize(architectureIdParam.rawId()), namespace, e);
            return Response.status(Response.Status.INTERNAL_SERVER_ERROR)
                    .entity("Failed to build timeline for architecture: "
                            + STRICT_SANITIZATION_POLICY.sanitize(architectureIdParam.rawId())).build();
        }
    }

    @DELETE
    @Path("{namespace}/architectures/{architectureId}")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(
            summary = "Delete an architecture",
            description = "Deletes an architecture and all of its versions from the given namespace. Requires global admin privilege."
    )
    @PermissionsAllowed(CalmHubScopes.GLOBAL_ADMIN)
    public Response deleteArchitecture(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam ArchitectureIdParam architectureIdParam
    ) {
        ResourceId resourceId = architectureIdParam.toResourceId(resourceIdResolver);
        int architectureId = resourceIdResolver.numericForWrite(resourceId);
        try {
            store.deleteArchitecture(namespace, architectureId);
        } catch (NamespaceNotFoundException e) {
            logger.error("Invalid namespace [{}] when deleting architecture", namespace, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        } catch (ArchitectureNotFoundException e) {
            logger.error("Invalid architecture [{}] when deleting architecture", architectureId, e);
            return invalidArchitectureResponse(architectureId);
        }
        MappingCleanup.deleteMapping(mappingStore, logger, namespace, ResourceType.ARCHITECTURE, architectureId);
        LayoutCleanup.deleteLayout(layoutStore, logger, namespace, architectureId);
        return Response.noContent().build();
    }

    private Response architectureWithLocationResponse(Architecture architecture) throws URISyntaxException {
        return Response.created(new URI("/api/calm/namespaces/" + architecture.getNamespace() + "/architectures/" + architecture.getId() + "/versions/" + architecture.getDotVersion())).build();
    }

    private Response invalidArchitectureResponse(int architectureId) {
        return invalidArchitectureResponse(String.valueOf(architectureId));
    }

    private Response invalidArchitectureResponse(String architectureId) {
        return Response.status(Response.Status.NOT_FOUND).entity("Invalid architecture provided: "
                + STRICT_SANITIZATION_POLICY.sanitize(architectureId)).build();
    }

    private Response invalidVersionResponse(String version) {
        return Response.status(Response.Status.NOT_FOUND).entity("Invalid version provided: " + version).build();
    }
}
