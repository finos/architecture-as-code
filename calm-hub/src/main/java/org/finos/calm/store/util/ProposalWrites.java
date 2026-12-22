package org.finos.calm.store.util;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Marks a version write that saves an extension proposal (#4048). Inside {@link #run} the version-document helpers
 * write {@code metadata.calm.proposal} in the same write as the content. Any other version write clears the key, so it
 * always describes the write that set the current content.
 */
public final class ProposalWrites {

    /** The key under {@code metadata.calm}. */
    public static final String KEY = "proposal";

    /**
     * @param extension     the id of the extension that proposed the document
     * @param targetChanged whether the user saved it somewhere other than the target that the extension proposed
     * @param conversation  the chat conversation whose proposal Hub applied without a review (#4108), else {@code null}
     */
    public record Proposal(String extension, boolean targetChanged, String conversation) {

        public Proposal(String extension, boolean targetChanged) {
            this(extension, targetChanged, null);
        }

        /** A proposal that Hub applied: {@code applied} and {@code conversation} are only in its map. */
        public Map<String, Object> asMap() {
            Map<String, Object> map = new LinkedHashMap<>();
            map.put("extension", extension);
            map.put("targetChanged", targetChanged);
            if (conversation != null) {
                map.put("conversation", conversation);
                map.put("applied", true);
            }
            return map;
        }
    }

    private static final ThreadLocal<Proposal> CURRENT = new ThreadLocal<>();

    private ProposalWrites() {
    }

    public static <T> T run(Proposal proposal, java.util.function.Supplier<T> work) {
        CURRENT.set(proposal);
        try {
            return work.get();
        } finally {
            CURRENT.remove();
        }
    }

    /** @return the proposal that the current version write saves, or {@code null} */
    public static Proposal current() {
        return CURRENT.get();
    }
}
