package org.finos.calm.domain.exception;

/**
 * The store of this Hub cannot keep the schema version. Each message is fixed text, so a response may show it.
 */
public class SchemaVersionRefusedException extends RuntimeException {

    private SchemaVersionRefusedException(String message) {
        super(message);
    }

    public static SchemaVersionRefusedException tooDeep(int maxDepth) {
        return new SchemaVersionRefusedException("This Hub cannot store a schema version with a value more than " + maxDepth + " levels deep");
    }
}
