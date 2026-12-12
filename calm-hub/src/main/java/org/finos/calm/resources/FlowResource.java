package org.finos.calm.resources;

import org.finos.calm.domain.metadata.CurrentVersions;
import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.namespaces.NamespaceResourceSummary;
import org.finos.calm.domain.WriteStamps;
import org.finos.calm.resources.params.FlowIdParam;
import org.finos.calm.services.ResourceIdResolver;

import io.quarkus.security.PermissionsAllowed;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.bson.json.JsonParseException;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.eclipse.microprofile.openapi.annotations.Operation;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import org.finos.calm.domain.ResourceVersion;
import org.finos.calm.domain.Flow;
import org.finos.calm.domain.ResourceType;
import org.finos.calm.domain.ValueWrapper;
import org.finos.calm.domain.exception.FlowNotFoundException;
import org.finos.calm.domain.exception.FlowVersionExistsException;
import org.finos.calm.domain.exception.FlowVersionNotFoundException;
import org.finos.calm.domain.exception.NamespaceNotFoundException;
import org.finos.calm.domain.flow.CreateFlowRequest;
import org.finos.calm.security.CalmHubScopes;
import org.finos.calm.services.CustomIdEnrichmentService;
import org.finos.calm.store.FlowStore;
import org.finos.calm.store.ResourceMappingStore;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.List;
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
public class FlowResource {

    @Inject
    ResourceIdResolver resourceIdResolver;

    @Inject
    WriteStampStore writeStamps;

    @Inject
    ResourceMetadataStore resourceMetadata;

    private final FlowStore store;
    private final CustomIdEnrichmentService customIds;
    private final ResourceMappingStore mappingStore;

    private final Logger logger = LoggerFactory.getLogger(FlowResource.class);

    @ConfigProperty(name = "allow.put.operations", defaultValue = "false")
    Boolean allowPutOperations;

    @Inject
    public FlowResource(FlowStore store, CustomIdEnrichmentService customIds, ResourceMappingStore mappingStore) {
        this.store = store;
        this.customIds = customIds;
        this.mappingStore = mappingStore;
    }

    @GET
    @Path("{namespace}/flows")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(
            summary = "Retrieve flows in a given namespace",
            description = "Flows stored in a given namespace"
                    + ArchivedItems.DESCRIPTION
    )
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response getFlowsForNamespace(
            @PathParam("namespace") @Pattern(regexp= NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @QueryParam("includeArchived") boolean includeArchived
    ) {
        try {
            return Response.ok(new ValueWrapper<>(customIds.enrich(namespace, ResourceType.FLOW,
                    ArchivedItems.visible(store.getFlowsForNamespace(namespace), NamespaceResourceSummary::getId, includeArchived,
                    () -> resourceMetadata.archivedDocumentIds(StampedFamily.FLOW, null, namespace))))).build();
        } catch (NamespaceNotFoundException e) {
            logger.error("Invalid namespace [{}] when retrieving flows", namespace, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        }
    }

    @POST
    @Path("{namespace}/flows")
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(
            summary = "Create flow for namespace",
            description = "Creates a flow for a given namespace with an allocated ID and version 1.0.0"
    )
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public Response createFlowForNamespace(
            @PathParam("namespace") @Pattern(regexp= NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @NotNull(message = "Request must not be null") CreateFlowRequest flowRequest
    ) throws URISyntaxException {
        try {
            Flow flowForNamespace = store.createFlowForNamespace(flowRequest, namespace, "1.0.0");
            return flowWithLocationResponse(flowForNamespace);
        } catch (NamespaceNotFoundException e) {
            logger.error("Invalid namespace [{}] when creating flow", namespace, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        } catch (JsonParseException e) {
            logger.error("Cannot parse Flow JSON for namespace [{}]. Flow JSON : [{}]", namespace, STRICT_SANITIZATION_POLICY.sanitize(flowRequest.getFlowJson()), e);
            return invalidFlowJsonResponse(namespace);
        }
    }

    @GET
    @Path("{namespace}/flows/{flowId}")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(
            summary = "Retrieve the latest flow version",
            description = "Fetch the latest version of the flow by flowId. An archived version is passed over, unless the flow has no other"
    )
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response getLatestFlow(
            @PathParam("namespace") @Pattern(regexp= NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam FlowIdParam flowIdParam
    ) {
        ResourceId resourceId = flowIdParam.toResourceId(resourceIdResolver);

        try {
            List<String> versions = store.getFlowVersions(namespace, resourceId);
            String lastVersion = ResourceVersion.latestRelease(CurrentVersions.of(versions,
                    resourceMetadata.hiddenVersions(StampedFamily.FLOW, null, namespace, resourceId)));
            return getFlowInternal(namespace, resourceId, lastVersion, flowIdParam.rawId());
        } catch (NamespaceNotFoundException e) {
            logger.error("Invalid namespace [{}] when getting the latest flow version", namespace, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        } catch (FlowNotFoundException e) {
            logger.error("Invalid flow [{}] when getting the latest flow version",
                    STRICT_SANITIZATION_POLICY.sanitize(flowIdParam.rawId()), e);
            return invalidFlowResponse(flowIdParam.rawId());
        }
    }


    @GET
    @Path("{namespace}/flows/{flowId}/versions")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(
            summary = "Retrieve a list of versions for a given flow",
            description = "Flow versions are not opinionated, outside of the first version created"
                    + ArchivedItems.DESCRIPTION
    )
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response getFlowVersions(
            @PathParam("namespace") @Pattern(regexp= NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam FlowIdParam flowIdParam,
            @QueryParam("detail") boolean detail,
            @QueryParam("includeArchived") boolean includeArchived
    ) {
        ResourceId resourceId = flowIdParam.toResourceId(resourceIdResolver);
        int flowId = resourceIdResolver.numericForWrite(resourceId);
        Flow flow = new Flow.FlowBuilder()
                .setNamespace(namespace)
                .setId(flowId)
                .build();

        try {
            return Response.ok(WriteStampResponses.versions(ArchivedItems.visibleVersions(
                    store.getFlowVersions(namespace, resourceId), includeArchived,
                    () -> resourceMetadata.hiddenVersions(StampedFamily.FLOW, null, namespace, resourceId)), detail,
                    () -> writeStamps.getVersionStamps(StampedFamily.FLOW, null, namespace, resourceId))).build();
        } catch (NamespaceNotFoundException e) {
            logger.error("Invalid namespace [{}] when getting versions of flow", flow, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        } catch (FlowNotFoundException e) {
            logger.error("Invalid flow [{}] when getting versions of flow", flow, e);
            return invalidFlowResponse(flowId);
        }
    }

    @GET
    @Path("{namespace}/flows/{flowId}/versions/{version}")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(
            summary = "Retrieve a specific flow at a given version",
            description = "Retrieve flows at a specific version"
    )
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response getFlow(
            @PathParam("namespace") @Pattern(regexp= NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam FlowIdParam flowIdParam,
            @PathParam("version") @Pattern(regexp = SNAPSHOT_VERSION_OR_SHA_REGEX, message = SNAPSHOT_VERSION_OR_SHA_MESSAGE) String version
    ) {
        ResourceId resourceId = flowIdParam.toResourceId(resourceIdResolver);
        return getFlowInternal(namespace, resourceId, version, flowIdParam.rawId());
    }

    @GET
    @Path("{namespace}/flows/{flowId}/versions/{version}/metadata")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "Retrieve the Hub metadata of a flow version", description = WriteStampResponses.METADATA_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response getFlowMetadata(
            @PathParam("namespace") @Pattern(regexp= NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam FlowIdParam flowIdParam,
            @PathParam("version") @Pattern(regexp = SNAPSHOT_VERSION_OR_SHA_REGEX, message = SNAPSHOT_VERSION_OR_SHA_MESSAGE) String version
    ) {
        Response versionResponse = getFlow(namespace, flowIdParam, version);
        if (!WriteStampResponses.found(versionResponse)) {
            return versionResponse;
        }
        ResourceId resourceId = flowIdParam.toResourceId(resourceIdResolver);
        return MetadataResponses.metadata(
                resourceMetadata.getVersionMetadata(StampedFamily.FLOW, null, namespace, resourceId, version),
                writeStamps.getVersionStamps(StampedFamily.FLOW, null, namespace, resourceId, version));
    }

    @GET
    @Path("{namespace}/flows/{flowId}/metadata")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "Retrieve the metadata of a flow", description = MetadataResponses.METADATA_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response getFlowDocumentMetadata(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam FlowIdParam flowIdParam
    ) {
        Response exists = getFlowVersions(namespace, flowIdParam, false, true);
        if (!WriteStampResponses.found(exists)) {
            return exists;
        }
        return MetadataResponses.metadata(resourceMetadata.getDocumentMetadata(StampedFamily.FLOW, null, namespace,
                flowIdParam.toResourceId(resourceIdResolver)), WriteStamps.NONE);
    }

    @PATCH
    @Path("{namespace}/flows/{flowId}/metadata")
    @Consumes(MetadataResponses.MERGE_PATCH)
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "Patch the metadata of a flow", description = MetadataResponses.PATCH_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public Response patchFlowDocumentMetadata(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam FlowIdParam flowIdParam,
            String body
    ) {
        Response exists = getFlowVersions(namespace, flowIdParam, false, true);
        if (!WriteStampResponses.found(exists)) {
            return exists;
        }
        ResourceId resourceId = flowIdParam.toResourceId(resourceIdResolver);
        return MetadataResponses.patch(body,
                patch -> resourceMetadata.patchDocumentMetadata(StampedFamily.FLOW, null, namespace, resourceId, patch),
                () -> MetadataResponses.metadata(
                        resourceMetadata.getDocumentMetadata(StampedFamily.FLOW, null, namespace, resourceId),
                        WriteStamps.NONE));
    }

    @PATCH
    @Path("{namespace}/flows/{flowId}/versions/{version}/metadata")
    @Consumes(MetadataResponses.MERGE_PATCH)
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "Patch the metadata of a flow version", description = MetadataResponses.PATCH_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public Response patchFlowMetadata(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam FlowIdParam flowIdParam,
            @PathParam("version") @Pattern(regexp = VERSION_REGEX, message = VERSION_MESSAGE) String version,
            String body
    ) {
        Response versionResponse = getFlow(namespace, flowIdParam, version);
        if (!WriteStampResponses.found(versionResponse)) {
            return versionResponse;
        }
        ResourceId resourceId = flowIdParam.toResourceId(resourceIdResolver);
        return MetadataResponses.patch(body,
                patch -> resourceMetadata.patchVersionMetadata(StampedFamily.FLOW, null, namespace, resourceId, version, patch),
                () -> MetadataResponses.metadata(
                        resourceMetadata.getVersionMetadata(StampedFamily.FLOW, null, namespace, resourceId, version),
                        writeStamps.getVersionStamps(StampedFamily.FLOW, null, namespace, resourceId, version)));
    }

    private Response getFlowInternal(String namespace, ResourceId resourceId, String version, String rawId) {
        try {
            return WriteStampResponses.withLastModified(Response.ok(store.getFlowForVersion(namespace, resourceId, version)),
                    writeStamps.getCachedVersionStamps(StampedFamily.FLOW, null, namespace, resourceId, version)).build();
        } catch (NamespaceNotFoundException e) {
            logger.error("Invalid namespace [{}] when getting a flow", namespace, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        } catch (FlowNotFoundException e) {
            logger.error("Invalid flow [{}] when getting a flow", STRICT_SANITIZATION_POLICY.sanitize(rawId), e);
            return invalidFlowResponse(rawId);
        } catch (FlowVersionNotFoundException e) {
            logger.error("Invalid version [{}] when getting a flow", version, e);
            return invalidVersionResponse(version);
        }
    }

    @POST
    @Path("{namespace}/flows/{flowId}/versions/{version}")
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    @PermissionsAllowed(CalmHubScopes.WRITE)
    @Operation(
            summary = "Create a new version of an existing flow",
            description = "Stores a new version of the flow under the supplied {version}. The request body is an envelope containing `name`, optional `description`, and the inner `flowJson` document; only the inner document is persisted as the version contents."
    )
    public Response createVersionedFlow(
            @PathParam("namespace") @Pattern(regexp= NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam FlowIdParam flowIdParam,
            @PathParam("version") @Pattern(regexp = VERSION_REGEX, message = VERSION_MESSAGE) String version,
            @Valid @NotNull(message = "Request must not be null") CreateFlowRequest flowRequest
    ) throws URISyntaxException {
        ResourceId resourceId = flowIdParam.toResourceId(resourceIdResolver);
        int flowId = resourceIdResolver.numericForWrite(resourceId);
        Flow flow = new Flow.FlowBuilder()
                .setNamespace(namespace)
                .setId(flowId)
                .setVersion(version)
                .setName(flowRequest.getName())
                .setDescription(flowRequest.getDescription())
                .setFlow(flowRequest.getFlowJson())
                .build();

        try {
            store.createFlowForVersion(flow);
            return flowWithLocationResponse(flow);
        } catch (FlowVersionExistsException e) {
            logger.error("Flow version already exists [{}] when trying to create new flow", flow, e);
            return Response.status(Response.Status.CONFLICT).entity("Version already exists: " + version).build();
        } catch (FlowNotFoundException e) {
            logger.error("Invalid flow [{}] when getting a flow", flow, e);
            return invalidFlowResponse(flowId);
        } catch (NamespaceNotFoundException e) {
            logger.error("Invalid namespace [{}] when getting a flow", flow, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        }
    }

    @PUT
    @Path("{namespace}/flows/{flowId}/versions/{version}")
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(
            summary = "Updates a Flow (if available)",
            description = "In mutable version stores flow updates are supported by this endpoint, operation unavailable returned in repositories without configuration specified. The request body uses the same envelope as POST."
    )
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public Response updateVersionedFlow(
            @PathParam("namespace") @Pattern(regexp= NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam FlowIdParam flowIdParam,
            @PathParam("version") @Pattern(regexp = VERSION_REGEX, message = VERSION_MESSAGE)  String version,
            @Valid @NotNull(message = "Request must not be null") CreateFlowRequest flowRequest
    ) throws URISyntaxException {
        ResourceId resourceId = flowIdParam.toResourceId(resourceIdResolver);
        int flowId = resourceIdResolver.numericForWrite(resourceId);
        Flow flow = new Flow.FlowBuilder()
                .setNamespace(namespace)
                .setId(flowId)
                .setVersion(version)
                .setName(flowRequest.getName())
                .setDescription(flowRequest.getDescription())
                .setFlow(flowRequest.getFlowJson())
                .build();

        if (!allowPutOperations) {
            return Response.status(Response.Status.FORBIDDEN).entity("This Calm Hub does not support PUT operations").build();
        }

        try {
            store.updateFlowForVersion(flow);
            return flowWithLocationResponse(flow);
        } catch (NamespaceNotFoundException e) {
            logger.error("Invalid namespace [{}] when trying to put flow", flow, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        } catch (FlowNotFoundException e) {
            logger.error("Invalid flow [{}] when trying to put flow", flow, e);
            return invalidFlowResponse(flowId);
        }
    }

    @DELETE
    @Path("{namespace}/flows/{flowId}")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(
            summary = "Delete a flow",
            description = "Deletes a flow and all of its versions from the given namespace. Requires global admin privilege."
    )
    @PermissionsAllowed(CalmHubScopes.GLOBAL_ADMIN)
    public Response deleteFlow(
            @PathParam("namespace") @Pattern(regexp= NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @Valid @BeanParam FlowIdParam flowIdParam
    ) {
        ResourceId resourceId = flowIdParam.toResourceId(resourceIdResolver);
        int flowId = resourceIdResolver.numericForWrite(resourceId);
        try {
            store.deleteFlow(namespace, flowId);
        } catch (NamespaceNotFoundException e) {
            logger.error("Invalid namespace [{}] when deleting flow", namespace, e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        } catch (FlowNotFoundException e) {
            logger.error("Invalid flow [{}] when deleting flow", flowId, e);
            return invalidFlowResponse(flowId);
        }
        MappingCleanup.deleteMapping(mappingStore, logger, namespace, ResourceType.FLOW, flowId);
        return Response.noContent().build();
    }

    private Response flowWithLocationResponse(Flow flow) throws URISyntaxException {
        return Response.created(new URI("/api/calm/namespaces/" + flow.getNamespace() + "/flows/" + flow.getId() + "/versions/" + flow.getDotVersion())).build();
    }

    private Response invalidFlowJsonResponse(String flowJson) {
        return Response.status(Response.Status.BAD_REQUEST).entity("The flow JSON could not be parsed: " + flowJson).build();
    }

    private Response invalidFlowResponse(int flowId) {
        return invalidFlowResponse(String.valueOf(flowId));
    }

    private Response invalidFlowResponse(String flowId) {
        return Response.status(Response.Status.NOT_FOUND)
                .entity("Invalid flow provided: " + STRICT_SANITIZATION_POLICY.sanitize(flowId)).build();
    }

    private Response invalidVersionResponse(String version) {
        return Response.status(Response.Status.NOT_FOUND).entity("Invalid version provided: " + version).build();
    }
}
