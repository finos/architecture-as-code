package org.finos.calm.resources;

import jakarta.ws.rs.BeanParam;

import jakarta.inject.Inject;
import jakarta.validation.Valid;

import org.finos.calm.resources.params.IdParam;
import org.finos.calm.services.ResourceIdResolver;
import org.finos.calm.domain.ResourceId;
import org.finos.calm.domain.WriteStamps;

import static org.finos.calm.resources.ResourceValidationConstants.NAMESPACE_MESSAGE;
import static org.finos.calm.resources.ResourceValidationConstants.NAMESPACE_REGEX;
import static org.finos.calm.resources.ResourceValidationConstants.NARRATIVE_DOCUMENT_TYPES;
import static org.finos.calm.resources.ResourceValidationConstants.STRICT_SANITIZATION_POLICY;
import static org.finos.calm.resources.ResourceValidationConstants.VERSION_MESSAGE;
import static org.finos.calm.resources.ResourceValidationConstants.VERSION_REGEX;

import io.quarkus.security.PermissionsAllowed;

import jakarta.validation.constraints.Pattern;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.PATCH;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;

import org.eclipse.microprofile.openapi.annotations.Operation;
import org.eclipse.microprofile.openapi.annotations.responses.APIResponse;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import org.finos.calm.domain.Document;
import org.finos.calm.domain.ValueWrapper;
import org.finos.calm.domain.documents.CreateDocumentRequest;
import org.finos.calm.domain.documents.DocumentVersionResponse;
import org.finos.calm.domain.exception.DocumentNotFoundException;
import org.finos.calm.domain.exception.DocumentVersionExistsException;
import org.finos.calm.domain.exception.DocumentVersionNotFoundException;
import org.finos.calm.domain.exception.NamespaceNotFoundException;
import org.finos.calm.security.CalmHubScopes;
import org.finos.calm.services.DocumentService;
import org.finos.calm.store.ResourceMetadataStore;
import org.finos.calm.store.WriteStampStore;
import org.finos.calm.store.util.StampedFamily;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.yaml.snakeyaml.LoaderOptions;
import org.yaml.snakeyaml.Yaml;
import org.yaml.snakeyaml.constructor.SafeConstructor;

import java.net.URI;
import java.util.Map;
import java.util.regex.Matcher;

@Tag(name = "Storage API", description = "String-ID based CALM storage endpoints (numeric in MongoDB/standalone, composite in GitHub mode)")
@Path("/api/calm/namespaces")
@Consumes(MediaType.APPLICATION_JSON)
public class DocumentResource {

    @Inject
    ResourceIdResolver resourceIdResolver;

    @Inject
    WriteStampStore writeStamps;

    @Inject
    ResourceMetadataStore resourceMetadata;

    private static final java.util.regex.Pattern FRONTMATTER_PATTERN =
            java.util.regex.Pattern.compile(
                    "\\A---\\r?\\n(.*?)\\r?\\n---(?=\\r?\\n|\\z)", java.util.regex.Pattern.DOTALL);
    private static final Logger LOGGER = LoggerFactory.getLogger(DocumentResource.class);

    private final DocumentService documentService;

    public DocumentResource(DocumentService documentService) {
        this.documentService = documentService;
    }

    @GET
    @Path("{namespace}/documents/{documentType}")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(
            summary = "List documents for a namespace and narrative type",
            description =
                    "Returns all documents stored for the supplied namespace and narrative document"
                            + " type."
                    + ArchivedItems.DESCRIPTION)
    @APIResponse(responseCode = "200", description = "Documents returned")
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response list(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE)
                    String namespace,
            @PathParam("documentType") String type,
            @QueryParam("includeArchived") boolean includeArchived) {
        Response invalidResponse = validateDocumentType(type);
        if (invalidResponse != null) {
            return invalidResponse;
        }
        try {
            return Response.ok(
                            new ValueWrapper<>(ArchivedItems.visible(
                                    documentService.getDocumentsForNamespace(namespace, type), String::valueOf,
                                    includeArchived, () -> resourceMetadata.archivedDocumentIds(
                                            StampedFamily.DOCUMENT, type, namespace))))
                    .build();
        } catch (NamespaceNotFoundException e) {
            LOGGER.error(
                    "Namespace [{}] was not found while listing documents",
                    STRICT_SANITIZATION_POLICY.sanitize(namespace),
                    e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        }
    }

    @POST
    @Path("{namespace}/documents/{documentType}")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(
            summary = "Create a narrative document",
            description = "Creates a narrative document at immutable version 1.0.0.")
    @APIResponse(responseCode = "201", description = "Document created")
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public Response create(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE)
                    String namespace,
            @PathParam("documentType") String type,
            CreateDocumentRequest request) {
        Response invalidResponse = validate(type, request);
        if (invalidResponse != null) {
            return invalidResponse;
        }
        try {
            Document document =
                    documentService.createDocumentForNamespace(request, namespace, type);
            return Response.created(
                            URI.create(
                                    "/api/calm/namespaces/"
                                            + namespace
                                            + "/documents/"
                                            + type
                                            + "/"
                                            + document.getId()
                                            + "/versions/1.0.0"))
                    .build();
        } catch (NamespaceNotFoundException e) {
            LOGGER.error(
                    "Namespace [{}] was not found while creating a document",
                    STRICT_SANITIZATION_POLICY.sanitize(namespace),
                    e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        }
    }

    @GET
    @Path("{namespace}/documents/{documentType}/{id}/versions")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(
            summary = "List narrative document versions",
            description = "Returns the immutable versions for a narrative document."
                    + ArchivedItems.DESCRIPTION)
    @APIResponse(responseCode = "200", description = "Versions returned")
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response versions(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE)
                    String namespace,
            @PathParam("documentType") String type,
            @Valid @BeanParam IdParam idParam,
            @QueryParam("detail") boolean detail,
            @QueryParam("includeArchived") boolean includeArchived) {
        ResourceId resourceId = idParam.toResourceId(resourceIdResolver);
        int id = resourceIdResolver.numericForWrite(resourceId);
        Response invalidResponse = validateDocumentType(type);
        if (invalidResponse != null) {
            return invalidResponse;
        }
        try {
            return Response.ok(WriteStampResponses.versions(ArchivedItems.visibleVersions(documentService.getDocumentVersions(namespace, type, id),
                    includeArchived, () -> resourceMetadata.hiddenVersions(StampedFamily.DOCUMENT, type, namespace, resourceId)),
                    detail, () -> writeStamps.getVersionStamps(StampedFamily.DOCUMENT, type, namespace, resourceId)))
                    .build();
        } catch (NamespaceNotFoundException e) {
            LOGGER.error(
                    "Namespace [{}] was not found while listing document versions",
                    STRICT_SANITIZATION_POLICY.sanitize(namespace),
                    e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        } catch (DocumentNotFoundException e) {
            LOGGER.error("Document [{}] was not found while listing versions", id, e);
            return notFound();
        }
    }

    @GET
    @Path("{namespace}/documents/{documentType}/{id}/versions/{version}")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(
            summary = "Get a narrative document version",
            description =
                    "Returns the Markdown content for one immutable narrative document version.")
    @APIResponse(responseCode = "200", description = "Document Markdown returned")
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response get(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE)
                    String namespace,
            @PathParam("documentType") String type,
            @Valid @BeanParam IdParam idParam,
            @PathParam("version") @Pattern(regexp = VERSION_REGEX, message = VERSION_MESSAGE)
                    String version) {
        ResourceId resourceId = idParam.toResourceId(resourceIdResolver);
        int id = resourceIdResolver.numericForWrite(resourceId);
        Response invalidResponse = validateDocumentType(type);
        if (invalidResponse != null) {
            return invalidResponse;
        }
        try {
            DocumentVersionResponse document = new DocumentVersionResponse(
                    documentService.getDocumentForVersion(namespace, type, id, version));
            return WriteStampResponses.withLastModified(Response.ok(document),
                    writeStamps.getCachedVersionStamps(StampedFamily.DOCUMENT, type, namespace, resourceId, version)).build();
        } catch (NamespaceNotFoundException e) {
            LOGGER.error(
                    "Namespace [{}] was not found while getting a document version",
                    STRICT_SANITIZATION_POLICY.sanitize(namespace),
                    e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        } catch (DocumentNotFoundException | DocumentVersionNotFoundException e) {
            LOGGER.error(
                    "Document [{}] or version [{}] was not found",
                    id,
                    STRICT_SANITIZATION_POLICY.sanitize(version),
                    e);
            return notFound();
        }
    }

    @GET
    @Path("{namespace}/documents/{documentType}/{id}/versions/{version}/metadata")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "Get the Hub metadata of a narrative document version",
            description = WriteStampResponses.METADATA_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response metadata(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE)
                    String namespace,
            @PathParam("documentType") String type,
            @Valid @BeanParam IdParam idParam,
            @PathParam("version") @Pattern(regexp = VERSION_REGEX, message = VERSION_MESSAGE)
                    String version) {
        Response versionResponse = get(namespace, type, idParam, version);
        if (!WriteStampResponses.found(versionResponse)) {
            return versionResponse;
        }
        ResourceId resourceId = idParam.toResourceId(resourceIdResolver);
        return MetadataResponses.metadata(
                resourceMetadata.getVersionMetadata(StampedFamily.DOCUMENT, type, namespace, resourceId, version),
                writeStamps.getVersionStamps(StampedFamily.DOCUMENT, type, namespace, resourceId, version));
    }

    @GET
    @Path("{namespace}/documents/{documentType}/{id}/metadata")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "Retrieve the metadata of a narrative document", description = MetadataResponses.METADATA_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.READ)
    public Response documentMetadata(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @PathParam("documentType") String type,
            @Valid @BeanParam IdParam idParam
    ) {
        Response exists = versions(namespace, type, idParam, false, true);
        if (!WriteStampResponses.found(exists)) {
            return exists;
        }
        return MetadataResponses.metadata(resourceMetadata.getDocumentMetadata(StampedFamily.DOCUMENT, type, namespace,
                idParam.toResourceId(resourceIdResolver)), WriteStamps.NONE);
    }

    @PATCH
    @Path("{namespace}/documents/{documentType}/{id}/metadata")
    @Consumes(MetadataResponses.MERGE_PATCH)
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "Patch the metadata of a narrative document", description = MetadataResponses.PATCH_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public Response patchDocumentMetadata(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @PathParam("documentType") String type,
            @Valid @BeanParam IdParam idParam,
            String body
    ) {
        Response exists = versions(namespace, type, idParam, false, true);
        if (!WriteStampResponses.found(exists)) {
            return exists;
        }
        ResourceId resourceId = idParam.toResourceId(resourceIdResolver);
        return MetadataResponses.patch(body,
                patch -> resourceMetadata.patchDocumentMetadata(StampedFamily.DOCUMENT, type, namespace, resourceId, patch),
                () -> MetadataResponses.metadata(
                        resourceMetadata.getDocumentMetadata(StampedFamily.DOCUMENT, type, namespace, resourceId),
                        WriteStamps.NONE));
    }

    @PATCH
    @Path("{namespace}/documents/{documentType}/{id}/versions/{version}/metadata")
    @Consumes(MetadataResponses.MERGE_PATCH)
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(summary = "Patch the metadata of a narrative document version", description = MetadataResponses.PATCH_DESCRIPTION)
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public Response patchMetadata(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE) String namespace,
            @PathParam("documentType") String type,
            @Valid @BeanParam IdParam idParam,
            @PathParam("version") @Pattern(regexp = VERSION_REGEX, message = VERSION_MESSAGE) String version,
            String body
    ) {
        Response versionResponse = get(namespace, type, idParam, version);
        if (!WriteStampResponses.found(versionResponse)) {
            return versionResponse;
        }
        ResourceId resourceId = idParam.toResourceId(resourceIdResolver);
        String versionKey = version;
        return MetadataResponses.patch(body,
                patch -> resourceMetadata.patchVersionMetadata(StampedFamily.DOCUMENT, type, namespace, resourceId, versionKey, patch),
                () -> MetadataResponses.metadata(
                        resourceMetadata.getVersionMetadata(StampedFamily.DOCUMENT, type, namespace, resourceId, versionKey),
                        writeStamps.getVersionStamps(StampedFamily.DOCUMENT, type, namespace, resourceId, versionKey)));
    }

    @POST
    @Path("{namespace}/documents/{documentType}/{id}/versions/{version}")
    @Produces(MediaType.APPLICATION_JSON)
    @Operation(
            summary = "Create a narrative document version",
            description = "Creates an immutable version for an existing narrative document.")
    @APIResponse(responseCode = "201", description = "Document version created")
    @PermissionsAllowed(CalmHubScopes.WRITE)
    public Response createVersion(
            @PathParam("namespace") @Pattern(regexp = NAMESPACE_REGEX, message = NAMESPACE_MESSAGE)
                    String namespace,
            @PathParam("documentType") String type,
            @Valid @BeanParam IdParam idParam,
            @PathParam("version") @Pattern(regexp = VERSION_REGEX, message = VERSION_MESSAGE)
                    String version,
            CreateDocumentRequest request) {
        ResourceId resourceId = idParam.toResourceId(resourceIdResolver);
        int id = resourceIdResolver.numericForWrite(resourceId);
        Response invalidResponse = validate(type, request);
        if (invalidResponse != null) {
            return invalidResponse;
        }
        try {
            documentService.createDocumentForVersion(request, namespace, type, id, version);
            return Response.created(
                            URI.create(
                                    "/api/calm/namespaces/"
                                            + namespace
                                            + "/documents/"
                                            + type
                                            + "/"
                                            + id
                                            + "/versions/"
                                            + version))
                    .build();
        } catch (NamespaceNotFoundException e) {
            LOGGER.error(
                    "Namespace [{}] was not found while creating a document version",
                    STRICT_SANITIZATION_POLICY.sanitize(namespace),
                    e);
            return CalmResourceErrorResponses.invalidNamespaceResponse(namespace);
        } catch (DocumentNotFoundException e) {
            LOGGER.error("Document [{}] was not found while creating a document version", id, e);
            return notFound();
        } catch (DocumentVersionExistsException e) {
            LOGGER.error(
                    "Document version [{}] already exists",
                    STRICT_SANITIZATION_POLICY.sanitize(version),
                    e);
            return Response.status(Response.Status.CONFLICT)
                    .entity("Document version already exists")
                    .build();
        }
    }

    private Response validate(String type, CreateDocumentRequest request) {
        Response invalidResponse = validateDocumentType(type);
        if (invalidResponse != null) {
            return invalidResponse;
        }
        if (request == null || !hasMappingFrontmatter(request.getDocumentMarkdown())) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity("documentMarkdown must begin with YAML mapping frontmatter")
                    .build();
        }
        return null;
    }

    private Response validateDocumentType(String type) {
        if (!NARRATIVE_DOCUMENT_TYPES.contains(type)) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity("Unsupported document type")
                    .build();
        }
        return null;
    }

    private boolean hasMappingFrontmatter(String markdown) {
        if (markdown == null) {
            return false;
        }
        Matcher frontmatter = FRONTMATTER_PATTERN.matcher(markdown);
        if (!frontmatter.find()) {
            return false;
        }
        try {
            // Frontmatter is untrusted: SafeConstructor limits it to standard YAML types.
            Object parsed = new Yaml(new SafeConstructor(new LoaderOptions())).load(frontmatter.group(1));
            return parsed instanceof Map<?, ?> mapping && !mapping.isEmpty();
        } catch (RuntimeException e) {
            LOGGER.warn("Document frontmatter could not be parsed", e);
            return false;
        }
    }

    private Response notFound() {
        return Response.status(Response.Status.NOT_FOUND).entity("Document not found").build();
    }
}
