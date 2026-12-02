package org.finos.calm.domain.exception;

/**
 * A metadata patch that Hub refuses (#2856). The message never repeats the caller's input, so a resource can return
 * it as it is.
 */
public class InvalidMetadataPatchException extends RuntimeException {

    public InvalidMetadataPatchException(String message) {
        super(message);
    }
}
