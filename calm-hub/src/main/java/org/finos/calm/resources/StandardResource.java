package org.finos.calm.resources;

import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.namespaces.NamespaceResourceSummary;
import org.finos.calm.domain.WriteStamps;
import org.finos.calm.resources.params.StandardIdParam;
import org.finos.calm.services.ResourceIdResolver;

import io.quarkus.security.PermissionsAllowed;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Pattern;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import org.finos.calm.domain.ResourceType;
import org.finos.calm.domain.Standard;
import org.finos.calm.domain.ValueWrapper;
import org.finos.calm.domain.exception.NamespaceNotFoundException;
import org.finos.calm.domain.exception.StandardNotFoundException;
import org.finos.calm.domain.exception.StandardVersionExistsException;
import org.finos.calm.domain.exception.StandardVersionNotFoundException;
import org.finos.calm.domain.standards.CreateStandardRequest;
import org.finos.calm.security.CalmHubScopes;
import org.finos.calm.services.CustomIdEnrichmentService;
import org.finos.calm.store.ResourceMappingStore;
import org.finos.calm.store.StandardStore;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.net.URI;
import java.net.URISyntaxException;
import org.eclipse.microprofile.openapi.annotations.Operation;
import org.finos.calm.store.ResourceMetadataStore;
import org.finos.calm.store.WriteStampStore;
import org.finos.calm.store.util.StampedFamily;

import static org.finos.calm.resources.ResourceValidationConstants.*;

@Tag(name = "Storage API", description = "String-ID based CALM storage endpoints (numeric in MongoDB/standalone, composite in GitHub mode)")
@Path("/api/calm/namespaces")
public class StandardResource {

    @Inject
    ResourceIdResolver resourceIdResolver;

    @Inject
    WriteStampStore writeStamps;

    @Inject
    ResourceMetadataStore resourceMetadata;

    private final StandardStore standardStore;
    private final CustomIdEnrichmentService customIds;
    private final ResourceMappingStore mappingStore;

    private final Logger logger = LoggerFactory.getLogger(StandardResource.class);

    public StandardResource(StandardStore standardStore, CustomIdEnrichmentService customIds, ResourceMappingStore mappingStore) {
        this.standardStore = standardStore;
        this.customIds = customIds;
        this.mappingStore = mappingStore;
    }

    @GET
    @Path("{namespace}/standards")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "List the standard documents of a namespace", description = ArchivedItems.DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response getStandardsForNamespace(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @QueryParam("includeArchived") boolean includeArchived
    ) {
        try {
            return Response.ok(new ValueWrapper<>(customIds.enrich(namespace, ResourceType.STANDARD,
                    ArchivedItems.visible(standardStore.getStandardsForNamespace(namespace), NamespaceResourceSummary::getId, includeArchived,
                    () -> resourceMetadata.archivedDocumentIds(StampedFamily.STANDARD, null, namespace))))).build();
        } catch (NamespaceNotFoundException e) {
            logger.error("Invalid namespace [{}] when retrieving architectures", namespace, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        }
    }

    @POST
    @Path("{namespace}/standards")
    @Produces(MediaType.APPLICATION_JSON)
    @Consumes(MediaType.APPLICATION_JSON)
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public Response createStandardForNamespace(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            CreateStandardRequest standard
    ) throws URISyntaxException {
        try {
            Standard createdStandard = standardStore.createStandardForNamespace(standard, namespace, "1.0.0");
            return Response.created(new URI("/api/calm/namespaces/" + namespace + "/standards/" + createdStandard.getId() + "/versions/1.0.0")).build();
        } catch (NamespaceNotFoundException e) {
            logger.error("Invalid namespace [{}] when creating standard", namespace, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        }
    }

    @GET
    @Path("{namespace}/standards/{standardId}/versions")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "List the versions of a standard", description = ArchivedItems.DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response getStandardVersions(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam StandardIdParam standardIdParam,
            @QueryParam("detail") boolean detail,
            @QueryParam("includeArchived") boolean includeArchived
    ) {
        ResourceId resourceId = standardIdParam.toResourceId(resourceIdResolver);
        int standardId = resourceIdResolver.numericForWrite(resourceId);
        try {
            return Response.ok(WriteStampResponses.versions(ArchivedItems.visibleVersions(
                    standardStore.getStandardVersions(namespace, resourceId), includeArchived,
                    () -> resourceMetadata.hiddenVersions(StampedFamily.STANDARD, null, namespace, resourceId)), detail,
                    () -> writeStamps.getVersionStamps(StampedFamily.STANDARD, null, namespace, resourceId))).build();
        } catch (NamespaceNotFoundException e) {
            logger.error("Invalid namespace [{}] when retrieving standard versions", namespace, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        } catch(StandardNotFoundException e) {
            logger.error("Invalid standard [{}] when retrieving standard versions", standardId, e);
            return invalidStandardResponse(standardId);
        }
    }

    @GET
    @Path("{namespace}/standards/{standardId}/versions/{version}")
    @Produces(MediaType.APPLICATION_JSON)
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response getStandardForVersion(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam StandardIdParam standardIdParam,
            @PathParam("version") @Pattern(regexp = SNAPSHOT_VERSION_OR_SHA_REGEX, message = SNAPSHOT_VERSION_OR_SHA_MESSAGE) String version
    ) {
        ResourceId resourceId = standardIdParam.toResourceId(resourceIdResolver);
        int standardId = resourceIdResolver.numericForWrite(resourceId);
        try {
            return WriteStampResponses.withLastModified(Response.ok(standardStore.getStandardForVersion(namespace, resourceId, version)),
                    writeStamps.getCachedVersionStamps(StampedFamily.STANDARD, null, namespace, resourceId, version)).build();
        } catch (StandardNotFoundException e) {
            logger.error("Invalid standard [{}] when retrieving standard versions", standardId, e);
            return invalidStandardResponse(standardId);
        } catch (StandardVersionNotFoundException e) {
            logger.error("Invalid standard [{}] with invalid version [{}] when retrieving standard version", standardId, version, e);
            return invalidStandardVersionResponse(standardId, version);
        } catch (NamespaceNotFoundException e) {
            logger.error("Invalid namespace [{}] when retrieving standard versions", namespace, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        }
    }

    @GET
    @Path("{namespace}/standards/{standardId}/versions/{version}/metadata")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "Retrieve the Hub metadata of a standard version", description = WriteStampResponses.METADATA_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response getStandardMetadata(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam StandardIdParam standardIdParam,
            @PathParam("version") @Pattern(regexp = SNAPSHOT_VERSION_OR_SHA_REGEX, message = SNAPSHOT_VERSION_OR_SHA_MESSAGE) String version
    ) {
        Response versionResponse = getStandardForVersion(namespace, standardIdParam, version);
        if (!WriteStampResponses.found(versionResponse)) {
            return versionResponse;
        }
        ResourceId resourceId = standardIdParam.toResourceId(resourceIdResolver);
        return MetadataResponses.metadata(
                resourceMetadata.getVersionMetadata(StampedFamily.STANDARD, null, namespace, resourceId, version),
                writeStamps.getVersionStamps(StampedFamily.STANDARD, null, namespace, resourceId, version));
    }

    @GET
    @Path("{namespace}/standards/{standardId}/metadata")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "Retrieve the metadata of a standard", description = MetadataResponses.METADATA_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response getStandardDocumentMetadata(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam StandardIdParam standardIdParam
    ) {
        Response exists = getStandardVersions(namespace, standardIdParam, false, true);
        if (!WriteStampResponses.found(exists)) {
            return exists;
        }
        return MetadataResponses.metadata(resourceMetadata.getDocumentMetadata(StampedFamily.STANDARD, null, namespace,
                standardIdParam.toResourceId(resourceIdResolver)), WriteStamps.NONE);
    }

    @PATCH
    @Path("{namespace}/standards/{standardId}/metadata")
    @Consumes(MetadataResponses.MERGE_PATCH)
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "Patch the metadata of a standard", description = MetadataResponses.PATCH_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public Response patchStandardDocumentMetadata(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam StandardIdParam standardIdParam,
            String body
    ) {
        Response exists = getStandardVersions(namespace, standardIdParam, false, true);
        if (!WriteStampResponses.found(exists)) {
            return exists;
        }
        ResourceId resourceId = standardIdParam.toResourceId(resourceIdResolver);
        return MetadataResponses.patch(body,
                patch -> resourceMetadata.patchDocumentMetadata(StampedFamily.STANDARD, null, namespace, resourceId, patch),
                () -> MetadataResponses.metadata(
                        resourceMetadata.getDocumentMetadata(StampedFamily.STANDARD, null, namespace, resourceId),
                        WriteStamps.NONE));
    }

    @PATCH
    @Path("{namespace}/standards/{standardId}/versions/{version}/metadata")
    @Consumes(MetadataResponses.MERGE_PATCH)
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "Patch the metadata of a standard version", description = MetadataResponses.PATCH_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public Response patchStandardMetadata(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam StandardIdParam standardIdParam,
            @PathParam("version") @Pattern(regexp = VERSION_REGEX, message = VERSION_MESSAGE) String version,
            String body
    ) {
        Response versionResponse = getStandardForVersion(namespace, standardIdParam, version);
        if (!WriteStampResponses.found(versionResponse)) {
            return versionResponse;
        }
        ResourceId resourceId = standardIdParam.toResourceId(resourceIdResolver);
        return MetadataResponses.patch(body,
                patch -> resourceMetadata.patchVersionMetadata(StampedFamily.STANDARD, null, namespace, resourceId, version, patch),
                () -> MetadataResponses.metadata(
                        resourceMetadata.getVersionMetadata(StampedFamily.STANDARD, null, namespace, resourceId, version),
                        writeStamps.getVersionStamps(StampedFamily.STANDARD, null, namespace, resourceId, version)));
    }

    @POST
    @Path("{namespace}/standards/{standardId}/versions/{version}")
    @Produces(MediaType.APPLICATION_JSON)
    @Consumes(MediaType.APPLICATION_JSON)
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public Response createStandardForVersion(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam StandardIdParam standardIdParam,
            @PathParam("version") @Pattern(regexp = VERSION_REGEX, message = VERSION_MESSAGE) String version,
            CreateStandardRequest createStandardRequest
    ) throws URISyntaxException {
        ResourceId resourceId = standardIdParam.toResourceId(resourceIdResolver);
        int standardId = resourceIdResolver.numericForWrite(resourceId);

        try {
            standardStore.createStandardForVersion(createStandardRequest, namespace, standardId, version);
            return Response.created(new URI("/api/calm/namespaces/" + namespace + "/standards/" + standardId + "/versions/" + version)).build();
        } catch (StandardVersionExistsException e) {
            logger.error("Standard Version [{}] already exists", version, e);
            return Response.status(Response.Status.CONFLICT).entity("Standard version already exists: " + version).build();
        } catch (StandardNotFoundException e) {
            logger.error("Invalid standard [{}] when retrieving standard versions", standardId, e);
            return invalidStandardResponse(standardId);
        } catch (NamespaceNotFoundException e) {
            logger.error("Invalid namespace [{}] when retrieving standard versions", namespace, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        }
    }

    @DELETE
    @Path("{namespace}/standards/{standardId}")
    @Produces(MediaType.APPLICATION_JSON)
    @PermissionsAllowed(CalmHubScopes.GLOBAL_ADMIN)
    public Response deleteStandard(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam StandardIdParam standardIdParam
    ) {
        ResourceId resourceId = standardIdParam.toResourceId(resourceIdResolver);
        int standardId = resourceIdResolver.numericForWrite(resourceId);
        try {
            standardStore.deleteStandard(namespace, standardId);
        } catch (NamespaceNotFoundException e) {
            logger.error("Invalid namespace [{}] when deleting standard", namespace, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        } catch (StandardNotFoundException e) {
            logger.error("Invalid standard [{}] when deleting standard", standardId, e);
            return invalidStandardResponse(standardId);
        }
        MappingCleanup.deleteMapping(mappingStore, logger, namespace, ResourceType.STANDARD, standardId);
        return Response.noContent().build();
    }

    private Response invalidStandardResponse(int standardId) {
        return Response.status(Response.Status.NOT_FOUND).entity("Invalid standard provided: " + standardId).build();
    }

    private Response invalidStandardVersionResponse(int standardId, String version) {
        return Response.status(Response.Status.NOT_FOUND).entity("Standard Version not found. ID [" + standardId
                + "] Version [" + version + "]").build();
    }
}
