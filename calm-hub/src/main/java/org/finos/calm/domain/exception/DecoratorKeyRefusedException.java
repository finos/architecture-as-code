package org.finos.calm.domain.exception;

/**
 * The store of this Hub cannot keep a key or the depth of the decorator. Each message is fixed text, so a response may show it.
 */
public class DecoratorKeyRefusedException extends RuntimeException {

    private DecoratorKeyRefusedException(String message) {
        super(message);
    }

    public static DecoratorKeyRefusedException tooDeep(int maxDepth) {
        return new DecoratorKeyRefusedException("This Hub cannot store a decorator with a value more than " + maxDepth + " levels deep. Each part of a dotted key is a level");
    }

    public static DecoratorKeyRefusedException nulCharacter() {
        return new DecoratorKeyRefusedException("This Hub cannot store a decorator key that contains a NUL character");
    }

    public static DecoratorKeyRefusedException idWithAnotherValue() {
        return new DecoratorKeyRefusedException("This Hub can store a decorator key named _id only if its value is a whole number");
    }

    public static DecoratorKeyRefusedException emptyKeyPart() {
        return new DecoratorKeyRefusedException("This Hub cannot store a decorator key that is empty, or that has an empty part before, between or after dots");
    }
}
