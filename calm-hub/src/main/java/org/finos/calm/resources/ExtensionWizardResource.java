package org.finos.calm.resources;

import io.quarkus.security.Authenticated;
import io.quarkus.security.identity.SecurityIdentity;
import jakarta.inject.Inject;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.HttpHeaders;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.core.UriInfo;
import org.eclipse.microprofile.config.Config;
import org.eclipse.microprofile.openapi.annotations.Operation;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import org.finos.calm.extensions.ExtensionFormService;
import org.finos.calm.extensions.ExtensionProxyException;

import java.io.InputStream;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Reads the progress of an extension wizard and saves its steps. A step saves as a form does, with the same
 * {@value ExtensionFormResource#DISPATCH} header on each reply.
 */
@Tag(name = "Extensions", description = "Extensions that the operator enabled on this CALM Hub")
@Path("/api/calm/extensions/{id}/wizards/{wizard}")
@Authenticated
@Produces(MediaType.WILDCARD)
public class ExtensionWizardResource {

    private final ExtensionFormService service;
    private final SecurityIdentity identity;
    private final boolean captureSourceIp;

    @Inject
    public ExtensionWizardResource(ExtensionFormService service, SecurityIdentity identity, Config properties) {
        this.service = service;
        this.identity = identity;
        this.captureSourceIp = properties.getOptionalValue("calm.audit.capture-source-ip", Boolean.class).orElse(false);
    }

    @GET
    @Path("state")
    @Operation(summary = "Read the progress of an extension wizard",
            description = "Calls the state route of the wizard with the target in the query, and returns "
                    + "{steps: {<step>: {status, message, values}}, current}, with only the steps and fields of the wizard.")
    public Response state(@PathParam("id") String id, @PathParam("wizard") String wizard, @Context UriInfo uriInfo,
                          @Context HttpHeaders headers) {
        return ExtensionFormResource.dispatch(() -> {
            Map<String, String> context = new LinkedHashMap<>();
            uriInfo.getQueryParameters().forEach((name, values) -> {
                if (values.size() != 1) {
                    throw new ExtensionProxyException(400, "The wizard target is missing or not valid");
                }
                context.put(name, values.get(0));
            });
            return service.readState(identity, id, wizard, context, headers.getHeaderString(HttpHeaders.ACCEPT_LANGUAGE),
                    sourceIp(headers));
        });
    }

    @POST
    @Path("steps/{step}")
    @Operation(summary = "Save a step of an extension wizard",
            description = "Checks the target and the input against the step fields, then calls the wizard route with "
                    + "{submission, step, context, input}. The reply has a Calm-Extension-Dispatch header: not-sent, "
                    + "sent or unknown. A 422 reply has a message for each field in fields.")
    public Response saveStep(@PathParam("id") String id, @PathParam("wizard") String wizard, @PathParam("step") String step,
                             @Context HttpHeaders headers, InputStream body) {
        return ExtensionFormResource.dispatch(() -> service.saveStep(identity, id, wizard, step,
                headers.getHeaderString(HttpHeaders.CONTENT_TYPE), headers.getHeaderString(HttpHeaders.ACCEPT_LANGUAGE),
                sourceIp(headers), body));
    }

    private String sourceIp(HttpHeaders headers) {
        return captureSourceIp ? headers.getHeaderString("X-Forwarded-For") : null;
    }
}
