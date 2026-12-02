package org.finos.calm.resources;

import org.finos.calm.resources.params.ConfigIdParam;
import org.finos.calm.resources.params.ControlIdParam;
import org.finos.calm.services.ResourceIdResolver;
import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.controls.ControlConfigDetail;
import org.finos.calm.domain.WriteStamps;

import io.quarkus.security.Authenticated;
import io.quarkus.security.PermissionsAllowed;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.bson.json.JsonParseException;
import org.eclipse.microprofile.openapi.annotations.Operation;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import org.finos.calm.domain.ValueWrapper;
import org.finos.calm.domain.controls.ControlDetail;
import org.finos.calm.domain.controls.CreateControlConfiguration;
import org.finos.calm.domain.controls.CreateControlRequirement;
import org.finos.calm.domain.exception.*;
import org.finos.calm.security.CalmHubScopes;
import org.finos.calm.store.ControlStore;
import org.finos.calm.store.ResourceMetadataStore;
import org.finos.calm.store.WriteStampStore;
import org.finos.calm.store.util.ControlConfigurationNamespace;
import org.finos.calm.store.util.StampedFamily;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.net.URI;

import static org.finos.calm.resources.ResourceValidationConstants.*;

/**
 * REST resource for managing controls within domains.
 */
@Tag(name = "Storage API", description = "String-ID based CALM storage endpoints (numeric in MongoDB/standalone, composite in GitHub mode)")
@Path("/api/calm/domains")
@Authenticated
public class ControlResource {

    @Inject
    ResourceIdResolver resourceIdResolver;

    @Inject
    WriteStampStore writeStamps;

    @Inject
    ResourceMetadataStore resourceMetadata;

    private final ControlStore store;

    private final Logger logger = LoggerFactory.getLogger(ControlResource.class);

    @Inject
    public ControlResource(ControlStore store) {
        this.store = store;
    }

    @GET
    @Produces(MediaType.APPLICATION_JSON)
    @Path("{domain}/controls")
    @Operation(
            summary = "Retrieve controls for a given domain",
            description = "Controls stored in a given domain"
                    + ArchivedItems.DESCRIPTION
    )
    @PermissionsAllowed(CalmHubScopes.DOMAIN_READ)
    public Response getControlsForDomain(
            @PathParam("domain")
            @Pattern(regexp = DOMAIN_REGEX, message = DOMAIN_MESSAGE)
            String domain,
            @QueryParam("includeArchived") boolean includeArchived) {
        try {
            return Response.ok(new ValueWrapper<>(ArchivedItems.visible(store.getControlsForDomain(domain), ControlDetail::getId, includeArchived,
                    () -> resourceMetadata.archivedDocumentIds(StampedFamily.CONTROL_REQUIREMENT, null, domain)))).build();
        } catch (DomainNotFoundException domainNotFoundException) {
            logger.error("Invalid domain [{}] when retrieving controls", domain, domainNotFoundException);
            return invalidDomainResponse(domain);
        }
    }

    @POST
    @Produces(MediaType.APPLICATION_JSON)
    @Consumes(MediaType.APPLICATION_JSON)
    @Path("{domain}/controls")
    @Operation(
            summary = "Create a control requirement for a given domain",
            description = "Creates a new control requirement within the specified domain"
    )
    @PermissionsAllowed(CalmHubScopes.DOMAIN_WRITE)
    public Response createControlForDomain(
            @PathParam("domain")
            @Pattern(regexp = DOMAIN_REGEX, message = DOMAIN_MESSAGE)
            String domain,
            @Valid @NotNull(message = "Request must not be null") CreateControlRequirement createControlRequirement) {
        try {
            ControlDetail controlDetail = store.createControlRequirement(createControlRequirement, domain);
            return Response.created(URI.create("/api/calm/domains/" + domain + "/controls/" + controlDetail.getId())).entity(controlDetail).build();
        } catch (DomainNotFoundException domainNotFoundException) {
            logger.error("Invalid domain [{}] when creating control", domain, domainNotFoundException);
            return invalidDomainResponse(domain);
        }
    }

    @GET
    @Produces(MediaType.APPLICATION_JSON)
    @Path("{domain}/controls/{controlId}/requirement/versions")
    @Operation(
            summary = "Retrieve requirement versions for a control",
            description = "Returns the list of versions for a control requirement"
                    + ArchivedItems.DESCRIPTION
    )
    @PermissionsAllowed(CalmHubScopes.DOMAIN_READ)
    public Response getRequirementVersions(
            @PathParam("domain")
            @Pattern(regexp = DOMAIN_REGEX, message = DOMAIN_MESSAGE)
            String domain,
            @Valid @BeanParam ControlIdParam controlIdParam,
            @QueryParam("detail") boolean detail,
            @QueryParam("includeArchived") boolean includeArchived) {
        ResourceId resourceId = controlIdParam.toResourceId(resourceIdResolver);
        int controlId = resourceIdResolver.numericForWrite(resourceId);
        try {
            return Response.ok(WriteStampResponses.versions(ArchivedItems.visibleVersions(store.getRequirementVersions(domain, resourceId),
                    includeArchived, () -> resourceMetadata.hiddenVersions(StampedFamily.CONTROL_REQUIREMENT, null, domain,
                            resourceId)), detail,
                    () -> writeStamps.getVersionStamps(StampedFamily.CONTROL_REQUIREMENT, null, domain, resourceId))).build();
        } catch (DomainNotFoundException e) {
            logger.error("Invalid domain [{}] when retrieving requirement versions", domain, e);
            return invalidDomainResponse(domain);
        } catch (ControlNotFoundException e) {
            logger.error("Control [{}] not found in domain [{}]", controlId, domain, e);
            return invalidControlResponse(controlId);
        }
    }

    @GET
    @Produces(MediaType.APPLICATION_JSON)
    @Path("{domain}/controls/{controlId}/requirement/versions/{version}")
    @Operation(
            summary = "Retrieve requirement at a specific version",
            description = "Returns the requirement JSON for a control at a given version"
    )
    @PermissionsAllowed(CalmHubScopes.DOMAIN_READ)
    public Response getRequirementForVersion(
            @PathParam("domain")
            @Pattern(regexp = DOMAIN_REGEX, message = DOMAIN_MESSAGE)
            String domain,
            @Valid @BeanParam ControlIdParam controlIdParam,
            @PathParam("version")
            @Pattern(regexp = VERSION_OR_SHA_REGEX, message = VERSION_OR_SHA_MESSAGE)
            String version) {
        ResourceId resourceId = controlIdParam.toResourceId(resourceIdResolver);
        int controlId = resourceIdResolver.numericForWrite(resourceId);
        try {
            return WriteStampResponses.withLastModified(Response.ok(store.getRequirementForVersion(domain, resourceId, version)),
                    writeStamps.getCachedVersionStamps(StampedFamily.CONTROL_REQUIREMENT, null, domain, resourceId, version)).build();
        } catch (DomainNotFoundException e) {
            logger.error("Invalid domain [{}] when retrieving requirement version", domain, e);
            return invalidDomainResponse(domain);
        } catch (ControlNotFoundException e) {
            logger.error("Control [{}] not found in domain [{}]", controlId, domain, e);
            return invalidControlResponse(controlId);
        } catch (ControlRequirementVersionNotFoundException e) {
            logger.error("Requirement version [{}] not found for control [{}]", version, controlId, e);
            return invalidVersionResponse(version);
        }
    }

    @GET
    @Produces(MediaType.APPLICATION_JSON)
    @Path("{domain}/controls/{controlId}/requirement/versions/{version}/metadata")
    @Operation(summary = "Retrieve the Hub metadata of a requirement version", description = WriteStampResponses.METADATA_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.DOMAIN_READ)
    public Response getRequirementMetadata(
            @PathParam("domain")
            @Pattern(regexp = DOMAIN_REGEX, message = DOMAIN_MESSAGE)
            String domain,
            @Valid @BeanParam ControlIdParam controlIdParam,
            @PathParam("version")
            @Pattern(regexp = VERSION_OR_SHA_REGEX, message = VERSION_OR_SHA_MESSAGE)
            String version) {
        Response versionResponse = getRequirementForVersion(domain, controlIdParam, version);
        if (!WriteStampResponses.found(versionResponse)) {
            return versionResponse;
        }
        ResourceId resourceId = controlIdParam.toResourceId(resourceIdResolver);
        return MetadataResponses.metadata(
                resourceMetadata.getVersionMetadata(StampedFamily.CONTROL_REQUIREMENT, null, domain, resourceId, version),
                writeStamps.getVersionStamps(StampedFamily.CONTROL_REQUIREMENT, null, domain, resourceId, version));
    }

    @GET
    @Path("{domain}/controls/{controlId}/requirement/metadata")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "Retrieve the metadata of a control requirement", description = MetadataResponses.METADATA_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.DOMAIN_READ)
    public Response getRequirementDocumentMetadata(
            @PathParam("domain") @Pattern(regexp = DOMAIN_REGEX, message = DOMAIN_MESSAGE) String domain,
            @Valid @BeanParam ControlIdParam controlIdParam
    ) {
        Response exists = getRequirementVersions(domain, controlIdParam, false, true);
        if (!WriteStampResponses.found(exists)) {
            return exists;
        }
        return MetadataResponses.metadata(resourceMetadata.getDocumentMetadata(StampedFamily.CONTROL_REQUIREMENT, null, domain,
                controlIdParam.toResourceId(resourceIdResolver)), WriteStamps.NONE);
    }

    @PATCH
    @Path("{domain}/controls/{controlId}/requirement/metadata")
    @Consumes(MetadataResponses.MERGE_PATCH)
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "Patch the metadata of a control requirement", description = MetadataResponses.PATCH_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.DOMAIN_WRITE)
    public Response patchRequirementDocumentMetadata(
            @PathParam("domain") @Pattern(regexp = DOMAIN_REGEX, message = DOMAIN_MESSAGE) String domain,
            @Valid @BeanParam ControlIdParam controlIdParam,
            String body
    ) {
        Response exists = getRequirementVersions(domain, controlIdParam, false, true);
        if (!WriteStampResponses.found(exists)) {
            return exists;
        }
        ResourceId resourceId = controlIdParam.toResourceId(resourceIdResolver);
        return MetadataResponses.patch(body,
                patch -> resourceMetadata.patchDocumentMetadata(StampedFamily.CONTROL_REQUIREMENT, null, domain, resourceId, patch),
                () -> MetadataResponses.metadata(
                        resourceMetadata.getDocumentMetadata(StampedFamily.CONTROL_REQUIREMENT, null, domain, resourceId),
                        WriteStamps.NONE));
    }

    @PATCH
    @Path("{domain}/controls/{controlId}/requirement/versions/{version}/metadata")
    @Consumes(MetadataResponses.MERGE_PATCH)
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "Patch the metadata of a control requirement version", description = MetadataResponses.PATCH_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.DOMAIN_WRITE)
    public Response patchRequirementMetadata(
            @PathParam("domain") @Pattern(regexp = DOMAIN_REGEX, message = DOMAIN_MESSAGE) String domain,
            @Valid @BeanParam ControlIdParam controlIdParam,
            @PathParam("version") @Pattern(regexp = VERSION_REGEX, message = VERSION_MESSAGE) String version,
            String body
    ) {
        Response versionResponse = getRequirementForVersion(domain, controlIdParam, version);
        if (!WriteStampResponses.found(versionResponse)) {
            return versionResponse;
        }
        ResourceId resourceId = controlIdParam.toResourceId(resourceIdResolver);
        String versionKey = version;
        return MetadataResponses.patch(body,
                patch -> resourceMetadata.patchVersionMetadata(StampedFamily.CONTROL_REQUIREMENT, null, domain, resourceId, versionKey, patch),
                () -> MetadataResponses.metadata(
                        resourceMetadata.getVersionMetadata(StampedFamily.CONTROL_REQUIREMENT, null, domain, resourceId, versionKey),
                        writeStamps.getVersionStamps(StampedFamily.CONTROL_REQUIREMENT, null, domain, resourceId, versionKey)));
    }

    @POST
    @Produces(MediaType.APPLICATION_JSON)
    @Consumes(MediaType.APPLICATION_JSON)
    @Path("{domain}/controls/{controlId}/requirement/versions/{version}")
    @Operation(
            summary = "Create a new requirement version for a control",
            description = "Creates a new version of the requirement for an existing control. The request body is an envelope containing the wrapper-level `name`, `description`, and inner `requirementJson` document; only the inner document is persisted as the version contents, and the wrapper-level name/description used by the control listing endpoint are taken directly from the envelope fields."
    )
    @PermissionsAllowed(CalmHubScopes.DOMAIN_WRITE)
    public Response createRequirementForVersion(
            @PathParam("domain")
            @Pattern(regexp = DOMAIN_REGEX, message = DOMAIN_MESSAGE)
            String domain,
            @Valid @BeanParam ControlIdParam controlIdParam,
            @PathParam("version")
            @Pattern(regexp = VERSION_REGEX, message = VERSION_MESSAGE)
            String version,
            @Valid @NotNull(message = "Request must not be null") CreateControlRequirement createControlRequirement) {
        ResourceId resourceId = controlIdParam.toResourceId(resourceIdResolver);
        int controlId = resourceIdResolver.numericForWrite(resourceId);
        try {
            store.createRequirementForVersion(domain, controlId, version, createControlRequirement);
            return Response.created(URI.create("/api/calm/domains/" + domain + "/controls/" + controlId + "/requirement/versions/" + version)).build();
        } catch (DomainNotFoundException e) {
            logger.error("Invalid domain [{}] when creating requirement version", domain, e);
            return invalidDomainResponse(domain);
        } catch (ControlNotFoundException e) {
            logger.error("Control [{}] not found in domain [{}]", controlId, domain, e);
            return invalidControlResponse(controlId);
        } catch (ControlRequirementVersionExistsException e) {
            logger.error("Requirement version [{}] already exists for control [{}]", version, controlId, e);
            return Response.status(Response.Status.CONFLICT).entity("Version already exists: " + STRICT_SANITIZATION_POLICY.sanitize(version)).build();
        } catch (JsonParseException e) {
            logger.error("Cannot parse requirement JSON for control [{}] in domain [{}]", controlId, domain, e);
            return invalidJsonResponse();
        }
    }

    @GET
    @Produces(MediaType.APPLICATION_JSON)
    @Path("{domain}/controls/{controlId}/configurations")
    @Operation(
            summary = "Retrieve configurations for a control",
            description = "Returns the list of configurations (id, name, title) for a given control"
                    + ArchivedItems.DESCRIPTION
    )
    @PermissionsAllowed(CalmHubScopes.DOMAIN_READ)
    public Response getConfigurationsForControl(
            @PathParam("domain")
            @Pattern(regexp = DOMAIN_REGEX, message = DOMAIN_MESSAGE)
            String domain,
            @Valid @BeanParam ControlIdParam controlIdParam,
            @QueryParam("includeArchived") boolean includeArchived) {
        ResourceId resourceId = controlIdParam.toResourceId(resourceIdResolver);
        try {
            return Response.ok(new ValueWrapper<>(ArchivedItems.visible(store.getConfigurationDetailsForControl(domain, resourceId),
                    ControlConfigDetail::getId, includeArchived, () -> resourceMetadata.archivedDocumentIds(
                            StampedFamily.CONTROL_CONFIGURATION, null, configurationNamespace(domain, resourceId))))).build();
        } catch (DomainNotFoundException e) {
            logger.error("Invalid domain [{}] when retrieving configurations", domain, e);
            return invalidDomainResponse(domain);
        } catch (ControlNotFoundException e) {
            logger.error("Control [{}] not found in domain [{}]", STRICT_SANITIZATION_POLICY.sanitize(controlIdParam.rawId()), domain, e);
            return invalidControlResponse(controlIdParam.rawId());
        }
    }

    @POST
    @Produces(MediaType.APPLICATION_JSON)
    @Consumes(MediaType.APPLICATION_JSON)
    @Path("{domain}/controls/{controlId}/configurations")
    @Operation(
            summary = "Create a new configuration for a control",
            description = "Creates a new configuration within the specified control with an initial version 1.0.0"
    )
    @PermissionsAllowed(CalmHubScopes.DOMAIN_WRITE)
    public Response createControlConfiguration(
            @PathParam("domain")
            @Pattern(regexp = DOMAIN_REGEX, message = DOMAIN_MESSAGE)
            String domain,
            @Valid @BeanParam ControlIdParam controlIdParam,
            @Valid @NotNull(message = "Request must not be null") CreateControlConfiguration createControlConfiguration) {
        ResourceId resourceId = controlIdParam.toResourceId(resourceIdResolver);
        int controlId = resourceIdResolver.numericForWrite(resourceId);
        try {
            int configurationId = store.createControlConfiguration(createControlConfiguration, domain, controlId);
            return Response.created(URI.create("/api/calm/domains/" + domain + "/controls/" + controlId + "/configurations/" + configurationId)).build();
        } catch (DomainNotFoundException e) {
            logger.error("Invalid domain [{}] when creating configuration", domain, e);
            return invalidDomainResponse(domain);
        } catch (ControlNotFoundException e) {
            logger.error("Control [{}] not found in domain [{}]", controlId, domain, e);
            return invalidControlResponse(controlId);
        }
    }

    @GET
    @Produces(MediaType.APPLICATION_JSON)
    @Path("{domain}/controls/{controlId}/configurations/{configId}/versions")
    @Operation(
            summary = "Retrieve versions for a control configuration",
            description = "Returns the list of versions for a specific control configuration"
                    + ArchivedItems.DESCRIPTION
    )
    @PermissionsAllowed(CalmHubScopes.DOMAIN_READ)
    public Response getConfigurationVersions(
            @PathParam("domain")
            @Pattern(regexp = DOMAIN_REGEX, message = DOMAIN_MESSAGE)
            String domain,
            @Valid @BeanParam ControlIdParam controlIdParam,
            @Valid @BeanParam ConfigIdParam configIdParam,
            @QueryParam("detail") boolean detail,
            @QueryParam("includeArchived") boolean includeArchived) {
        ResourceId controlResourceId = controlIdParam.toResourceId(resourceIdResolver);
        ResourceId configResourceId = configIdParam.toResourceId(resourceIdResolver);
        try {
            return Response.ok(WriteStampResponses.versions(
                    ArchivedItems.visibleVersions(store.getConfigurationVersions(domain, controlResourceId, configResourceId),
                            includeArchived, () -> resourceMetadata.hiddenVersions(StampedFamily.CONTROL_CONFIGURATION, null,
                                    configurationNamespace(domain, controlResourceId), configResourceId)), detail,
                    () -> writeStamps.getVersionStamps(StampedFamily.CONTROL_CONFIGURATION, null,
                            configurationNamespace(domain, controlResourceId), configResourceId))).build();
        } catch (DomainNotFoundException e) {
            logger.error("Invalid domain [{}] when retrieving configuration versions", domain, e);
            return invalidDomainResponse(domain);
        } catch (ControlNotFoundException e) {
            logger.error("Control [{}] not found in domain [{}]", STRICT_SANITIZATION_POLICY.sanitize(controlIdParam.rawId()), domain, e);
            return invalidControlResponse(controlIdParam.rawId());
        } catch (ControlConfigurationNotFoundException e) {
            logger.error("Configuration [{}] not found for control [{}]", STRICT_SANITIZATION_POLICY.sanitize(configIdParam.rawId()),
                    STRICT_SANITIZATION_POLICY.sanitize(controlIdParam.rawId()), e);
            return invalidConfigurationResponse(configIdParam.rawId());
        }
    }

    @GET
    @Produces(MediaType.APPLICATION_JSON)
    @Path("{domain}/controls/{controlId}/configurations/{configId}/versions/{version}")
    @Operation(
            summary = "Retrieve a specific configuration version",
            description = "Returns the configuration JSON at a specific version"
    )
    @PermissionsAllowed(CalmHubScopes.DOMAIN_READ)
    public Response getConfigurationForVersion(
            @PathParam("domain")
            @Pattern(regexp = DOMAIN_REGEX, message = DOMAIN_MESSAGE)
            String domain,
            @Valid @BeanParam ControlIdParam controlIdParam,
            @Valid @BeanParam ConfigIdParam configIdParam,
            @PathParam("version")
            @Pattern(regexp = VERSION_REGEX, message = VERSION_MESSAGE)
            String version) {
        ResourceId controlResourceId = controlIdParam.toResourceId(resourceIdResolver);
        ResourceId configResourceId = configIdParam.toResourceId(resourceIdResolver);
        try {
            return WriteStampResponses.withLastModified(
                    Response.ok(store.getConfigurationForVersion(domain, controlResourceId, configResourceId, version)),
                    writeStamps.getCachedVersionStamps(StampedFamily.CONTROL_CONFIGURATION, null,
                            configurationNamespace(domain, controlResourceId), configResourceId, version)).build();
        } catch (DomainNotFoundException e) {
            logger.error("Invalid domain [{}] when retrieving configuration version", domain, e);
            return invalidDomainResponse(domain);
        } catch (ControlNotFoundException e) {
            logger.error("Control [{}] not found in domain [{}]", STRICT_SANITIZATION_POLICY.sanitize(controlIdParam.rawId()), domain, e);
            return invalidControlResponse(controlIdParam.rawId());
        } catch (ControlConfigurationNotFoundException e) {
            logger.error("Configuration [{}] not found for control [{}]", STRICT_SANITIZATION_POLICY.sanitize(configIdParam.rawId()),
                    STRICT_SANITIZATION_POLICY.sanitize(controlIdParam.rawId()), e);
            return invalidConfigurationResponse(configIdParam.rawId());
        } catch (ControlConfigurationVersionNotFoundException e) {
            logger.error("Configuration version [{}] not found for config [{}]", version,
                    STRICT_SANITIZATION_POLICY.sanitize(configIdParam.rawId()), e);
            return invalidVersionResponse(version);
        }
    }

    @GET
    @Produces(MediaType.APPLICATION_JSON)
    @Path("{domain}/controls/{controlId}/configurations/{configId}/versions/{version}/metadata")
    @Operation(summary = "Retrieve the Hub metadata of a configuration version", description = WriteStampResponses.METADATA_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.DOMAIN_READ)
    public Response getConfigurationMetadata(
            @PathParam("domain")
            @Pattern(regexp = DOMAIN_REGEX, message = DOMAIN_MESSAGE)
            String domain,
            @Valid @BeanParam ControlIdParam controlIdParam,
            @Valid @BeanParam ConfigIdParam configIdParam,
            @PathParam("version")
            @Pattern(regexp = VERSION_REGEX, message = VERSION_MESSAGE)
            String version) {
        Response versionResponse = getConfigurationForVersion(domain, controlIdParam, configIdParam, version);
        if (!WriteStampResponses.found(versionResponse)) {
            return versionResponse;
        }
        ResourceId controlResourceId = controlIdParam.toResourceId(resourceIdResolver);
        String configurationNamespace = configurationNamespace(domain, controlResourceId);
        ResourceId resourceId = configIdParam.toResourceId(resourceIdResolver);
        return MetadataResponses.metadata(
                resourceMetadata.getVersionMetadata(StampedFamily.CONTROL_CONFIGURATION, null, configurationNamespace,
                        resourceId, version),
                writeStamps.getVersionStamps(StampedFamily.CONTROL_CONFIGURATION, null, configurationNamespace,
                        resourceId, version));
    }

    @GET
    @Path("{domain}/controls/{controlId}/configurations/{configId}/metadata")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "Retrieve the metadata of a control configuration", description = MetadataResponses.METADATA_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.DOMAIN_READ)
    public Response getConfigurationDocumentMetadata(
            @PathParam("domain") @Pattern(regexp = DOMAIN_REGEX, message = DOMAIN_MESSAGE) String domain,
            @Valid @BeanParam ControlIdParam controlIdParam,
            @Valid @BeanParam ConfigIdParam configIdParam
    ) {
        Response exists = getConfigurationVersions(domain, controlIdParam, configIdParam, false, true);
        if (!WriteStampResponses.found(exists)) {
            return exists;
        }
        String configurationNamespace = configurationNamespace(domain, controlIdParam.toResourceId(resourceIdResolver));
        return MetadataResponses.metadata(resourceMetadata.getDocumentMetadata(StampedFamily.CONTROL_CONFIGURATION, null, configurationNamespace,
                configIdParam.toResourceId(resourceIdResolver)), WriteStamps.NONE);
    }

    @PATCH
    @Path("{domain}/controls/{controlId}/configurations/{configId}/metadata")
    @Consumes(MetadataResponses.MERGE_PATCH)
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "Patch the metadata of a control configuration", description = MetadataResponses.PATCH_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.DOMAIN_WRITE)
    public Response patchConfigurationDocumentMetadata(
            @PathParam("domain") @Pattern(regexp = DOMAIN_REGEX, message = DOMAIN_MESSAGE) String domain,
            @Valid @BeanParam ControlIdParam controlIdParam,
            @Valid @BeanParam ConfigIdParam configIdParam,
            String body
    ) {
        Response exists = getConfigurationVersions(domain, controlIdParam, configIdParam, false, true);
        if (!WriteStampResponses.found(exists)) {
            return exists;
        }
        String configurationNamespace = configurationNamespace(domain, controlIdParam.toResourceId(resourceIdResolver));
        ResourceId resourceId = configIdParam.toResourceId(resourceIdResolver);
        return MetadataResponses.patch(body,
                patch -> resourceMetadata.patchDocumentMetadata(StampedFamily.CONTROL_CONFIGURATION, null, configurationNamespace, resourceId, patch),
                () -> MetadataResponses.metadata(
                        resourceMetadata.getDocumentMetadata(StampedFamily.CONTROL_CONFIGURATION, null, configurationNamespace, resourceId),
                        WriteStamps.NONE));
    }

    @PATCH
    @Path("{domain}/controls/{controlId}/configurations/{configId}/versions/{version}/metadata")
    @Consumes(MetadataResponses.MERGE_PATCH)
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "Patch the metadata of a control configuration version", description = MetadataResponses.PATCH_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.DOMAIN_WRITE)
    public Response patchConfigurationMetadata(
            @PathParam("domain") @Pattern(regexp = DOMAIN_REGEX, message = DOMAIN_MESSAGE) String domain,
            @Valid @BeanParam ControlIdParam controlIdParam,
            @Valid @BeanParam ConfigIdParam configIdParam,
            @PathParam("version") @Pattern(regexp = VERSION_REGEX, message = VERSION_MESSAGE) String version,
            String body
    ) {
        Response versionResponse = getConfigurationForVersion(domain, controlIdParam, configIdParam, version);
        if (!WriteStampResponses.found(versionResponse)) {
            return versionResponse;
        }
        String configurationNamespace = configurationNamespace(domain, controlIdParam.toResourceId(resourceIdResolver));
        ResourceId resourceId = configIdParam.toResourceId(resourceIdResolver);
        String versionKey = version;
        return MetadataResponses.patch(body,
                patch -> resourceMetadata.patchVersionMetadata(StampedFamily.CONTROL_CONFIGURATION, null, configurationNamespace, resourceId, versionKey, patch),
                () -> MetadataResponses.metadata(
                        resourceMetadata.getVersionMetadata(StampedFamily.CONTROL_CONFIGURATION, null, configurationNamespace, resourceId, versionKey),
                        writeStamps.getVersionStamps(StampedFamily.CONTROL_CONFIGURATION, null, configurationNamespace, resourceId, versionKey)));
    }

    // The control stores keep configurations under a namespace derived from the domain and the control.
    private String configurationNamespace(String domain, ResourceId controlResourceId) {
        return ControlConfigurationNamespace.of(domain, resourceIdResolver.numericForWrite(controlResourceId));
    }

    @POST
    @Produces(MediaType.APPLICATION_JSON)
    @Consumes(MediaType.APPLICATION_JSON)
    @Path("{domain}/controls/{controlId}/configurations/{configId}/versions/{version}")
    @Operation(
            summary = "Create a new version of a control configuration",
            description = "Creates a new version of the configuration for an existing control configuration. The request body is an envelope containing the inner `configurationJson` document; only the inner document is persisted as the version contents."
    )
    @PermissionsAllowed(CalmHubScopes.DOMAIN_WRITE)
    public Response createConfigurationForVersion(
            @PathParam("domain")
            @Pattern(regexp = DOMAIN_REGEX, message = DOMAIN_MESSAGE)
            String domain,
            @Valid @BeanParam ControlIdParam controlIdParam,
            @Valid @BeanParam ConfigIdParam configIdParam,
            @PathParam("version")
            @Pattern(regexp = VERSION_REGEX, message = VERSION_MESSAGE)
            String version,
            @Valid @NotNull(message = "Request must not be null") CreateControlConfiguration createControlConfiguration) {
        ResourceId controlResourceId = controlIdParam.toResourceId(resourceIdResolver);
        int controlId = resourceIdResolver.numericForWrite(controlResourceId);
        ResourceId configResourceId = configIdParam.toResourceId(resourceIdResolver);
        int configId = resourceIdResolver.numericForWrite(configResourceId);
        try {
            store.createConfigurationForVersion(domain, controlId, configId, version, createControlConfiguration);
            return Response.created(URI.create("/api/calm/domains/" + domain + "/controls/" + controlId + "/configurations/" + configId + "/versions/" + version)).build();
        } catch (DomainNotFoundException e) {
            logger.error("Invalid domain [{}] when creating configuration version", domain, e);
            return invalidDomainResponse(domain);
        } catch (ControlNotFoundException e) {
            logger.error("Control [{}] not found in domain [{}]", controlId, domain, e);
            return invalidControlResponse(controlId);
        } catch (ControlConfigurationNotFoundException e) {
            logger.error("Configuration [{}] not found for control [{}]", configId, controlId, e);
            return invalidConfigurationResponse(configId);
        } catch (ControlConfigurationVersionExistsException e) {
            logger.error("Configuration version [{}] already exists for config [{}]", version, configId, e);
            return Response.status(Response.Status.CONFLICT).entity("Version already exists: " + STRICT_SANITIZATION_POLICY.sanitize(version)).build();
        } catch (JsonParseException e) {
            logger.error("Cannot parse configuration JSON for config [{}] in control [{}]", configId, controlId, e);
            return invalidJsonResponse();
        }
    }

    @DELETE
    @Produces(MediaType.APPLICATION_JSON)
    @Path("{domain}/controls/{controlId}")
    @Operation(
            summary = "Delete a control requirement",
            description = "Deletes a control requirement and all of its versions. Refuses if the control still has configurations. Requires global admin privilege."
    )
    @PermissionsAllowed(CalmHubScopes.GLOBAL_ADMIN)
    public Response deleteControlRequirement(
            @PathParam("domain")
            @Pattern(regexp = DOMAIN_REGEX, message = DOMAIN_MESSAGE)
            String domain,
            @Valid @BeanParam ControlIdParam controlIdParam) {
        ResourceId resourceId = controlIdParam.toResourceId(resourceIdResolver);
        int controlId = resourceIdResolver.numericForWrite(resourceId);
        try {
            store.deleteControlRequirement(domain, controlId);
        } catch (DomainNotFoundException e) {
            logger.error("Invalid domain [{}] when deleting control", domain, e);
            return invalidDomainResponse(domain);
        } catch (ControlNotFoundException e) {
            logger.error("Control [{}] not found in domain [{}]", controlId, domain, e);
            return invalidControlResponse(controlId);
        } catch (ControlHasConfigurationsException e) {
            logger.error("Control [{}] has {} configuration(s) and cannot be deleted", controlId, e.getConfigurationCount(), e);
            return controlHasConfigurationsResponse(e.getControlId(), e.getConfigurationCount());
        }
        return Response.noContent().build();
    }

    @DELETE
    @Produces(MediaType.APPLICATION_JSON)
    @Path("{domain}/controls/{controlId}/configurations/{configId}")
    @Operation(
            summary = "Delete a control configuration",
            description = "Deletes a control configuration and all of its versions. Requires global admin privilege."
    )
    @PermissionsAllowed(CalmHubScopes.GLOBAL_ADMIN)
    public Response deleteControlConfiguration(
            @PathParam("domain")
            @Pattern(regexp = DOMAIN_REGEX, message = DOMAIN_MESSAGE)
            String domain,
            @Valid @BeanParam ControlIdParam controlIdParam,
            @Valid @BeanParam ConfigIdParam configIdParam) {
        ResourceId controlResourceId = controlIdParam.toResourceId(resourceIdResolver);
        int controlId = resourceIdResolver.numericForWrite(controlResourceId);
        ResourceId configResourceId = configIdParam.toResourceId(resourceIdResolver);
        int configId = resourceIdResolver.numericForWrite(configResourceId);
        try {
            store.deleteControlConfiguration(domain, controlId, configId);
        } catch (DomainNotFoundException e) {
            logger.error("Invalid domain [{}] when deleting configuration", domain, e);
            return invalidDomainResponse(domain);
        } catch (ControlNotFoundException e) {
            logger.error("Control [{}] not found in domain [{}]", controlId, domain, e);
            return invalidControlResponse(controlId);
        } catch (ControlConfigurationNotFoundException e) {
            logger.error("Configuration [{}] not found for control [{}]", configId, controlId, e);
            return invalidConfigurationResponse(configId);
        }
        return Response.noContent().build();
    }

    private Response invalidDomainResponse(String domain) {
        return Response.status(Response.Status.NOT_FOUND)
                .entity("Invalid domain provided: " + STRICT_SANITIZATION_POLICY.sanitize(domain))
                .build();
    }

    private Response invalidControlResponse(int controlId) {
        return invalidControlResponse(String.valueOf(controlId));
    }

    private Response invalidControlResponse(String controlId) {
        return Response.status(Response.Status.NOT_FOUND)
                .entity("Control not found: " + STRICT_SANITIZATION_POLICY.sanitize(controlId))
                .build();
    }

    private Response invalidConfigurationResponse(int configId) {
        return invalidConfigurationResponse(String.valueOf(configId));
    }

    private Response invalidConfigurationResponse(String configId) {
        return Response.status(Response.Status.NOT_FOUND)
                .entity("Configuration not found: " + STRICT_SANITIZATION_POLICY.sanitize(configId))
                .build();
    }

    private Response controlHasConfigurationsResponse(int controlId, int configurationCount) {
        return Response.status(Response.Status.CONFLICT)
                .entity("Control " + controlId + " has " + configurationCount + " configuration(s) and cannot be deleted")
                .build();
    }

    private Response invalidVersionResponse(String version) {
        return Response.status(Response.Status.NOT_FOUND)
                .entity("Version not found: " + STRICT_SANITIZATION_POLICY.sanitize(version))
                .build();
    }

    private Response invalidJsonResponse() {
        return Response.status(Response.Status.BAD_REQUEST)
                .entity("The provided JSON could not be parsed")
                .build();
    }
}
