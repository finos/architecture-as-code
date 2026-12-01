package org.finos.calm.domain.exception;

/** A metadata patch that lost every race with other patches of the same item (#2856). A retry can succeed. */
public class MetadataConflictException extends RuntimeException {

    public MetadataConflictException(int attempts) {
        super("The metadata changed during each of " + attempts + " attempts");
    }
}
