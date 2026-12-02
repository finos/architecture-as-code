package org.finos.calm.resources;

import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.interfaces.NamespaceInterfaceSummary;
import org.finos.calm.domain.WriteStamps;
import org.finos.calm.resources.params.InterfaceIdParam;
import org.finos.calm.services.ResourceIdResolver;

import io.quarkus.security.PermissionsAllowed;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import org.bson.json.JsonParseException;
import org.finos.calm.domain.CalmInterface;
import org.finos.calm.domain.ResourceType;
import org.finos.calm.domain.ValueWrapper;
import org.finos.calm.domain.exception.InterfaceNotFoundException;
import org.finos.calm.domain.exception.InterfaceVersionExistsException;
import org.finos.calm.domain.exception.InterfaceVersionNotFoundException;
import org.finos.calm.domain.exception.NamespaceNotFoundException;
import org.finos.calm.domain.interfaces.CreateInterfaceRequest;
import org.finos.calm.security.CalmHubScopes;
import org.finos.calm.services.CustomIdEnrichmentService;
import org.finos.calm.store.InterfaceStore;
import org.finos.calm.store.ResourceMappingStore;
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
public class InterfaceResource {

    @Inject
    ResourceIdResolver resourceIdResolver;

    @Inject
    WriteStampStore writeStamps;

    @Inject
    ResourceMetadataStore resourceMetadata;

    private final InterfaceStore interfaceStore;
    private final CustomIdEnrichmentService customIds;
    private final ResourceMappingStore mappingStore;

    private final Logger logger = LoggerFactory.getLogger(InterfaceResource.class);

    @Inject
    public InterfaceResource(InterfaceStore interfaceStore, CustomIdEnrichmentService customIds, ResourceMappingStore mappingStore) {
        this.interfaceStore = interfaceStore;
        this.customIds = customIds;
        this.mappingStore = mappingStore;
    }

    @GET
    @Path("{namespace}/interfaces")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "List the interface documents of a namespace", description = ArchivedItems.DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response getInterfacesForNamespace(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @QueryParam("includeArchived") boolean includeArchived
    ) {
        try {
            return Response.ok(new ValueWrapper<>(customIds.enrich(namespace, ResourceType.INTERFACE,
                    ArchivedItems.visible(interfaceStore.getInterfacesForNamespace(namespace), NamespaceInterfaceSummary::getId, includeArchived,
                    () -> resourceMetadata.archivedDocumentIds(StampedFamily.INTERFACE, null, namespace))))).build();
        } catch (NamespaceNotFoundException e) {
            logger.error("Invalid namespace [{}] when retrieving interfaces", namespace, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        }
    }

    @POST
    @Path("{namespace}/interfaces")
    @Produces(MediaType.APPLICATION_JSON)
    @Consumes(MediaType.APPLICATION_JSON)
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public Response createInterfaceForNamespace(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @NotNull(message = "Request must not be null") CreateInterfaceRequest interfaceRequest
    ) throws URISyntaxException {
        try {
            CalmInterface createdInterface = interfaceStore.createInterfaceForNamespace(interfaceRequest, namespace, "1.0.0");
            return Response.created(new URI("/api/calm/namespaces/" + namespace + "/interfaces/" + createdInterface.getId() + "/versions/1.0.0")).build();
        } catch (NamespaceNotFoundException e) {
            logger.error("Invalid namespace [{}] when creating interface", namespace, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        } catch (JsonParseException e) {
            logger.error("Cannot parse interface JSON for namespace [{}]", namespace, e);
            return invalidJsonResponse();
        }
    }

    @GET
    @Path("{namespace}/interfaces/{interfaceId}/versions")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "List the versions of an interface", description = ArchivedItems.DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response getInterfaceVersions(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam InterfaceIdParam interfaceIdParam,
            @QueryParam("detail") boolean detail,
            @QueryParam("includeArchived") boolean includeArchived
    ) {
        ResourceId resourceId = interfaceIdParam.toResourceId(resourceIdResolver);
        int interfaceId = resourceIdResolver.numericForWrite(resourceId);
        try {
            return Response.ok(WriteStampResponses.versions(ArchivedItems.visibleVersions(
                    interfaceStore.getInterfaceVersions(namespace, resourceId), includeArchived,
                    () -> resourceMetadata.hiddenVersions(StampedFamily.INTERFACE, null, namespace, resourceId)), detail,
                    () -> writeStamps.getVersionStamps(StampedFamily.INTERFACE, null, namespace, resourceId))).build();
        } catch (NamespaceNotFoundException e) {
            logger.error("Invalid namespace [{}] when retrieving interface versions", namespace, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        } catch (InterfaceNotFoundException e) {
            logger.error("Invalid interface [{}] when retrieving interface versions", interfaceId, e);
            return invalidInterfaceResponse(interfaceId);
        }
    }

    @GET
    @Path("{namespace}/interfaces/{interfaceId}/versions/{version}")
    @Produces(MediaType.APPLICATION_JSON)
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response getInterfaceForVersion(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam InterfaceIdParam interfaceIdParam,
            @PathParam("version") @Pattern(regexp = SNAPSHOT_VERSION_OR_SHA_REGEX, message = SNAPSHOT_VERSION_OR_SHA_MESSAGE) String version
    ) {
        ResourceId resourceId = interfaceIdParam.toResourceId(resourceIdResolver);
        int interfaceId = resourceIdResolver.numericForWrite(resourceId);
        try {
            return WriteStampResponses.withLastModified(Response.ok(interfaceStore.getInterfaceForVersion(namespace, resourceId, version)),
                    writeStamps.getCachedVersionStamps(StampedFamily.INTERFACE, null, namespace, resourceId, version)).build();
        } catch (InterfaceNotFoundException e) {
            logger.error("Invalid interface [{}] when retrieving interface versions", interfaceId, e);
            return invalidInterfaceResponse(interfaceId);
        } catch (InterfaceVersionNotFoundException e) {
            logger.error("Invalid interface [{}] with invalid version [{}] when retrieving interface version", interfaceId, version, e);
            return invalidInterfaceVersionResponse(interfaceId, version);
        } catch (NamespaceNotFoundException e) {
            logger.error("Invalid namespace [{}] when retrieving interface versions", namespace, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        }
    }

    @GET
    @Path("{namespace}/interfaces/{interfaceId}/versions/{version}/metadata")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "Retrieve the Hub metadata of a interface version", description = WriteStampResponses.METADATA_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response getInterfaceMetadata(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam InterfaceIdParam interfaceIdParam,
            @PathParam("version") @Pattern(regexp = SNAPSHOT_VERSION_OR_SHA_REGEX, message = SNAPSHOT_VERSION_OR_SHA_MESSAGE) String version
    ) {
        Response versionResponse = getInterfaceForVersion(namespace, interfaceIdParam, version);
        if (!WriteStampResponses.found(versionResponse)) {
            return versionResponse;
        }
        ResourceId resourceId = interfaceIdParam.toResourceId(resourceIdResolver);
        return MetadataResponses.metadata(
                resourceMetadata.getVersionMetadata(StampedFamily.INTERFACE, null, namespace, resourceId, version),
                writeStamps.getVersionStamps(StampedFamily.INTERFACE, null, namespace, resourceId, version));
    }

    @GET
    @Path("{namespace}/interfaces/{interfaceId}/metadata")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "Retrieve the metadata of an interface", description = MetadataResponses.METADATA_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response getInterfaceDocumentMetadata(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam InterfaceIdParam interfaceIdParam
    ) {
        Response exists = getInterfaceVersions(namespace, interfaceIdParam, false, true);
        if (!WriteStampResponses.found(exists)) {
            return exists;
        }
        return MetadataResponses.metadata(resourceMetadata.getDocumentMetadata(StampedFamily.INTERFACE, null, namespace,
                interfaceIdParam.toResourceId(resourceIdResolver)), WriteStamps.NONE);
    }

    @PATCH
    @Path("{namespace}/interfaces/{interfaceId}/metadata")
    @Consumes(MetadataResponses.MERGE_PATCH)
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "Patch the metadata of an interface", description = MetadataResponses.PATCH_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public Response patchInterfaceDocumentMetadata(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam InterfaceIdParam interfaceIdParam,
            String body
    ) {
        Response exists = getInterfaceVersions(namespace, interfaceIdParam, false, true);
        if (!WriteStampResponses.found(exists)) {
            return exists;
        }
        ResourceId resourceId = interfaceIdParam.toResourceId(resourceIdResolver);
        return MetadataResponses.patch(body,
                patch -> resourceMetadata.patchDocumentMetadata(StampedFamily.INTERFACE, null, namespace, resourceId, patch),
                () -> MetadataResponses.metadata(
                        resourceMetadata.getDocumentMetadata(StampedFamily.INTERFACE, null, namespace, resourceId),
                        WriteStamps.NONE));
    }

    @PATCH
    @Path("{namespace}/interfaces/{interfaceId}/versions/{version}/metadata")
    @Consumes(MetadataResponses.MERGE_PATCH)
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "Patch the metadata of an interface version", description = MetadataResponses.PATCH_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public Response patchInterfaceMetadata(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam InterfaceIdParam interfaceIdParam,
            @PathParam("version") @Pattern(regexp = VERSION_REGEX, message = VERSION_MESSAGE) String version,
            String body
    ) {
        Response versionResponse = getInterfaceForVersion(namespace, interfaceIdParam, version);
        if (!WriteStampResponses.found(versionResponse)) {
            return versionResponse;
        }
        ResourceId resourceId = interfaceIdParam.toResourceId(resourceIdResolver);
        return MetadataResponses.patch(body,
                patch -> resourceMetadata.patchVersionMetadata(StampedFamily.INTERFACE, null, namespace, resourceId, version, patch),
                () -> MetadataResponses.metadata(
                        resourceMetadata.getVersionMetadata(StampedFamily.INTERFACE, null, namespace, resourceId, version),
                        writeStamps.getVersionStamps(StampedFamily.INTERFACE, null, namespace, resourceId, version)));
    }

    @POST
    @Path("{namespace}/interfaces/{interfaceId}/versions/{version}")
    @Produces(MediaType.APPLICATION_JSON)
    @Consumes(MediaType.APPLICATION_JSON)
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public Response createInterfaceForVersion(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam InterfaceIdParam interfaceIdParam,
            @PathParam("version") @Pattern(regexp = VERSION_REGEX, message = VERSION_MESSAGE) String version,
            @Valid @NotNull(message = "Request must not be null") CreateInterfaceRequest createInterfaceRequest
    ) throws URISyntaxException {
        ResourceId resourceId = interfaceIdParam.toResourceId(resourceIdResolver);
        int interfaceId = resourceIdResolver.numericForWrite(resourceId);
        try {
            interfaceStore.createInterfaceForVersion(createInterfaceRequest, namespace, interfaceId, version);
            return Response.created(new URI("/api/calm/namespaces/" + namespace + "/interfaces/" + interfaceId + "/versions/" + version)).build();
        } catch (InterfaceVersionExistsException e) {
            logger.error("Interface Version [{}] already exists", version, e);
            return Response.status(Response.Status.CONFLICT).entity("Interface version already exists: " + STRICT_SANITIZATION_POLICY.sanitize(version)).build();
        } catch (InterfaceNotFoundException e) {
            logger.error("Invalid interface [{}] when retrieving interface versions", interfaceId, e);
            return invalidInterfaceResponse(interfaceId);
        } catch (NamespaceNotFoundException e) {
            logger.error("Invalid namespace [{}] when retrieving interface versions", namespace, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        } catch (JsonParseException e) {
            logger.error("Cannot parse interface JSON for interface [{}] in namespace [{}]", interfaceId, namespace, e);
            return invalidJsonResponse();
        }
    }

    @DELETE
    @Path("{namespace}/interfaces/{interfaceId}")
    @Produces(MediaType.APPLICATION_JSON)
    @PermissionsAllowed(CalmHubScopes.GLOBAL_ADMIN)
    public Response deleteInterface(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam InterfaceIdParam interfaceIdParam
    ) {
        ResourceId resourceId = interfaceIdParam.toResourceId(resourceIdResolver);
        int interfaceId = resourceIdResolver.numericForWrite(resourceId);
        try {
            interfaceStore.deleteInterface(namespace, interfaceId);
        } catch (NamespaceNotFoundException e) {
            logger.error("Invalid namespace [{}] when deleting interface", namespace, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        } catch (InterfaceNotFoundException e) {
            logger.error("Invalid interface [{}] when deleting interface", interfaceId, e);
            return invalidInterfaceResponse(interfaceId);
        }
        MappingCleanup.deleteMapping(mappingStore, logger, namespace, ResourceType.INTERFACE, interfaceId);
        return Response.noContent().build();
    }

    private Response invalidInterfaceResponse(int interfaceId) {
        return Response.status(Response.Status.NOT_FOUND).entity("Invalid interface provided: " + interfaceId).build();
    }

    private Response invalidInterfaceVersionResponse(int interfaceId, String version) {
        return Response.status(Response.Status.NOT_FOUND).entity("Interface Version not found. ID [" + interfaceId
                + "] Version [" + STRICT_SANITIZATION_POLICY.sanitize(version) + "]").build();
    }

    private Response invalidJsonResponse() {
        return Response.status(Response.Status.BAD_REQUEST)
                .entity("The provided JSON could not be parsed")
                .build();
    }
}
