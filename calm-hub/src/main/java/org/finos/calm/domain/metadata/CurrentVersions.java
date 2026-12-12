package org.finos.calm.domain.metadata;

import java.util.List;
import java.util.Set;

/**
 * The versions that make up the present state of a document: its timeline and its latest version (#2856).
 */
public final class CurrentVersions {

    private CurrentVersions() {
    }

    /**
     * @return {@code versions} without the hidden ones, in the same order. When none is left, as for an archived
     * document, all of them: the document can still be read by its id, so it still has a latest version.
     */
    public static <T> List<T> of(List<T> versions, Set<String> hidden) {
        if (hidden.isEmpty()) {
            return versions;
        }
        List<T> current = versions.stream().filter(version -> !hidden.contains(String.valueOf(version))).toList();
        return current.isEmpty() ? versions : current;
    }
}
