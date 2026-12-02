package org.finos.calm.resources;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.ext.ExceptionMapper;
import jakarta.ws.rs.ext.Provider;
import org.finos.calm.domain.exception.InvalidMetadataPatchException;

/** A refused metadata patch is a 400. The message never repeats the caller's input, so it is sent as it is. */
@ApplicationScoped
@Provider
public class InvalidMetadataPatchExceptionMapper implements ExceptionMapper<InvalidMetadataPatchException> {

    @Override
    public Response toResponse(InvalidMetadataPatchException e) {
        return Response.status(Response.Status.BAD_REQUEST)
                .type(MediaType.TEXT_PLAIN)
                .entity(e.getMessage())
                .build();
    }
}
