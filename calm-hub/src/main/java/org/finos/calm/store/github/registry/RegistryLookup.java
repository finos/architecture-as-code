package org.finos.calm.store.github.registry;

import org.finos.calm.domain.exception.AmbiguousResourceIdException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.List;

/** Turns the list returned by a partial registry lookup into at most one entry, failing closed. */
public final class RegistryLookup {

    private static final Logger LOG = LoggerFactory.getLogger(RegistryLookup.class);

    private RegistryLookup() {
    }

    /**
     * Returns the sole match, or {@code null} when there is none so callers can raise their own
     * typed not-found exception. A part the caller did not supply (null) prefers a file that has
     * no value for it; an explicitly empty part still means "none" and filters normally. If more
     * than one file remains, candidates go to the log only, never into the client response, and
     * the caller gets a 404 before it can serve the wrong file.
     */
    public static RegistryEntry singleOrNull(List<RegistryEntry> matches, String path, String variant) {
        if (matches == null || matches.isEmpty()) {
            return null;
        }
        if (matches.size() == 1) {
            return matches.get(0);
        }
        List<RegistryEntry> candidates = matches.stream()
                .filter(e -> (path != null || empty(e.path())) && (variant != null || empty(e.variant())))
                .toList();
        if (candidates.size() == 1) {
            return candidates.get(0);
        }
        // When narrowing removes every candidate, the full match list is the only
        // diagnostic for the 404 the caller will return.
        List<RegistryEntry> reported = candidates.isEmpty() ? matches : candidates;
        List<String> paths = reported.stream().map(RegistryEntry::filePath).map(Object::toString).toList();
        LOG.warn("Ambiguous resource id: {} matching files, narrowed candidates {}", matches.size(), paths);
        throw new AmbiguousResourceIdException("Resource id is ambiguous; add path and variant to identify one resource");
    }

    private static boolean empty(String part) {
        return part == null || part.isEmpty();
    }
}
