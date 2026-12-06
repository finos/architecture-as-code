package org.finos.calm.store;

import java.util.List;

/**
 * The decorator targets that a target filter matches. A decorator whose target is an architecture path with no
 * version, such as {@code /api/calm/namespaces/finos/architectures/1}, applies to every version of that architecture.
 * So a filter for a version path also matches that architecture path.
 */
public final class DecoratorTargets {

    private static final String VERSIONS = "/versions/";
    private static final String ARCHITECTURES = "/architectures/";

    private DecoratorTargets() {
    }

    /**
     * The targets that match {@code target}: the target itself, then its architecture path when it names a version of
     * an architecture. String operations, not a regular expression, because the target comes from the caller.
     */
    public static List<String> matching(String target) {
        int versions = target.lastIndexOf(VERSIONS);
        if (versions < 0) {
            return List.of(target);
        }
        String version = target.substring(versions + VERSIONS.length());
        String architecture = target.substring(0, versions);
        int architectures = architecture.lastIndexOf(ARCHITECTURES);
        if (version.isEmpty() || version.indexOf('/') >= 0 || architectures < 0) {
            return List.of(target);
        }
        String id = architecture.substring(architectures + ARCHITECTURES.length());
        if (id.isEmpty() || id.indexOf('/') >= 0) {
            return List.of(target);
        }
        return List.of(target, architecture);
    }
}
