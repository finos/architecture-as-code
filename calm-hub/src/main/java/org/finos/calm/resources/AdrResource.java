package org.finos.calm.resources;

import jakarta.validation.Valid;

import org.finos.calm.resources.params.AdrIdParam;
import org.finos.calm.services.ResourceIdResolver;
import org.finos.calm.domain.NumericResourceId;
import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.adr.NamespaceAdrSummary;
import org.finos.calm.domain.WriteStamps;

import io.quarkus.security.PermissionsAllowed;
import jakarta.inject.Inject;
import jakarta.validation.constraints.Pattern;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.HttpHeaders;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.core.UriInfo;
import org.eclipse.microprofile.openapi.annotations.Operation;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import org.eclipse.microprofile.openapi.annotations.media.Content;
import org.eclipse.microprofile.openapi.annotations.media.Schema;
import org.eclipse.microprofile.openapi.annotations.responses.APIResponse;
import org.eclipse.microprofile.openapi.annotations.responses.APIResponses;
import org.finos.calm.domain.ValueWrapper;
import org.finos.calm.domain.adr.Adr;
import org.finos.calm.domain.adr.AdrMeta;
import org.finos.calm.domain.adr.NewAdrRequest;
import org.finos.calm.domain.adr.Status;
import org.finos.calm.domain.exception.*;
import org.finos.calm.security.CalmHubScopes;
import org.finos.calm.store.AdrStore;
import org.finos.calm.store.ResourceMetadataStore;
import org.finos.calm.store.WriteStampStore;
import org.finos.calm.store.util.StampedFamily;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.net.URI;
import java.net.URISyntaxException;
import java.time.LocalDateTime;
import java.util.Map;
import java.util.function.Function;

import static org.finos.calm.resources.ResourceValidationConstants.NAMESPACE_MESSAGE;
import static org.finos.calm.resources.ResourceValidationConstants.NAMESPACE_REGEX;

/**
 * Resource for managing ADRs in a given namespace
 */
@Tag(name = "Storage API", description = "String-ID based CALM storage endpoints (numeric in MongoDB/standalone, composite in GitHub mode)")
@Path("/api/calm/namespaces")
public class AdrResource {

    @Inject
    ResourceIdResolver resourceIdResolver;

    @Inject
    WriteStampStore writeStamps;

    @Inject
    ResourceMetadataStore resourceMetadata;

    private final AdrStore store;
    private final StorageWriteExceptionMapper storageWriteExceptionMapper;
    private final Logger logger = LoggerFactory.getLogger(AdrResource.class);

    @Inject
    public AdrResource(AdrStore store, StorageWriteExceptionMapper storageWriteExceptionMapper) {
        this.store = store;
        this.storageWriteExceptionMapper = storageWriteExceptionMapper;
    }

    /**
     * Retrieve a list of ADRs in a given namespace
     *
     * @param namespace the namespace to retrieve ADRs for
     * @return a list of ADRs in the given namespace
     */
    @GET
    @Path("{namespace}/adrs")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(
            summary = "Retrieve ADRs in a given namespace",
            description = "ADRs stored in a given namespace"
                    + ArchivedItems.DESCRIPTION
    )
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response getAdrsForNamespace(
            @PathParam("namespace") @Pattern(regexp= NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @QueryParam("includeArchived") boolean includeArchived) {
        try {
            return Response.ok(new ValueWrapper<>(ArchivedItems.visible(store.getAdrsForNamespace(namespace), summary -> String.valueOf(summary.getId()),
                    includeArchived, () -> resourceMetadata.archivedDocumentIds(StampedFamily.ADR, null, namespace)))).build();
        } catch(Exception e) {
            return handleException(e, namespace);
        }
    }

    /**
     * Create a new ADR in the DRAFT state
     *
     * @param namespace the namespace to create the ADR in
     * @param newAdrRequest    the new ADR to be created
     * @return created response with Location header
     */
    @POST
    @Path("{namespace}/adrs")
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(
            summary = "Create ADR for namespace",
            description = "Creates an ADR for a given namespace with an allocated ID and revision 1. "
                    + "The ADR gets the optional requested slug if it is valid and free (409 if it is taken), "
                    + "else a slug derived from the title."
    )
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public Response createAdrForNamespace(
            @PathParam("namespace") @Pattern(regexp= NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            NewAdrRequest newAdrRequest
    ) {
        Adr adr = new Adr.AdrBuilder(newAdrRequest)
                .setStatus(Status.draft)
                .setCreationDateTime(LocalDateTime.now())
                .setUpdateDateTime(LocalDateTime.now())
                .build();

        AdrMeta adrMeta = new AdrMeta.AdrMetaBuilder()
                .setNamespace(namespace)
                .setSlug(newAdrRequest.getSlug())
                .setRevision(1)
                .setAdr(adr)
                .build();

        try {
            return adrWithLocationResponse(store.createAdrForNamespace(adrMeta));
        } catch(Exception e) {
            return handleException(e, namespace);
        }
    }

    /**
     * Update an existing ADRs contents
     *
     * @param namespace      the namespace the ADR is in
     * @param adrId          the ID of the ADR
     * @param newAdrRequest the new ADR content
     * @return created with a Location header
     */
    @POST
    @Path("{namespace}/adrs/{adrId}")
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(
            summary = "Update ADR for namespace",
            description = "Updates an ADR for a given namespace. Creates a new revision."
    )
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public Response updateAdrForNamespace(
            @PathParam("namespace") @Pattern(regexp= NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam AdrIdParam adrIdParam,
            NewAdrRequest newAdrRequest
    ) {
        ResourceId resourceId = adrIdParam.toResourceId(resourceIdResolver);
        int adrId = adrId(namespace, resourceId);
        Adr adr = new Adr.AdrBuilder(newAdrRequest)
                .setUpdateDateTime(LocalDateTime.now())
                .build();

        AdrMeta adrMeta = new AdrMeta.AdrMetaBuilder()
                .setNamespace(namespace)
                .setId(adrId)
                .setAdr(adr)
                .build();

        try {
            return adrWithLocationResponse(store.updateAdrForNamespace(adrMeta));
        } catch(Exception e) {
            return handleException(e, namespace);
        }
    }

    /**
     * Gets the latest revision of an ADR
     *
     * @param namespace the namespace the ADR belongs to
     * @param adrId     the ID of the requested ADR
     * @return the requested ADR document
     */
    @GET
    @Path("{namespace}/adrs/{adrId}")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(
            summary = "Retrieve the latest revision of an ADR",
            description = "Retrieve the latest revision of an ADR"
    )
    @APIResponses(value = {
            @APIResponse(
                    responseCode = "200",
                    content = @Content(schema = @Schema(implementation = AdrMeta.class))
            )
    })
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response getAdr(
            @PathParam("namespace") @Pattern(regexp= NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam AdrIdParam adrIdParam
    ) {
        ResourceId resourceId = adrIdParam.toResourceId(resourceIdResolver);
        int adrId = adrId(namespace, resourceId);
        AdrMeta adrMeta = new AdrMeta.AdrMetaBuilder()
                .setNamespace(namespace)
                .setId(adrId)
                .build();

        try {
            return Response.ok(store.getAdr(adrMeta)).build();
        } catch(Exception e) {
            return handleException(e, namespace, adrId);
        }
    }

    /**
     * Gets the list of revisions of an ADR
     *
     * @param namespace the namespace the ADR belongs to
     * @param adrId     the ID of the requested ADR
     * @return a list of revision numbers
     */
    @GET
    @Path("{namespace}/adrs/{adrId}/revisions")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(
            summary = "Retrieve a list of revisions for a given ADR",
            description = "The most recent revision is the canonical ADR, with others available for audit or exploring changes."
                    + ArchivedItems.DESCRIPTION
    )
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response getAdrRevisions(
            @PathParam("namespace") @Pattern(regexp= NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam AdrIdParam adrIdParam,
            @QueryParam("detail") boolean detail,
            @QueryParam("includeArchived") boolean includeArchived) {
        ResourceId resourceId = adrIdParam.toResourceId(resourceIdResolver);
        int adrId = adrId(namespace, resourceId);
        AdrMeta adrMeta = new AdrMeta.AdrMetaBuilder()
                .setNamespace(namespace)
                .setId(adrId)
                .build();

        try {
            return Response.ok(WriteStampResponses.versions(ArchivedItems.visibleVersions(store.getAdrRevisions(adrMeta), includeArchived,
                    () -> resourceMetadata.hiddenVersions(StampedFamily.ADR, null, namespace, resourceId)), detail,
                    () -> writeStamps.getVersionStamps(StampedFamily.ADR, null, namespace, resourceId))).build();
        } catch(NamespaceNotFoundException | AdrNotFoundException | AdrRevisionNotFoundException e) {
            return handleException(e, namespace, adrId);
        }
    }

    /**
     * Gets a specific revision of an ADR
     *
     * @param namespace the namespace the ADR belongs to
     * @param adrId     the ID of the requested ADR
     * @param revision  the revision of the ADR being requested
     * @return the requested revision of the requested ADR
     */
    @GET
    @Path("{namespace}/adrs/{adrId}/revisions/{revision}")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(
            summary = "Retrieve a specific revision of an ADR",
            description = "Retrieve a specific revision of an ADR"
    )
    @APIResponses(value = {
            @APIResponse(
                    responseCode = "200",
                    content = @Content(schema = @Schema(implementation = AdrMeta.class))
            )
    })
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response getAdrRevision(
            @PathParam("namespace") @Pattern(regexp= NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam AdrIdParam adrIdParam,
            @PathParam("revision") int revision
    ) {
        ResourceId resourceId = adrIdParam.toResourceId(resourceIdResolver);
        int adrId = adrId(namespace, resourceId);
        AdrMeta adrMeta = new AdrMeta.AdrMetaBuilder()
                .setNamespace(namespace)
                .setId(adrId)
                .setRevision(revision)
                .build();

        try {
            return WriteStampResponses.withLastModified(Response.ok(store.getAdrRevision(adrMeta)),
                    writeStamps.getCachedVersionStamps(StampedFamily.ADR, null, namespace, resourceId, String.valueOf(revision)))
                    .build();
        } catch(Exception e) {
            return handleException(e, namespace, adrId, revision);
        }
    }

    @GET
    @Path("{namespace}/adrs/{adrId}/revisions/{revision}/metadata")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "Retrieve the Hub metadata of an ADR revision", description = WriteStampResponses.METADATA_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response getAdrRevisionMetadata(
            @PathParam("namespace") @Pattern(regexp= NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam AdrIdParam adrIdParam,
            @PathParam("revision") int revision
    ) {
        Response revisionResponse = getAdrRevision(namespace, adrIdParam, revision);
        if (!WriteStampResponses.found(revisionResponse)) {
            return revisionResponse;
        }
        ResourceId resourceId = adrIdParam.toResourceId(resourceIdResolver);
        String versionKey = String.valueOf(revision);
        return MetadataResponses.metadata(
                resourceMetadata.getVersionMetadata(StampedFamily.ADR, null, namespace, resourceId, versionKey),
                writeStamps.getVersionStamps(StampedFamily.ADR, null, namespace, resourceId, versionKey));
    }

    @GET
    @Path("{namespace}/adrs/{adrId}/metadata")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "Retrieve the metadata of an ADR", description = MetadataResponses.METADATA_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response getAdrDocumentMetadata(
            @PathParam("namespace") @Pattern(regexp= NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam AdrIdParam adrIdParam
    ) {
        Response exists = getAdrRevisions(namespace, adrIdParam, false, true);
        if (!WriteStampResponses.found(exists)) {
            return exists;
        }
        return MetadataResponses.metadata(resourceMetadata.getDocumentMetadata(StampedFamily.ADR, null, namespace,
                adrIdParam.toResourceId(resourceIdResolver)), WriteStamps.NONE);
    }

    @PATCH
    @Path("{namespace}/adrs/{adrId}/metadata")
    @Consumes(MetadataResponses.MERGE_PATCH)
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "Patch the metadata of an ADR", description = MetadataResponses.PATCH_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public Response patchAdrDocumentMetadata(
            @PathParam("namespace") @Pattern(regexp= NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam AdrIdParam adrIdParam,
            String body
    ) {
        Response exists = getAdrRevisions(namespace, adrIdParam, false, true);
        if (!WriteStampResponses.found(exists)) {
            return exists;
        }
        ResourceId resourceId = adrIdParam.toResourceId(resourceIdResolver);
        return MetadataResponses.patch(body,
                patch -> resourceMetadata.patchDocumentMetadata(StampedFamily.ADR, null, namespace, resourceId, patch),
                () -> MetadataResponses.metadata(
                        resourceMetadata.getDocumentMetadata(StampedFamily.ADR, null, namespace, resourceId),
                        WriteStamps.NONE));
    }

    @PATCH
    @Path("{namespace}/adrs/{adrId}/revisions/{revision}/metadata")
    @Consumes(MetadataResponses.MERGE_PATCH)
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "Patch the metadata of an ADR revision", description = MetadataResponses.PATCH_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public Response patchAdrRevisionMetadata(
            @PathParam("namespace") @Pattern(regexp= NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam AdrIdParam adrIdParam,
            @PathParam("revision") int revision,
            String body
    ) {
        Response versionResponse = getAdrRevision(namespace, adrIdParam, revision);
        if (!WriteStampResponses.found(versionResponse)) {
            return versionResponse;
        }
        ResourceId resourceId = adrIdParam.toResourceId(resourceIdResolver);
        String versionKey = String.valueOf(revision);
        return MetadataResponses.patch(body,
                patch -> resourceMetadata.patchVersionMetadata(StampedFamily.ADR, null, namespace, resourceId, versionKey, patch),
                () -> MetadataResponses.metadata(
                        resourceMetadata.getVersionMetadata(StampedFamily.ADR, null, namespace, resourceId, versionKey),
                        writeStamps.getVersionStamps(StampedFamily.ADR, null, namespace, resourceId, versionKey)));
    }

    /**
     * Update the status of an existing ADR
     *
     * @param namespace the namespace the ADR is in
     * @param adrId     the ID of the ADR
     * @param status the new status of the ADR
     * @return created with a Location header
     */
    @POST
    @Path("{namespace}/adrs/{adrId}/status/{status}")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(
            summary = "Update the status of ADR for namespace",
            description = "Updates the status of an ADR for a given namespace. Creates a new revision. Refuses a request from a web page on another site."
    )
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public Response updateAdrStatusForNamespace(
            @PathParam("namespace") @Pattern(regexp= NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam AdrIdParam adrIdParam,
            @PathParam("status") Status status,
            @Context HttpHeaders headers,
            @Context UriInfo uriInfo
    ) {
        if (isFromAnotherSite(headers, uriInfo)) {
            return Response.status(Response.Status.FORBIDDEN)
                    .entity("{\"error\":\"A web page on another site cannot change the status of an ADR\"}")
                    .build();
        }
        ResourceId resourceId = adrIdParam.toResourceId(resourceIdResolver);
        int adrId = adrId(namespace, resourceId);

        AdrMeta adrMeta = new AdrMeta.AdrMetaBuilder()
                .setNamespace(namespace)
                .setId(adrId)
                .build();

        try {
            return adrWithLocationResponse(store.updateAdrStatus(adrMeta, status));
        } catch(Exception e) {
            return handleException(e, namespace, adrId);
        }
    }

    /**
     * A POST with no body needs no CORS preflight, so any web page can send one with the user's identity.
     * Browsers send {@code Sec-Fetch-Site} only to HTTPS and localhost, but {@code Origin} with every POST.
     */
    private static boolean isFromAnotherSite(HttpHeaders headers, UriInfo uriInfo) {
        String fetchSite = headers.getHeaderString("Sec-Fetch-Site");
        if (fetchSite != null) {
            return !fetchSite.equals("same-origin") && !fetchSite.equals("none");
        }
        String origin = headers.getHeaderString("Origin");
        return origin != null && !origin.endsWith("//" + uriInfo.getBaseUri().getAuthority());
    }

    /**
     * Delete an ADR and all of its revisions
     *
     * @param namespace the namespace the ADR is in
     * @param adrId     the ID of the ADR
     * @return no content on success
     */
    @DELETE
    @Path("{namespace}/adrs/{adrId}")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(
            summary = "Delete an ADR",
            description = "Deletes an ADR and all of its revisions from the given namespace. Requires global admin privilege."
    )
    @PermissionsAllowed(CalmHubScopes.GLOBAL_ADMIN)
    public Response deleteAdrForNamespace(
            @PathParam("namespace") @Pattern(regexp= NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam AdrIdParam adrIdParam
    ) {
        ResourceId resourceId = adrIdParam.toResourceId(resourceIdResolver);
        int adrId = adrId(namespace, resourceId);
        try {
            store.deleteAdr(namespace, adrId);
        } catch (AmbiguousResourceIdException e) {
            throw e; // let the 404 mapper produce the generic response
        } catch (InvalidResourceIdException e) {
            return CalmResourceErrorResponses.invalidResourceIdResponse(e.getMessage());
        } catch (Exception e) {
            return handleException(e, namespace, adrId);
        }
        return Response.noContent().build();
    }

    private Response adrWithLocationResponse(AdrMeta adrMeta) throws URISyntaxException {
        return Response.created(new URI("/api/calm/namespaces/" + adrMeta.getNamespace() + "/adrs/" + adrMeta.getId() + "/revisions/" + adrMeta.getRevision())).build();
    }

    // An unresolvable GitHub name yields -1, which no store holds, so the store's own
    // not-found handling produces the 404 through the handlers below.
    private int adrId(String namespace, ResourceId resourceId) {
        if (resourceId instanceof NumericResourceId numeric) {
            return numeric.value();
        }
        try {
            return store.resolveAdrId(namespace, resourceId);
        } catch (NamespaceNotFoundException | AdrNotFoundException e) {
            return -1;
        }
    }

    private Response handleException(Exception e, String namespace) {
        return handleException(e, namespace, 0, 0);
    }

    private Response handleException(Exception e, String namespace, int adrId) {
        return handleException(e, namespace, adrId, 0);
    }

    private Response handleException(Exception e, String namespace, int adrId, int revision) {
        Map<Class<? extends Exception>, Function<Exception, Response>> handlers = Map.of(
                NamespaceNotFoundException.class, ex -> handleNamespaceNotFoundException(namespace, ex),
                AdrNotFoundException.class, ex -> handleAdrNotFoundException(adrId, ex),
                AdrRevisionNotFoundException.class, ex -> handleAdrRevisionNotFoundException(adrId, revision, ex),
                AdrParseException.class, this::handleAdrParseException,
                AdrPersistenceException.class, ex -> handleAdrPersistenceException(adrId, ex),
                AdrRevisionExistsException.class, ex -> handleAdrRevisionExistsException(adrId, ex),
                AdrSlugExistsException.class, this::handleAdrSlugExistsException,
                StorageWriteException.class, ex -> storageWriteExceptionMapper.toResponse((StorageWriteException) ex)
        );

        return handlers.getOrDefault(e.getClass(), ex -> {
            logger.error("Unexpected exception occurred", ex);
            return Response.serverError().build();
        }).apply(e);
    }

    private Response handleNamespaceNotFoundException(String namespace, Exception ex) {
        logger.error("Could not find namespace [{}]", namespace, ex);
        return Response.status(Response.Status.NOT_FOUND).entity("Could not find namespace: " + namespace).build();
    }

    private Response handleAdrNotFoundException(int adrId, Exception ex) {
        logger.error("Could not find ADR [{}]", adrId, ex);
        return Response.status(Response.Status.NOT_FOUND).entity("Could not find ADR: " + adrId).build();
    }

    private Response handleAdrRevisionNotFoundException(int adrId, int revision, Exception ex) {
        if(revision == 0) {
            logger.error("Could not find latest revision of ADR [{}]", adrId, ex);
            return Response.status(Response.Status.NOT_FOUND).entity("Latest revision not found for ADR: [{}]: " + adrId).build();
        } else {
            logger.error("Could not find revision [{}] of ADR [{}]", revision, adrId, ex);
            return Response.status(Response.Status.NOT_FOUND).entity("Revision " + revision + " not found for ADR: [{}]: " + adrId).build();
        }
    }

    private Response handleAdrParseException(Exception ex) {
        logger.error("Could not parse ADR JSON", ex);
        return Response.status(Response.Status.INTERNAL_SERVER_ERROR).entity("Could not parse ADR JSON").build();
    }

    private Response handleAdrPersistenceException(int adrId, Exception ex) {
        logger.error("Could not persist update of ADR [{}]", adrId, ex);
        return Response.status(Response.Status.INTERNAL_SERVER_ERROR).entity("Could not persist update of ADR: [{}]:" + adrId).build();
    }

    private Response handleAdrSlugExistsException(Exception ex) {
        logger.error("Requested ADR slug is already taken", ex);
        return Response.status(Response.Status.CONFLICT).entity("The requested ADR slug already exists").build();
    }

    private Response handleAdrRevisionExistsException(int adrId, Exception ex) {
        logger.error("Concurrent update created a conflicting revision for ADR [{}]", adrId, ex);
        return Response.status(Response.Status.CONFLICT).entity("ADR " + adrId + " was concurrently updated, please retry").build();
    }
}
