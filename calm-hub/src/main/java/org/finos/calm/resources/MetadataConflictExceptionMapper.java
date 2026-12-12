package org.finos.calm.resources;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.ext.ExceptionMapper;
import jakarta.ws.rs.ext.Provider;
import org.finos.calm.domain.exception.MetadataConflictException;

/** Other patches of the same item won every attempt. The caller can send the patch again. */
@ApplicationScoped
@Provider
public class MetadataConflictExceptionMapper implements ExceptionMapper<MetadataConflictException> {

    @Override
    public Response toResponse(MetadataConflictException e) {
        return Response.status(Response.Status.CONFLICT)
                .type(MediaType.TEXT_PLAIN)
                .entity("The metadata changed while it was being updated. Send the patch again")
                .build();
    }
}
